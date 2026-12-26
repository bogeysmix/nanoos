import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { TideGauge } from '@nanoos/shared';
import { LEVEL_LIMIT, levelColor } from '../colors';
import { dayNumber, fit, isoDay, lengthOf, noonOf, timelinePath, type Period } from '../period';
import { dateMarks, dateRange } from '../units';
import { once } from '../usePeriod';
import { useWidth } from './useWidth';

type Grip = 'from' | 'to' | 'both';
interface Props { gauge: { id: string; name: string }; first: number; today: number; period: Period; onPeriod: (period: Period) => void }

const HEIGHT = 56;

/** Every day on record in one line, with the chosen period as a window on it. Drag the window, or one of its ends. */
export function Timeline({ gauge, first, today, period, onPeriod }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [draft, setDraft] = useState<Period | null>(null);
  const grab = useRef<{ grip: Grip; day: number; was: Period } | null>(null);
  const shown = draft ?? period;
  // The dates last chosen, which the page may not have caught up with when the second one is typed.
  const latest = useRef(period);
  useEffect(() => { latest.current = period; }, [period]);
  const days = today - first + 1;

  // Each day's highest hour against the prediction, as a bar up or down from the middle.
  useEffect(() => {
    let here = true;
    once<TideGauge>(timelinePath(gauge.id, first, today)).then((record) => {
      const pen = canvas.current?.getContext('2d');
      if (!here || !pen) return;
      pen.clearRect(0, 0, days, HEIGHT);
      const from = dayNumber(record.startAt) - first;
      const zero = HEIGHT * 0.7;
      (record.anomalyMax ?? record.anomaly).forEach((value, i) => {
        if (value === null) return;
        pen.fillStyle = `rgb(${levelColor(value).map(Math.round).join(' ')})`;
        const tall = Math.min(Math.abs(value) / (LEVEL_LIMIT * 1.4), 1) * (value > 0 ? zero : HEIGHT - zero);
        pen.fillRect(from + i, value > 0 ? zero - tall : zero, 1, Math.max(tall, 1));
      });
    }, () => {}); // the window still works on an empty line
    return () => { here = false; };
  }, [gauge.id, first, today]);

  const dayAt = (e: PointerEvent) => {
    const box = ref.current!.getBoundingClientRect();
    return first + ((e.clientX - box.left) / box.width) * days;
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const grip = (e.target as HTMLElement).dataset.grip as Grip | undefined;
    const day = dayAt(e);
    let was: Period = { from: period.from, to: period.to };
    if (!grip) { // somewhere else on the line: the window goes there
      was = slide(was, Math.round(day - (was.from + was.to + 1) / 2));
      setDraft(was);
    }
    grab.current = { grip: grip ?? 'both', day, was };
  };
  /** Moves a window without changing its length. */
  const slide = (p: Period, by: number): Period => {
    const kept = Math.min(Math.max(by, first - p.from), today - p.to);
    return { from: Math.max(p.from + kept, first), to: p.to + kept };
  };
  const move = (e: PointerEvent) => {
    const held = grab.current;
    if (!held) return;
    const by = Math.round(dayAt(e) - held.day);
    if (!by && !draft) return;
    setDraft(held.grip === 'both' ? slide(held.was, by)
      : held.grip === 'from' ? fit(Math.min(held.was.from + by, held.was.to - 2), held.was.to, first, today)
      : fit(held.was.from, Math.max(held.was.to + by, held.was.from + 2), first, today));
  };
  const up = () => {
    grab.current = null;
    if (draft) onPeriod(draft);
    setDraft(null);
  };
  const type = (which: 'from' | 'to', text: string) => {
    const day = Date.parse(`${text}T00:00:00Z`);
    if (!Number.isFinite(day) || dayNumber(day) < first || dayNumber(day) > today) return; // a date half typed
    const n = dayNumber(day);
    // An end moved past the other takes the other along, a month away.
    const { from, to } = latest.current;
    latest.current = which === 'from' ? fit(n, n > to ? n + 29 : to, first, today) : fit(n < from ? n - 29 : from, n, first, today);
    onPeriod(latest.current);
  };

  const at = (day: number) => `${((day - first) / days) * 100}%`;
  const marks = dateMarks(first * 86_400_000, today * 86_400_000, Math.max(width / 90, 2));
  return (
    <div className="timeline">
      <div className="timeline-head">
        <p><b>{dateRange(noonOf(shown.from), noonOf(shown.to))}</b> <span>{lengthOf(shown).toLocaleString('en-US')} days. Drag the window to see any time on record.</span></p>
        <div className="timeline-dates">
          <label>From <input type="date" min={isoDay(first)} max={isoDay(today)} value={isoDay(shown.from)} onChange={(e) => type('from', e.target.value)} /></label>
          <label>To <input type="date" min={isoDay(first)} max={isoDay(today)} value={isoDay(shown.to)} onChange={(e) => type('to', e.target.value)} /></label>
        </div>
      </div>
      <div className="timeline-line" ref={ref} aria-hidden="true" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { grab.current = null; setDraft(null); }}>
        <canvas ref={canvas} width={days} height={HEIGHT} />
        <div className="timeline-dim" style={{ left: 0, width: at(shown.from) }} />
        <div className="timeline-dim" style={{ left: at(shown.to + 1), right: 0 }} />
        <div className="timeline-window" data-grip="both" style={{ left: at(shown.from), width: at(first + lengthOf(shown)) }}>
          <i data-grip="from" /><i data-grip="to" />
        </div>
      </div>
      <div className="strip-dates" aria-hidden="true">
        {marks.map((m) => <span key={m.at} style={{ left: at(m.at / 86_400_000) }}>{m.text}</span>)}
      </div>
      <p className="timeline-note">Each bar is a day’s highest reading against the predicted tide at {gauge.name}.</p>
    </div>
  );
}
