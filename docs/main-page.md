# The main page

The Conditions page reads the three files the [data pipeline](data-pipeline.md) makes. Everything on it is worked
out in the visitor's browser.

| Part | Where |
|---|---|
| What the page says in words, and how a glider's record is cut into crossings | `public-app/src/analysis.ts` |
| The 3D coast | `public-app/src/coast/` |
| The areas a visitor can switch between | `public-app/src/coast/areas.ts` |
| Thirty days along the coast, which is also the time slider | `public-app/src/charts/CoastStrip.tsx` |
| Gauge, glider and mooring panels | `public-app/src/panels/` |
| The cameras page: one player, and what the nearest instruments read | `public-app/src/pages/Cameras.tsx`, `public-app/src/cameras/` |
| Feet and °F, or metric. Times are always Pacific | `public-app/src/units.tsx` |

## Rules it keeps

- **Sentences come from the data.** The headline and the facts beside it are chosen by `analysis.ts`. Never type a
  number or a date into the page.
- **"Above" at a tide gauge means above the predicted tide.** Only the two map layers have a normal to compare with, and
  the page names it wherever it says "normal". Nothing on the page says how rare a reading is.
- **Old data is dated.** Gauges silent for two days are left out of the headline. Every panel shows its newest reading.
- **One color, one meaning.** Crimson and blue are water level against the prediction. The purple to yellow scale is
  temperature, on the same limits everywhere, so any two pictures can be compared.
- **The map never traps the page.** The wheel and one finger still scroll. Dragging moves the map, Shift or the right
  button turns it, two fingers move and zoom. Arrow keys work once the map has focus. The controls are listed under the
  map: change that list in `CoastView.tsx` whenever they change in `scene.ts`.
- **Only a playing video is called live.** The readings beside it are collected once a day, so they carry their time. A
  camera that sends nothing says so. Phones play one camera at a time, and a video off the screen stops loading.
- **The page works without the 3D view.** It loads separately, and everything on it is also in a chart or table.

## Areas

The site opens on the Pacific Northwest. Northern and Southern California have their own links. `areas.ts` lists each
area with the box of coast it covers and where the 3D views look from, and everything on the page is picked by that box.
An area is offered once at least three tide gauges stand in it, so a new one appears when its data does. The page
holds every area's readings from the start, so switching waits for nothing but the map of the day, which it asks for
with `?box=`. Areas overlap a little: an instrument near an edge shows in both.

## The seafloor

`coast/seafloor*.png` hold heights, not pictures: three blocks from north to south that share their edges, so the coast
is one piece and the view can fly along it. Only the blocks an area needs are loaded before it is drawn.
`scripts/build_seafloor.py` makes them from open data and is only needed again to change the ground covered.

## Map layers

`public-app/src/coast/layers.ts` asks `/public/maps` which layers exist and lists them under "Sea surface". The coast
opens with the temperature map. Color scales end at 6 °C and 0.5 m, wide enough for the days seen so far. A layer measured in metres also lifts the sea surface, on the same scale
as the tide gauge columns. The day shown follows the time slider.
