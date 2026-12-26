import { useCallback, useMemo, useState } from 'react';
import { useParams } from 'react-router';
import { CoBrand, ErrorNote, Loadable, useFetch, type DashboardData, type LiveDashboard, type SharedDashboard as Shared } from '@nanoos/shared';
// The console's own sealed frame, so that a dashboard is never shown anywhere without the seal. It knows nothing
// of the console or its sign-in. `npm run build` here builds the script it needs first.
import { Frame } from '../../../admin-app/src/pages/workspace/Frame';

/** What a public link opens: one dashboard and nothing else (handlers/dashboards.py). */
export function SharedDashboard() {
  const { link = '' } = useParams();
  const { data, loading, error } = useFetch<Shared>(`/public/dashboards/${encodeURIComponent(link)}`);
  return (
    <div className="shared-dashboard">
      {/* These stay out of search engines, also after the site is launched. */}
      <meta name="robots" content="noindex" />
      <CoBrand link />
      <main>
        <Loadable loading={loading} error={error && (/no dashboard/i.test(error) ? 'There is no dashboard at this address. Its owner may have turned the link off.' : error)}>
          {data && <Open shared={data} />}
        </Loadable>
      </main>
    </div>
  );
}

function Open({ shared }: { shared: Shared }) {
  const [broken, setBroken] = useState(false);
  const dashboard = useMemo<LiveDashboard>(() => ({ turnId: 'shared', title: shared.title, summary: '', code: shared.code, queries: [] }), [shared]);
  const data = useMemo<DashboardData>(() => ({
    turnId: 'shared',
    results: Object.fromEntries(Object.entries(shared.results).map(([name, { columns, rows }]) => [name, { columns, rows }])),
  }), [shared]);
  const onShown = useCallback(() => setBroken(false), []);
  const onBroken = useCallback(() => setBroken(true), []);
  return (
    <>
      <title>{shared.title}</title>
      {broken && <ErrorNote>This dashboard could not be displayed.</ErrorNote>}
      {Object.values(shared.results).some((result) => result.problem) && <ErrorNote>Some of the data could not be read, so parts of this dashboard may be empty.</ErrorNote>}
      <Frame dashboard={dashboard} data={data} onShown={onShown} onBroken={onBroken} />
    </>
  );
}
