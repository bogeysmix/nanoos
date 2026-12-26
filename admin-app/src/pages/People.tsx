import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api, Button, Card, ErrorNote, Field, formatDateTime, Loadable, Pill, useAction, useFetch, type User, type UserList, type WorkspaceList } from '@nanoos/shared';
import { useAuth } from '@nanoos/shared/auth';
import { NAME_LETTERS, standing } from './share/people';

const TITLES_SHOWN = 3;

export function People() {
  const { me } = useAuth();
  const users = useFetch<UserList>('/admin/users');
  const spaces = useFetch<WorkspaceList>('/admin/workspaces');
  const action = useAction();
  const [said, setSaid] = useState<string | null>(null);

  const run = async (work: () => Promise<string | null>) => {
    setSaid(null);
    if (await action.run(async () => setSaid(await work()))) users.reload();
  };
  const toggle = (user: User) => run(async () => {
    await api.patch(`/admin/users/${user.userId}`, { status: user.status === 'active' ? 'disabled' : 'active' });
    return null;
  });
  const again = (user: User) => run(async () => {
    const sent = await api.post<User>(`/admin/users/${user.userId}/invitation`);
    return sent.invitedAt ? `A new invitation is on its way to ${sent.email}.` : `The email to ${sent.email} could not be sent. Try again tomorrow.`;
  });

  return (
    <main className="page">
      <h1>People</h1>
      <p className="muted prose">Invite somebody and they get an email with a temporary password. They can only look, and only at the workspaces that are shared with them. They cannot ask the AI anything or change anything.</p>
      <InviteForm onInvited={(user) => {
        setSaid(user.invitedAt ? `An invitation is on its way to ${user.email}. Now open a workspace and choose Share to show it to them.`
          : `${user.name} has an account, but the email could not be sent. Choose Send again in a while.`);
        users.reload();
      }} />
      {said && <p className="notice" role="status">{said}</p>}
      {action.error && <ErrorNote>{action.error}</ErrorNote>}
      <Card>
        <Loadable loading={users.loading} error={users.data ? null : users.error}>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Can see</th><th>Status</th><th>Access</th></tr></thead>
              <tbody>
                {users.data?.users.map((user) => {
                  const now = standing(user);
                  const seen = spaces.data?.workspaces.filter((row) => row.sharedWith?.includes(user.userId)) ?? [];
                  return (
                    <tr key={user.userId}>
                      <td data-label="Name"><span className="person"><strong>{user.name}{user.userId === me.userId && ' (you)'}</strong><span className="muted">{user.email}</span></span></td>
                      <td data-label="Can see">
                        {user.role === 'admin' ? 'Everything, and can make workspaces' : seen.length === 0 ? <span className="muted">Nothing yet</span> : (
                          <span className="person">
                            {seen.slice(0, TITLES_SHOWN).map((row) => <Link key={row.workspaceId} to={`/workspace/${row.workspaceId}`}>{row.title}</Link>)}
                            {seen.length > TITLES_SHOWN && <span className="muted">and {seen.length - TITLES_SHOWN} more</span>}
                          </span>
                        )}
                      </td>
                      <td data-label="Status"><span className="person"><Pill tone={now.tone}>{now.label}</Pill>{now.waiting && user.invitedAt && <small className="muted">sent {formatDateTime(user.invitedAt)}</small>}</span></td>
                      <td data-label="Access">
                        {user.userId !== me.userId && (
                          <span className="person-actions">
                            {now.waiting && user.role === 'viewer' && <Button disabled={action.busy} onClick={() => again(user)}>Send again</Button>}
                            <Button disabled={action.busy} onClick={() => toggle(user)}>{user.status === 'active' ? 'Disable' : 'Enable'}</Button>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Loadable>
      </Card>
    </main>
  );
}

function InviteForm({ onInvited }: { onInvited: (user: User) => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const action = useAction();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    await action.run(async () => {
      onInvited(await api.post<User>('/admin/users', { name, email: email.trim() }));
      setName('');
      setEmail('');
    });
  };
  return (
    <Card title="Invite somebody">
      <form className="invite" onSubmit={submit}>
        <Field label="Name"><input value={name} maxLength={NAME_LETTERS} onChange={(e) => setName(e.target.value)} autoComplete="off" required /></Field>
        <Field label="Email"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" required /></Field>
        <Button type="submit" variant="primary" disabled={action.busy}>{action.busy ? 'Sending…' : 'Send invitation'}</Button>
      </form>
      {action.error && <ErrorNote>{action.error}</ErrorNote>}
    </Card>
  );
}
