import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { api, Button, Empty, ErrorNote, formatDateTime, Loadable, useAction, useFetch, type FileFolder, type FileLink, type FolderEntry } from '@nanoos/shared';
import { count, keyOf, pageOf, size } from './format';
import { FileInside } from './FileInside';
import { DataTabs } from './DataTabs';

const SHOWN = 200;

/** Steps through the data bucket: folders, then files, then what is inside a file. The address is the place. */
export function Files() {
  const key = keyOf(useLocation().pathname);
  return (
    <main className="page">
      <h1>Data</h1>
      <DataTabs />
      <Trail path={key} />
      {key === '' || key.endsWith('/') ? <Folder path={key} /> : <File path={key} />}
    </main>
  );
}

function Trail({ path }: { path: string }) {
  const parts = path.split('/').filter(Boolean);
  return (
    <nav className="trail" aria-label="Where you are">
      <ol>
        <li>{parts.length ? <Link to={pageOf('')}>All files</Link> : <strong aria-current="page">All files</strong>}</li>
        {parts.map((part, n) => (
          <li key={n}>{n === parts.length - 1 ? <strong aria-current="page">{part}</strong> : <Link to={pageOf(`${parts.slice(0, n + 1).join('/')}/`)}>{part}</Link>}</li>
        ))}
      </ol>
    </nav>
  );
}

// ---------- A folder ----------
type By = 'name' | 'bytes' | 'modified';
const dated = (entries: FolderEntry[]) => entries.length > 0 && entries.every((entry) => /^\d{4}-\d\d/.test(entry.name));

function sorted(entries: FolderEntry[], by: By, down: boolean) {
  const order = (a: FolderEntry, b: FolderEntry) => (by === 'bytes' ? a.bytes - b.bytes : a[by].localeCompare(b[by], undefined, { numeric: true }));
  return [...entries].sort((a, b) => Number(b.folder) - Number(a.folder) || (down ? -1 : 1) * order(a, b));
}
/** The order a folder opens in: the newest day or month on top. */
const usual = (entries: FolderEntry[]) => sorted(entries, 'name', dated(entries));

function Folder({ path }: { path: string }) {
  const { data, loading, error } = useFetch<FileFolder>(`/admin/files?in=${encodeURIComponent(path)}`);
  return <Loadable loading={loading || (!error && data?.key !== path)} error={error}>{data && <Entries key={data.key} folder={data} />}</Loadable>;
}

function Entries({ folder }: { folder: FileFolder }) {
  const [words, setWords] = useState('');
  const [order, setOrder] = useState<{ by: By; down: boolean } | null>(null);
  const [shown, setShown] = useState(SHOWN);
  const wanted = words.trim().toLowerCase();
  const matching = folder.entries.filter((entry) => `${entry.name} ${entry.label ?? ''}`.toLowerCase().includes(wanted));
  const rows = order ? sorted(matching, order.by, order.down) : usual(matching);
  const now = order ?? { by: 'name' as By, down: dated(folder.entries) };
  const head = (by: By, text: string) => (
    <th className={`files-${by}`} aria-sort={now.by === by ? (now.down ? 'descending' : 'ascending') : undefined}>
      <button type="button" onClick={() => setOrder({ by, down: now.by === by ? !now.down : by !== 'name' })}>{text}{now.by === by && <span aria-hidden="true">{now.down ? ' ↓' : ' ↑'}</span>}</button>
    </th>
  );
  const files = folder.entries.reduce((sum, entry) => sum + entry.files, 0);
  const bytes = folder.entries.reduce((sum, entry) => sum + entry.bytes, 0);
  return (
    <>
      {folder.about && <p className="notice">{folder.about}</p>}
      <div className="files-bar">
        <input type="search" aria-label="Find in this folder" placeholder="Find in this folder" value={words} onChange={(e) => { setWords(e.target.value); setShown(SHOWN); }} />
        <span className="muted">{count(files, 'file')}, {size(bytes)}</span>
      </div>
      {rows.length === 0 ? <Empty>{folder.entries.length ? 'Nothing here has that in its name.' : 'Nothing has been collected yet. The first collection runs overnight.'}</Empty> : (
        <section className="card files">
          <table>
            <thead><tr>{head('name', 'Name')}{head('bytes', 'Size')}{head('modified', 'Saved')}</tr></thead>
            <tbody>
              {rows.slice(0, shown).map((entry) => (
                <tr key={entry.key}>
                  <td className="files-name">
                    <Link to={pageOf(entry.key)}><Icon folder={entry.folder} /><span>{entry.name}</span></Link>
                    {entry.label && <span className="muted">{entry.label}</span>}
                  </td>
                  <td className="files-bytes">{size(entry.bytes)}{entry.folder && <span className="muted">{count(entry.files, 'file')}</span>}</td>
                  <td className="files-modified">{formatDateTime(entry.modified)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > shown && <Button onClick={() => setShown(shown + SHOWN)}>Show {Math.min(SHOWN, rows.length - shown)} more of {rows.length.toLocaleString()}</Button>}
        </section>
      )}
    </>
  );
}

function Icon({ folder }: { folder: boolean }) {
  return (
    <svg className={folder ? 'icon-folder' : 'icon-file'} width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      {folder ? <path d="M2 4.5h5.5l2 2H18v10H2z" /> : <path d="M4.5 2.5h7l4 4v11h-11zM11.5 2.5v4h4" />}
    </svg>
  );
}

// ---------- A file ----------
function File({ path }: { path: string }) {
  const inside = path.slice(0, path.lastIndexOf('/') + 1);
  const { search } = useLocation();
  const siblings = useFetch<FileFolder>(`/admin/files?in=${encodeURIComponent(inside)}`);
  const saving = useAction();
  const files = siblings.data?.key === inside ? sorted(siblings.data.entries, 'name', false).filter((entry) => !entry.folder) : [];
  const at = files.findIndex((entry) => entry.key === path);
  const entry = files[at];
  const save = () => saving.run(async () => {
    const { url } = await api.get<FileLink>(`/admin/files/link?key=${encodeURIComponent(path)}`);
    Object.assign(document.createElement('a'), { href: url, download: path.slice(inside.length) }).click();
  });
  // The next file opens at the same place inside it, so one station or list can be followed from file to file.
  const step = (to: FolderEntry | undefined, text: string) => (to
    ? <Link className="btn" to={{ pathname: pageOf(to.key), search }} title={to.label ? `${to.name}, ${to.label}` : to.name}>{text}</Link>
    : <span className="btn" aria-disabled="true">{text}</span>);
  return (
    <>
      <div className="files-bar">
        <p className="muted">
          {entry?.label && <strong>{entry.label}. </strong>}
          {entry && `${size(entry.bytes)}, saved ${formatDateTime(entry.modified)}`}
        </p>
        <div className="files-tools">
          {files.length > 1 && <>{step(files[at - 1], 'Previous')}<span className="muted">{at + 1} of {files.length.toLocaleString()}</span>{step(files[at + 1], 'Next')}</>}
          <Button variant="primary" onClick={save} disabled={saving.busy}>Download</Button>
        </div>
      </div>
      {saving.error && <ErrorNote>{saving.error}</ErrorNote>}
      <FileInside path={path} />
    </>
  );
}
