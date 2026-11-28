/** Parser mínimo de .ics (VEVENT, DTSTART, RRULE semanal/diária). Sem dependências. */
import { ConsolidatedRoutineItem, type CalendarParseResponse } from "@/types/mobility";

import { linhasCitadas } from "./catalog";
import { noRio, toIso } from "./time";

const MAX_ITENS = 50;
const DIAS_ICS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

interface Propriedade {
  valor: string;
  params: Record<string, string>;
}

function desescapar(s: string): string {
  return s.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();
}

/** Diferença (ms) entre o relógio de um fuso IANA e o UTC naquele instante. */
function deslocamentoDoFuso(ms: number, timeZone: string): number {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(ms).map((p) => [p.type, p.value]),
  );
  const local = Date.UTC(+partes.year, +partes.month - 1, +partes.day, +partes.hour, +partes.minute, +partes.second);
  return local - ms;
}

/** DTSTART com hora -> instante UTC (ms). null para dia inteiro ou formato desconhecido. */
function instante(p: Propriedade): { ms: number; diaOriginal: number } | null {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(p.valor);
  if (!m) return null;
  const parede = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
  const diaOriginal = new Date(parede).getUTCDay();
  if (m[7]) return { ms: parede, diaOriginal };
  // sem "Z": hora local do fuso informado; sem TZID, assume a hora do Rio
  try {
    const fuso = p.params.TZID ?? "America/Sao_Paulo";
    return { ms: parede - deslocamentoDoFuso(parede, fuso), diaOriginal };
  } catch {
    return null; // TZID desconhecido
  }
}

function repeticao(rrule: string, diaOriginal: number, diaNoRio: number): number[] {
  const regra = Object.fromEntries(rrule.split(";").map((kv) => kv.split("=") as [string, string]));
  if (regra.FREQ === "DAILY") return [0, 1, 2, 3, 4, 5, 6];
  if (regra.FREQ !== "WEEKLY") return [];
  const informados = (regra.BYDAY ?? "").split(",").map((d) => DIAS_ICS.indexOf(d)).filter((d) => d >= 0);
  const base = informados.length ? informados : [diaOriginal];
  const virada = diaNoRio - diaOriginal; // a conversão de fuso pode mudar o dia
  return [...new Set(base.map((d) => (d + virada + 7) % 7))].sort((a, b) => a - b);
}

export function parseIcs(ics: string): CalendarParseResponse {
  const linhas = ics.replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const eventos: Record<string, Propriedade>[] = [];
  let atual: Record<string, Propriedade> | null = null;
  let aninhado = 0; // VALARM e afins dentro do VEVENT
  for (const linha of linhas) {
    if (linha === "BEGIN:VEVENT") {
      atual = {};
      aninhado = 0;
      continue;
    }
    if (!atual) continue;
    if (linha === "END:VEVENT") {
      eventos.push(atual);
      atual = null;
      continue;
    }
    if (linha.startsWith("BEGIN:")) aninhado++;
    else if (linha.startsWith("END:")) aninhado--;
    else if (!aninhado) {
      const m = /^([A-Za-z0-9-]+)((?:;[^=;:]+=(?:"[^"]*"|[^;:]*))*):(.*)$/.exec(linha);
      if (!m) continue;
      const params = Object.fromEntries(
        [...m[2].matchAll(/;([^=;:]+)=("[^"]*"|[^;:]*)/g)].map((p) => [p[1].toUpperCase(), p[2].replace(/"/g, "")]),
      );
      atual[m[1].toUpperCase()] = { valor: m[3], params };
    }
  }

  const items: ConsolidatedRoutineItem[] = [];
  const ids = new Set<string>();
  let ignored = 0;
  for (const ev of eventos) {
    const inicio = ev.DTSTART ? instante(ev.DTSTART) : null;
    if (!inicio || ev.STATUS?.valor === "CANCELLED" || items.length >= MAX_ITENS) {
      ignored++;
      continue;
    }
    const rio = noRio(toIso(inicio.ms));
    const dias = ev.RRULE ? repeticao(ev.RRULE.valor, inicio.diaOriginal, rio.diaSemana) : [];
    const base = `cal-${(ev.UID?.valor ?? String(items.length + 1)).replace(/[^\w-]/g, "").slice(0, 40)}`;
    let id = base;
    for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
    const item = ConsolidatedRoutineItem.safeParse({
      id,
      source: "google_calendar",
      title: desescapar(ev.SUMMARY?.valor ?? "") || "Compromisso",
      targetTime: rio.hhmm,
      date: dias.length ? null : rio.ymd,
      daysOfWeek: dias,
      originStopId: null,
      originLabel: null,
      destinationLabel: desescapar(ev.LOCATION?.valor ?? "") || null,
      preferredLines: linhasCitadas(`${ev.SUMMARY?.valor ?? ""}\n${desescapar(ev.DESCRIPTION?.valor ?? "")}`),
    });
    if (item.success) {
      ids.add(id);
      items.push(item.data);
    } else ignored++;
  }
  return { items, ignored };
}
