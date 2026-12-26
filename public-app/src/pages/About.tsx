import { NANOOS, UW } from '@nanoos/shared';

export function About() {
  return (
    <div className="wrap prose">
      <h1>About this dashboard</h1>
      <p>It will show coastal ocean conditions for Washington and Oregon in plain language, with a chart or map for each and a note on where the data comes from.</p>
      <p>
        <a href={NANOOS.url}>{NANOOS.short}</a> is the {NANOOS.long}, the Pacific Northwest part of the U.S. Integrated Ocean
        Observing System. The dashboard is being built with the <a href={UW.url}>{UW.long}</a>.
      </p>
      <p className="notice">This is a draft site in development. Do not use it to make decisions about safety on or near the water.</p>
    </div>
  );
}
