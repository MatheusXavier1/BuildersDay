import type { DetectedEvent } from "@/types/mobility";

import { getBundle } from "./bundle";
import { normalizarLinhas } from "./catalog";
import { alinhar, deslocar, frameEm } from "./eta";
import { rede } from "./network";

/** Um evento candidato é considerado ativo por este tempo depois de detectado. */
export const JANELA_ATIVO_MIN = 20;

/** Replay detalhado (linhas em destaque) + retrato da rede (as demais). */
function gravacoes() {
  const dados = rede();
  return [
    ...getBundle().scenarios,
    { inicio: dados.inicio, fim: dados.fim, frames: dados.frames, events: dados.events },
  ];
}

/**
 * Eventos com detectado_em <= relógio simulado (nunca do futuro), do mais recente ao mais antigo.
 * `linhas` e `stopId` são somados: entra o que for de uma das linhas OU do ponto.
 */
export function eventosAtivos(
  simulatedTime: string,
  filtro: { linhas?: string[]; stopId?: string | null; janelaMin?: number } = {},
): DetectedEvent[] {
  const { stopId, janelaMin = JANELA_ATIVO_MIN } = filtro;
  const linhas = normalizarLinhas(filtro.linhas ?? []);
  const semFiltro = !linhas.length && !stopId;
  const agora = Date.parse(simulatedTime);
  const saida: DetectedEvent[] = [];
  for (const gravacao of gravacoes()) {
    if (!frameEm<{ t: string }>(gravacao, simulatedTime)) continue;
    const { deslocamentoMs } = alinhar(gravacao, simulatedTime);
    for (const evento of gravacao.events) {
      if (!(semFiltro || linhas.includes(evento.servico) || (stopId && evento.stop_id === stopId))) continue;
      const detectado = deslocar(evento.detectado_em, deslocamentoMs);
      const idadeMin = (agora - Date.parse(detectado)) / 60000;
      if (idadeMin < 0 || idadeMin > janelaMin) continue;
      // a evidência cita horários da gravação; só detectado_em é realinhado
      saida.push({ ...evento, detectado_em: detectado });
    }
  }
  return saida.sort((a, b) => b.detectado_em.localeCompare(a.detectado_em));
}
