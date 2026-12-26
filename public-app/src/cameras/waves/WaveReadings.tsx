import { clock, day, useUnits } from '../../units';
import { breakingDepth, PAPERS, power, type Paper } from './insights';
import { WINDOW, type View } from './track';
import type { Seen } from './watch';

/** What the traced waves add up to. Counting and timing are measured in the video; heights are estimates and say so. */
export function WaveReadings({ seen, view, live, filmed, camera }: { seen: Seen; view: View; live: boolean; filmed: number; camera: string }) {
  const units = useUnits();
  const measured = view.height !== null;
  const range = (metres: number) => {
    const [low, high] = [metres * (1 - view.heightError), metres * (1 + view.heightError)].map(units.formatWave);
    return low === high ? `About ${low}` : `${low!.split(' ')[0]} to ${high}`;
  };
  const minutes = Math.floor(seen.watched / 60);
  const items: [string, string | null, string][] = [
    ['Wave fronts in view', seen.watched > 3 ? String(seen.crests) : null, 'Counted now'],
    ['Time between breaking waves', seen.between === null ? null : `${Math.round(seen.between)} seconds`, seen.between === null ? (live ? 'Needs a few minutes of video' : 'Needs live video') : 'Timed at fixed spots'],
    ['Speed toward the beach', seen.speed === null ? null : `About ${units.formatWind(seen.speed)}`, !view.zoom ? 'This view has no horizon to measure from' : seen.speed === null ? 'Waiting for more waves' : 'Estimate, middle of all waves'],
    ['White water', seen.white === null ? null : `${Math.round(seen.white * 100)}%`, 'Share of the surf that is foam'],
    ['Height of breaking fronts', seen.height === null ? null : range(seen.height),
      !measured ? 'This view has no horizon to measure from' : seen.height !== null ? 'Estimate, highest third' : seen.watched > 5 && !seen.level ? 'The horizon can’t be made out' : 'Waiting for more waves'],
  ];
  return (
    <section className="waves" aria-label="Waves traced in the video">
      <h3>{live ? `Traced in the live video${minutes ? `, last ${minutes === 1 ? 'minute' : `${minutes} minutes`}` : ''}` : `Traced in the last video, ${day(filmed)}, ${clock(filmed)}`}</h3>
      <dl className="cam-near">
        {items.map(([name, value, note]) => (
          <div key={name}><dt>{name}</dt><dd><b>{value ?? '–'}</b><span>{note}</span></dd></div>
        ))}
      </dl>
      <Insights seen={seen} />
      {live && measured && <Points seen={seen} />}
      <details>
        <summary>How the waves are traced</summary>
        <p>Your browser follows the white front of each breaking wave as it moves toward the beach. Yellow lines are waves whose height could be estimated as they started to break. Blue lines are followed only.</p>
        {measured && <p>Heights and speeds come from how tall a front looks and how far it moves, against its distance below the horizon. They also need the camera’s own height and zoom, which are themselves estimates. None of it has been checked against instruments, so expect numbers to be a third off, or more. Waves near the beach are usually lower than out at the buoys, because the largest have already broken.</p>}
        {live && seen.waves.length > 0 && <button type="button" onClick={() => save(seen, camera)}>Save these waves as a table (CSV)</button>}
      </details>
    </section>
  );
}

/** What the numbers mean, each with the paper the finding comes from. */
function Insights({ seen }: { seen: Seen }) {
  const units = useUnits();
  const { height, speed, white } = seen;
  const notes: [string, string, Paper][] = [];
  if (height !== null) {
    const [least, most] = breakingDepth(height).map(units.formatWave);
    notes.push([least === most ? `They break in about ${least} of water` : `They break in ${least!.split(' ')[0]} to ${most} of water`,
      'At Duck, North Carolina, waves started to break when they were 63 to 81% as tall as the water was deep. This applies that to the heights traced here.', PAPERS.depth]);
  }
  if (height !== null && speed !== null) {
    const kilowatts = power(height, speed);
    notes.push([`About ${kilowatts < 10 ? kilowatts.toFixed(1) : Math.round(kilowatts)} kW in every meter of wave`,
      'The power these waves bring to the beach, from their height and speed by standard wave theory. At Duck, breaking used up 40 to 69% of the energy that arrived.', PAPERS.energy]);
  } else if (white !== null && seen.watched > 5) {
    notes.push([`${Math.round(white * 100)}% of the surf is white`, 'Foam marks where waves give up their energy. At Duck, breaking used up 40 to 69% of the energy that arrived.', PAPERS.energy]);
  }
  if (seen.watched > 5) {
    notes.push(['Pictures can measure waves', 'A trained neural network read wave height from ordinary beach pictures to within about 11 cm (4 in). The tracing here is simpler and rougher.', PAPERS.gauging]);
  }
  if (!notes.length) return null;
  return (
    <div className="waves-notes">
      <h3>What research says about waves like these</h3>
      <ul>
        {notes.map(([title, text, paper]) => (
          <li key={paper.url}><b>{title}</b><p>{text}</p><a href={paper.url} target="_blank" rel="noreferrer" title={paper.title}>{paper.cite}</a></li>
        ))}
      </ul>
    </div>
  );
}

/** Every wave with a height, as a point, over the last ten minutes. */
function Points({ seen }: { seen: Seen }) {
  const units = useUnits();
  const waves = seen.waves.filter((w) => w.height !== null);
  if (waves.length < 3) return null;
  const now = Math.max(...seen.waves.map((w) => w.time));
  const highest = Math.max(1, ...waves.map((w) => w.height!)) * 1.1;
  const span = Math.max(60, Math.min(WINDOW, seen.watched)) * 1000;
  const y = (metres: number) => 130 - (metres / highest) * 120;
  const step = units.system === 'us' ? (highest > 3 ? 5 : 2) / 3.28084 : highest > 2 ? 1 : 0.5;
  const ticks = Array.from({ length: Math.floor(highest / step) + 1 }, (_, i) => i * step);
  return (
    <svg className="waves-chart" role="img" aria-label={`${waves.length} estimated wave heights, up to ${units.formatWave(Math.max(...waves.map((w) => w.height!)))}`}>
      {ticks.map((t) => <g key={t}><line x1="48" x2="100%" y1={y(t)} y2={y(t)} /><text x="0" y={y(t) + 4}>{units.formatWave(t)}</text></g>)}
      <svg x="52" width="calc(100% - 60px)" height="150" overflow="visible">
        {waves.map((w) => <circle key={w.id} cx={`${Math.max(0, 100 - ((now - w.time) / span) * 100)}%`} cy={y(w.height!)} r="3.5" opacity="0.8"><title>{`${units.formatWave(w.height!)}, ${clock(w.time)}`}</title></circle>)}
        <text x="100%" y="148" textAnchor="end">Now</text>
        <text x="0" y="148">{Math.round(span / 60_000)} min ago</text>
      </svg>
    </svg>
  );
}

function save(seen: Seen, camera: string) {
  const rows = seen.waves.map((w) => `${new Date(w.time).toISOString()},${camera},${w.height === null ? '' : w.height.toFixed(2)},${w.speed === null ? '' : w.speed.toFixed(2)}`);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([['time_utc,camera,estimated_height_m,estimated_speed_m_per_s', ...rows].join('\n')], { type: 'text/csv' }));
  link.download = `waves-${camera}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
