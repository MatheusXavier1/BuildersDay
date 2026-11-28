import type { ConsolidatedRoutineItem, ProactiveEvidence, Routine } from "@/types/mobility";

import { getBundle } from "./bundle";
import { chegadasNoPonto } from "./eta";
import { eventosAtivos } from "./events";
import { doRio, minutosEntre, noRio, toIso } from "./time";

/** O ônibus precisa passar no ponto pelo menos este tempo antes do compromisso. */
export const ANTECEDENCIA_MIN = 20;
/** Só avisa quando falta de 0 a JANELA_AVISO_MIN minutos para sair de casa. */
export const JANELA_AVISO_MIN = 15;

/** O item vale na data (do Rio) do relógio simulado? */
export function valeNaData(item: ConsolidatedRoutineItem, simulatedTime: string): boolean {
  const { ymd, diaSemana } = noRio(simulatedTime);
  return item.date !== null ? item.date === ymd : item.daysOfWeek.includes(diaSemana);
}

export function chaveDoEvento(item: ConsolidatedRoutineItem, simulatedTime: string): string {
  return `${item.id}:${noRio(simulatedTime).ymd}:${item.targetTime}`;
}

/**
 * Cálculo determinístico: escolhe o ônibus que chega mais perto de (compromisso − 20 min)
 * sem passar disso, e calcula leaveBy = chegada − bufferMinutes.
 * Devolve null se o item não vale hoje, não tem ponto ou não há ônibus previsto a tempo.
 */
export function calcularEvidencia(
  item: ConsolidatedRoutineItem,
  simulatedTime: string,
): ProactiveEvidence | null {
  if (!item.originStopId || !valeNaData(item, simulatedTime)) return null;
  const compromisso = doRio(noRio(simulatedTime).ymd, item.targetTime);
  const limite = toIso(compromisso - ANTECEDENCIA_MIN * 60000);

  const chegadas = chegadasNoPonto(simulatedTime, item.originStopId, item.preferredLines);
  const escolhido = chegadas.findLastIndex((eta) => eta.chegada_prevista <= limite);
  if (escolhido < 0) return null;

  const leaveBy = toIso(Date.parse(chegadas[escolhido].chegada_prevista) - item.bufferMinutes * 60000);
  const ponto = getBundle().stops[item.originStopId];
  const linhas = item.preferredLines.length ? item.preferredLines : (ponto?.servicos ?? []);
  const events = eventosAtivos(simulatedTime, { linhas, stopId: item.originStopId }).slice(0, 5);

  // o ônibus escolhido é sempre o primeiro de `etas`; depois vêm os seguintes
  return {
    routineItemId: item.id,
    stop_id: item.originStopId,
    leaveBy,
    minutesUntilLeave: minutosEntre(simulatedTime, leaveBy),
    etas: chegadas.slice(escolhido, escolhido + 5),
    events,
    detector: [...new Set(events.map((e) => e.modelo_detector))].join(",") || "nenhum",
  };
}

export interface Candidato {
  item: ConsolidatedRoutineItem;
  evidence: ProactiveEvidence;
  eventKey: string;
}

/** Filtro antes do LLM: dentro da janela de aviso e ainda não avisado. Devolve o mais urgente. */
export function candidatoDeAviso(
  routine: Routine,
  simulatedTime: string,
  notifiedKeys: string[],
): Candidato | null {
  const avisados = new Set(notifiedKeys);
  const candidatos: Candidato[] = [];
  for (const item of routine) {
    const eventKey = chaveDoEvento(item, simulatedTime);
    if (avisados.has(eventKey)) continue;
    const evidence = calcularEvidencia(item, simulatedTime);
    if (!evidence) continue;
    if (evidence.minutesUntilLeave < 0 || evidence.minutesUntilLeave > JANELA_AVISO_MIN) continue;
    candidatos.push({ item, evidence, eventKey });
  }
  candidatos.sort((a, b) => a.evidence.minutesUntilLeave - b.evidence.minutesUntilLeave);
  return candidatos[0] ?? null;
}
