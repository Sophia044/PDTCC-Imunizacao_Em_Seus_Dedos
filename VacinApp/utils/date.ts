const BR_OFFSET_MS = 3 * 60 * 60 * 1000; // UTC-3 (Brasília)

/** Data de hoje em Brasília, formato YYYY-MM-DD */
export function todayIsoBR(): string {
  return new Date(Date.now() - BR_OFFSET_MS).toISOString().slice(0, 10);
}

/** "2026-12-13" -> "13/12/2026" sem passar por Date (sem deslocar o dia) */
export function formatIsoDateBR(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}