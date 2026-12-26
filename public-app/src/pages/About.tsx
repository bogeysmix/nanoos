import { Loadable, NANOOS, SectionList, useFetch, UW, type Sections } from '@nanoos/shared';

export function About() {
  const sections = useFetch<Sections>('/public/sections');
  return (
    <div className="wrap prose">
      <h1>About this dashboard</h1>
      <p>It shows ocean conditions along the Pacific coast in plain language, with a chart or map for each and a note on where the data comes from. More is being added.</p>
      <p>
        <a href={NANOOS.url}>{NANOOS.short}</a> is the {NANOOS.long}, the Pacific Northwest part of the U.S. Integrated Ocean
        Observing System. The dashboard is being built with the <a href={UW.url}>{UW.long}</a>.
      </p>
      <h2>What the dashboard covers</h2>
      <Loadable loading={sections.loading} error={sections.error}>{sections.data && <SectionList sections={sections.data.sections} />}</Loadable>
      <h2>Where the data comes from</h2>
      <p>
        Water levels are from <a href="https://tidesandcurrents.noaa.gov">NOAA tide gauges</a>, glider temperatures from
        the <a href="https://gliders.ioos.us">IOOS glider archive</a>, and the Cha’Ba mooring from the {UW.long}.
        Waves and water temperature at the buoys are from the <a href="https://www.ndbc.noaa.gov">National Data Buoy Center</a> and
        the Coastal Data Information Program, and the maps of sea temperature (made by
        NASA’s Jet Propulsion Laboratory) and sea height from <a href="https://coastwatch.noaa.gov">NOAA CoastWatch</a>.
        The temperature since 1981 is NOAA’s OISST record, the flood days are from NOAA’s high tide flooding record, and the wave forecast is from NOAA’s wave model.
        Upwelling is <a href="https://upwell.pfeg.noaa.gov/erddap/griddap/erdCUTIdaily.html">NOAA’s CUTI index</a>, the plankton maps are made by Oregon State University from NASA’s Aqua satellite, and the estimate of toxic algae is the experimental C-HARM model, both served by NOAA CoastWatch.
        The weather comes from the buoys, shore stations and airports, and the forecast and warnings from the <a href="https://www.weather.gov">National Weather Service</a>.
        Buoys and weather are read every 20 minutes, warnings every 10, and the forecasts every few hours. Tide gauges, gliders, the mooring, the daily maps and toxic algae are checked every 6 hours, and slower records once a week.
        The beach cameras belong to <a href="https://webcoos.org">WebCOOS</a>, and their video comes straight from it. The buoy pictures are from NOAA’s <a href="https://www.ndbc.noaa.gov/buoycams.php">National Data Buoy Center</a>. We keep one photo an hour from each.
        The land and seafloor in the 3D coast are from the <a href="https://registry.opendata.aws/terrain-tiles/">Terrain Tiles</a> open
        data set, which draws on NOAA’s ETOPO1 and the U.S. Geological Survey’s elevation data.
      </p>
      <p className="notice">This is a draft site in development. Do not use it to make decisions about safety on or near the water.</p>
    </div>
  );
}
