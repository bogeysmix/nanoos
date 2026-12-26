import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Loadable, useFetch, type MapField, type MapLayer, type PlanktonPanel, type UpwellingPanel, type UpwellingStretch } from '@nanoos/shared';
import { DAY, growingSeasons, meanNear, stretchAt, thirdOf, type Against, type Growing } from '../analysis';
import { BarChart } from '../charts/BarChart';
import type { Area } from '../coast/areas';
import { mapPath } from '../coast/layers';
import { PLANKTON_LESS, PLANKTON_MORE } from '../colors';
import { More } from '../More';
import type { Spot } from '../place';
import { dateRange, day, month as shortMonth, monthAndYear, useUnits } from '../units';
import { once } from '../usePeriod';

const noon = (date: string) => `${date.slice(0, 10)}T20:00:00Z`;
const middle = (month: string) => `${month}-15T20:00:00Z`;
const RISING: Record<UpwellingStretch['latest']['against'], string> = { stronger: 'more strongly than usual', usual: 'about as strongly as usual', weaker: 'less strongly than usual' };
const PLANKTON: Record<Against, string> = { more: 'more plankton than in most years', usual: 'about the usual plankton', less: 'less plankton than in most years' };
const NEAR = 40; // km

interface Props { area: Area; place: Spot; layers: MapLayer[]; /** Shows a layer, or one of its maps, on the coast. */ onLayer: (id: string, date?: string) => void }

/** From wind to whales: how strongly deep water rose, whether plankton followed, and what is known to follow from that. */
export function Ecosystem({ area, place, layers, onLayer }: Props) {
  const upwelling = useFetch<UpwellingPanel>('/public/panels/upwelling');
  const plankton = useFetch<PlanktonPanel>('/public/panels/chlorophyll-since-2003');
  const rising = stretchAt(upwelling.data?.items ?? [], place.lat);
  const green = stretchAt(plankton.data?.items ?? [], place.lat);
  const seasons = useMemo(() => growingSeasons(green?.months ?? []), [green]);
  const season = rising && seasons.find((s) => s.year === Number(rising.seasonTo.slice(0, 4)));
  const grew = season ? thirdOf(seasons.map((s) => s.above), season.above) : null;
  const maps = layers.find((l) => l.id === 'chlorophyll-anomaly-monthly');
  const model = layers.find((l) => l.id === 'toxic-algae');
  return (
    <Loadable loading={upwelling.loading} error={upwelling.error}>
      {!rising ? <p className="empty">There is no upwelling record for this stretch of coast.</p> : (
        <>
          <div>
            <p className="verdict">
              Deep water rose {RISING[rising.latest.against]} off {rising.name} from {dateRange(noon(rising.seasonFrom), noon(rising.seasonTo))}{grew && `, ${rising.latest.against === 'stronger' && grew === 'less' || rising.latest.against === 'weaker' && grew === 'more' ? 'but' : 'and'} there was ${PLANKTON[grew]}`}
            </p>
            <p>
              Wind along the shore pushes the surface water out to sea, and cold water full of nutrients rises in its place. It is called upwelling, and it feeds the rest.
            </p>
            <ol className="links" aria-label="What follows from what"><li>Wind</li><li>Cold, rich water rises</li><li>Plankton grows</li><li>Fish, birds and whales eat</li></ol>
          </div>
          <section className="panel" id="upwelling"><h3>Is rich water rising?</h3><Rising stretch={rising} /></section>
          {green && green.months.length > 0 && (
            <section className="panel" id="plankton">
              <h3>Is there more plankton than normal?</h3>
              <Greener months={green.months} seasons={seasons} name={green.name} onMonth={maps && ((date) => onLayer(maps.id, date))} />
            </section>
          )}
          <div className="pair">
            <Aside id="toxic-algae" title={<>Toxic algae <span className="trial">Experimental</span></>}>
              <Toxic area={area} place={place} model={model} onMap={model && (() => onLayer(model.id))} />
            </Aside>
            <Aside id="marine-life" title="What it means for marine life">
              <ul>
                <li>Upwelling feeds plankton, plankton feeds krill and small fish, and those feed salmon, seabirds and whales. The earlier in spring it begins, the more the sea tends to produce. <a href="https://www.fisheries.noaa.gov/west-coast/science-data/local-physical-indicators">NOAA Fisheries on local ocean conditions</a></li>
                <li>Cold, rich coastal water generally means better feeding and survival for young salmon, and warm water the opposite. <a href="https://www.fisheries.noaa.gov/west-coast/science-data/local-physical-indicators">The same page</a></li>
                <li>More is not always better. Pulses of rich water early in 2025 may have helped drive a large toxic bloom, which limited crab fishing. <a href="https://www.fisheries.noaa.gov/feature-story/upwelling-fueled-productive-west-coast-ocean-holding-warm-waters-offshore-2025">NOAA Fisheries on 2025</a></li>
              </ul>
              <p className="source">These are general findings. The charts here do not say how many fish there are, or will be.</p>
            </Aside>
          </div>
        </>
      )}
    </Loadable>
  );
}

function Aside({ id, title, children }: { id: string; title: ReactNode; children: ReactNode }) {
  return <section className="panel aside" id={id}><h3>{title}</h3>{children}</section>;
}

/** One year of upwelling, month by month, against what is usual. */
function Rising({ stretch }: { stretch: UpwellingStretch }) {
  const units = useUnits();
  const years = [...new Set(stretch.months.map((m) => m.month.slice(0, 4)))].reverse();
  const [chosen, setChosen] = useState<string | null>(null);
  const year = chosen && years.includes(chosen) ? chosen : years[0]!;
  const shown = stretch.months.filter((m) => m.month.startsWith(year));
  const { season, normalSeason } = stretch.latest;
  const by = Math.round((season / normalSeason - 1) * 100);
  const names = stretch.latitudes.map((l) => `${l}°`);
  const usual = Array.from({ length: 12 }, (_, i) => stretch.months.find((m) => Number(m.month.slice(5)) === i + 1)!);
  const step = Math.ceil(stretch.seasons.length / 8);
  return (
    <>
      <div className="picker">
        <p className="reading">
          <b>{Math.abs(by) < 1 ? 'The same as usual' : `${Math.abs(by)}% ${by > 0 ? 'more' : 'less'} than usual`}</b> off {stretch.name}
          <span>From {dateRange(noon(stretch.seasonFrom), noon(stretch.seasonTo))}, the season when it matters most. NOAA’s newest number is from {day(noon(stretch.newestDataAt))}.</span>
        </p>
        <label>Year<select value={year} onChange={(e) => setChosen(e.target.value)}>{years.map((y) => <option key={y}>{y}</option>)}</select></label>
      </div>
      <figure className="alone">
        <figcaption><p>Average upwelling in each month, in {units.system === 'us' ? 'cubic feet a second for each foot of coast' : 'cubic metres a second for each metre of coast'}. Above zero, deep water is rising. Below zero, surface water is pushed down.</p></figcaption>
        <BarChart label={`Upwelling by month in ${year} off ${stretch.name}, against the 1991 to 2020 average`} height={280}
          legend={[{ name: year, color: '#1f7bab' }, { name: 'Usual, 1991 to 2020', color: '#17364f', line: true }]}
          bars={usual.map((u, i) => {
            const m = shown.find((s) => Number(s.month.slice(5)) === i + 1);
            return {
              title: monthAndYear(middle(`${year}-${u.month.slice(5)}`)), mark: u.normal, parts: [{ value: m?.upwelling ?? 0, color: '#1f7bab' }],
              lines: [m ? units.formatRising(m.upwelling) : 'Not published yet', `Usual: ${units.formatRising(u.normal)}`, ...(m && m.days < 28 ? [`From ${m.days} days`] : [])],
            };
          })}
          ticks={usual.map((u, i) => ({ at: i, text: shortMonth(middle(u.month)) }))} yTicks={units.risingTicks} formatTick={units.formatRisingTick} />
      </figure>
      <More label="Every season since 1988, and where this comes from">
        <figure className="alone">
          <figcaption><h4>Each year from {dateRange(noon(`${years[0]}${stretch.seasonFrom.slice(4)}`), noon(`${years[0]}${stretch.seasonTo.slice(4)}`)).replace(/, \d{4}$/, '')}</h4><p>The line is the average of 1991 to 2020.</p></figcaption>
          <BarChart label={`Upwelling season by season off ${stretch.name}`} height={240}
            bars={stretch.seasons.map((s) => ({ title: String(s.year), mark: normalSeason, parts: [{ value: s.upwelling, color: '#1f7bab' }], lines: [units.formatRising(s.upwelling)] }))}
            ticks={stretch.seasons.flatMap((s, i) => (i % step === 0 ? [{ at: i, text: String(s.year) }] : []))} yTicks={units.risingTicks} formatTick={units.formatRisingTick} />
        </figure>
        <p className="source">
          <b><a href="https://upwell.pfeg.noaa.gov/erddap/griddap/erdCUTIdaily.html">NOAA’s Coastal Upwelling Transport Index</a></b> (<a href="https://doi.org/10.1029/2018JC014187">Jacox and others, 2018</a>), daily since 1988,
          at {names.length > 1 ? `${names[0]} to ${names.at(-1)} north, averaged` : `${names[0]} north, which is as far north as it goes`}. It is worked out from ocean models and winds, not measured in the water, and NOAA adds to it every few weeks or months.
          “Usual” in the sentence at the top is the middle third of the seasons from 1991 to 2020.
        </p>
      </More>
    </>
  );
}

/** Plankton near the shore against normal, a bar for every month since 2003. */
function Greener({ months, seasons, name, onMonth }: { months: PlanktonPanel['items'][number]['months']; seasons: Growing[]; name: string; onMonth?: (date: string) => void }) {
  const last = months.at(-1)!;
  const said = (v: number) => (v === 0 ? 'Normal' : `${Math.abs(v).toFixed(2)} mg/m³ ${v > 0 ? 'more' : 'less'} than normal`);
  const winter = [11, 12, 1, 2].includes(Number(last.month.slice(5)));
  // Months without a map leave a gap, so that the years stay evenly spaced.
  const [first, end] = [months[0]!, last].map((m) => Number(m.month.slice(0, 4)) * 12 + Number(m.month.slice(5)) - 1) as [number, number];
  const all = Array.from({ length: end - first + 1 }, (_, i) => `${Math.floor((first + i) / 12)}-${String(((first + i) % 12) + 1).padStart(2, '0')}`);
  const have = new Map(months.map((m) => [m.month, m]));
  const season = seasons.at(-1);
  const typical = Math.round((seasons.reduce((sum, s) => sum + s.above, 0) / seasons.length) * 100);
  const more = Math.round((season ?? last).above * 100);
  return (
    <>
      <p className="reading">
        <b>{more}% of the water had more than normal</b> near the shore of {name} {season ? `from April to September ${season.year}` : `in ${monthAndYear(middle(last.month))}`}
        <span>
          {season && seasons.length >= 10 && `In a typical year since ${seasons[0]!.year} it is ${typical}%. `}
          {season && `Averaged over ${season.months === 6 ? 'the season' : `${season.months} of its 6 months, all there is a map for`}. In the newest map, ${monthAndYear(middle(last.month))}, it was ${Math.round(last.above * 100)}%.`}
          {winter && ' In winter, clouds leave the satellite few clear days, so give that map little weight.'}
        </span>
      </p>
      <figure className="alone">
        <figcaption><p>Each bar is a month since {monthAndYear(middle(months[0]!.month))}: more plankton than normal goes up, less goes down, in milligrams of chlorophyll per cubic metre.{onMonth && ' Choose one to see it on the map.'}</p></figcaption>
        <BarChart label={`Monthly plankton against normal off ${name}`} height={240}
          bars={all.map((month) => {
            const m = have.get(month);
            return { title: monthAndYear(middle(month)), parts: [{ value: m?.anomaly ?? 0, color: (m?.anomaly ?? 0) < 0 ? PLANKTON_LESS : PLANKTON_MORE }], lines: m ? [said(m.anomaly), `${Math.round(m.above * 100)}% of the water had more`] : ['No map for this month'] };
          })}
          ticks={all.flatMap((m, i) => (m.endsWith('-01') && Number(m.slice(0, 4)) % 5 === 0 ? [{ at: i, text: m.slice(0, 4) }] : []))}
          yTicks={[-4, -3, -2, -1, -0.5, 0, 0.5, 1, 2, 3, 4, 6, 8]} formatTick={(v) => (v ? `${v > 0 ? '+' : '−'}${Math.abs(v)}` : 'normal')}
          onPick={onMonth && ((i) => onMonth(`${all[i]}-01`))} />
      </figure>
      <More label="Where this comes from">
        <p className="source">
          <b><a href="https://coastwatch.pfeg.noaa.gov/erddap/griddap/osu2ChlaAnom.html">Oregon State University’s chlorophyll maps</a></b>, from NASA’s Aqua satellite, which reads plankton from the color of the water.
          The bars are the middle value of the water within about 40 km of the shore. Normal is the average from July 2002 to June 2013 for the same time of year. Its makers call it highly experimental and meant for marine scientists,
          so read it as a hint. It counts every kind of plankton, toxic ones too. Some months have no map. The sentence at the top compares April to September with the same months of every year since 2003.
        </p>
      </More>
    </>
  );
}

/** What the model says near the place, where it reaches. The official closures always, because no model can say what is safe to eat. */
function Toxic({ area, place, model, onMap }: { area: Area; place: Spot; model: MapLayer | undefined; onMap?: () => void }) {
  const units = useUnits();
  const date = model?.dates.at(-1);
  const [found, setFound] = useState<{ key: string; chance: number | null } | null>(null);
  const key = `${date} ${place.id}`;
  const fresh = !!date && Date.now() - Date.parse(noon(date)) < 7 * DAY;
  useEffect(() => {
    if (!model || !date) return;
    let here = true;
    once<MapField>(mapPath(model.id, date, area.box)).then((field) => { if (here) setFound({ key, chance: meanNear(field, place, NEAR) }); }, () => {});
    return () => { here = false; };
  }, [model, date, area, key]);
  const chance = found?.key === key ? found.chance : null;
  return (
    <>
      <p>Some algae make domoic acid, a toxin that builds up in shellfish and crab. It can make people very ill, and has killed seabirds and marine mammals (<a href="https://oceanservice.noaa.gov/news/sep15/westcoast-habs.html">NOAA on the 2015 bloom</a>).</p>
      {!model ? <p>No forecast model covers this part of the coast: it stops off southern Oregon.</p>
        : !fresh ? <p>The model for California has not reported {date ? `since ${day(noon(date))}` : 'yet'}.</p>
          : chance !== null && (
            <p className="reading">
              <b>{Math.round(chance * 100)}% chance</b> that algae near {place.name} hold the toxin
              <span>A model’s estimate for {day(noon(date))}, averaged within {units.formatDistance(NEAR)}. It is not a measurement, and a low number does not mean that shellfish are safe.</span>
            </p>
          )}
      {onMap && <div className="switch"><button type="button" onClick={onMap}>Show it on the map</button></div>}
      <p><b>Before you gather or eat shellfish, check the state’s official closures:</b></p>
      <ul>
        <li><a href="https://doh.wa.gov/shellfishsafety">Washington Department of Health</a>, 1-800-562-5632</li>
        <li><a href="https://oregon.gov/ODA/programs/FoodSafety/Shellfish/Pages/ShellfishClosures.aspx">Oregon Department of Agriculture</a>, 1-800-448-2474</li>
        <li><a href="https://www.cdph.ca.gov/Programs/OPA/Pages/Shellfish-Advisories.aspx">California Department of Public Health</a>, 1-800-553-4133</li>
      </ul>
      {model && <p className="source"><b><a href="https://coastwatch.pfeg.noaa.gov/erddap/griddap/wvcharmV4_0day.html">C-HARM v4</a></b>, an experimental model served by NOAA CoastWatch.</p>}
    </>
  );
}
