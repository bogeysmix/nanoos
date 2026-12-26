import { useMemo, useState } from 'react';
import { api, Button, Empty, ErrorNote, Loadable, useAction, useFetch, type Publication, type PublicationWall } from '@nanoos/shared';
import { AddPublication } from './AddPublication';
import { Cover, Drawn } from './Cover';

export const KINDS: Record<Publication['kind'], [one: string, many: string]> = {
  article: ['Article', 'Articles'],
  conference: ['Conference', 'Conferences'],
  thesis: ['Thesis', 'Theses'],
  dataset: ['Dataset', 'Datasets'],
  talk: ['Talk', 'Talks'],
  story: ['Story', 'Stories'],
};
const PEOPLE_SHOWN = 12;

/** "Roxanne J. Carini" and "Roxanne Carini" are one person: the first and the last word decide. */
function person(name: string) {
  const words = name.toLowerCase().replace(/,? (jr|sr)\.?$/, '').split(/\s+/);
  return `${words[0]} ${words.at(-1)}`;
}

/** Everybody the lead has written with, most often first. */
function colleagues(items: Publication[], lead: string) {
  const met = new Map<string, { key: string; name: string; count: number }>();
  for (const item of items) {
    if (!item.authors.some((name) => person(name) === person(lead))) continue;
    for (const name of item.authors) {
      const key = person(name);
      if (key === person(lead)) continue;
      const one = met.get(key) ?? { key, name, count: 0 };
      one.count += 1;
      met.set(key, one);
    }
  }
  return [...met.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function HallOfFame() {
  const { data, loading, error, reload } = useFetch<PublicationWall>('/admin/publications');
  return (
    <main className="page fame">
      <Loadable loading={loading} error={data ? null : error}>{data && <Wall wall={data} onChange={reload} />}</Loadable>
    </main>
  );
}

function Wall({ wall, onChange }: { wall: PublicationWall; onChange: () => void }) {
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<Publication['kind'] | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [words, setWords] = useState('');
  const [everyone, setEveryone] = useState(false);
  const action = useAction();
  const { up, down, people } = useMemo(() => {
    const shown = wall.publications.filter((item) => !item.hidden);
    return { up: shown, down: wall.publications.filter((item) => item.hidden), people: colleagues(shown, wall.lead) };
  }, [wall]);

  const wanted = words.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = up.filter((item) => {
    const text = `${item.title} ${item.authors.join(' ')} ${item.venue} ${item.year} ${item.summary}`.toLowerCase();
    return (!kind || item.kind === kind) && (!who || item.authors.some((name) => person(name) === who)) && wanted.every((word) => text.includes(word));
  });
  const move = async (item: Publication, hidden: boolean) => {
    if (await action.run(() => api.patch(`/admin/publications/${item.publicationId}`, { hidden }))) onChange();
  };
  const years = up.map((item) => item.year);
  const kinds = (Object.keys(KINDS) as Publication['kind'][]).filter((one) => up.some((item) => item.kind === one));

  return (
    <>
      <header className="fame-head">
        <Drawn id="the-hall" title="wave" />
        <div>
          <h1>Hall of fame</h1>
          <p>The published work of {wall.lead}, and everybody it was written with.</p>
          <dl>
            <div><dt>works</dt><dd>{up.length}</dd></div>
            <div><dt>co-authors</dt><dd>{people.length}</dd></div>
            {years.length > 0 && <div><dt>from first to latest</dt><dd>{Math.min(...years)}–{Math.max(...years)}</dd></div>}
          </dl>
          <Button onClick={() => setAdding(true)}>Add a publication</Button>
        </div>
      </header>

      {people.length > 0 && (
        <section className="fame-people" aria-label="Co-authors">
          <h2>Written with</h2>
          <div>
            {(everyone ? people : people.slice(0, PEOPLE_SHOWN)).map((one) => (
              <button key={one.key} type="button" aria-pressed={who === one.key} onClick={() => setWho(who === one.key ? null : one.key)}>
                {one.name}<span>{one.count}</span>
              </button>
            ))}
            {people.length > PEOPLE_SHOWN && <Button variant="quiet" onClick={() => setEveryone(!everyone)}>{everyone ? 'Show fewer' : `Show all ${people.length}`}</Button>}
          </div>
        </section>
      )}

      <div className="fame-filters">
        <input type="search" value={words} onChange={(e) => setWords(e.target.value)} placeholder="Search titles, people and findings" aria-label="Search the publications" />
        <div role="group" aria-label="Kind">
          <button type="button" aria-pressed={!kind} onClick={() => setKind(null)}>All</button>
          {kinds.map((one) => <button key={one} type="button" aria-pressed={kind === one} onClick={() => setKind(one)}>{KINDS[one][1]}</button>)}
        </div>
      </div>

      {action.error && <ErrorNote>{action.error}</ErrorNote>}
      <p className="visually-hidden" role="status">{found.length} shown</p>
      {found.length ? (
        <ul className="fame-wall">
          {found.map((item) => <Tile key={item.publicationId} item={item} lead={wall.lead} busy={action.busy} onTakeDown={() => move(item, true)} />)}
        </ul>
      ) : <Empty>Nothing here matches. Try fewer words, or choose All.</Empty>}

      {down.length > 0 && (
        <details className="fame-down">
          <summary>Taken down ({down.length})</summary>
          <ul>{down.map((item) => <li key={item.publicationId}><span>{item.title} ({item.year})</span><Button disabled={action.busy} onClick={() => move(item, false)}>Put back</Button></li>)}</ul>
        </details>
      )}
      <p className="muted prose">The AI in the workspace can read this list and answer from it. Pictures belong to their articles and are shown from the publisher's own site. The other covers are drawn for this page.</p>
      {adding && <AddPublication onClose={() => setAdding(false)} onAdded={() => { setAdding(false); onChange(); }} />}
    </>
  );
}

const AUTHORS_SHOWN = 6;

function Tile({ item, lead, busy, onTakeDown }: { item: Publication; lead: string; busy: boolean; onTakeDown: () => void }) {
  const at = item.authors.findIndex((name) => person(name) === person(lead));
  // A long list keeps its first names, and always the lead's.
  const shown = item.authors.length <= AUTHORS_SHOWN + 1 ? item.authors
    : item.authors.filter((_, i) => i < AUTHORS_SHOWN - (at >= AUTHORS_SHOWN ? 1 : 0) || i === at);
  const left = item.authors.length - shown.length;
  return (
    <li className="fame-tile">
      <div className="fame-cover"><Cover item={item} /><span>{KINDS[item.kind][0]}</span></div>
      <div className="fame-body">
        <span className="fame-year">{item.year}</span>
        <h3><a href={item.url} target="_blank" rel="noopener noreferrer">{item.title}</a></h3>
        <p className="fame-authors">
          {shown.map((name, i) => <span key={i}>{i > 0 && ', '}{person(name) === person(lead) ? <strong>{name}</strong> : name}</span>)}
          {left > 0 && ` and ${left} more`}
        </p>
        {item.venue && <p className="fame-venue">{item.venue}</p>}
        <details>
          <summary>{item.summary ? 'What it says' : 'More'}</summary>
          {item.summary && <p>{item.summary}</p>}
          {item.credit && <p className="muted">Picture: {item.credit}</p>}
          {item.addedBy && <p className="muted">Added by {item.addedBy}</p>}
          <Button variant="quiet" disabled={busy} onClick={onTakeDown}>Take down</Button>
        </details>
      </div>
    </li>
  );
}
