const UNITS = ['bytes', 'KB', 'MB', 'GB', 'TB'];

export function size(bytes: number): string {
  let n = bytes;
  let unit = 0;
  while (n >= 999.5 && unit < UNITS.length - 1) {
    n /= 1000;
    unit += 1;
  }
  return `${unit === 0 || n >= 100 ? Math.round(n) : n.toFixed(1)} ${UNITS[unit]}`;
}

export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
/** "1,204 photos, 3 of them hidden" */
export const photos = (all: number, hidden = 0) => count(all, 'photo') + (hidden ? `, ${hidden.toLocaleString()} of them hidden` : '');
export const short = (n: number) => n.toLocaleString(undefined, { notation: 'compact', maximumFractionDigits: 1 });
/** The data's own days are UTC, whatever clock the reader has. */
export const day = (at: string | number) => new Date(at).toLocaleDateString(undefined, { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
export const hour = (at: string | number) => `${new Date(at).toLocaleString(undefined, { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} UTC`;

const FILES = '/data/files/';
/** The page for a folder (its key ends with /) or a file. */
export const pageOf = (key: string) => FILES + key.split('/').map(encodeURIComponent).join('/');
export const keyOf = (pathname: string) => pathname.slice(FILES.length).split('/').map(decodeURIComponent).join('/');

/** Round times across a span: years when it is long, otherwise every month or few. */
export function monthTicks(from: number, to: number, most: number): { at: number; text: string }[] {
  const months = (to - from) / (30.4 * 86_400_000);
  const every = [1, 2, 3, 6, 12, 24, 60].find((n) => months / n <= most) ?? 120;
  const first = new Date(from);
  const ticks = [];
  for (let m = Math.ceil((first.getUTCMonth() + 1) / every) * every; ; m += every) {
    const at = Date.UTC(first.getUTCFullYear(), m, 1);
    if (at > to) return ticks;
    const date = new Date(at);
    ticks.push({ at, text: every >= 12 || date.getUTCMonth() === 0 ? String(date.getUTCFullYear()) : date.toLocaleDateString(undefined, { timeZone: 'UTC', month: 'short' }) });
  }
}
