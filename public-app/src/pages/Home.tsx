import { Loadable, SectionList, useFetch, type Sections } from '@nanoos/shared';
import { Contours } from './Contours';

export function Home() {
  const { data, loading, error } = useFetch<Sections>('/public/sections');
  return (
    <>
      <section className="hero">
        <Contours />
        <div>
          <h1>Coastal ocean conditions for Washington and Oregon</h1>
          <p>One place to see how the ocean off our coast compares with a normal year. We are building it now, so there is no live data here yet.</p>
        </div>
      </section>
      <div className="wrap">
        <h2>What the dashboard will cover</h2>
        <Loadable loading={loading} error={error}>
          {data && <SectionList sections={data.sections} />}
        </Loadable>
      </div>
    </>
  );
}
