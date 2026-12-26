import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, type BeatAnswer, type RunningSession } from '@nanoos/shared';
import { Diary } from './diary';
import type { Seen } from './watch';

/** Seconds between messages while a session runs, and while none does. */
const [RUNNING, IDLE] = [15, 45];

/** Made up for this visit and kept nowhere else. It only tells the server which browser is sending. */
const who = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');

export interface Sharing {
  /** The session at this camera, or null when none runs. Undefined until the server has answered. */
  session: RunningSession | null | undefined;
  /** Whether it is this browser's waves that are kept. */
  lead: boolean;
  /** The session this browser helped with has just ended. */
  done: boolean;
  busy: boolean;
  problem: string | null;
  start: () => void;
}

/** Takes part in the recording at a camera: joins the session that runs there, or starts one when asked. */
export function useSession(camera: string, on: boolean, seen: Seen): Sharing {
  const [state, setState] = useState<Omit<Sharing, 'start'>>({ session: undefined, lead: false, done: false, busy: false, problem: null });
  const diary = useRef(new Diary());
  const speak = useRef<(start: boolean) => void>(() => {});
  useEffect(() => { if (on && seen.watched > 0) diary.current.add(seen, Date.now()); }, [on, seen]);

  useEffect(() => {
    if (!on) return;
    let timer = 0, over = false, lead = false, helped = false, turn = 0;
    const say = async (start: boolean) => {
      clearTimeout(timer);
      const mine = ++turn;
      let wait = IDLE;
      try {
        const readings = lead ? diary.current.message(Date.now()) : null;
        const { session, lead: leads } = await api.postSigned<BeatAnswer>(`/public/wave-sessions/${camera}`, { who, start, ...(readings && { readings }) });
        if (over || mine !== turn) return;
        const ended = !session && helped;
        lead = leads;
        helped = !!session;
        setState((was) => ({ session, lead, done: session ? false : was.done || ended, busy: false, problem: null }));
        if (session) wait = RUNNING;
      } catch (error) {
        if (over || mine !== turn) return;
        // Someone who pressed the button is told. Otherwise the next message tries again.
        setState((was) => ({ ...was, busy: false, problem: start ? (error instanceof ApiError ? error.message : 'That did not work. Try again.') : was.problem }));
        if (helped) wait = RUNNING;
      }
      timer = window.setTimeout(() => say(false), wait * 1000);
    };
    speak.current = say;
    say(false);
    return () => {
      over = true;
      clearTimeout(timer);
      speak.current = () => {};
    };
  }, [camera, on]);

  // The page has to stay in front, so the screen is asked to stay on. Not every browser can.
  const lead = on && state.lead;
  useEffect(() => {
    if (!lead) return;
    let lock: { release: () => Promise<void> } | undefined, over = false;
    navigator.wakeLock?.request('screen').then((got) => { if (over) got.release(); else lock = got; }).catch(() => {});
    return () => {
      over = true;
      lock?.release().catch(() => {});
    };
  }, [lead]);

  const start = useCallback(() => {
    setState((was) => ({ ...was, busy: true, problem: null }));
    speak.current(true);
  }, []);
  return { ...state, start };
}
