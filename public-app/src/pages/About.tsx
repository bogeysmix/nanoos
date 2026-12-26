import { NANOOS, UW } from '@nanoos/shared';

export function About() {
  return (
    <div className="wrap prose">
      <h1>About this dashboard</h1>
      <p>It shows coastal ocean conditions for Washington and Oregon in plain language, with a chart or map for each and a note on where the data comes from. More is being added.</p>
      <p>
        <a href={NANOOS.url}>{NANOOS.short}</a> is the {NANOOS.long}, the Pacific Northwest part of the U.S. Integrated Ocean
        Observing System. The dashboard is being built with the <a href={UW.url}>{UW.long}</a>.
      </p>
      <h2>Where the data comes from</h2>
      <p>
        Water levels are from <a href="https://tidesandcurrents.noaa.gov">NOAA tide gauges</a>, glider temperatures from
        the <a href="https://gliders.ioos.us">IOOS glider archive</a>, and the Cha’Ba mooring from the {UW.long}. They are collected once a day.
        The land and seafloor in the 3D coast are from the <a href="https://registry.opendata.aws/terrain-tiles/">Terrain Tiles</a> open
        data set, which draws on NOAA’s ETOPO1 and the U.S. Geological Survey’s elevation data.
      </p>
      <p className="notice">This is a draft site in development. Do not use it to make decisions about safety on or near the water.</p>
    </div>
  );
}
