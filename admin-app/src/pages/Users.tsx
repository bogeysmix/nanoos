import { api, Button, Card, ErrorNote, Loadable, Pill, useAction, useFetch, type User, type UserList } from '@nanoos/shared';
import { useAuth } from '@nanoos/shared/auth';

export function Users() {
  const { me } = useAuth();
  const users = useFetch<UserList>('/admin/users');
  const action = useAction();

  const toggle = async (user: User) => {
    const status = user.status === 'active' ? 'disabled' : 'active';
    if (await action.run(() => api.patch(`/admin/users/${user.userId}`, { status }))) users.reload();
  };

  return (
    <main className="page">
      <h1>Users</h1>
      <p className="muted">Everyone who can sign in to this console. The public site has no accounts.</p>
      {action.error && <ErrorNote>{action.error}</ErrorNote>}
      <Card>
        <Loadable loading={users.loading} error={users.error}>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Email</th><th>Status</th><th>Access</th></tr></thead>
              <tbody>
                {users.data?.users.map((user) => (
                  <tr key={user.userId}>
                    <td data-label="Name"><span><strong>{user.name}</strong>{user.userId === me.userId && ' (you)'}</span></td>
                    <td data-label="Email">{user.email}</td>
                    <td data-label="Status"><Pill tone={user.status === 'active' ? 'ok' : 'danger'}>{user.status === 'active' ? 'Active' : 'Disabled'}</Pill></td>
                    <td data-label="Access">
                      {user.userId !== me.userId && (
                        <Button disabled={action.busy} onClick={() => toggle(user)}>{user.status === 'active' ? 'Disable' : 'Enable'}</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Loadable>
      </Card>
    </main>
  );
}
