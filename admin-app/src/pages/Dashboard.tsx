import { Card, Loadable, SectionList, useFetch, type Summary } from '@nanoos/shared';

export function Dashboard() {
  const { data, loading, error } = useFetch<Summary>('/admin/summary');
  return (
    <main className="page">
      <h1>Overview</h1>
      <Loadable loading={loading} error={error}>
        {data && (
          <>
            <Card>
              <dl className="figures">
                <div><dt>Sections live, of {data.sections.length}</dt><dd>{data.sections.filter((s) => s.status === 'live').length}</dd></div>
                <div><dt>Active users, of {data.usersTotal}</dt><dd>{data.usersActive}</dd></div>
              </dl>
            </Card>
            <h2>Public site sections</h2>
            <SectionList sections={data.sections} />
          </>
        )}
      </Loadable>
    </main>
  );
}
