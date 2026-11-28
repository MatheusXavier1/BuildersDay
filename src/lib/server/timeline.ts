import type { NextAlertResponse, ProactiveRequest, TimelineResponse } from "@/types/mobility";

import { getBundle } from "./bundle";
import { normalizarLinhas } from "./catalog";
import { alinhar, deslocar } from "./eta";
import { rede } from "./network";
import { candidatoDeAviso, valeNaData } from "./routine";
import { doRio, noRio, toIso } from "./time";

/** Janela do replay detalhado, expressa na data do primeiro cenário (a data do relógio da tela). */
export function janelaDoReplay() {
  const { scenarios } = getBundle();
  const base = scenarios[0];
  const naBase = (t: string) => `${base.inicio.slice(0, 10)}T${t.slice(11)}`;
  return {
    inicio: scenarios.map((s) => naBase(s.inicio)).sort()[0],
    fim: scenarios.map((s) => naBase(s.fim)).sort().at(-1)!,
  };
}

/** Marcos de Nível 2: eventos das linhas em destaque, mais os das linhas pedidas (retrato da rede). */
export function linhaDoTempo(linhas: string[]): TimelineResponse {
  const janela = janelaDoReplay();
  const pedidas = new Set(normalizarLinhas(linhas));
  const dados = rede();
  const gravacoes = [
    ...getBundle().scenarios,
    { inicio: dados.inicio, events: dados.events.filter((e) => pedidas.has(e.servico)) },
  ];
  const eventos = gravacoes.flatMap((gravacao) => {
    const { deslocamentoMs } = alinhar(gravacao, janela.inicio);
    return gravacao.events.map((e) => ({
      t: deslocar(e.detectado_em, deslocamentoMs),
      tipo: e.tipo,
      servico: e.servico,
      descricao: e.descricao,
    }));
  });
  return {
    ...janela,
    eventos: eventos
      .filter((e) => e.t >= janela.inicio && e.t <= janela.fim)
      .sort((a, b) => a.t.localeCompare(b.t)),
  };
}

const MINUTO = 60_000;
const ANTECIPACAO_COMPROMISSO_MIN = 15;

/**
 * Próximo ponto interessante a partir do relógio (inclusive), sem chamar o LLM:
 * 1) o primeiro minuto em que o cálculo determinístico gera um aviso ainda não enviado;
 * 2) se não houver, 15 min antes do próximo compromisso da rotina dentro da janela.
 */
export function proximoAlerta({ simulatedTime, routine, notifiedKeys }: ProactiveRequest): NextAlertResponse {
  const fim = Date.parse(janelaDoReplay().fim);
  const agora = Date.parse(simulatedTime);
  for (let t = agora; t <= fim; t += MINUTO) {
    const candidato = candidatoDeAviso(routine, toIso(t), notifiedKeys);
    if (candidato) return { simulatedTime: toIso(t), title: candidato.item.title, motivo: "alerta" };
  }
  const { ymd } = noRio(simulatedTime);
  const compromissos = routine
    .filter((item) => valeNaData(item, simulatedTime))
    .map((item) => ({ item, t: doRio(ymd, item.targetTime) - ANTECIPACAO_COMPROMISSO_MIN * MINUTO }))
    .filter((c) => c.t > agora && c.t <= fim)
    .sort((a, b) => a.t - b.t);
  return compromissos.length
    ? { simulatedTime: toIso(compromissos[0].t), title: compromissos[0].item.title, motivo: "compromisso" }
    : { simulatedTime: null, title: null, motivo: null };
}
