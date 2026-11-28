import type { NextAlertResponse, ProactiveRequest } from "@/types/mobility";

import { candidatoDeAviso, valeNaData } from "./routine";
import { doRio, noRio, toIso } from "./time";

/** Último minuto do dia do relógio (23:59 no Rio) que contém o instante pedido. */
const fimDoDia = (t: string) => doRio(noRio(t).ymd, "23:59");

const MINUTO = 60_000;
const ANTECIPACAO_COMPROMISSO_MIN = 15;

/**
 * Próximo ponto interessante a partir do relógio (inclusive), sem chamar o LLM:
 * 1) o primeiro minuto em que o cálculo determinístico gera um aviso ainda não enviado;
 * 2) se não houver, 15 min antes do próximo compromisso da rotina, até o fim do dia.
 */
export function proximoAlerta({ simulatedTime, routine, notifiedKeys }: ProactiveRequest): NextAlertResponse {
  const fim = fimDoDia(simulatedTime);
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
