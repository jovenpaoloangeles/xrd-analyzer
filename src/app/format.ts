/** Crystallographic notation: 4.0781 ± 0.0007 → "4.0781(7)". */
export function withError(value: number | null | undefined, error?: number | null, digits = 3): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–';
  if (!error || !Number.isFinite(error)) return value.toFixed(digits);
  if (error >= 10) return `${value.toFixed(0)}(${error.toFixed(0)})`;
  let places = Math.max(0, -Math.floor(Math.log10(error)));
  let last = Math.round(error * 10 ** places);
  if (last === 10) {
    places = Math.max(0, places - 1);
    last = Math.round(error * 10 ** places);
  }
  if (places > 6) return value.toFixed(6);
  return `${value.toFixed(places)}(${last})`;
}

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Quote for CSV, and keep spreadsheets from running text as a formula. */
export const csvCell = (v: string | number | null | undefined): string => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const fileSafe = (s: string) => s.replace(/[^\p{L}\p{N}._-]+/gu, '_').slice(0, 80) || 'pattern';
