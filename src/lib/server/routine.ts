import type { ConsolidatedRoutineItem, ProactiveEvidence, Routine } from "@/types/mobility";

import { getBundle } from "./bundle";
import { intervaloNaHora, linhaDoCatalogo, normalizarLinhas, ponto } from "./catalog";
import { chegadasNoPonto, temPrevisaoPorGps } from "./eta";
import { eventosAtivos } from "./events";
import { doRio, minutosEntre, noRio, toIso } from "./time";

/** O ônibus precisa passar no ponto pelo menos este tempo antes do compromisso. */
export const ANTECEDENCIA_MIN = 20;
/** Só avisa quando falta de 0 a JANELA_AVISO_MIN minutos para sair de casa. */
export const JANELA_AVISO_MIN = 15;
/** Passado este tempo da hora de sair, a volta de hoje não gera mais aviso. */
const TOLERANCIA_SAIDA_MIN = 30;

/**
 * O item vale na data (do Rio) do relógio simulado?
 * Eventos de agenda têm datas reais, e o replay tem datas da gravação. Por isso um evento de
 * agenda marcado para HOJE (data real) também vale no replay, pelo horário do dia.
 */
export function valeNaData(
  item: ConsolidatedRoutineItem,
  simulatedTime: string,
  agoraReal: number = Date.now(),
): boolean {
  const { ymd, diaSemana } = noRio(simulatedTime);
  if (item.date === null && item.daysOfWeek.includes(diaSemana)) return true;
  if (item.date === ymd) return true;
  const noReplay = getBundle().scenarios.some((s) => noRio(s.inicio).ymd === ymd);
  if (!noReplay || item.source !== "google_calendar") return false;
  const hoje = noRio(toIso(agoraReal));
  return item.date === null ? item.daysOfWeek.includes(hoje.diaSemana) : item.date === hoje.ymd;
}

export function chaveDoEvento(item: ConsolidatedRoutineItem, simulatedTime: string): string {
  return `${item.id}:${noRio(simulatedTime).ymd}:${item.targetTime}`;
}

/**
 * Cálculo determinístico. Para "chegar": o ônibus que chega ao ponto mais perto de
 * (compromisso − 20 min) sem passar disso. Para "sair" (voltas): o primeiro ônibus que chega
 * ao ponto a partir de (hora de sair + folga). Nos dois, leaveBy = chegada − bufferMinutes.
 * Devolve null se o item não vale hoje, não tem ponto ou não há ônibus previsto a tempo.
 */
export function calcularEvidencia(
  item: ConsolidatedRoutineItem,
  simulatedTime: string,
): ProactiveEvidence | null {
  if (!item.originStopId || !valeNaData(item, simulatedTime)) return null;
  const compromisso = doRio(noRio(simulatedTime).ymd, item.targetTime);
  const vaiSair = item.timeType === "sair";
  if (vaiSair && Date.parse(simulatedTime) > compromisso + TOLERANCIA_SAIDA_MIN * 60000) return null;
  const limite = toIso(
    vaiSair ? compromisso + item.bufferMinutes * 60000 : compromisso - ANTECEDENCIA_MIN * 60000,
  );

  const preferidas = normalizarLinhas(item.preferredLines);
  const chegadas = chegadasNoPonto(simulatedTime, item.originStopId, preferidas);
  const escolhido = vaiSair
    ? chegadas.findIndex((eta) => eta.chegada_prevista >= limite)
    : chegadas.findLastIndex((eta) => eta.chegada_prevista <= limite);
  const programado =
    escolhido < 0 ? semGps(preferidas, item.originStopId, simulatedTime, item.targetTime) : undefined;
  if (escolhido < 0 && !programado) return null;

  // com GPS: chegada do ônibus escolhido; sem GPS: pior espera possível (um intervalo inteiro)
  // quando a hora é a de sair, ela mesma é o momento de ir para o ponto
  const chegarAoPonto = programado
    ? Date.parse(limite) - (vaiSair ? 0 : programado.headway_min * 60000)
    : Date.parse(chegadas[escolhido].chegada_prevista);
  const leaveBy = toIso(chegarAoPonto - item.bufferMinutes * 60000);
  const linhas = preferidas.length ? preferidas : (ponto(item.originStopId)?.servicos ?? []);
  const events = eventosAtivos(simulatedTime, { linhas, stopId: item.originStopId }).slice(0, 5);

  // o ônibus escolhido é sempre o primeiro de `etas`; depois vêm os seguintes
  return {
    routineItemId: item.id,
    stop_id: item.originStopId,
    leaveBy,
    minutesUntilLeave: minutosEntre(simulatedTime, leaveBy),
    etas: programado ? [] : chegadas.slice(escolhido, escolhido + 5),
    events,
    detector: [...new Set(events.map((e) => e.modelo_detector))].join(",") || "nenhum",
    ...(programado && { programado }),
  };
}

/**
 * Linhas pedidas sem nenhuma previsão por GPS no relógio (inclui todo horário fora do replay):
 * usa o intervalo planejado, na hora do compromisso, do sentido que passa no ponto.
 */
function semGps(linhas: string[], stopId: string, simulatedTime: string, hhmm: string) {
  if (!linhas.length) return undefined;
  if (linhas.some((l) => temPrevisaoPorGps(simulatedTime, l))) return undefined;
  const opcoes = linhas.flatMap((nome) => {
    const linha = linhaDoCatalogo(nome);
    return (linha?.directions ?? [])
      .filter((d) => d.stops.includes(stopId))
      .flatMap((d) => {
        const headway_min = intervaloNaHora(d, hhmm);
        return headway_min === null ? [] : [{ linha: linha!.short_name, sentido: d.destino, headway_min }];
      });
  });
  return opcoes.sort((a, b) => a.headway_min - b.headway_min)[0];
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
