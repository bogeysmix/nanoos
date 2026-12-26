import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '@nanoos/shared';
import { dayNumber, readPeriod, writePeriod, PRESETS, type Period } from './period';

const LONGEST = PRESETS.at(-1)!.days;
const answers = new Map<string, Promise<unknown>>();
/** Asked once a visit, so going back to a period or an area is instant. */
export function once<T>(path: string): Promise<T> {
  const answer = answers.get(path) ?? api.get<T>(path);
  answers.set(path, answer);
  if (answers.size > 60) answers.delete(answers.keys().next().value!);
  answer.catch(() => answers.delete(path));
  return answer as Promise<T>;
}

/** The period in the address, and a way to change it. `able`: the API can answer for one. */
export function usePeriod(able: boolean) {
  const [today] = useState(() => dayNumber(Date.now()));
  const [search, setSearch] = useSearchParams();
  const asked = readPeriod(able ? search : new URLSearchParams(), today - LONGEST + 1, today);
  // The same object for as long as the same days are asked for.
  const kept = useRef(asked);
  if (kept.current.from !== asked.from || kept.current.to !== asked.to || kept.current.preset !== asked.preset) kept.current = asked;
  const choose = (period: Period) => setSearch(writePeriod(period), { preventScrollReset: true, replace: true });
  return { period: kept.current, choose, today };
}

export interface Answer<T> { data: T | null; /** The period the data is for: not yet the one asked for while that is on its way. */ period: Period; loading: boolean; error: string | null }

/** The last answer stays until the next has arrived, together with the period it is about, so no number gets the wrong dates. */
export function useForPeriod<T>(period: Period, load: (period: Period) => Promise<T>): Answer<T> {
  const [answer, set] = useState<Answer<T>>({ data: null, period, loading: true, error: null });
  useEffect(() => {
    let current = true;
    set((a) => ({ ...a, loading: true }));
    load(period).then(
      (data) => current && set({ data, period, loading: false, error: null }),
      (error) => current && set((a) => ({ ...a, loading: false, error: error instanceof Error ? error.message : 'Request failed.' })),
    );
    return () => { current = false; };
  }, [period]);
  return answer;
}
