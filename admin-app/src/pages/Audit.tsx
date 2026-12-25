import { Card, Empty, formatDateTime, Loadable, useFetch, type AuditList } from '@nanoos/shared';

export function Audit() {
  const { data, loading, error } = useFetch<AuditList>('/admin/audit');
  return (
    <main className="page">
      <h1>Audit log</h1>
      <p className="muted">The newest 200 changes made in this console. Entries cannot be edited or deleted here.</p>
      <Card>
        <Loadable loading={loading} error={error}>
          {data?.entries.length ? (
            <div className="table-wrap">
              <table>
                <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Detail</th></tr></thead>
                <tbody>
                  {data.entries.map((entry) => (
                    <tr key={entry.auditId}>
                      <td data-label="When">{formatDateTime(entry.at)}</td>
                      <td data-label="Who">{entry.actorName}</td>
                      <td data-label="Action">{entry.action}</td>
                      <td data-label="Target">{entry.target}</td>
                      <td data-label="Detail" className="break">{JSON.stringify(entry.detail)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>Nothing has been changed yet.</Empty>
          )}
        </Loadable>
      </Card>
    </main>
  );
}
