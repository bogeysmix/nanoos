export interface Point { second: number; value: number }

/** One reading over the length of a session, as points or as a line. */
export function Track({ title, points, span, format, least, line = false }: {
  title: string; points: Point[]; span: number; format: (value: number) => string;
  /** The scale always reaches this far, so a calm sea doesn't look wild. */
  least: number; line?: boolean;
}) {
  if (points.length < 2) return <div className="track"><h3>{title}</h3><p className="muted">Too few to draw.</p></div>;
  const top = Math.max(least, ...points.map((p) => p.value)) * 1.08;
  const y = (value: number) => 100 - (value / top) * 92;
  const x = (second: number) => Math.min(100, (second / span) * 100);
  const every = span > 1200 ? 300 : span > 400 ? 120 : 60;
  const times = Array.from({ length: Math.floor(span / every) + 1 }, (_, i) => i * every);
  return (
    <div className="track">
      <h3>{title}</h3>
      <div className="track-plot">
        <span className="track-scale" aria-hidden="true"><i style={{ top: `${y(top / 1.08)}%` }}>{format(top / 1.08)}</i><i style={{ top: '100%' }}>{format(0)}</i></span>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`${title}: ${points.length} readings, at most ${format(Math.max(...points.map((p) => p.value)))}`}>
          <path className="track-rule" d={`M0 ${y(top / 1.08)}H100M0 100H100`} />
          {line
            ? <polyline points={points.map((p) => `${x(p.second)},${y(p.value)}`).join(' ')} />
            : points.map((p, i) => <path key={i} className="track-dot" d={`M${x(p.second)} ${y(p.value)}h0`} />)}
        </svg>
      </div>
      <div className="track-times" aria-hidden="true">{times.map((t) => <span key={t} style={{ left: `${x(t)}%` }}>{t / 60} min</span>)}</div>
    </div>
  );
}
