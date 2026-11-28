/**
 * Google Calendar API (OAuth 2.0), sem banco: o access_token vive só em um cookie
 * httpOnly de sessão. Nada aqui registra token, code ou segredo em log.
 */
import { ConsolidatedRoutineItem, type CalendarCreateRequest, type Routine } from "@/types/mobility";

import { buscarPontos, linhasCitadas, ponto, semAcento } from "./catalog";
import { doRio, noRio, toIso } from "./time";

export const COOKIE_TOKEN = "gcal_token";
export const COOKIE_STATE = "gcal_state";
export const ESCOPO = "https://www.googleapis.com/auth/calendar.events";

const URL_EVENTOS = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const FUSO = "America/Sao_Paulo";
const TEMPO_LIMITE_MS = 10_000;

export function configOAuth() {
  // atenção: NEXT_PUBLIC_* é fixado no build do Next
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/+$/, "");
  const clientId = process.env.GOOGLE_CLIENT_ID ?? "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET ?? "";
  if (!appUrl || !clientId || !clientSecret) return null;
  return {
    appUrl,
    clientId,
    clientSecret,
    redirectUri: `${appUrl}/api/auth/google/callback`,
    cookieSeguro: appUrl.startsWith("https://"),
  };
}

/** O token não vale mais (expira em cerca de 1 h com access_type=online). */
export class SessaoExpirada extends Error {}
/** O Google recusou ou não respondeu. `incerto` = não dá para saber se o evento foi criado. */
export class FalhaGoogle extends Error {
  constructor(mensagem: string, readonly incerto = false) {
    super(mensagem);
  }
}

async function chamar<T>(token: string, url: string, init: RequestInit = {}): Promise<T> {
  let resposta: Response;
  try {
    resposta = await fetch(url, {
      ...init,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
  } catch {
    throw new FalhaGoogle("o Google Agenda não respondeu", init.method === "POST");
  }
  if (resposta.status === 401) throw new SessaoExpirada("sessão do Google expirada");
  if (!resposta.ok) {
    console.error(`[google-calendar] HTTP ${resposta.status}`);
    throw new FalhaGoogle(`o Google Agenda recusou o pedido (HTTP ${resposta.status})`);
  }
  return (await resposta.json()) as T;
}

interface EventoGoogle {
  id: string;
  status?: string;
  summary?: string;
  location?: string;
  description?: string;
  htmlLink?: string;
  start?: { dateTime?: string; date?: string };
  recurrence?: string[]; // só no evento principal de uma série
  recurringEventId?: string; // só nas ocorrências de uma série
  attendees?: { self?: boolean; responseStatus?: string }[];
}

const semHtml = (s: string) => s.replace(/<br\s*\/?>|<\/p>/gi, "\n").replace(/<[^>]+>/g, "");

/**
 * Ponto de embarque, só quando a descrição o declara: "Ponto de embarque: Cezanne (3053O00006C0)".
 * Sem identificação única, fica null (o chat pergunta): nunca é adivinhado pelo destino.
 */
function pontoDeEmbarque(descricao: string, linhas: string[]) {
  const m = /(?:ponto(?: de embarque)?|embarque)\s*:\s*([^\n|]+)/i.exec(descricao);
  if (!m) return null;
  const porId = /\(([\w]+)\)\s*$/.exec(m[1].trim())?.[1];
  const declarado = porId ? ponto(porId) : undefined;
  if (declarado) return declarado;
  const nome = semAcento(m[1]).trim();
  const iguais = (linhas.length ? linhas : [undefined])
    .flatMap((l) => buscarPontos(m[1], l))
    .filter((p) => semAcento(p.stop_name).trim() === nome);
  const unicos = [...new Map(iguais.map((p) => [p.stop_id, p])).values()];
  return unicos.length === 1 ? unicos[0] : null;
}

const DIAS_RRULE = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

/** Dias da semana (0 = domingo) de uma regra diária ou semanal; [] para as demais. */
function diasDaRegra(recurrence: string[] | undefined, diaDoInicio: number): number[] {
  const regra = recurrence?.find((r) => r.startsWith("RRULE:"))?.slice(6);
  if (!regra) return [];
  const partes = Object.fromEntries(regra.split(";").map((p) => p.split("=") as [string, string]));
  if (partes.FREQ === "DAILY") return [0, 1, 2, 3, 4, 5, 6];
  if (partes.FREQ !== "WEEKLY") return [];
  const dias = (partes.BYDAY ?? "").split(",").map((d) => DIAS_RRULE.indexOf(d)).filter((d) => d >= 0);
  return dias.length ? dias.sort((a, b) => a - b) : [diaDoInicio];
}

/** RRULE semanal. `until` vale até o fim daquele dia no Rio (em UTC, como o iCalendar exige). */
export function regraSemanal(dias: number[], until?: string): string {
  const byday = [...new Set(dias)].sort((a, b) => a - b).map((d) => DIAS_RRULE[d]).join(",");
  const fim = until ? `;UNTIL=${toIso(doRio(until, "23:59")).replace(/[-:]/g, "")}` : "";
  return `RRULE:FREQ=WEEKLY;BYDAY=${byday}${fim}`;
}

/** Primeira data, a partir de `data`, que cai em um dos dias (senão o Google cria uma ocorrência a mais). */
export function primeiraOcorrencia(data: string, dias: number[]): string {
  const d = new Date(`${data}T12:00:00Z`);
  for (let i = 0; i < 7 && !dias.includes(d.getUTCDay()); i++) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Evento do Google -> item de rotina. null para dia inteiro, cancelado ou recusado. */
export function paraRotina(evento: EventoGoogle): ConsolidatedRoutineItem | null {
  if (!evento.start?.dateTime || evento.status === "cancelled") return null;
  if (evento.attendees?.some((a) => a.self && a.responseStatus === "declined")) return null;
  const inicio = Date.parse(evento.start.dateTime);
  if (Number.isNaN(inicio)) return null;
  const rio = noRio(toIso(inicio));
  const titulo = evento.summary?.trim().slice(0, 120) || "Compromisso";
  const descricao = semHtml(evento.description ?? "").slice(0, 2000);
  const local = evento.location?.trim().slice(0, 200) ?? "";
  const linhas = linhasCitadas(`${titulo}\n${descricao}\n${local}`);
  const ponto = pontoDeEmbarque(descricao, linhas);
  const item = ConsolidatedRoutineItem.safeParse({
    id: `gcal-${evento.id}`,
    source: "google_calendar",
    title: titulo,
    targetTime: rio.hhmm,
    // uma série vira um item que se repete nos mesmos dias
    date: diasDaRegra(evento.recurrence, rio.diaSemana).length ? null : rio.ymd,
    daysOfWeek: diasDaRegra(evento.recurrence, rio.diaSemana),
    originStopId: ponto?.stop_id ?? null,
    originLabel: ponto?.stop_name ?? null,
    destinationLabel: local || null,
    preferredLines: linhas,
    bufferMinutes: 10,
  });
  return item.success ? item.data : null;
}

/** Eventos com hora, do início de hoje (Rio) até as próximas 24 h. */
export async function listarEventos(token: string): Promise<{ items: Routine; ignored: number }> {
  const agora = Date.now();
  const parametros = new URLSearchParams({
    timeMin: toIso(doRio(noRio(toIso(agora)).ymd, "00:00")),
    timeMax: toIso(agora + 24 * 3600 * 1000),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "50",
  });
  const { items = [] } = await chamar<{ items?: EventoGoogle[] }>(token, `${URL_EVENTOS}?${parametros}`);
  // com singleEvents as séries chegam como ocorrências: a regra está no evento principal
  const series = new Map<string, string[] | undefined>();
  await Promise.all(
    [...new Set(items.flatMap((e) => e.recurringEventId ?? []))].slice(0, 20).map(async (id) => {
      try {
        series.set(id, (await chamar<EventoGoogle>(token, `${URL_EVENTOS}/${encodeURIComponent(id)}`)).recurrence);
      } catch (erro) {
        if (erro instanceof SessaoExpirada) throw erro;
      }
    }),
  );
  const convertidos = items.map((e) => {
    const regra = e.recurringEventId ? series.get(e.recurringEventId) : undefined;
    return paraRotina(regra ? { ...e, id: e.recurringEventId!, recurrence: regra } : e);
  });
  return {
    items: [...new Map(convertidos.filter((i) => i !== null).map((i) => [i.id, i])).values()],
    ignored: convertidos.filter((i) => i === null).length,
  };
}

/** Fim padrão: 1 h depois. Um fim menor ou igual ao início cai no dia seguinte. */
function fimDoEvento(data: string, inicio: string, fim?: string): string {
  const comeco = doRio(data, inicio);
  let termino = fim ? doRio(data, fim) : comeco + 3600 * 1000;
  if (termino <= comeco) termino += 24 * 3600 * 1000;
  const local = noRio(toIso(termino));
  return `${local.ymd}T${local.hhmm}:00`;
}

export async function criarEvento(
  token: string,
  pedido: CalendarCreateRequest,
): Promise<{ id: string; htmlLink: string; routineItem: ConsolidatedRoutineItem }> {
  const data = pedido.repeatDays ? primeiraOcorrencia(pedido.date, pedido.repeatDays) : pedido.date;
  const criado = await chamar<EventoGoogle>(token, URL_EVENTOS, {
    method: "POST",
    body: JSON.stringify({
      summary: pedido.title,
      location: pedido.location || undefined,
      description: pedido.description || undefined,
      start: { dateTime: `${data}T${pedido.startTime}:00`, timeZone: FUSO },
      end: { dateTime: fimDoEvento(data, pedido.startTime, pedido.endTime), timeZone: FUSO },
      recurrence: pedido.repeatDays ? [regraSemanal(pedido.repeatDays, pedido.until)] : undefined,
    }),
  });
  const item = paraRotina(criado);
  if (!item) throw new FalhaGoogle("o Google devolveu um evento incompleto", true);
  return { id: criado.id, htmlLink: criado.htmlLink ?? "", routineItem: item };
}
