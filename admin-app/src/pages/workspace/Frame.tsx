import { useEffect, useMemo, useRef } from 'react';
import type { DashboardData, LiveDashboard } from '@nanoos/shared';
import coastScript from '../../../frame-dist/coast3d.js?url';
import flintScript from '../../../frame-dist/flint.js?url';
import frameScript from '../../../frame-dist/frame.js?url';

// THE SEAL. The dashboard's code is written by a model, so it is treated as a stranger's:
//   sandbox="allow-scripts" and nothing else   no origin of its own, so no reading this page, its storage or the
//                                              sign-in; no pop-ups, no forms, no sending the page elsewhere
//   the policy below                           no network at all: only our own scripts, and pictures it draws itself
//   frame-src 'none' in index.html             the frame cannot be sent to another site either
// Never add allow-same-origin: with allow-scripts it undoes all of it.
const SANDBOX = 'allow-scripts';
const [script, flint, coast] = [frameScript, flintScript, coastScript].map((path) => new URL(path, location.origin).href);
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${script} ${flint} ${coast} 'unsafe-eval'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; base-uri 'none'; form-action 'none'">
<meta name="DashboardFlint" content="${flint}"><meta name="DashboardCoast3d" content="${coast}">
</head><body><script src="${script}"></script></body></html>`;

interface Said { kind: 'ready' | 'shown' | 'broken'; id: number; problem?: string }

/** Rows as the dashboard's code expects them: one object per row. */
function rowsOf(data: DashboardData) {
  return Object.fromEntries(Object.entries(data.results).map(([name, result]) => [
    name, (result.rows ?? []).map((row) => Object.fromEntries((result.columns ?? []).map((column, i) => [column, row[i]]))),
  ]));
}

export function Frame({ dashboard, data, onShown, onBroken }: {
  dashboard: LiveDashboard; data: DashboardData; onShown: () => void; onBroken: (problem: string) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const ready = useRef(false);
  const id = useRef(0);
  const show = useMemo(() => ({ kind: 'show', code: dashboard.code, data: rowsOf(data) }), [dashboard.code, data]);
  const latest = useRef({ show, onShown, onBroken });
  latest.current = { show, onShown, onBroken };

  useEffect(() => {
    // "*" because a frame with no origin has no address to name. It goes to this frame's window and no other.
    const send = () => frame.current?.contentWindow?.postMessage({ ...latest.current.show, id: ++id.current }, '*');
    const hear = (event: MessageEvent<Said>) => {
      if (event.source !== frame.current?.contentWindow || typeof event.data !== 'object' || !event.data) return;
      const { kind, id: about, problem } = event.data;
      if (kind === 'ready') {
        ready.current = true;
        send();
      } else if (about === id.current) {
        if (kind === 'shown') latest.current.onShown();
        if (kind === 'broken') latest.current.onBroken(String(problem ?? 'It did not say why.').slice(0, 600));
      }
    };
    addEventListener('message', hear);
    if (ready.current) send();
    return () => removeEventListener('message', hear);
  }, [show]);

  return <iframe ref={frame} className="ws-frame" title={`Dashboard: ${dashboard.title}`} sandbox={SANDBOX} srcDoc={PAGE} referrerPolicy="no-referrer" />;
}
