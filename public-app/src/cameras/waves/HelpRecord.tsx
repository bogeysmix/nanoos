import { useEffect, useState } from 'react';
import { clock } from '../../units';
import type { Sharing } from './useSession';

/** Asks visitors to record the waves with us, and tells those who do what their part is and what is kept. */
export function HelpRecord({ sharing: { session, lead, done, busy, problem, start } }: { sharing: Sharing }) {
  if (session === undefined) return null;
  if (session) {
    return (
      <section className="helping" data-on="true" aria-label="Recording these waves">
        <h3>You are part of the research</h3>
        <p>{lead
          ? 'Your browser is recording the waves on this beach. Keep this page open and in front until the time is up.'
          : 'This beach is being recorded through another visitor’s browser. If they leave, yours takes over, so staying here helps.'}</p>
        <TimeLeft from={session.startedAt} to={session.endsAt} />
        <Kept />
      </section>
    );
  }
  return (
    <section className="helping" aria-label="Help record these waves">
      <h3>{done ? 'Thank you for helping' : 'Help the research: record these waves'}</h3>
      <p>{done
        ? 'The waves recorded here are saved. Nobody is recording this beach now, so you can go again if you have time.'
        : 'Nobody is recording this beach right now. Start a session and leave this page open for 30 minutes. Your browser does the rest.'}</p>
      <button type="button" disabled={busy} onClick={start}>{busy ? 'Starting…' : done ? 'Record another 30 minutes' : 'Start recording'}</button>
      {problem && <p role="alert">{problem}</p>}
      <Kept />
    </section>
  );
}

const Kept = () => <p className="helping-kept">We save the traced waves and the beach camera’s video. We don’t save anything about you.</p>;

function TimeLeft({ from, to }: { from: string; to: string }) {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const [began, ends] = [Date.parse(from), Date.parse(to)];
  const left = Math.min(ends - began, Math.max(0, ends - now)) / 1000;
  const text = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
  return (
    <div className="helping-time">
      <b>{text}</b><span>left, until {clock(ends)} Pacific</span>
      <progress max={ends - began} value={ends - began - left * 1000} aria-label="How much of the session is done" />
    </div>
  );
}
