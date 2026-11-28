import type { DetectedEvent } from "@/types/mobility";

import { getBundle } from "./bundle";
import { alinhar, deslocar, frameEm } from "./eta";

/** Um evento candidato é considerado ativo por este tempo depois de detectado. */
export const JANELA_ATIVO_MIN = 20;

/**
 * Eventos com detectado_em <= relógio simulado (nunca do futuro), do mais recente ao mais antigo.
 * `linhas` e `stopId` são somados: entra o que for de uma das linhas OU do ponto.
 */
export function eventosAtivos(
  simulatedTime: string,
  filtro: { linhas?: string[]; stopId?: string | null; janelaMin?: number } = {},
): DetectedEvent[] {
  const { linhas = [], stopId, janelaMin = JANELA_ATIVO_MIN } = filtro;
  const agora = Date.parse(simulatedTime);
  const saida: DetectedEvent[] = [];
  for (const scenario of getBundle().scenarios) {
    if (!frameEm(scenario, simulatedTime)) continue;
    const { deslocamentoMs } = alinhar(scenario, simulatedTime);
    for (const evento of scenario.events) {
      const detectado = deslocar(evento.detectado_em, deslocamentoMs);
      const idadeMin = (agora - Date.parse(detectado)) / 60000;
      if (idadeMin < 0 || idadeMin > janelaMin) continue;
      const semFiltro = !linhas.length && !stopId;
      if (semFiltro || linhas.includes(evento.servico) || (stopId && evento.stop_id === stopId)) {
        // a evidência cita horários da data original da gravação; só detectado_em é realinhado
        saida.push({ ...evento, detectado_em: detectado });
      }
    }
  }
  return saida.sort((a, b) => b.detectado_em.localeCompare(a.detectado_em));
}
