# The main page

The Conditions page reads the three files the [data pipeline](data-pipeline.md) makes. Everything on it is worked
out in the visitor's browser.

| Part | Where |
|---|---|
| What the page says in words, and how a glider's record is cut into crossings | `public-app/src/analysis.ts` |
| The 3D coast | `public-app/src/coast/` |
| The areas a visitor can switch between | `public-app/src/coast/areas.ts` |
| The period a visitor looks at, and what the API is asked for it | `public-app/src/period.ts`, `usePeriod.ts` |
| The period along the coast, which is also the time slider | `public-app/src/charts/CoastStrip.tsx` |
| The menu that stays in view: the chosen place, and the parts of the page | `public-app/src/PageMenu.tsx`, `place.ts` |
| Every day on record, with a window to drag | `public-app/src/charts/Timeline.tsx` |
| The choice of ocean, wind, air temperature, pressure or visibility | `public-app/src/weather.ts`, `coast/MeasureBar.tsx` |
| Gauge, glider, mooring and weather panels, and the warnings | `public-app/src/panels/` |
| The cameras page: a map to hop from camera to camera, one big screen, saved photos, nearest instruments | `public-app/src/pages/Cameras.tsx`, `public-app/src/cameras/` |
| Laying two photos over each other, `/cameras/compare` | `public-app/src/pages/Compare.tsx`, `shared/src/photos/` (the console uses the same parts) |
| Tracing the waves in a beach camera's video, and recording them with visitors | `public-app/src/cameras/waves/`, `handlers/wave_sessions.py` |
| Feet and °F, or metric. Times are always Pacific | `public-app/src/units.tsx` |

## Rules it keeps

- **Sentences come from the data.** The headline and the facts beside it are chosen by `analysis.ts`. Never type a
  number or a date into the page.
- **"Above" at a tide gauge means above the predicted tide.** Only the map layers and the ecosystem part have a normal to compare with, and
  the page names it wherever it says "normal". Nothing on the page says how rare a reading is.
- **Old data is dated.** Gauges silent for two days are left out of the headline. Every panel shows its newest reading.
- **One color, one meaning.** Crimson and blue are water level against the prediction. The purple to yellow scale is
  temperature, on the same limits everywhere, so any two pictures can be compared.
- **The map never traps the page.** The wheel and one finger still scroll. Dragging moves the map, Shift or the right
  button turns it, two fingers move and zoom. Arrow keys work once the map has focus. The controls are listed under
  "How to move the map": change that list in `CoastView.tsx` whenever they change in `scene.ts`.
- **Only a playing video is called live.** The readings beside it can be hours old, so they carry their time. A
  camera that sends nothing says so. Phones play one camera at a time, and a video off the screen stops loading.
- **The page works without the 3D view.** It loads separately, and everything on it is also in a chart or table.

## Areas

The site opens on the Pacific Northwest. Northern and Southern California have their own links. `areas.ts` lists each
area with the box of coast it covers and where the 3D views look from, and everything on the page is picked by that box.
An area is offered once at least three tide gauges stand in it, so a new one appears when its data does. The page
holds every area's readings from the start, so switching waits for nothing but the map of the day, which it asks for
with `?box=`. Areas overlap a little: an instrument near an edge shows in both.

## One place, five parts

The visitor chooses one place, on the map, in the strip or in the menu, and every panel reads the instrument nearest to
it that has something to say (`nearestTo` in `place.ts`). The panel names that instrument and how far away it is
(`panels/Whose.tsx`), so never give a panel a picker of its own. The place is kept in the address as `?at=`. Without one
it is the gauge that stands highest above the prediction.

Below the map the page answers five questions, in this order: right now, the days ahead, the long view, what it does to
life in the sea, under the surface. A new panel goes into one of them (`Group` in `Home.tsx`), and a part with nothing in it leaves the menu too.
Forecasts are always about today, whatever period is chosen.

Each panel shows its main number and one chart. Further charts, the table and the source are inside `More.tsx`, which is
only built once it is opened, so its label must say what is there. A link to its id opens it. The number that a panel
opens with carries the time it was read, so nobody has to open the rest to know how old it is.

Above the map stand only the warnings, the headline and the choice of measure. On a phone what the headline rests on and
the units go below the map. Keep it so: a phone should show the map on its first screen.

The cameras show the newest saved photo of the four nearest to the place (`panels/CameraPhotos.tsx`).

## The period

One choice sets the time for the map and every chart: past 30 days, 3 months, year or 5 years, or any dates. It is kept
in the address, and going to another area keeps it.

- **Words follow the data on screen.** The last answer stays up while the next loads, together with the period it is
  about, so never write dates from the period that was asked for.
- **Up to 92 days come by the hour, longer ones as a value a day**: the average, and the highest hour beside it, or a
  storm would vanish. The tide itself is only drawn by the hour, so the three days around the slider are asked for apart.
- **The headline says "is" only when the period ends today.** For an earlier one it says how the sea ran on average.
- **Gliders are asked for whole seasons**, since one crossing takes weeks. Over a year or more, a crossing is set
  against the same season at the period's start, and the page says nothing when there was none.
- **A map is shown only within ten days of the moment on the slider.**
- Playing a long period shows about 120 days of it, to keep the number of maps asked for small.
- A new kind of map layer stays hidden until `layers.ts` has a name for it.

## Weather

One choice above the map sets what the map, the strip and the weather charts show. It is kept in the address as
`?show=wind`, and "Ocean" is the page without it. `weather.ts` lists the measures: to add one, give it a color scale, a
way to write it and a line color there.

- **The weather is newer than the tide gauges**, so while it shows, the slider runs on the weather stations' own hours.
- **Marks that would lie on each other are thinned**, the more notable reading first, and the page says how many more
  there are to zoom in for. This goes for buoys too. Tide gauges are never thinned.
- A wind arrow points where the wind goes. A dot means that the station gave no direction.
- Air temperature has the colors of water temperature, so the two compare. White is fog, and low pressure is light.
- The strip shows at most 14 stations: one from each stretch of coast, the one with the fewest gaps.
- The buoy that floats at the Cha'Ba mooring is drawn with it, as one mark.
- **Warnings are never said to be absent unless the list is under 30 minutes old.** When it is older, the page gives
  its time. The page asks again every ten minutes while it is looked at.

- **A warning is never left out.** Each kind is one card (`cardOf` in `weather.ts`), those at the chosen place first,
  and its areas are listed by the hours they share. Only the outer edges of a zone are known, so the page says "at or near" the place,
  and a warning that nobody could place counts as near. On the map a mark stands in the middle of each zone.

## Playing

Whatever plays uses `Player.tsx`, which has the button and the speeds. One speed holds for the whole site and is kept in the browser.

## The seafloor

`coast/seafloor*.png` hold heights, not pictures: three blocks from north to south that share their edges, so the coast
is one piece and the view can fly along it. Only the blocks an area needs are loaded before it is drawn.
`scripts/build_seafloor.py` makes them from open data and is only needed again to change the ground covered.

## Tracing the waves

On four beach cameras the page follows breaking waves through the video, in the visitor's browser. Unless a session
runs (below), nothing is sent anywhere. `track.ts` does the work on small grey pictures, eight a second, and the tests feed
it a made-up sea with known waves. `views.ts` says, for each camera, where the water and the horizon are.

- **Measured:** the fronts in view, the time between breaking waves at fixed spots, the share of the surf that is white.
- **Estimated:** height. A thing that reaches from level ground to the horizon is as tall as the camera stands high, at
  any zoom, so `height = camera height * rows of the front / rows below the horizon`. It is read in the first second a
  spot breaks, before foam is left behind. The camera heights are worked out from people on the beach, not surveyed, so
  the page gives a range and says "estimate". Never drop that word before the numbers are checked against instruments.
- **Speed is rougher still.** It is how far a front moves over the water, square to its own line. It needs the lens's
  zoom, which was chosen so that waves come in as fast as theory says waves of their height should (`views.ts`).
- **Findings from papers name the paper** (`insights.ts`) and where it measured. Applying them to these beaches is this
  site's doing, so never word it as if the authors had said something about these cameras.
- **No heights or speeds without a horizon.** Newport has none in its picture. Elsewhere it is looked for every five
  seconds. Rain only blurs it, and when it hides altogether the camera is trusted to stay as it was for three minutes.
  Heights stop once the camera has been turned.
- **A height needs several pictures that agree**, each with one say. Before, a burst of spray in one picture could make a
  13 ft wave among others of 4 ft.
- Compared on 26 December 2026, four minutes of daylight: 1.2 m at Westport and 3.0 m at Bastendorff, with 4.1 and 4.5 m
  at the nearest buoys outside the surf. Lower is what to expect after the largest waves broke, but it proves little.
- **Not every wave breaks**, so the time between breaking waves is longer than a buoy's wave period.

### Recording sessions

Visitors to a live camera can start a session of up to 30 minutes, one at a time for each camera. The rules, and what
holds them, are at the top of `handlers/wave_sessions.py`.

- **The page asks every visitor to help when nobody is recording**, and tells those who take part that they are part of
  the research and what is saved. Don't name a person or an organization as running the research unless they agreed.
- **One browser sends numbers at a time** (`useSession.ts`), every 15 seconds. When it leaves, the next one on that page
  takes over. A page in the background traces nothing, so a session needs one page in front.
- **The server fetches the video itself**, from the camera's stream, so a visitor can't put pictures into the record. The
  numbers are a visitor's word.
- **The console's Wave tracking page replays the video and traces it again** while it plays, with the same code. After a
  change to `track.ts` old sessions show the new lines, and the numbers recorded then stay as they were.
- Video is about a quarter of a gigabyte for half an hour. It is deleted after 30 days, and at most eight sessions a day
  are filmed at each camera.
- A new camera needs an entry in `views.ts`. Ocean Shores was out of focus and Siuslaw looks at the river, so neither has one.

## Map layers

`public-app/src/coast/layers.ts` asks `/public/maps` which layers exist and lists them under "Sea surface". The coast
opens with the temperature map. Color scales end at 6 °C and 0.5 m, wide enough for the days seen so far. A layer measured in metres also lifts the sea surface, on the same scale
as the tide gauge columns. The day shown follows the time slider.

Three layers have days of their own, and bring a slider for them (`coast/LayerTime.tsx`): sea temperature by month since
1981, plankton by month since 2003, and the wave forecast. The page's period does not move them. The wave forecast is a height and not a difference,
so it has its own colors, from zero up, and does not lift the sea.

Plankton is green above normal and purple below, on a scale that opens up the small values, because a few blooms are
many times larger than the rest. The toxic algae layer is only offered in the California areas, because the model stops
at 43 N.

## Ecosystem

`panels/Ecosystem.tsx` goes from wind to whales: how strongly deep water rose, whether plankton followed, toxic algae,
and what is known to follow for marine life. It always shows its whole record, whatever period is chosen.

- "Usual" is the middle third of the seasons on record: 1991 to 2020 for upwelling, every year since 2003 for plankton.
- The verdict is about April to September, when upwelling feeds the coast. It gives its dates, because NOAA's index can
  end weeks or months ago. Plankton is left out of it when the season has too few maps.
- **Never say that shellfish are safe, and never copy a closure onto the page.** Link the state's own list. A copy that is
  hours old could make someone ill.
- **A claim about animals needs a published source, linked beside it.** The data here does not count fish.
- The toxic algae number is the chance that algae cells hold the toxin. The model's other number, toxin in the water, is
  high all year and says little.

## Records that go back further than the period

Flood days (`panels/FloodDays.tsx`) and the sea since 1981 (`panels/SeaSince.tsx`) always show their whole record, and
say so. Choosing a month there shows it on the map. Both are asked for only when they are about to be scrolled to
(`Later.tsx`).

- A flood day is one on which the water at the gauge passed NOAA's level. Never write that a street flooded.
- "Normal" since 1981 is 1971 to 2000, and for the daily map 2003 to 2014. Never compare the two.
- The wave forecast is shaded after seven days, because it is much less certain from there.
