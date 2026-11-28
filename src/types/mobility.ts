import { z } from "zod";

/**
 * Contratos compartilhados — Monitor Inteligente da Mobilidade (SMTR).
 * FONTE ÚNICA: pipeline/ (Python), src/ (Next.js) e bot/ (Telegram) seguem estes formatos.
 * Este arquivo só importa "zod" (sem aliases "@/") para o bot rodar com `node bot/telegram.ts`.
 *
 * Regras globais:
 * - Timestamps: ISO 8601 UTC com "Z". Horários de rotina: "HH:MM" na hora do Rio (UTC−3).
 * - Identificadores sempre string (servico "006", stop_id, shape_id, id_veiculo).
 * - Anti-vazamento: GPS só é conhecido em t se datetime < t E minuto_utc < t.
 * - Sem banco e sem login: rotina e conversa vivem no cliente (aba web ou Map do bot).
 */

// ---------------------------------------------------------------------------
// Primitivos
// ---------------------------------------------------------------------------
export const IsoUtc = z.iso.datetime(); // exige "Z"
export const Id = z.string().min(1);
export const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use HH:MM");
export const YMD = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use AAAA-MM-DD");
export const Confianca = z.coerce.number().min(0).max(1);

const csvNullable = <T extends z.ZodType>(s: T) =>
  z.preprocess((v) => (v === "" || v === undefined ? null : v), s.nullable());

export function gpsDisponivelEm(reg: { datetime: string; minuto_utc: string }, t: string): boolean {
  return reg.datetime < t && reg.minuto_utc < t;
}

// ---------------------------------------------------------------------------
// Nível 1 — Previsão de chegada
// ---------------------------------------------------------------------------
/** Linha de previsoes-caso-*.csv (OPCIONAL) == referencias/modelo-previsoes.csv */
export const PREVISAO_COLUMNS = ["feita_em", "id_veiculo", "stop_id", "chegada_prevista"] as const;
export const PrevisaoRow = z.object({
  feita_em: IsoUtc,
  id_veiculo: Id,
  stop_id: Id,
  chegada_prevista: csvNullable(IsoUtc),
});
export type PrevisaoRow = z.infer<typeof PrevisaoRow>;

/** Previsão de um veículo para um ponto, calculada no instante `feita_em` (= t do frame). */
export const StopETA = z.object({
  feita_em: IsoUtc,
  id_veiculo: Id,
  servico: z.string(),
  destino: z.string(), // trip_headsign do shape
  stop_id: Id,
  stop_name: z.string(),
  stop_sequence: z.number().int(),
  chegada_prevista: IsoUtc,
  minutos: z.number(), // chegada_prevista − feita_em
  metodo: z.string(), // ex.: "trecho-historico-v1"
});
export type StopETA = z.infer<typeof StopETA>;

/** Estado limpo de um veículo em t (sem duplicatas, relógio corrigido, só GPS disponível em t). */
export const VehicleState = z.object({
  id_veiculo: Id,
  servico: z.string(),
  shape_id: z.string().nullable(),
  destino: z.string().nullable(),
  lat: z.number(),
  lon: z.number(),
  visto_em: IsoUtc, // datetime do último registro usado
  fora_do_tracado: z.boolean(), // > 60 m do shape
  proximos: z.array(StopETA).max(15),
});
export type VehicleState = z.infer<typeof VehicleState>;

// ---------------------------------------------------------------------------
// Nível 2 — Eventos candidatos (regras determinísticas/estatísticas, NUNCA LLM)
// ---------------------------------------------------------------------------
export const EventType = z.enum(["atraso", "comboio", "buraco", "desvio", "viagem_nao_saiu"]);
export type EventType = z.infer<typeof EventType>;

/** Linha de eventos.csv (OPCIONAL) == referencias/modelo-eventos.csv */
export const EVENTO_COLUMNS = [
  "id_evento", "detectado_em", "tipo", "servico", "id_veiculo", "stop_id",
  "descricao", "evidencia", "confianca", "modelo_detector",
] as const;
export const DetectedEvent = z.object({
  id_evento: Id,
  detectado_em: IsoUtc,
  tipo: EventType,
  servico: z.string(),
  id_veiculo: csvNullable(z.string()),
  stop_id: csvNullable(z.string()),
  descricao: z.string(),
  evidencia: z.string(), // texto com números: "intervalo 31 min vs mediana 9 min (SA-00412 13:37Z, SA-01877 14:08Z)"
  confianca: Confianca,
  modelo_detector: z.string(), // "regra-<tipo>-v1"
});
export type DetectedEvent = z.infer<typeof DetectedEvent>;

// ---------------------------------------------------------------------------
// Replay bundle — gerado por pipeline/build_replay.py -> src/data/replay-bundle.json
// ---------------------------------------------------------------------------
export const StopInfo = z.object({
  stop_id: Id,
  stop_name: z.string(),
  lat: z.number(),
  lon: z.number(),
  servicos: z.array(z.string()), // linhas que passam no ponto (busca por nome/linha no chat)
});
export type StopInfo = z.infer<typeof StopInfo>;

export const ReplayFrame = z.object({
  t: IsoUtc, // minuto simulado
  vehicles: z.array(VehicleState), // só GPS disponível em t
});
export type ReplayFrame = z.infer<typeof ReplayFrame>;

/** Um cenário = uma janela real de dados de uma linha. */
export const ReplayScenario = z.object({
  id: z.string(), // "caso-adicional-371" | "exemplo-629"
  servico: z.string(),
  fonte: z.string(), // caminho do GPS usado
  inicio: IsoUtc,
  fim: IsoUtc,
  events: z.array(DetectedEvent), // cada um só aparece para t >= detectado_em
  frames: z.array(ReplayFrame), // ordenados, 1 por minuto
});
export type ReplayScenario = z.infer<typeof ReplayScenario>;

export const ReplayBundle = z.object({
  version: z.literal(2),
  gerado_em: IsoUtc,
  modelo_previsao: z.string(),
  modelo_detector: z.string(),
  stops: z.record(z.string(), StopInfo), // stop_id -> info
  scenarios: z.array(ReplayScenario),
});
export type ReplayBundle = z.infer<typeof ReplayBundle>;

/**
 * Relógio simulado: os cenários são de dias diferentes, então o servidor usa só a HORA do
 * simulatedTime (HH:MM:SS UTC) e a aplica à data de cada cenário. Janela útil: 13:00–14:10Z
 * (10h00–11h10 no Rio).
 */
export function horaDoDiaUtc(t: string): string {
  return t.slice(11, 19);
}

// ---------------------------------------------------------------------------
// Rotina consolidada (em memória no cliente)
// ---------------------------------------------------------------------------
export const RoutineSource = z.enum(["google_calendar", "fixed_chat", "adhoc_chat"]);
export type RoutineSource = z.infer<typeof RoutineSource>;

export const ConsolidatedRoutineItem = z
  .object({
    id: Id, // "cal-<uid>" | "fix-<n>" | "adhoc-<n>"
    source: RoutineSource,
    title: z.string().min(1), // "Aula", "Consulta"
    targetTime: HHMM, // hora do compromisso no Rio
    date: YMD.nullable(), // avulso/agenda: data única
    daysOfWeek: z.array(z.number().int().min(0).max(6)), // 0=dom; fixo: dias que repete; [] se avulso
    originStopId: z.string().nullable(), // null = ainda não sabemos; o chat pergunta
    originLabel: z.string().nullable(),
    destinationLabel: z.string().nullable(),
    preferredLines: z.array(z.string()), // ["371"]; [] = qualquer linha do ponto
    bufferMinutes: z.number().int().min(0).max(120).default(10), // casa -> ponto + folga
    // "chegar" (padrão): targetTime é a hora de estar no compromisso.
    // "sair": targetTime é a hora em que a pessoa sai de casa, do trabalho etc. (voltas).
    timeType: z.enum(["chegar", "sair"]).optional(),
  })
  .refine((r) => r.date !== null || r.daysOfWeek.length > 0, {
    message: "informe date (avulso) ou daysOfWeek (fixo)",
    path: ["date"],
  });
export type ConsolidatedRoutineItem = z.infer<typeof ConsolidatedRoutineItem>;
export const Routine = z.array(ConsolidatedRoutineItem);
export type Routine = z.infer<typeof Routine>;

// ---------------------------------------------------------------------------
// POST /api/chat — modo reativo (Web e Telegram)
// ---------------------------------------------------------------------------
export const Channel = z.enum(["web", "telegram"]);
export const ChatMessage = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string(),
});
export type ChatMessage = z.infer<typeof ChatMessage>;

/** O que a pessoa contou nas boas-vindas. Como a rotina, vive só no cliente. */
export const UserProfile = z.object({
  homeAddress: z.string().max(200).nullable(),
  places: z.array(z.object({ name: z.string().max(80), address: z.string().max(200).nullable() })).max(12),
});
export type UserProfile = z.infer<typeof UserProfile>;
export const PERFIL_VAZIO: UserProfile = { homeAddress: null, places: [] };

export const ChatRequest = z.object({
  messages: z.array(ChatMessage).min(1).max(30), // cliente manda as últimas 30
  simulatedTime: IsoUtc,
  routine: Routine,
  channel: Channel,
  profile: UserProfile.optional(),
});
export type ChatRequest = z.infer<typeof ChatRequest>;

/** Ferramentas expostas ao LLM no /api/chat. */
export const ChatToolName = z.enum([
  "buscarPonto", // nome/linha -> StopInfo[]
  "listarPontosLinha", // itinerário planejado (GTFS) de qualquer uma das 494 linhas
  "consultarOnibusLinha", // posição e previsão (Nível 1) da linha no simulatedTime
  "recomendarRota", // qual linha/sentido leva ao destino, com base nos pontos do replay
  "consultarEventosLinha", // DetectedEvent[] (Nível 2) já detectados até simulatedTime
  "salvarPerfil", // endereço de casa e locais frequentes
  "cadastrarRotinaFixa", // cria/atualiza item fixed_chat
  "criarEventoGoogleAgenda", // compromisso de uma data: Google Agenda se conectado, senão adhoc_chat
  "removerRotina", // por id
]);
export const ToolTrace = z.object({
  tool: ChatToolName,
  input: z.record(z.string(), z.unknown()),
  output_resumo: z.string(), // ex.: "3 ETAs: 371 em 4, 11, 19 min"
  ms: z.number(),
});
export type ToolTrace = z.infer<typeof ToolTrace>;

export const ChatResponse = z.object({
  reply: z.string(), // texto simples (Telegram não renderiza Markdown complexo)
  updatedRoutine: Routine, // rotina completa após as ferramentas; cliente substitui a sua
  updatedProfile: UserProfile, // perfil completo; o cliente guarda e reenvia em `profile`
  toolTraces: z.array(ToolTrace), // mostrado na UI ("como cheguei nisso") e no README
});
export type ChatResponse = z.infer<typeof ChatResponse>;

// ---------------------------------------------------------------------------
// POST /api/proactive — modo proativo + triagem (Nível 3, LLM ≠ detector)
// ---------------------------------------------------------------------------
export const ProactiveRequest = z.object({
  simulatedTime: IsoUtc,
  routine: Routine,
  notifiedKeys: z.array(z.string()), // eventKeys já avisados nesta sessão
});
export type ProactiveRequest = z.infer<typeof ProactiveRequest>;

/** Fatos determinísticos que o código calcula ANTES de chamar o LLM. */
export const ProactiveEvidence = z.object({
  routineItemId: z.string(),
  stop_id: z.string(),
  leaveBy: IsoUtc, // chegada do ônibus escolhido − bufferMinutes
  minutesUntilLeave: z.number(),
  etas: z.array(StopETA).max(5), // próximos ônibus das linhas preferidas no ponto
  events: z.array(DetectedEvent), // eventos ativos nessas linhas/ponto
  detector: z.string(), // modelo_detector dos eventos (ou "nenhum")
  // presente quando a linha está sem previsão por GPS: aviso calculado só com o planejado (etas = [])
  programado: z
    .object({ linha: z.string(), sentido: z.string(), headway_min: z.number() })
    .optional(),
});
export type ProactiveEvidence = z.infer<typeof ProactiveEvidence>;

/** Saída estruturada do LLM de triagem (schema do generateObject). */
export const ProactiveLLMOutput = z.object({
  shouldNotify: z.boolean(),
  confidence: z.number().min(0).max(1),
  alertMessage: z.string().nullable(), // ≤ 280 caracteres, pt-BR; null se não notificar
});
export type ProactiveLLMOutput = z.infer<typeof ProactiveLLMOutput>;

export const ProactiveResponse = z.object({
  shouldNotify: z.boolean(),
  alertMessage: z.string().nullable(),
  confidence: z.number().min(0).max(1),
  modelUsed: z.string(), // "google/<GEMINI_MODEL>" ou "nenhum" quando o filtro barrou antes
  detectorModel: z.string(), // Nível 2, regras determinísticas: bundle.modelo_detector ("rule-based-v1")
  triageModel: z.string(), // Nível 3: mesmo valor de modelUsed
  evidence: ProactiveEvidence.nullable(), // null = nada na janela de aviso
  eventKey: z.string().nullable(), // `${routineItemId}:${YMD}:${targetTime}`; cliente adiciona a notifiedKeys
});
export type ProactiveResponse = z.infer<typeof ProactiveResponse>;

export function assertModelosDistintos(modelo_detector: string, modelo_triagem: string): void {
  if (modelo_detector.trim().toLowerCase() === modelo_triagem.trim().toLowerCase()) {
    throw new Error(`modelo de triagem (${modelo_triagem}) deve ser diferente do detector`);
  }
}

// ---------------------------------------------------------------------------
// POST /api/calendar/parse — Google Agenda (.ics) ou demo
// ---------------------------------------------------------------------------
export const CalendarParseRequest = z.union([
  z.object({ ics: z.string().min(1).max(500_000) }), // conteúdo do .ics (texto)
  z.object({ demo: z.literal(true) }),
]);
export type CalendarParseRequest = z.infer<typeof CalendarParseRequest>;

export const CalendarParseResponse = z.object({
  items: Routine, // todos com source "google_calendar"; originStopId null até o chat completar
  ignored: z.number().int(), // VEVENTs sem hora (dia inteiro) ou inválidos
});
export type CalendarParseResponse = z.infer<typeof CalendarParseResponse>;

/** GET /api/timeline?linhas= — janela do replay e marcos de Nível 2 para a linha do tempo. */
export const TimelineResponse = z.object({
  inicio: IsoUtc,
  fim: IsoUtc,
  eventos: z.array(z.object({ t: IsoUtc, tipo: EventType, servico: z.string(), descricao: z.string() })),
});
export type TimelineResponse = z.infer<typeof TimelineResponse>;

/** POST /api/proactive/next — body ProactiveRequest. Sem LLM. */
export const NextAlertResponse = z.object({
  simulatedTime: IsoUtc.nullable(), // para onde pular; null = nada à frente
  title: z.string().nullable(),
  motivo: z.enum(["alerta", "compromisso"]).nullable(), // compromisso = 15 min antes, sem aviso calculado
});
export type NextAlertResponse = z.infer<typeof NextAlertResponse>;

// ---------------------------------------------------------------------------
// Google Agenda (OAuth sem banco: token só em cookie httpOnly de sessão)
// ---------------------------------------------------------------------------
/** GET /api/auth/google/status */
export const CalendarStatus = z.object({ connected: z.boolean(), configured: z.boolean() });
export type CalendarStatus = z.infer<typeof CalendarStatus>;

/** GET /api/calendar/events */
export const CalendarEventsResponse = z.object({
  connected: z.boolean(),
  items: Routine, // id "gcal-<id do evento>", source "google_calendar"
  ignored: z.number().int(), // dia inteiro, cancelados ou recusados
});
export type CalendarEventsResponse = z.infer<typeof CalendarEventsResponse>;

/** POST /api/calendar/events — horários na hora do Rio (America/Sao_Paulo). */
export const CalendarCreateRequest = z.object({
  title: z.string().trim().min(1).max(120),
  date: YMD,
  startTime: HHMM,
  endTime: HHMM.optional(), // ausente = 1 h depois
  location: z.string().trim().max(200).optional(),
  description: z.string().trim().max(2000).optional(),
});
export type CalendarCreateRequest = z.infer<typeof CalendarCreateRequest>;

export const CalendarCreateResponse = z.object({
  id: z.string(),
  htmlLink: z.string(),
  routineItem: ConsolidatedRoutineItem,
});
export type CalendarCreateResponse = z.infer<typeof CalendarCreateResponse>;

// ---------------------------------------------------------------------------
// Bot Telegram — estado por chat (Map<chatId, SessionState>, só em memória)
// ---------------------------------------------------------------------------
export const SessionState = z.object({
  messages: z.array(ChatMessage), // corta para as últimas 30
  routine: Routine,
  notifiedKeys: z.array(z.string()),
  simStart: IsoUtc, // hora simulada no instante realStart
  realStart: z.number(), // Date.now() quando o relógio foi ajustado
  speed: z.number().positive(), // 1 = tempo real; 10 = demo acelerada
});
export type SessionState = z.infer<typeof SessionState>;

/** Mesmo cálculo na aba web e no bot. */
export function simulatedNow(s: Pick<SessionState, "simStart" | "realStart" | "speed">, now = Date.now()): string {
  const ms = Date.parse(s.simStart) + (now - s.realStart) * s.speed;
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}

// ---------------------------------------------------------------------------
// Nível 3 — Triagem com operador humano (/operador, /api/triage, /api/decisions)
// ---------------------------------------------------------------------------
/** POST /api/triage — body */
export const TriageRequest = z.object({ id_evento: Id });
export type TriageRequest = z.infer<typeof TriageRequest>;

/** Só o que o LLM gera. */
export const TriageLLMOutput = z.object({
  shouldAlert: z.boolean(),
  confidence: z.number().min(0).max(1),
  suggestedMessage: z.string().nullable(), // null quando shouldAlert = false
  rationale: z.string(),
});
export type TriageLLMOutput = z.infer<typeof TriageLLMOutput>;

/** Resposta de POST /api/triage. */
export const TriageResponse = TriageLLMOutput.extend({
  id_evento: Id,
  evaluatedAt: IsoUtc, // instante real da avaliação
  detectorModel: z.string(), // regra determinística do evento, ex.: "regra-buraco-v1"
  triageModel: z.string(), // ex.: "google/gemini-flash-lite-latest"
});
export type TriageResponse = z.infer<typeof TriageResponse>;

/** GET /api/triage?t= — candidatos já detectados no relógio simulado. */
export const TriageEventsResponse = z.object({ events: z.array(DetectedEvent) });
export type TriageEventsResponse = z.infer<typeof TriageEventsResponse>;

/** decisoes.csv == referencias/modelo-decisoes.csv */
export const DECISAO_COLUMNS = [
  "id_evento", "avaliado_em", "modelo_triagem", "confianca_triagem", "recomendacao",
  "texto_sugerido", "justificativa", "decisao_humana", "operador", "decidido_em", "texto_final",
] as const;
export const DecisaoHumana = z.enum(["aceitou", "rejeitou", "ajustou"]);
export type DecisaoHumana = z.infer<typeof DecisaoHumana>;

export const DecisionRow = z.object({
  id_evento: Id,
  avaliado_em: IsoUtc,
  modelo_triagem: z.string(),
  confianca_triagem: z.number().min(0).max(1),
  recomendacao: z.enum(["avisar", "nao_avisar"]),
  texto_sugerido: z.string().nullable(),
  justificativa: z.string(),
  decisao_humana: DecisaoHumana,
  operador: z.string(),
  decidido_em: IsoUtc,
  texto_final: z.string().nullable(),
});
export type DecisionRow = z.infer<typeof DecisionRow>;

/** POST /api/decisions — body. `decision` aceita o verbo ("aceitar") ou o valor do CSV ("aceitou"). */
export const OperatorDecisionInput = z
  .object({
    decision: z.preprocess(
      (v) => (v === "aceitar" ? "aceitou" : v === "rejeitar" ? "rejeitou" : v === "ajustar" ? "ajustou" : v),
      DecisaoHumana,
    ),
    operator: z.string().trim().min(1).max(80),
    finalMessage: z.string().trim().max(500).nullable().default(null), // obrigatório em "ajustar"
    triage: TriageResponse, // a triagem que o operador viu
  })
  .refine((d) => d.decision !== "ajustou" || !!d.finalMessage, {
    message: "finalMessage é obrigatório para ajustar",
    path: ["finalMessage"],
  });
export type OperatorDecisionInput = z.infer<typeof OperatorDecisionInput>;

export const DecisionsResponse = z.object({ decisions: z.array(DecisionRow) });
export type DecisionsResponse = z.infer<typeof DecisionsResponse>;
