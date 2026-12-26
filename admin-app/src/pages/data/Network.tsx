import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button, Empty, Loadable, useFetch, type Network as Held, type NetworkLink, type NetworkNode } from '@nanoos/shared';
import { DataTabs } from './DataTabs';
import { count, day, pageOf, photos, short, size } from './format';
import { COLORS, Scene, shortName, type View } from './networkScene';
import './network.css';

type Kind = NetworkNode['kind'];
const KINDS: { kind: Kind; one: string; many: string }[] = [
  { kind: 'provider', one: 'Provider', many: 'Providers' },
  { kind: 'source', one: 'Data source', many: 'Data sources' },
  { kind: 'station', one: 'Station', many: 'Stations' },
  { kind: 'measure', one: 'What is measured', many: 'What is measured' },
  { kind: 'dashboard', one: 'Dashboard', many: 'Dashboards' },
  { kind: 'site', one: 'What visitors see', many: 'Public site' },
];

/** All the data as a picture: who provides it, where it is measured, what it measures, and what uses it. */
export function Network() {
  const { data, loading, error } = useFetch<Held>('/admin/network');
  return (
    <main className="page net-page">
      <h1>Data</h1>
      <DataTabs />
      <Loadable loading={loading} error={error}>
        {data && (data.nodes.length ? <Diagram held={data} /> : <Empty>Nothing has been collected yet. The first collection runs overnight.</Empty>)}
      </Loadable>
    </main>
  );
}

interface Neighbour { node: NetworkNode; link: NetworkLink }

function Diagram({ held }: { held: Held }) {
  const [params, setParams] = useSearchParams();
  const canvas = useRef<HTMLCanvasElement>(null);
  const side = useRef<HTMLElement>(null);
  const scene = useRef<Scene | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const nodes = useMemo(() => new Map(held.nodes.map((node) => [node.id, node])), [held]);
  const around = useMemo(() => {
    const found = new Map<string, Neighbour[]>(held.nodes.map((node) => [node.id, []]));
    for (const link of held.links) {
      found.get(link.start)?.push({ node: nodes.get(link.end)!, link });
      found.get(link.end)?.push({ node: nodes.get(link.start)!, link });
    }
    return found;
  }, [held, nodes]);
  const view: View = params.get('view') === 'coast' ? 'coast' : 'web';
  const chosen = nodes.get(params.get('point') ?? '') ?? null;

  const change = (name: string, value: string | null) => setParams((now) => {
    const next = new URLSearchParams(now);
    if (value) next.set(name, value); else next.delete(name);
    return next;
  }, { replace: true });
  const choose = (id: string | null) => change('point', id);
  const latest = useRef(choose);
  latest.current = choose;

  const opensWith = useRef(view);
  opensWith.current = view;
  useEffect(() => {
    const made = new Scene(canvas.current!, held.nodes, held.links, opensWith.current, { hover: setHovered, choose: (id) => latest.current(id) });
    scene.current = made;
    return () => made.destroy();
  }, [held]);
  useEffect(() => scene.current?.show(view), [view]);
  useEffect(() => scene.current?.hide(hidden), [hidden, held]);
  const shown = chosen?.id ?? hovered;
  useEffect(() => scene.current?.light(shown, shown ? reach(nodes.get(shown)!, around) : null), [shown, nodes, around, held]);

  const toggle = (kind: string) => setHidden((now) => {
    const next = new Set(now);
    if (!next.delete(kind)) next.add(kind);
    return next;
  });
  const total = (kind: Kind) => held.nodes.filter((node) => node.kind === kind).length;

  return (
    <div className="net">
      <div className="net-stage">
        <canvas ref={canvas} role="img" aria-label={`Network of ${count(total('source'), 'data source')} and ${count(total('station'), 'station')}. The list beside it holds the same points and links.`} />
        <div className="net-views" role="group" aria-label="Arrange by">
          <button type="button" aria-pressed={view === 'web'} onClick={() => change('view', null)}>By connection</button>
          <button type="button" aria-pressed={view === 'coast'} onClick={() => change('view', 'coast')}>Along the coast</button>
        </div>
        <div className="net-zoom">
          <button type="button" aria-label="Zoom in" onClick={() => scene.current?.zoomBy(1.5)}>+</button>
          <button type="button" aria-label="Zoom out" onClick={() => scene.current?.zoomBy(1 / 1.5)}>−</button>
          <button type="button" onClick={() => scene.current?.fit(true)}>Show all</button>
        </div>
        {chosen && <button type="button" className="net-more" onClick={() => side.current?.scrollIntoView({ behavior: 'smooth' })}><Mark kind={chosen.kind} measures={chosen.measures} /><span>{shortName(chosen)}</span><b>Details</b></button>}
        <ul className="net-key" aria-label="Show or hide">
          {KINDS.filter(({ kind }) => total(kind)).map(({ kind, many }) => (
            <li key={kind}><button type="button" aria-pressed={!hidden.has(kind)} onClick={() => toggle(kind)}><Mark kind={kind} />{many}</button></li>
          ))}
        </ul>
      </div>
      <aside ref={side} className="net-side" aria-live="polite">
        {chosen ? <About key={chosen.id} node={chosen} around={around.get(chosen.id)!} choose={choose} /> : <Start held={held} choose={choose} />}
      </aside>
    </div>
  );
}

/** What lights up with a point: everything on its way from provider to use, and never the whole picture. */
function reach(node: NetworkNode, around: Map<string, Neighbour[]>): Set<string> {
  const lit = new Set([node.id]);
  const add = (from: string, kinds: Kind[]) => around.get(from)!.filter((n) => n.link.kind !== 'near' && kinds.includes(n.node.kind)).map((n) => { lit.add(n.node.id); return n.node.id; });
  if (node.kind === 'source') add(node.id, ['provider', 'station', 'measure', 'dashboard', 'site']);
  else if (node.kind === 'station') {
    add(node.id, ['source']).forEach((source) => add(source, ['provider']));
    around.get(node.id)!.filter((n) => n.link.kind === 'near').forEach((n) => lit.add(n.node.id));
  } else {
    add(node.id, ['source']).forEach((source) => {
      add(source, node.kind === 'provider' ? ['measure', 'dashboard', 'site'] : ['provider']);
      if (node.kind === 'dashboard' || node.kind === 'site') return;
      around.get(source)!.filter((n) => n.node.kind === 'station' && (node.kind === 'provider' || n.node.measures?.includes(node.measures![0]!))).forEach((n) => lit.add(n.node.id));
    });
  }
  return lit;
}

function Mark({ kind, measures = [] }: { kind: Kind; measures?: string[] }) {
  const colors = measures.length ? measures.map((name) => COLORS[name] ?? 'var(--ink-soft)') : ['var(--mark)'];
  const slices = colors.map((color, i) => `${color} ${(i / colors.length) * 100}% ${((i + 1) / colors.length) * 100}%`).join(', ');
  return <i className={`net-mark net-${kind}`} style={kind === 'provider' ? undefined : { background: colors.length > 1 ? `conic-gradient(${slices})` : colors[0] }} aria-hidden="true" />;
}

// ---------- The words beside the picture ----------
function Start({ held, choose }: { held: Held; choose: (id: string) => void }) {
  const [words, setWords] = useState('');
  const wanted = words.trim().toLowerCase();
  const found = wanted ? held.nodes.filter((node) => node.name.toLowerCase().includes(wanted)) : held.nodes.filter((node) => node.kind === 'source' || node.kind === 'measure');
  return (
    <>
      <div className="net-title"><h2>How the data connects</h2></div>
      <p className="muted">Choose a point to see where its data comes from, what is measured there and what uses it.</p>
      <input type="search" aria-label="Find a source, station or provider" placeholder="Find a source, station or provider" value={words} onChange={(e) => setWords(e.target.value)} />
      {found.length === 0 && <p className="muted">Nothing has that in its name.</p>}
      <Groups nodes={found.map((node) => ({ node }))} choose={choose} />
    </>
  );
}

function Groups({ nodes, choose }: { nodes: { node: NetworkNode; note?: string }[]; choose: (id: string) => void }) {
  return (
    <>
      {KINDS.map(({ kind, many }) => {
        const those = nodes.filter(({ node }) => node.kind === kind);
        return those.length > 0 && (
          <section key={kind} className="net-group">
            <h3>{many}{those.length > 1 && <span className="muted"> {those.length}</span>}</h3>
            <ul>{those.map(({ node, note }) => (
              <li key={node.id}><button type="button" onClick={() => choose(node.id)}><Mark kind={kind} measures={node.measures} /><span>{shortName(node)}{note && <small className="muted">{note}</small>}</span></button></li>
            ))}</ul>
          </section>
        );
      })}
    </>
  );
}

function About({ node, around, choose }: { node: NetworkNode; around: Neighbour[]; choose: (id: string | null) => void }) {
  const linked = around.filter((n) => n.link.kind !== 'near').map(({ node: other }) => ({ node: other }));
  const near = around.filter((n) => n.link.kind === 'near').sort((a, b) => a.link.km! - b.link.km!)
    .map(({ node: other, link }) => ({ node: other, note: link.same ? 'At the same place' : `${Math.round(link.km!)} km away` }));
  const facts = [
    node.since && node.until && `${day(node.since)} to ${day(node.until)}`,
    node.readings ? `${short(node.readings)} values in the past year` : '',
    node.mapDays ? count(node.mapDays, 'daily map') : '',
    node.photos ? photos(node.photos, node.hidden) : '',
    node.bytes ? size(node.bytes) : '',
  ].filter(Boolean);
  const measures = around.length && node.kind === 'station' && !node.measures?.length && !node.readings && !node.photos;
  return (
    <>
      <div className="net-title">
        <Mark kind={node.kind} measures={node.measures} />
        <h2>{node.name}</h2>
        <Button className="net-close" aria-label="Back to everything" onClick={() => choose(null)}>×</Button>
      </div>
      <p className="muted">{KINDS.find((one) => one.kind === node.kind)!.one}{node.kind === 'station' && node.measures?.length ? `. Measures ${node.measures.map((name) => NAMES[name] ?? name).join(' and ')}.` : ''}</p>
      {node.about && <p>{node.about}</p>}
      {facts.length > 0 && <p>{facts.join(', ')}</p>}
      {measures ? <p className="muted">No readings are kept for it.</p> : null}
      <p className="net-open">
        {node.file && <Link to={pageOf(node.file)}>Open its files</Link>}
        {node.workspace && <Link to={`/workspace/${encodeURIComponent(node.workspace)}`}>Open the dashboard</Link>}
        {node.url && <a href={node.url} target="_blank" rel="noopener noreferrer">Visit the provider</a>}
      </p>
      <Groups nodes={linked} choose={choose} />
      {near.length > 0 && <div className="net-near"><h3>Close by, from another source</h3><Nearby nodes={near} choose={choose} /></div>}
    </>
  );
}

const NAMES: Record<string, string> = { temperature: 'water temperature', waves: 'waves', level: 'water level', weather: 'the weather' };

function Nearby({ nodes, choose }: { nodes: { node: NetworkNode; note: string }[]; choose: (id: string) => void }) {
  return (
    <ul>{nodes.map(({ node, note }) => (
      <li key={node.id}><button type="button" onClick={() => choose(node.id)}><Mark kind="station" measures={node.measures} /><span>{node.name}<small className="muted">{note}</small></span></button></li>
    ))}</ul>
  );
}
