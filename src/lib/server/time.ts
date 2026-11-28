/** O Rio está fixo em UTC−3 (sem horário de verão). */
const OFFSET_RIO_MS = 3 * 3600 * 1000;

export function toIso(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** Data (AAAA-MM-DD), hora (HH:MM) e dia da semana (0 = domingo) no Rio. */
export function noRio(t: string): { ymd: string; hhmm: string; diaSemana: number } {
  const local = new Date(Date.parse(t) - OFFSET_RIO_MS);
  const iso = local.toISOString();
  return { ymd: iso.slice(0, 10), hhmm: iso.slice(11, 16), diaSemana: local.getUTCDay() };
}

/** Instante UTC de "AAAA-MM-DD HH:MM" na hora do Rio. */
export function doRio(ymd: string, hhmm: string): number {
  return Date.parse(`${ymd}T${hhmm}:00Z`) + OFFSET_RIO_MS;
}

export function minutosEntre(de: string, ate: string): number {
  return Math.round((Date.parse(ate) - Date.parse(de)) / 6000) / 10;
}
