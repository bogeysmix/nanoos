import { useEffect, useState } from 'react';
import type { Step, Turn } from '@nanoos/shared';
import { Answer } from './Answer';
import { Rows } from './Rows';

export const running = (turn?: Turn) => turn?.status === 'queued' || turn?.status === 'working';

/** One question, what was done about it, and the answer. */
export function TurnView({ turn, model, onAdd }: { turn: Turn; model: string; onAdd?: () => void }) {
  const busy = running(turn);
  const steps = turn.steps ?? [];
  return (
    <li className="ws-turn">
      {turn.kind === 'repair'
        ? <p className="ws-repair">The dashboard did not display, so the AI was asked to fix it.</p>
        : <p className="ws-question"><span className="visually-hidden">Question: </span>{turn.about && <small>About {turn.about.title}</small>}{turn.question}</p>}
      {(steps.length > 0 || busy) && <Work turn={turn} steps={steps} busy={busy} />}
      {turn.answer && <Answer text={turn.answer} />}
      {turn.problem && <p className="notice notice-danger" role="alert">{turn.problem}</p>}
      {turn.status === 'stopped' && <p className="muted">You stopped this one.</p>}
      {!busy && (
        <p className="ws-turn-foot">
          <span>{model}</span>
          {turn.dashboard && <span>Changed the dashboard</span>}
          {onAdd && turn.status === 'done' && !turn.dashboard && steps.some((step) => step.kind === 'query') &&
            <button type="button" className="ws-link" onClick={onAdd}>Put this on the dashboard</button>}
        </p>
      )}
    </li>
  );
}

/** Open while the work goes on, and folded away once there is an answer to read. */
function Work({ turn, steps, busy }: { turn: Turn; steps: Step[]; busy: boolean }) {
  const [open, setOpen] = useState(busy);
  useEffect(() => setOpen(busy), [busy]);
  const queries = steps.filter((step) => step.kind === 'query').length;
  const seconds = Math.max(1, Math.round((Date.parse(turn.updatedAt) - Date.parse(turn.askedAt)) / 1000));
  const took = seconds < 100 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
  const now = turn.writing ?? (turn.answer ? 'Writing the answer' : steps.at(-1)?.kind === 'thinking' ? 'Thinking' : steps.length ? 'Reading the result' : 'Starting');
  return (
    <details className="ws-work" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        {busy ? <span className="ws-live" role="status">{now}…</span>
          : <>Thinking and steps <span className="muted">{took}{queries > 0 && `, ${queries} ${queries === 1 ? 'query' : 'queries'}`}</span></>}
      </summary>
      <ol>{steps.map((step, n) => <StepView key={n} step={step} />)}</ol>
    </details>
  );
}

function StepView({ step }: { step: Step }) {
  if (step.kind === 'thinking') return step.text ? <li className="ws-thinking"><Answer text={step.text} /></li> : null;
  if (step.kind === 'note') return <li><Answer text={step.text ?? ''} /></li>;
  const what = step.text || { query: 'Asked the data', file: 'Read a file', dashboard: 'Changed the dashboard' }[step.kind];
  return (
    <li className={`ws-step${step.problem ? ' failed' : ''}`}>
      <details>
        <summary>{what}{step.problem ? <span className="muted"> did not work, so it tried again</span>
          : step.kind === 'query' && <span className="muted"> {step.count?.toLocaleString()} {step.count === 1 ? 'row' : 'rows'}</span>}</summary>
        {step.problem && <p className="ws-problem">{step.problem}</p>}
        {step.sql && <pre>{step.sql}</pre>}
        {(step.rows?.length ?? 0) > 0 && <Rows columns={step.columns ?? []} rows={step.rows ?? []} />}
      </details>
    </li>
  );
}
