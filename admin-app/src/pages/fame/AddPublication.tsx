import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, Button, ErrorNote, Field, useAction, type NewPublication, type PublicationDraft } from '@nanoos/shared';
import { Cover } from './Cover';
import { KINDS } from './HallOfFame';

type Filled = Omit<PublicationDraft, 'note' | 'authors' | 'year'> & { authors: string; year: string };

/** Paste a link, check what was found, put it up. */
export function AddPublication({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [link, setLink] = useState('');
  const [form, setForm] = useState<Filled | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const action = useAction();
  useEffect(() => box.current?.showModal(), []);

  const look = (event: FormEvent) => {
    event.preventDefault();
    action.run(async () => {
      const { note: missing, ...found } = await api.post<PublicationDraft>('/admin/publications/lookup', { link });
      setForm({ ...found, authors: found.authors.join('\n'), year: found.year ? String(found.year) : '' });
      setNote(missing ?? null);
    });
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!form) return;
    const body: NewPublication = {
      ...form, year: Number(form.year), picture: form.picture || null, doi: form.doi || null,
      authors: form.authors.split('\n').map((name) => name.trim()).filter(Boolean),
    };
    if (await action.run(() => api.post('/admin/publications', body))) onAdded();
  };
  const set = (change: Partial<Filled>) => setForm((now) => now && { ...now, ...change });

  return (
    <dialog ref={box} className="fame-add" onClose={onClose} aria-labelledby="fame-add-title">
      <h2 id="fame-add-title">Add a publication</h2>
      {!form ? (
        <form className="stack" onSubmit={look}>
          <Field label="Link or DOI" hint="The page of an article, thesis, talk or dataset. We look up the rest.">
            <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://doi.org/10.…" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={1000} minLength={4} required />
          </Field>
          {action.error && <ErrorNote>{action.error}</ErrorNote>}
          <div className="fame-add-foot">
            <Button onClick={() => box.current?.close()}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={action.busy}>{action.busy ? 'Looking it up…' : 'Look it up'}</Button>
          </div>
        </form>
      ) : (
        <form className="stack" onSubmit={save}>
          <p className={note ? 'notice' : 'muted'}>{note ?? 'This is what we found. Check it before you put it up.'}</p>
          <div className="fame-cover"><Cover key={form.picture ?? ''} item={{ ...form, publicationId: 'preview', authors: [], year: 0 }} /></div>
          {form.picture && <Button variant="quiet" onClick={() => set({ picture: null })}>Use a drawn cover instead</Button>}
          <Field label="Title"><textarea rows={2} value={form.title} maxLength={400} onChange={(e) => set({ title: e.target.value })} required /></Field>
          <Field label="Authors" hint="One on each line."><textarea rows={4} value={form.authors} onChange={(e) => set({ authors: e.target.value })} required /></Field>
          <div className="fame-add-pair">
            <Field label="Year"><input type="number" inputMode="numeric" min={1900} max={2100} value={form.year} onChange={(e) => set({ year: e.target.value })} required /></Field>
            <Field label="Kind">
              <select value={form.kind} onChange={(e) => set({ kind: e.target.value as Filled['kind'] })}>
                {Object.entries(KINDS).map(([kind, [one]]) => <option key={kind} value={kind}>{one}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Journal, meeting or publisher"><input value={form.venue} maxLength={200} onChange={(e) => set({ venue: e.target.value })} /></Field>
          <Field label="What it says" hint="A few sentences in your own words. The AI in the workspace reads this."><textarea rows={4} value={form.summary} maxLength={3000} onChange={(e) => set({ summary: e.target.value })} /></Field>
          {action.error && <ErrorNote>{action.error}</ErrorNote>}
          <div className="fame-add-foot">
            <Button onClick={() => { setForm(null); setNote(null); }}>Back</Button>
            <Button type="submit" variant="primary" disabled={action.busy}>{action.busy ? 'Adding…' : 'Put it up'}</Button>
          </div>
        </form>
      )}
    </dialog>
  );
}
