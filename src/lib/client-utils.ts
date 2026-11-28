export function formatTimeRio(isoUtc: string): string {
  const date = new Date(isoUtc);
  const utcHours = date.getUTCHours();
  const rioHours = (utcHours - 3 + 24) % 24; // Rio is UTC-3
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  return `${String(rioHours).padStart(2, "0")}:${minutes}`;
}

export function formatFullDateTime(isoUtc: string): string {
  const date = new Date(isoUtc);
  const hours = String(date.getUTCHours()).padStart(2, "0");
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const year = date.getUTCFullYear();
  return `${day}/${month}/${year} ${hours}:${minutes}`;
}
