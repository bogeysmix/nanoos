// When a camera's video was filmed. A camera that has stopped still answers, and hands out its last few seconds of
// video as if nothing were wrong, so the time written in its playlist is the only thing to go by.
const MINUTE = 60_000;
/** The streams come in six-second pieces, so a camera that is running is never this far behind. */
const LIVE = 3 * MINUTE;
/** The cameras stop at dusk. Older than this and one has missed a whole day. */
const RECENT = 36 * 60 * MINUTE;

export type Status = 'live' | 'recent' | 'down';
/** `at` is the end of the newest video, or null when there is none to be had. */
export interface Footage { status: Status; at: number | null }

/** The end of the last piece of video in a playlist. */
export function filmedAt(playlist: string): number | null {
  let at: number | null = null;
  for (const line of playlist.split(/\r?\n/)) {
    if (line.startsWith('#EXT-X-PROGRAM-DATE-TIME:')) {
      const time = Date.parse(line.slice(25).trim().replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
      at = Number.isNaN(time) ? at : time;
      continue;
    }
    if (line.startsWith('#EXTINF:') && at !== null) at += (parseFloat(line.slice(8)) || 0) * 1000;
  }
  return at;
}

/**
 * A time tag stands before or after its piece's length, and both orders are allowed. Either way the result is within
 * one piece of the truth, which is far finer than the limits here.
 */
export function judge(at: number | null, now: number): Footage {
  if (at === null) return { status: 'down', at };
  const age = now - at;
  return { status: age < LIVE ? 'live' : age < RECENT ? 'recent' : 'down', at };
}

/** Read a stream's playlist, going through the list of picture sizes when that is what the address gives. */
export async function look(src: string, signal: AbortSignal): Promise<Footage> {
  const read = async (url: string) => {
    const response = await fetch(url, { signal, cache: 'no-store' });
    if (!response.ok) throw new Error(`${response.status}`);
    return response.text();
  };
  let playlist = await read(src);
  if (!playlist.includes('#EXTINF:')) {
    const first = playlist.split(/\r?\n/).find((line) => line && !line.startsWith('#'));
    if (!first) return judge(null, Date.now());
    playlist = await read(new URL(first, src).href);
  }
  return judge(filmedAt(playlist), Date.now());
}
