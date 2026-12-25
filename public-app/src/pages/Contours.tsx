// Decoration only: lines that run along a coast the way depth contours do. They are drawn, not data.
const LINES = 13;

function contour(n: number): string {
  const points = Array.from({ length: 33 }, (_, i) => {
    const y = i * 20 - 20;
    const drift = 1 - n / LINES;
    const x = 40 + n * 44 + drift * (46 * Math.sin(y / 88 + 0.6) + 20 * Math.sin(y / 37 + n * 0.5)) + 14 * Math.sin(y / 140);
    return `${x.toFixed(1)} ${y}`;
  });
  return `M${points.join('L')}`;
}

export function Contours() {
  return (
    <svg viewBox="0 0 640 600" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
      {Array.from({ length: LINES }, (_, n) => (
        <path key={n} d={contour(n)} fill="none" stroke={n === LINES - 1 ? '#a62c47' : '#0088bd'} strokeWidth={n === LINES - 1 ? 3 : 1.4}
          strokeLinejoin="round" opacity={0.18 + (n / LINES) * 0.75} />
      ))}
    </svg>
  );
}
