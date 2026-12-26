import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, Button, Empty, ErrorNote, Field, Loadable, useAction, useFetch, type User, type UserList, type WorkspaceView } from '@nanoos/shared';
import { NAME_LETTERS, standing } from './people';

const SEARCH_FROM = 8; // people, before a box to search them is worth its room

/** Share, for the owner of a workspace. Says how many people it is shared with, and whether it has a public link. */
export function ShareButton({ space, onChanged }: { space: WorkspaceView; onChanged: (space: WorkspaceView) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const count = space.sharedWith?.length ?? 0;
  return (
    <>
      <button type="button" className="share-open" onClick={() => { setOpen(true); dialog.current?.showModal(); }}>
        Share{count > 0 && <span className="share-count" aria-label={`, shared with ${count}`}>{count}</span>}
        {space.publicLink && <span className="share-count">Public</span>}
      </button>
      <dialog ref={dialog} className="share" aria-labelledby="share-title" onClose={() => setOpen(false)}
        onClick={(event) => event.target === dialog.current && dialog.current?.close()}>
        {open && <Sharing space={space} onChanged={onChanged} onDone={() => dialog.current?.close()} />}
      </dialog>
    </>
  );
}

function Sharing({ space, onChanged, onDone }: { space: WorkspaceView; onChanged: (space: WorkspaceView) => void; onDone: () => void }) {
  const users = useFetch<UserList>('/admin/users');
  const action = useAction();
  const [find, setFind] = useState('');
  const [inviting, setInviting] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const sharedWith = space.sharedWith ?? [];
  // Somebody who is disabled stays on the list while it is still shared with them, so it can be taken back.
  const viewers = users.data?.users.filter((user) => user.role === 'viewer' && (user.status === 'active' || sharedWith.includes(user.userId))) ?? [];
  const wanted = find.trim().toLowerCase();
  const shown = viewers.filter((user) => `${user.name} ${user.email}`.toLowerCase().includes(wanted));

  const share = async (userId: string, shared: boolean) =>
    onChanged(await api.post<WorkspaceView>(`/admin/workspaces/${space.workspaceId}/share`, { userId, shared }));
  const invite = (name: string, email: string) => action.run(async () => {
    const user = await api.post<User>('/admin/users', { name, email });
    users.reload();
    setInviting(false);
    await share(user.userId, true);
    setSaid(user.invitedAt ? `Shared with ${user.name}. An invitation is on its way to ${user.email}.`
      : `Shared with ${user.name}, but the email could not be sent. Try again from the People page.`);
  });
  const publish = (on: boolean) => action.run(async () => {
    setSaid(null);
    onChanged(await api.post<WorkspaceView>(`/admin/workspaces/${space.workspaceId}/link`, { on }));
  });

  return (
    <div className="share-body">
      <header>
        <h2 id="share-title">Share “{space.title}”</h2>
        <p className="muted">Everyone sees the dashboard as it is now, with new data every day. They never see the chat, and they cannot change anything.</p>
      </header>
      {action.error && <ErrorNote>{action.error}</ErrorNote>}
      {said && <p className="notice" role="status">{said}</p>}
      <h3>People who sign in</h3>
      <Loadable loading={users.loading} error={users.data ? null : users.error}>
        {viewers.length >= SEARCH_FROM && <input type="search" aria-label="Find somebody" placeholder="Find somebody" value={find} onChange={(e) => setFind(e.target.value)} />}
        {viewers.length > 0 ? (
          <ul className="share-people">
            {shown.map((user) => (
              <li key={user.userId}>
                <label>
                  <span className="person"><strong>{user.name}</strong><span className="muted">{user.email}{standing(user).label !== 'Active' && `, ${standing(user).label.toLowerCase()}`}</span></span>
                  <input type="checkbox" role="switch" checked={sharedWith.includes(user.userId)} disabled={action.busy}
                    onChange={(e) => { const on = e.target.checked; setSaid(null); action.run(() => share(user.userId, on)); }} />
                </label>
              </li>
            ))}
            {shown.length === 0 && <li><Empty>Nobody matches.</Empty></li>}
          </ul>
        ) : !inviting && <Empty>Nobody has been invited yet. Invite the first person below.</Empty>}
        {inviting ? <Invite busy={action.busy} onInvite={invite} onCancel={() => setInviting(false)} />
          : (
            <div className="person-actions">
              <Button onClick={() => { setSaid(null); setInviting(true); }}>Invite somebody new</Button>
              <CopyLink address={`${location.origin}/workspace/${space.workspaceId}`}>Copy link for them</CopyLink>
            </div>
          )}
      </Loadable>
      <h3>Anyone with the link</h3>
      <div className="share-public">
        <label>
          <span className="person"><strong>Public link</strong><span className="muted">{space.publicLink ? 'On. Whoever has it can open the dashboard without signing in. Turning it off ends this address for good.' : 'Off. Turn it on to show the dashboard to anyone, without a sign-in.'}</span></span>
          <input type="checkbox" role="switch" checked={Boolean(space.publicLink)} disabled={action.busy} onChange={(e) => publish(e.target.checked)} />
        </label>
        {space.publicLink && (
          <div>
            <input readOnly aria-label="Address of the public link" value={publicAddress(space.publicLink)} onFocus={(e) => e.target.select()} />
            <CopyLink address={publicAddress(space.publicLink)}>Copy</CopyLink>
          </div>
        )}
      </div>
      <footer>
        <Button variant="primary" onClick={onDone}>Done</Button>
      </footer>
    </div>
  );
}

const publicAddress = (link: string) => `${(import.meta.env.VITE_PUBLIC_URL || '').replace(/\/$/, '')}/shared/${link}`;

function CopyLink({ address, children }: { address: string; children: ReactNode }) {
  const [state, setState] = useState<'ready' | 'copied' | 'refused'>('ready');
  const copy = async () => {
    setState(await navigator.clipboard.writeText(address).then(() => 'copied' as const, () => 'refused' as const));
    setTimeout(() => setState('ready'), 2000);
  };
  return <Button onClick={copy}>{state === 'copied' ? 'Copied' : state === 'refused' ? 'Could not copy' : children}</Button>;
}

function Invite({ busy, onInvite, onCancel }: { busy: boolean; onInvite: (name: string, email: string) => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onInvite(name, email.trim());
  };
  return (
    <form className="share-invite" onSubmit={submit}>
      <Field label="Name"><input value={name} maxLength={NAME_LETTERS} onChange={(e) => setName(e.target.value)} autoComplete="off" required autoFocus /></Field>
      <Field label="Email"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" required /></Field>
      <div>
        <Button variant="quiet" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={busy}>{busy ? 'Sending…' : 'Invite and share'}</Button>
      </div>
    </form>
  );
}
