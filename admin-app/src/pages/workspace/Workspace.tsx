import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { api, ApiError, Button, ErrorNote, formatDateTime, Loadable, useFetch, type DashboardData, type PickedPart, type Turn, type WorkspaceList, type WorkspaceView } from '@nanoos/shared';
import { useAuth } from '@nanoos/shared/auth';
import { ShareButton } from '../share/ShareButton';
import { Frame, type FramePart } from './Frame';
import { keepPicture, readPicture } from './pictures';
import { running, TurnView } from './TurnView';

const QUESTION_LETTERS = 6000; // the API's own limits (handlers/common/models.py)
const TITLE_LETTERS = 80;
const POLL_MS = 1000;
const MODEL_KEY = 'nanoos-model';
const IDEAS = [
  'Which tide gauges are running furthest above their predicted tide right now?',
  'Map every tide gauge and show how far each is above or below the prediction',
  'How has temperature below the surface changed along the La Push glider line?',
  'What data do we have, and how fresh is each source?',
];

type Models = WorkspaceList['models'];

export function Workspace({ workspaceId, models, onChanged }: { workspaceId: string; models: Models; onChanged: () => void }) {
  const loaded = useFetch<WorkspaceView>(`/admin/workspaces/${workspaceId}`);
  return (
    <Loadable loading={loaded.loading} error={loaded.error}>
      {loaded.data && <Open first={loaded.data} models={models} onChanged={onChanged} />}
    </Loadable>
  );
}

function Open({ first, models, onChanged }: { first: WorkspaceView; models: Models; onChanged: () => void }) {
  const { me } = useAuth();
  const [space, setSpace] = useState(first);
  const [error, setError] = useState<string | null>(null);
  const [side, setSide] = useState<'chat' | 'dashboard'>('chat'); // on a phone, one at a time
  const path = `/admin/workspaces/${space.workspaceId}`;
  const mine = space.userId === me.userId;
  const last = space.turns.at(-1);
  const busy = running(last);

  // While a question is being answered, read it once a second. Then read the whole workspace, for its new dashboard.
  useEffect(() => {
    if (!busy || !last) return;
    let current = true;
    let timer = 0;
    const look = async () => {
      try {
        const turn = await api.get<Turn>(`${path}/turns/${last.turnId}`);
        if (!current) return;
        if (running(turn)) setSpace((now) => ({ ...now, turns: now.turns.map((t) => (t.turnId === turn.turnId ? turn : t)) }));
        else {
          const whole = await api.get<WorkspaceView>(path);
          if (current) setSpace(whole);
          return;
        }
      } catch (err) {
        if (!current) return;
        if (err instanceof ApiError && err.status !== 0 && err.status < 500) return setError(err.message);
        // A dropped connection: the work goes on without this page, so just look again.
      }
      timer = window.setTimeout(look, POLL_MS);
    };
    timer = window.setTimeout(look, POLL_MS / 2);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [busy, last?.turnId, path]);

  const change = useCallback(async (work: () => Promise<WorkspaceView>) => {
    setError(null);
    try {
      setSpace(await work());
      onChanged();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Try again.');
      return false;
    }
  }, [onChanged]);

  const [model, setModel] = useState(() => {
    const wanted = first.lastTurnId ? first.model : localStorage.getItem(MODEL_KEY);
    return models.some((m) => m.id === wanted) ? wanted! : models[0].id;
  });
  const choose = (id: string) => {
    setModel(id);
    localStorage.setItem(MODEL_KEY, id);
  };
  const ask = useCallback((text: string, kind: 'question' | 'repair' = 'question', about: PickedPart | null = null) =>
    change(() => api.post<WorkspaceView>(`${path}/turns`, { text, model, kind, about })), [change, path, model]);

  // The part of the dashboard the next question is about. It stays until it is let go or the dashboard changes.
  const [parts, setParts] = useState<FramePart[]>([]);
  const [part, setPart] = useState<FramePart | null>(null);
  const pick = useCallback((picked: FramePart | null) => {
    setPart(picked);
    if (picked) setSide('chat');
  }, []);

  // A dashboard that breaks in front of the person who just asked for it is sent back once to be fixed.
  const fresh = useRef<string | null>(null);
  if (busy) fresh.current = last!.turnId;
  const onBroken = useCallback((problem: string) => {
    const made = space.dashboard?.turnId;
    if (!mine || busy || !made || made !== fresh.current || last?.turnId !== made || last.kind === 'repair') return;
    fresh.current = null;
    ask(`The dashboard you just wrote does not display. It fails with this error, from the browser:\n\n${problem}\n\nFind the cause and fix it, and keep everything else as it is.`, 'repair');
  }, [space.dashboard?.turnId, mine, busy, last, ask]);

  // On a phone, a new version of the dashboard is worth turning to.
  const version = space.dashboard?.turnId;
  const seen = useRef(version);
  useEffect(() => {
    if (version !== seen.current) {
      if (version) setSide('dashboard');
      setPart(null);
      setParts([]);
    }
    seen.current = version;
  }, [version]);

  // On a phone, either way round, start past the menu, so that the box to ask in is on the screen.
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (matchMedia('(max-width: 760px), (max-height: 500px)').matches) top.current?.closest('.ws')?.scrollIntoView();
  }, []);

  return (
    <div className="ws-open" data-side={side} ref={top}>
      <div className="ws-sides" role="group" aria-label="Show">
        <button type="button" aria-pressed={side === 'chat'} onClick={() => setSide('chat')}>Chat</button>
        <button type="button" aria-pressed={side === 'dashboard'} onClick={() => setSide('dashboard')}>Dashboard</button>
      </div>
      <Board space={space} mine={mine} busy={busy} change={change} path={path} onBroken={onBroken} onAsk={(text) => { setSide('chat'); ask(text); }}
        part={part} onPick={pick} onParts={setParts} />
      <section className="ws-chat" aria-label="Chat">
        <Talk space={space} models={models} mine={mine} onAsk={ask} />
        {error && <ErrorNote>{error}</ErrorNote>}
        {mine ? <Composer busy={busy} models={models} model={model} onModel={choose} parts={parts} part={part} onPick={pick}
          onAsk={(text) => ask(text, 'question', part && { kind: part.kind, title: part.title, text: part.text })}
          onStop={() => change(async () => { await api.post(`${path}/turns/${last!.turnId}/stop`); return api.get<WorkspaceView>(path); })} />
          : <p className="notice">{space.personName} made this workspace, so only they can ask in it.</p>}
      </section>
    </div>
  );
}

// ---------- The middle: the dashboard ----------
function Board({ space, mine, busy, change, path, onBroken, onAsk, part, onPick, onParts }: {
  space: WorkspaceView; mine: boolean; busy: boolean; path: string; change: (work: () => Promise<WorkspaceView>) => Promise<boolean>;
  onBroken: (problem: string) => void; onAsk: (text: string) => void;
  part: FramePart | null; onPick: (part: FramePart) => void; onParts: (parts: FramePart[]) => void;
}) {
  const { dashboard } = space;
  const [data, setData] = useState<DashboardData | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const [title, setTitle] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const board = useRef<HTMLElement>(null);
  const versions = space.turns.filter((t) => t.dashboard);
  const failed = data && Object.entries(data.results).filter(([, result]) => result.problem);

  useEffect(() => {
    if (!dashboard) return;
    let current = true;
    setProblem(null);
    api.get<DashboardData>(`${path}/data`)
      .then((got) => current && setData(got))
      .catch((err) => current && setProblem(err instanceof Error ? err.message : 'The data could not be read.'));
    return () => {
      current = false;
    };
  }, [dashboard?.turnId, path, turn]);

  useEffect(() => {
    const leave = (event: globalThis.KeyboardEvent) => event.key === 'Escape' && setFull(false);
    addEventListener('keydown', leave);
    return () => removeEventListener('keydown', leave);
  }, []);

  const rename = async (event: FormEvent) => {
    event.preventDefault();
    if (title?.trim() && title.trim() !== space.title) await change(() => api.patch<WorkspaceView>(path, { title: title.trim() }));
    setTitle(null);
  };

  return (
    <section className={`ws-board${full ? ' full' : ''}`} aria-label="Dashboard" ref={board}>
      <header className="ws-bar">
        {title === null ? (
          <h2>{space.title}</h2>
        ) : (
          <form onSubmit={rename}><input aria-label="Name of this workspace" value={title} maxLength={TITLE_LETTERS} autoFocus onChange={(e) => setTitle(e.target.value)} onBlur={rename} /></form>
        )}
        <div className="ws-bar-tools">
          {mine && <ShareButton space={space} onChanged={(next) => change(async () => next)} />}
          {mine && title === null && <button type="button" className="ws-link" onClick={() => setTitle(space.title)}>Rename</button>}
          {mine && <button type="button" className="ws-link" onClick={() => change(() => api.patch<WorkspaceView>(path, { archived: !space.archived }))}>{space.archived ? 'Take out again' : 'Put away'}</button>}
          {dashboard && versions.length > 1 && (
            <select aria-label="Version of the dashboard" value={dashboard.turnId} disabled={!mine || busy}
              onChange={(e) => change(() => api.post<WorkspaceView>(`${path}/dashboard`, { turnId: e.target.value }))}>
              {versions.map((t, n) => <option key={t.turnId} value={t.turnId}>{`Version ${n + 1}: ${t.dashboard!.summary || formatDateTime(t.askedAt)}`}</option>)}
            </select>
          )}
          {dashboard && <button type="button" className="ws-link" onClick={() => setTurn((n) => n + 1)}>Refresh data</button>}
          {dashboard && <button type="button" className="ws-link" onClick={() => setFull(!full)}>{full ? 'Back to the chat' : 'Full screen'}</button>}
        </div>
      </header>
      {problem && <ErrorNote>{problem}</ErrorNote>}
      {failed && failed.length > 0 && <ErrorNote>Some of the data could not be read: {failed.map(([name, result]) => `${name} (${result.problem})`).join(', ')}</ErrorNote>}
      {!dashboard && <Blank onAsk={mine ? onAsk : undefined} busy={busy} />}
      {dashboard && data && data.turnId === dashboard.turnId && <Shown key={dashboard.turnId} dashboard={dashboard} data={data} onBroken={onBroken}
        workspaceId={space.workspaceId} mine={mine} part={part} onPick={(picked) => { setFull(false); onPick(picked); }} onParts={onParts} />}
      {dashboard && !problem && data?.turnId !== dashboard.turnId && <p className="empty ws-wait">Reading the newest data…</p>}
    </section>
  );
}

function Shown({ dashboard, data, onBroken, workspaceId, mine, part, onPick, onParts }: {
  dashboard: NonNullable<WorkspaceView['dashboard']>; data: DashboardData; onBroken: (problem: string) => void; workspaceId: string;
  mine: boolean; part: FramePart | null; onPick: (part: FramePart) => void; onParts: (parts: FramePart[]) => void;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  // Each version is photographed once, for its card on the overview, by whoever made it and is looking at it.
  const [unpictured, setUnpictured] = useState(false);
  useEffect(() => {
    if (!mine) return;
    let current = true;
    readPicture(workspaceId, dashboard.turnId).then((picture) => current && setUnpictured(!picture));
    return () => {
      current = false;
    };
  }, [mine, workspaceId, dashboard.turnId]);
  return (
    <>
      {broken && <ErrorNote>This dashboard could not be displayed: {broken} Ask in the chat for it to be fixed, or go back to an earlier version.</ErrorNote>}
      <Frame dashboard={dashboard} data={data} onShown={() => setBroken(null)} onBroken={(problem) => { setBroken(problem); onBroken(problem); }}
        onPick={mine ? onPick : undefined} onParts={mine ? onParts : undefined} marked={part?.n ?? null}
        onPicture={unpictured ? (picture) => { setUnpictured(false); keepPicture(workspaceId, dashboard.turnId, picture); } : undefined} />
    </>
  );
}

function Blank({ onAsk, busy }: { onAsk?: (text: string) => void; busy: boolean }) {
  return (
    <div className="ws-blank">
      <svg viewBox="0 0 600 160" preserveAspectRatio="none" aria-hidden="true">
        {Array.from({ length: 9 }, (_, n) => (
          <path key={n} style={{ opacity: 1 - n * 0.1 }} d={`M0 ${20 + n * 16}C90 ${n * 15} 150 ${44 + n * 13} 240 ${24 + n * 15}S400 ${2 + n * 17} 470 ${26 + n * 14}S560 ${38 + n * 14} 600 ${16 + n * 16}`} />
        ))}
      </svg>
      <h3>{busy ? 'Working on it. The dashboard will appear here.' : 'The dashboard is empty'}</h3>
      {onAsk && !busy && (
        <>
          <p>Ask a question, then ask for the answer to be put here. You can start with one of these:</p>
          <Ideas onAsk={onAsk} />
        </>
      )}
    </div>
  );
}

const Ideas = ({ onAsk }: { onAsk: (text: string) => void }) => (
  <ul className="ws-ideas">{IDEAS.map((idea) => <li key={idea}><button type="button" onClick={() => onAsk(idea)}>{idea}</button></li>)}</ul>
);

// ---------- The side: the chat ----------
function Talk({ space, models, mine, onAsk }: { space: WorkspaceView; models: Models; mine: boolean; onAsk: (text: string) => void }) {
  const list = useRef<HTMLOListElement>(null);
  const atEnd = useRef(true);
  const last = space.turns.at(-1);
  const busy = running(last);
  useEffect(() => {
    // Follow the newest words, unless the person has scrolled up to read something.
    if (list.current && atEnd.current) list.current.scrollTop = list.current.scrollHeight;
  }, [space.turns]);
  useEffect(() => {
    atEnd.current = true;
  }, [last?.turnId]);
  return (
    <ol className="ws-talk" ref={list} onScroll={(e) => { const l = e.currentTarget; atEnd.current = l.scrollHeight - l.scrollTop - l.clientHeight < 60; }}>
      {space.turns.length === 0 && <li className="ws-hint">Ask about the data in plain words. You will see what the AI is thinking and every query it runs.{mine && <Ideas onAsk={onAsk} />}</li>}
      {space.turns.map((turn) => (
        <TurnView key={turn.turnId} turn={turn} model={models.find((m) => m.id === turn.model)?.label ?? turn.model}
          onAdd={mine && !busy && turn === last ? () => onAsk('Put this on the dashboard, in the form that shows it best.') : undefined} />
      ))}
    </ol>
  );
}

function Composer({ busy, models, model, onModel, onAsk, onStop, parts, part, onPick }: {
  busy: boolean; models: Models; model: string; onModel: (id: string) => void; onAsk: (text: string) => Promise<boolean>; onStop: () => void;
  parts: FramePart[]; part: FramePart | null; onPick: (part: FramePart | null) => void;
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (part) box.current?.focus();
  }, [part]);
  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (busy || sending || !text.trim()) return;
    setSending(true);
    if (await onAsk(text.trim())) setText('');
    setSending(false);
  };
  // Enter sends where there is a real keyboard. On a phone it starts a new line, and the button sends.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || !matchMedia('(pointer: fine)').matches) return;
    event.preventDefault();
    submit();
  };
  return (
    <form className="ws-composer" onSubmit={submit}>
      {part ? (
        <p className="ws-about"><span>About <strong>{part.title}</strong></span>
          <button type="button" aria-label="Ask about everything again" onClick={() => onPick(null)}>×</button></p>
      ) : parts.length > 0 && (
        <select className="ws-pick" aria-label="Ask about one part of the dashboard" value="" onChange={(e) => onPick(parts[Number(e.target.value)] ?? null)}>
          <option value="" disabled>Ask about one part…</option>
          {parts.map((p, n) => <option key={p.n} value={n}>{p.title}</option>)}
        </select>
      )}
      <textarea ref={box} aria-label="Your question" rows={2} maxLength={QUESTION_LETTERS}
        placeholder={part ? 'Ask about this part, or say what to change on it' : 'Ask about the data, or say what to change on the dashboard'}
        value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} />
      <div>
        <select aria-label="Model" value={model} onChange={(e) => onModel(e.target.value)}>
          {models.map((m) => <option key={m.id} value={m.id}>{m.label}: {m.note}</option>)}
        </select>
        {busy ? <Button onClick={onStop}>Stop</Button> : <Button type="submit" variant="primary" disabled={sending || !text.trim()}>Ask</Button>}
      </div>
    </form>
  );
}
