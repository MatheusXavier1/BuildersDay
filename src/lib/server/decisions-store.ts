import type { DecisionRow } from "@/types/mobility";

/**
 * Decisões em memória do servidor (somem ao reiniciar; na Vercel cada instância tem a sua).
 * Fica em globalThis para sobreviver ao recarregamento do `next dev`.
 * Uma linha por evento: decidir de novo substitui a anterior.
 */
const global_ = globalThis as typeof globalThis & { __decisoes?: Map<string, DecisionRow> };
const decisoes = (global_.__decisoes ??= new Map<string, DecisionRow>());

export function salvarDecisao(linha: DecisionRow): void {
  decisoes.set(linha.id_evento, linha);
}

export function listarDecisoes(): DecisionRow[] {
  return [...decisoes.values()].sort((a, b) => a.decidido_em.localeCompare(b.decidido_em));
}
