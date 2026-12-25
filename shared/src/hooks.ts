import { useCallback, useEffect, useState } from 'react';
import { api } from './api';

/** Load a GET endpoint. */
export function useFetch<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [turn, setTurn] = useState(0);
  const reload = useCallback(() => setTurn((n) => n + 1), []);

  useEffect(() => {
    let current = true; // an answer that arrives after the page moved on is dropped
    api
      .get<T>(path)
      .then((result) => {
        if (!current) return;
        setData(result);
        setError(null);
      })
      .catch((err) => current && setError(err instanceof Error ? err.message : 'Request failed.'))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [path, turn]);

  return { data, error, loading, reload };
}

/** Runs one action, tracks busy state and surfaces the error text. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Try again.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
