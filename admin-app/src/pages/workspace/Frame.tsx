import { useEffect, useMemo, useRef, useState } from 'react';
import type { DashboardData, LiveDashboard, PickedPart } from '@nanoos/shared';
import coastScript from '../../../frame-dist/coast3d.js?url';
import flintScript from '../../../frame-dist/flint.js?url';
import frameScript from '../../../frame-dist/frame.js?url';

// THE SEAL. The dashboard's code is written by a model, so it is treated as a stranger's:
//   sandbox="allow-scripts" and nothing else   no origin of its own, so no reading this page, its storage or the
//                                              sign-in; no pop-ups, no forms, no sending the page elsewhere
//   the policy below                           no network at all: only our own scripts, and pictures it draws itself
//   frame-src 'none' in index.html             the frame cannot be sent to another site either
// Never add allow-same-origin: with allow-scripts it undoes all of it.
// What the frame says is a stranger's word too: each message is checked here, and shown as plain text or a plain picture.
const SANDBOX = 'allow-scripts';
const [script, flint, coast] = [frameScript, flintScript, coastScript].map((path) => new URL(path, location.origin).href);
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${script} ${flint} ${coast} 'unsafe-eval'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; base-uri 'none'; form-action 'none'">
<meta name="DashboardFlint" content="${flint}"><meta name="DashboardCoast3d" content="${coast}">
</head><body><script src="${script}"></script></body></html>`;

interface Said { kind: string; id: number; problem?: unknown; part?: unknown; parts?: unknown; picture?: unknown }
export interface FramePart extends PickedPart { n: number }

const PICTURE = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]{100,200000}$/;
const PICTURE_AFTER_MS = 3500; // the charts have drawn themselves by then

function partOf(said: unknown): FramePart | null {
  const { n, kind, title, text } = (said ?? {}) as Record<string, unknown>;
  if (!Number.isInteger(n) || !['hero', 'panel', 'number', 'other'].includes(kind as string)) return null;
  return { n: n as number, kind: kind as FramePart['kind'], title: String(title ?? '').slice(0, 120) || 'A part', text: String(text ?? '').slice(0, 500) };
}

/** Rows as the dashboard's code expects them: one object per row. */
function rowsOf(data: DashboardData) {
  return Object.fromEntries(Object.entries(data.results).map(([name, result]) => [
    name, (result.rows ?? []).map((row) => Object.fromEntries((result.columns ?? []).map((column, i) => [column, row[i]]))),
  ]));
}

/** `onPick` lets the person pick a part to ask about, and `onPicture` asks for a small picture. Without them it only shows. */
export function Frame({ dashboard, data, onShown, onBroken, onPick, onParts, marked = null, onPicture }: {
  dashboard: LiveDashboard; data: DashboardData; onShown: () => void; onBroken: (problem: string) => void;
  onPick?: (part: FramePart) => void; onParts?: (parts: FramePart[]) => void; marked?: number | null; onPicture?: (picture: string) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const ready = useRef(false);
  const id = useRef(0);
  const [shown, setShown] = useState(false);
  const pick = Boolean(onPick);
  const show = useMemo(() => ({ kind: 'show', code: dashboard.code, data: rowsOf(data), pick }), [dashboard.code, data, pick]);
  const latest = useRef({ show, onShown, onBroken, onPick, onParts, onPicture });
  latest.current = { show, onShown, onBroken, onPick, onParts, onPicture };

  useEffect(() => {
    // "*" because a frame with no origin has no address to name. It goes to this frame's window and no other.
    const send = () => frame.current?.contentWindow?.postMessage({ ...latest.current.show, id: ++id.current }, '*');
    const hear = (event: MessageEvent<Said>) => {
      if (event.source !== frame.current?.contentWindow || typeof event.data !== 'object' || !event.data) return;
      const { kind, id: about, problem, part, parts, picture } = event.data;
      const to = latest.current;
      if (kind === 'ready') {
        ready.current = true;
        send();
      } else if (about === id.current) {
        if (kind === 'shown' || kind === 'broken') setShown(kind === 'shown');
        if (kind === 'shown') to.onShown();
        if (kind === 'broken') to.onBroken(String(problem ?? 'It did not say why.').slice(0, 600));
        const picked = kind === 'picked' && partOf(part);
        if (picked) to.onPick?.(picked);
        if (kind === 'parts' && Array.isArray(parts)) to.onParts?.(parts.slice(0, 60).map(partOf).filter((p) => p !== null));
        if (kind === 'picture' && typeof picture === 'string' && PICTURE.test(picture)) to.onPicture?.(picture);
      }
    };
    addEventListener('message', hear);
    if (ready.current) send();
    return () => removeEventListener('message', hear);
  }, [show]);

  useEffect(() => {
    if (shown) frame.current?.contentWindow?.postMessage({ kind: 'mark', n: marked }, '*');
  }, [shown, marked]);
  const wanted = shown && Boolean(onPicture);
  useEffect(() => {
    if (!wanted) return;
    const timer = setTimeout(() => frame.current?.contentWindow?.postMessage({ kind: 'picture' }, '*'), PICTURE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [wanted]);

  return <iframe ref={frame} className="ws-frame" title={`Dashboard: ${dashboard.title}`} sandbox={SANDBOX} srcDoc={PAGE} referrerPolicy="no-referrer" />;
}
