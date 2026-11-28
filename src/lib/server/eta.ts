import { horaDoDiaUtc, type StopETA, type VehicleState } from "@/types/mobility";

import { getBundle } from "./bundle";
import { normalizarLinha } from "./catalog";
import { rede, veiculosDaRede } from "./network";
import { toIso } from "./time";

/** Depois do último frame, os dados valem por mais este tempo; além disso estão fora da janela. */
const TOLERANCIA_FIM_MS = 2 * 60 * 1000;

type Janela = { inicio: string; fim: string };

/**
 * Relógio simulado: aplica a HORA do simulatedTime à data da gravação.
 * `deslocamentoMs` converte um horário da gravação de volta para a data do cliente.
 */
export function alinhar(janela: Pick<Janela, "inicio">, simulatedTime: string) {
  const noCenario = `${janela.inicio.slice(0, 10)}T${horaDoDiaUtc(simulatedTime)}Z`;
  const deslocamentoMs = Date.parse(simulatedTime) - Date.parse(noCenario);
  return { noCenario, deslocamentoMs };
}

export function deslocar(t: string, deslocamentoMs: number): string {
  return toIso(Date.parse(t) + deslocamentoMs);
}

/** Último frame com frame.t <= t, ou null quando a hora está fora da janela de replay. */
export function frameEm<F extends { t: string }>(
  gravacao: Janela & { frames: F[] },
  simulatedTime: string,
): F | null {
  const t = Date.parse(alinhar(gravacao, simulatedTime).noCenario);
  if (t > Date.parse(gravacao.fim) + TOLERANCIA_FIM_MS) return null;
  let achado: F | null = null;
  for (const frame of gravacao.frames) {
    if (Date.parse(frame.t) > t) break;
    achado = frame;
  }
  return achado;
}

/**
 * Veículos de uma linha como gravados no instante simulado: primeiro o replay detalhado
 * (linhas em destaque, 1 frame/min); para as demais, o retrato da rede (1 frame/5 min).
 */
function gravados(simulatedTime: string, linha: string): { veiculos: VehicleState[]; deslocamentoMs: number } {
  const cenarios = getBundle().scenarios.filter((s) => s.servico === linha);
  if (cenarios.length) {
    return {
      veiculos: cenarios.flatMap((s) => frameEm(s, simulatedTime)?.vehicles ?? []),
      deslocamentoMs: alinhar(cenarios[0], simulatedTime).deslocamentoMs,
    };
  }
  const dados = rede();
  const frame = frameEm(dados, simulatedTime);
  return {
    veiculos: frame ? veiculosDaRede(frame.t, linha) : [],
    deslocamentoMs: alinhar(dados, simulatedTime).deslocamentoMs,
  };
}

/** Veículos de uma linha no relógio simulado, só com chegadas que ainda não passaram. */
export function veiculosDaLinha(simulatedTime: string, linha: string): VehicleState[] {
  const nome = normalizarLinha(linha) ?? linha;
  const { veiculos, deslocamentoMs } = gravados(simulatedTime, nome);
  return veiculos.map((v) => ({
    ...v,
    visto_em: deslocar(v.visto_em, deslocamentoMs),
    proximos: v.proximos
      .map((p) => ({
        ...p,
        feita_em: deslocar(p.feita_em, deslocamentoMs),
        chegada_prevista: deslocar(p.chegada_prevista, deslocamentoMs),
      }))
      .filter((p) => Date.parse(p.chegada_prevista) > Date.parse(simulatedTime)),
  }));
}

/** Há GPS com previsão para a linha neste instante? Sem isso, só vale o planejado. */
export function temPrevisaoPorGps(simulatedTime: string, linha: string): boolean {
  return veiculosDaLinha(simulatedTime, linha).some((v) => v.proximos.length > 0);
}

/**
 * Próximas chegadas em um ponto, ordenadas. Os horários voltam na data do cliente.
 * `linhas` vazio = qualquer linha que passa no ponto.
 */
export function chegadasNoPonto(simulatedTime: string, stopId: string, linhas: string[] = []): StopETA[] {
  const alvo = linhas.length ? linhas : linhasComSinal(simulatedTime);
  return [...new Set(alvo.map((l) => normalizarLinha(l) ?? l))]
    .flatMap((linha) =>
      veiculosDaLinha(simulatedTime, linha).flatMap((v) => v.proximos.find((p) => p.stop_id === stopId) ?? []),
    )
    .sort((a, b) => a.chegada_prevista.localeCompare(b.chegada_prevista));
}

/** Linhas com algum veículo gravado no instante simulado. */
export function linhasComSinal(simulatedTime: string): string[] {
  const dados = rede();
  const frame = frameEm(dados, simulatedTime);
  const destacadas = getBundle()
    .scenarios.filter((s) => frameEm(s, simulatedTime)?.vehicles.length)
    .map((s) => s.servico);
  return [...new Set([...destacadas, ...(frame?.v.map((v) => v[1]) ?? [])])];
}
