import { horaDoDiaUtc, type ReplayFrame, type ReplayScenario, type StopETA } from "@/types/mobility";

import { getBundle } from "./bundle";
import { toIso } from "./time";

/** Depois do último frame, os dados valem por mais este tempo; além disso estão fora da janela. */
const TOLERANCIA_FIM_MS = 2 * 60 * 1000;

/**
 * Relógio simulado: aplica a HORA do simulatedTime à data do cenário.
 * `deslocamentoMs` converte um horário do cenário de volta para a data do cliente.
 */
export function alinhar(scenario: ReplayScenario, simulatedTime: string) {
  const noCenario = `${scenario.inicio.slice(0, 10)}T${horaDoDiaUtc(simulatedTime)}Z`;
  const deslocamentoMs = Date.parse(simulatedTime) - Date.parse(noCenario);
  return { noCenario, deslocamentoMs };
}

export function deslocar(t: string, deslocamentoMs: number): string {
  return toIso(Date.parse(t) + deslocamentoMs);
}

/** Último frame com frame.t <= t, ou null quando a hora está fora da janela de replay. */
export function frameEm(scenario: ReplayScenario, simulatedTime: string): ReplayFrame | null {
  const t = Date.parse(alinhar(scenario, simulatedTime).noCenario);
  if (t > Date.parse(scenario.fim) + TOLERANCIA_FIM_MS) return null;
  let achado: ReplayFrame | null = null;
  for (const frame of scenario.frames) {
    if (Date.parse(frame.t) > t) break;
    achado = frame;
  }
  return achado;
}

/** Veículos de uma linha no relógio simulado. */
export function veiculosDaLinha(simulatedTime: string, linha: string) {
  return getBundle()
    .scenarios.filter((s) => s.servico === linha)
    .flatMap((s) => {
      const { deslocamentoMs } = alinhar(s, simulatedTime);
      return (frameEm(s, simulatedTime)?.vehicles ?? []).map((v) => ({
        ...v,
        proximos: v.proximos
          .map((p) => ({ ...p, chegada_prevista: deslocar(p.chegada_prevista, deslocamentoMs) }))
          .filter((p) => Date.parse(p.chegada_prevista) > Date.parse(simulatedTime)),
      }));
    });
}

/**
 * Próximas chegadas em um ponto, ordenadas. Os horários voltam na data do cliente.
 * `linhas` vazio = qualquer linha. Chegadas que já passaram do relógio simulado saem.
 */
export function chegadasNoPonto(simulatedTime: string, stopId: string, linhas: string[] = []): StopETA[] {
  const saida: StopETA[] = [];
  for (const scenario of getBundle().scenarios) {
    if (linhas.length && !linhas.includes(scenario.servico)) continue;
    const frame = frameEm(scenario, simulatedTime);
    if (!frame) continue;
    const { deslocamentoMs } = alinhar(scenario, simulatedTime);
    for (const veiculo of frame.vehicles) {
      const eta = veiculo.proximos.find((p) => p.stop_id === stopId);
      if (!eta) continue;
      const chegada = deslocar(eta.chegada_prevista, deslocamentoMs);
      if (Date.parse(chegada) <= Date.parse(simulatedTime)) continue;
      saida.push({ ...eta, feita_em: deslocar(eta.feita_em, deslocamentoMs), chegada_prevista: chegada });
    }
  }
  return saida.sort((a, b) => a.chegada_prevista.localeCompare(b.chegada_prevista));
}
