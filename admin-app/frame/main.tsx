// What runs inside the sealed frame: it is handed a dashboard's code and data by the page around it, and draws them.
//
// THE CODE IS WRITTEN BY A MODEL, SO NOTHING HERE TRUSTS IT. The frame has no origin of its own (src/pages/
// workspace/Frame.tsx sets the sandbox), so it cannot read the console's page, its storage or the sign-in, and its
// content policy lets it reach no network. All it can do is draw, and tell the page a few things in plain words: "shown"
// or "broken", which part was picked, and a small picture of itself. The page believes none of it (Frame.tsx).
import * as React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { createRoot } from 'react-dom/client';
import * as d3 from 'd3';
import * as recharts from 'recharts';
import { transform } from 'sucrase';
import bodyFont from '@fontsource-variable/open-sans/files/open-sans-latin-wght-normal.woff2?inline';
import headFont from '@fontsource-variable/encode-sans/files/encode-sans-latin-wght-normal.woff2?inline';
import * as kit from './kit';
import css from './frame.css?inline';
import { offerParts, parts, type Part } from './parts';
import { picture } from './picture';

interface Show {
  kind: 'show';
  id: number;
  code: string;
  data: Record<string, Record<string, unknown>[]>;
  pick: boolean; // the person may pick a part to ask about
}
type Asked = Show | { kind: 'mark'; n: number | null } | { kind: 'picture' };

const MODULES: Record<string, unknown> = { react: React, kit, recharts, d3 };
// flint.tsx and coast3d.tsx are built apart and draw with this same React: two would not understand each other.
Object.assign(globalThis, { FrameReact: React, FrameJsx: jsxRuntime });
let showing = 0;
const tell = (message: { kind: 'ready' | 'shown' | 'broken' | 'parts' | 'picked' | 'picture'; problem?: string; parts?: Part[]; part?: Part; picture?: string }) =>
  parent.postMessage({ ...message, id: showing }, '*'); // it says nothing worth hiding, and a frame with no origin cannot name one
const broken = (problem: unknown) =>
  tell({ kind: 'broken', problem: (problem instanceof Error ? `${problem.name}: ${problem.message}` : String(problem)).slice(0, 600) });

function compile(code: string): React.ComponentType<{ data: Show['data'] }> {
  const script = transform(code, { transforms: ['jsx', 'typescript', 'imports'], production: true }).code;
  const module = { exports: {} as Record<string, unknown> };
  const require = (name: string) => {
    if (!Object.hasOwn(MODULES, name)) throw new Error(`'${name}' cannot be imported. Only ${Object.keys(MODULES).join(', ')} can.`);
    return MODULES[name];
  };
  new Function('require', 'module', 'exports', 'React', script)(require, module, module.exports, React);
  if (typeof module.exports.default !== 'function') throw new Error('The code does not export default a component.');
  return module.exports.default as React.ComponentType<{ data: Show['data'] }>;
}

class Catch extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(problem: unknown) {
    broken(problem);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function Shown({ children }: { children: React.ReactNode }) {
  React.useEffect(() => {
    tell({ kind: 'shown' });
    const soon = setTimeout(() => tell({ kind: 'parts', parts: parts() }), 600);
    return () => clearTimeout(soon);
  }, []);
  return <>{children}</>;
}

const style = document.createElement('style');
style.textContent = `
@font-face { font-family: 'Open Sans Variable'; src: url(${bodyFont}) format('woff2'); font-weight: 300 800; }
@font-face { font-family: 'Encode Sans Variable'; src: url(${headFont}) format('woff2'); font-weight: 100 900; }
${css}`;
document.head.append(style);
const root = createRoot(document.body.appendChild(document.createElement('div')), { onUncaughtError: broken });

const offered = offerParts((part) => tell({ kind: 'picked', part }));

addEventListener('error', (event) => broken(event.error ?? event.message));
addEventListener('unhandledrejection', (event) => broken(event.reason));
addEventListener('message', (event: MessageEvent<Asked>) => {
  if (event.source !== parent || !event.data) return;
  if (event.data.kind === 'mark') return offered.mark(event.data.n);
  if (event.data.kind === 'picture') return void picture().then((made) => made && tell({ kind: 'picture', picture: made }), () => {});
  if (event.data.kind !== 'show') return;
  offered.offer(event.data.pick);
  showing = event.data.id;
  try {
    const Dashboard = compile(event.data.code);
    root.render(<Catch key={showing}><Shown><Dashboard data={event.data.data} /></Shown></Catch>);
  } catch (problem) {
    root.render(null);
    broken(problem);
  }
});
tell({ kind: 'ready' });
