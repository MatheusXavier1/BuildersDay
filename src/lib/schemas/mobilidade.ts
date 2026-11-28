import { z } from "zod";

/**
 * Contratos do desafio "Monitor Inteligente da Mobilidade".
 * Fonte dos formatos: mobilidade/referencias/modelo-*.csv, mobilidade/DADOS.md
 * e os arquivos gps.jsonl.gz / pedidos-de-previsao.csv.
 * Timestamps sempre em ISO 8601 UTC (ex.: 2026-11-21T13:00:00Z).
 */

const isoUtc = z.string().datetime();
const vazioParaNull = <T extends z.ZodTypeAny>(s: T) =>
  z.preprocess((v) => (v === "" ? null : v), s.nullable());

// ---------- Entrada: GPS (uma linha do gps.jsonl.gz = um minuto) ----------
export const gpsRegistroSchema = z.object({
  id_veiculo: z.string(),
  modo: z.string(),
  servico: z.string(), // linha, ex.: "483"
  sentido: z.string(), // "ida" | "volta" (vem do veículo, pode estar errado)
  latitude: z.number(),
  longitude: z.number(),
  velocidade: z.number(),
  route_id: z.string(), // "" quando o veículo não informa
  trip_id: z.string(), // "" quando não informa; muitas vezes não existe no GTFS
  shape_id: z.string(),
  direction_id: z.number().int().nullable(),
  datetime: isoUtc,
});
export type GpsRegistro = z.infer<typeof gpsRegistroSchema>;

export const gpsMinutoSchema = z.object({
  minuto_utc: isoUtc,
  registros: z.array(gpsRegistroSchema),
});
export type GpsMinuto = z.infer<typeof gpsMinutoSchema>;

// ---------- Entrada: pedido de previsão ----------
export const pedidoPrevisaoSchema = z.object({
  feita_em: isoUtc, // "agora" simulado do pedido
  id_veiculo: z.string(),
  servico: z.string().optional(),
  stop_id: z.string(),
  stop_name: z.string().optional(),
});
export type PedidoPrevisao = z.infer<typeof pedidoPrevisaoSchema>;

// ---------- Nível 1: previsão (previsoes-caso-*.csv) ----------
export const previsaoSchema = z.object({
  feita_em: isoUtc,
  id_veiculo: z.string(),
  stop_id: z.string(),
  chegada_prevista: vazioParaNull(isoUtc), // em branco conta como erro
});
export type Previsao = z.infer<typeof previsaoSchema>;
export const PREVISAO_COLUNAS = ["feita_em", "id_veiculo", "stop_id", "chegada_prevista"] as const;

// ---------- Nível 2: evento (eventos.csv) ----------
export const tipoEventoSchema = z.enum([
  "atraso",
  "viagem_nao_saiu",
  "mudanca_itinerario",
  "comboio",
  "buraco",
]);
export type TipoEvento = z.infer<typeof tipoEventoSchema>;

export const eventoSchema = z.object({
  id_evento: z.string(), // ex.: "ev-0001"
  detectado_em: isoUtc,
  tipo: tipoEventoSchema,
  servico: z.string(),
  id_veiculo: vazioParaNull(z.string()),
  stop_id: vazioParaNull(z.string()),
  descricao: z.string(),
  evidencia: z.string(), // obrigatória: jurados leem isto
  confianca: z.coerce.number().min(0).max(1),
  modelo_detector: z.string(), // ex.: "regra-intervalo-v1"
});
export type Evento = z.infer<typeof eventoSchema>;
export const EVENTO_COLUNAS = [
  "id_evento", "detectado_em", "tipo", "servico", "id_veiculo", "stop_id",
  "descricao", "evidencia", "confianca", "modelo_detector",
] as const;

// ---------- Nível 3: triagem + decisão humana (decisoes.csv) ----------
export const recomendacaoSchema = z.enum(["avisar", "nao_avisar"]);
export const decisaoHumanaSchema = z.enum(["aceitou", "rejeitou", "ajustou"]);

/** Saída do agente de triagem (modelo DIFERENTE do detector). */
export const triagemSchema = z.object({
  id_evento: z.string(),
  avaliado_em: isoUtc,
  modelo_triagem: z.string(),
  confianca_triagem: z.coerce.number().min(0).max(1),
  recomendacao: recomendacaoSchema,
  texto_sugerido: vazioParaNull(z.string()),
  justificativa: z.string(),
});
export type Triagem = z.infer<typeof triagemSchema>;

/** Payload que a UI envia quando o operador decide. */
export const decisaoOperadorInputSchema = z.object({
  id_evento: z.string(),
  decisao_humana: decisaoHumanaSchema,
  operador: z.string().min(1),
  texto_final: z.string().nullable(), // obrigatório na prática quando "ajustou"
});
export type DecisaoOperadorInput = z.infer<typeof decisaoOperadorInputSchema>;

/** Linha completa de decisoes.csv. */
export const decisaoSchema = triagemSchema.extend({
  decisao_humana: decisaoHumanaSchema,
  operador: z.string(),
  decidido_em: isoUtc,
  texto_final: vazioParaNull(z.string()),
});
export type Decisao = z.infer<typeof decisaoSchema>;
export const DECISAO_COLUNAS = [
  "id_evento", "avaliado_em", "modelo_triagem", "confianca_triagem", "recomendacao",
  "texto_sugerido", "justificativa", "decisao_humana", "operador", "decidido_em", "texto_final",
] as const;

// ---------- API do produto ----------
/** GET /api/previsao?servico=&stop_id=&agora= */
export const consultaPrevisaoQuerySchema = z.object({
  servico: z.string().min(1),
  stop_id: z.string().min(1),
  agora: isoUtc, // horário simulado (replay) — sempre visível na UI
});
export type ConsultaPrevisaoQuery = z.infer<typeof consultaPrevisaoQuerySchema>;

export const consultaPrevisaoRespostaSchema = z.object({
  agora: isoUtc,
  servico: z.string(),
  stop_id: z.string(),
  stop_name: z.string().nullable(),
  proximos: z.array(
    z.object({
      id_veiculo: z.string(),
      chegada_prevista: isoUtc,
      minutos: z.number(),
      ultima_posicao_em: isoUtc,
    }),
  ),
  alertas: z.array(eventoSchema),
});
export type ConsultaPrevisaoResposta = z.infer<typeof consultaPrevisaoRespostaSchema>;
