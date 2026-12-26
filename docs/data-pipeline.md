# Data pipeline

Every six hours, from 01:00, 07:00, 13:00 and 19:00 UTC, one run per source pulls public data in. What changes by the hour
is read more often: see "Live weather". What NOAA adds to once a month is read on Mondays. `serverless.yml` has every schedule.
Reading more often does not make a source newer: the temperature maps still come out about three days late.

```
data server -> raw file in S3 -> panel file in S3   -> /public/panels/<source>          -> public site
                              -> history files in S3 -> /public/history/<source>/<item>, and any ?from=&to=
                              -> map file in S3     -> /public/maps/<layer>/<date>
                              -> latest reading and run log in DynamoDB
```

| What | Where | Why there |
|---|---|---|
| Exactly what each server sent, compressed | S3, `raw/<source>/<date>/` | NOAA revises recent readings and deployments disappear, so this is our record |
| What the site draws, one file per source | S3, `panels/<source>.json` | One small read per page view, however long the history |
| The past year of each station, in the same shape as its panel item | S3, `history/<source>/<item>.json` | Read only when someone looks further back |
| Every hour of one calendar year | S3, `years/<source>/<item>/<year>.json` | For any period of up to three months |
| Five years, one value per UTC day | S3, `daily/<source>/<item>.json` | For longer periods. Not for gliders |
| When a source's first stored reading is from | S3, `coverage/<source>.json` | Shown in `/public/catalog` |
| One day of one map layer | S3, `maps/<layer>/<date>.json` | The page loads one day at a time |
| Every coastal warning, by the month it was issued in | S3, `log/warnings/<month>.json` | The service forgets them after a week |
| Where a forecast zone lies | S3, `zones/<code>.json` | Asked for once |
| The newest good reading per station | DynamoDB `Readings` | For a map |
| How each run went, for 90 days | DynamoDB `Runs`, shown by `/admin/ingest-runs` | To see what failed and why |

Production keeps the bucket and tables if the stack is deleted. A preview takes them with it.

## Sources

Checked against the live servers on 2026-12-25 and 2026-12-26.

| Source | Server | What we keep | Worth knowing |
|---|---|---|---|
| `tide-gauges` | NOAA CO-OPS | 23 gauges from Washington to San Diego, 30 days, hourly: observed, predicted, difference, in metres above mean sea level | NOAA's own hourly product lags by about a month, so the newest weeks are averaged from 6-minute preliminary readings. Older hours come from NOAA's checked record, and where it has a gap so do we: a faulty sensor read over a metre high at San Francisco in spring 2024 |
| `chaba-surface-temperature` | UW (`nwem.apl.uw.edu`, dataset `chaba_ctd_nrt`) | A year of hourly surface temperature | The 1.0 m sensor has no good readings. The 1.5 m sensor does, up to 2026-11-17. Years before 2025 come from two older datasets |
| `gliders` | IOOS (`gliders.ioos.us`) | Each line's newest 90 days, temperature by depth every 12 hours | NANOOS's copy of these is months behind. Deployments are found by their description, never by a fixed name. Scripps does not say which line its gliders fly, so its four California lines are found by where a glider went. Its gliders that run along the shore between lines are not collected |
| `buoys` | NOAA CoastWatch's copy of NDBC (`cwwcNDBCMet`) | 58 buoys, 30 days, hourly: water temperature and wave height | St Georges and Stonewall Bank send no water temperature, Oregon offshore's stopped 2026-09-23, and Cape Mendocino has been silent since 2026-11-08 |
| `sst-anomaly` | NOAA CoastWatch (`jplMURSST41anom1day`) | A daily map, 0.05 degree cells, 32 to 50 N and 132 to 117 W | "Normal" is the 2003 to 2014 average for the day of the year. The newest map is about 3 days old |
| `ssh-anomaly` | NOAA CoastWatch (`noaacwBLENDEDsshDaily`) | A daily map, 0.25 degree cells, same area | "Normal" is one 20-year mean, so the seasonal rise and fall is included. The server needs 35 seconds to answer anything, so a backfill reads a faster copy (`nesdisSSH1day`, same values, weeks behind) first. Some days do not exist |
| `sst-anomaly-monthly` | NOAA CoastWatch (`ncdcOisst21Agg_LonPM180`, and `ncdcOisst21NrtAgg_LonPM180` for the newest weeks) | A map per month since September 1981, 0.25 degree cells, and the monthly temperature along four stretches of coast (panel `sst-since-1981`) | "Normal" is 1971 to 2000, cooler than the daily maps' normal, so the two do not compare. From October 1992 to September 1997 the server has about half of the days |
| `upwelling` | NOAA Southwest Fisheries Science Center (`upwell.pfeg.noaa.gov`, `erdCUTIdaily`) | Upwelling along four stretches of coast since 1988: every month, and April to September of every year, each against 1991 to 2020. Read whole, once a week | Worked out from ocean models and winds, for 31 to 47 N, so Washington rests on one latitude. NOAA adds to it every few weeks or months |
| `chlorophyll-anomaly-monthly` | NOAA CoastWatch (`osu2ChlaAnom`, by Oregon State University) | A map per month since January 2003, 0.05 degree cells, and the middle value within about 40 km of the shore along the same four stretches (panel `chlorophyll-since-2003`) | "Normal" is July 2002 to June 2013. Its makers call it highly experimental. Clouds hide much of the winter, and some months are missing |
| `toxic-algae` | NOAA CoastWatch (`wvcharmV4_0day`) | A daily map of the chance that algae hold domoic acid, 31 to 43 N, since June 2024 | An experimental model. Its forecasts for the next days arrive about as late as they look ahead, so we keep the day's own estimate. Nothing covers Washington or most of Oregon |
| `flood-days` | NOAA CO-OPS (the high tide flooding service) | Every day 18 gauges reached a flood level, back to 1920 where they measured, and NOAA's outlook. Read whole, once a week | Five gauges have no flood levels. NOAA adds a month once it is verified |
| `wave-forecast` | NOAA GFS-Wave in NOAA's open storage (`noaa-gfs-bdp-pds`) | 48 of our buoys, hour by hour for 16 days, four times a day. Each forecast replaces the last | NOAA computes none for the other ten. Its text files give the direction waves go to: we store where they come from |
| `wave-height-forecast` | The same, from the west coast grid (GRIB2, a sixth of a degree) | A map per UTC day of its highest three-hourly wave height, 17 days | Only the wave height message of each file is read. `grib.py` reads that one kind of message, with Pillow for its JPEG 2000 picture |
| `weather` | NDBC, as for the buoys, and the Aviation Weather Center (`aviationweather.gov`) | 90 stations, 30 days, hourly: wind, gust, direction, air temperature, pressure, visibility. 29 are our buoys, 21 stand at our tide gauges, 9 on other headlands and piers, 31 are airports | Only airports report visibility, and they stop counting at 10 miles. Their server keeps two weeks, and sends at most 400 reports at a time without saying that it left some out |
| `weather-forecast` | National Weather Service (`api.weather.gov`) | The week at each tide gauge, by half days, every three hours | For the land beside the gauge |
| `warnings` | The same | Coastal and marine warnings in force, with the zones they cover | A wind or fog warning counts only if one of its zones is at one of our gauges. A zone that cannot be looked up leaves its warning without a place, not out |

What each field means, for people and for the data chat, is in `handlers/ingest/catalog.py` and at `/public/catalog`.

## Photos from the cameras

`handlers/photos/` keeps one photo an hour, by daylight, from every camera in `handlers/cameras.py`: NANOOS's beach
cameras, and the cameras on NOAA's buoys from Washington to California. It is a Lambda of its own, `photos`, and runs at
five past every hour. The live video on the site still comes straight from WebCOOS.

| Folder in the data bucket | What is in it |
|---|---|
| `photos/<camera>/<year-month>/<time>.jpg` | The whole picture. The public site serves it at the same address |
| `photos-small/...webp` | A small copy, served the same way |
| `photos-hidden/...` | Photos an admin has hidden. Hiding moves the files, so the public address stops working |
| `photo-settings/*.json` | Choices made in the console, how each camera is doing, and how far the past photos are |

- **NOAA takes a picture down after about three days.** So a daily run asks for every picture it still has, which fills
  gaps. What we miss for longer than that is gone: nobody else offers older ones that we know of.
- **A beach camera that is down still answers with old video.** Only video under 20 minutes old gives a photo.
- **Dark pictures are not kept**, and at night nobody is asked.
- **Past beach photos** come from WebCOOS, which has kept one a minute since March 2025 at the earliest. They need a personal
  token from webcoos.org. An admin enters it on the console's Camera photos page, and it is kept encrypted in AWS Systems Manager as
  `/nanoos/<stage>/webcoos-token`. `/admin/past-photos` then starts the work, which goes on every fifteen minutes until done.
- About 20 MB a day: 7 GB a year, or about 17 cents a month for each year kept.

The video package it needs is in a Lambda layer (`requirements-photos.txt`), so the APIs stay small.

**Not collected: total water level and flooding.** The USGS and NOAA forecast covers the Gulf and Atlantic coasts only.

## Do not use NOAA's `erd_upwell_daily` files

CoastWatch also serves an older upwelling index, one dataset per place, such as `erd_upwell_daily_125W48N`. Its
latitudes are the wrong way round: the file named 48 N follows NOAA's own monthly index for 36 N (correlation about
0.9), 45 N follows 39 N, and so on about 42 N, in every decade since 1967. Checked in December 2026.

## Live weather

`weather` and `buoys` are read every 20 minutes with `"live": true`: the past six hours of every station in one to five
requests, a few seconds in all. Such a run updates only the panel, keeps no raw copy, and is logged only when something
goes wrong. The daily run reads the same hours again and adds them to the history. `warnings` are read every 10 minutes and
replaced whole. An empty list means that nothing is in force, but only if `generatedAt` is recent.

## One stretch of coast

`?box=west,south,east,north` on a panel or a map answers with only the stations, or the cells, inside it. The areas a
visitor can choose are the public site's business: the data does not name them.

## Any period

`?from=2023-01-01&to=2023-03-31` on a panel or a station's history answers with those UTC days, both included, in the
same shape. Up to 92 days come hourly. Longer periods come as one mean per day, with `stepHours: 24` and the day's
highest hour in `anomalyMax` and `waveHeightMax`, because a daily mean hides a storm surge. Glider lines keep dated
columns, thinned to 750 at most.

## Up to five years of history

Each daily run lays its fresh window over what is stored, so history grows by itself. To fill five years at once, run
each source with `"backfill": true`. That leaves the panels alone and is safe to repeat.

- Gliders take minutes a line, so run them a line at a time: `{"source":"gliders","backfill":true,"item":"la-push"}`.
- The monthly maps since 1981 take about 20 minutes, so two runs.
- The monthly plankton maps take about half an hour, so two or three runs. Their panel is only complete after the last.
- Five years of temperature maps take most of an hour. A run stops before the Lambda does and is logged as `partial`.
  The automatic retry goes on from there, twice. Run it again until it is `ok`.

How far back it goes depends on the provider: five years for the gauges, most buoys, both maps and the California glider
lines. The Washington Shelf line starts in 2022, and Cha'Ba only had a sensor near the surface in some summers.

To change a map layer's area, edit `LAYERS` in `maps.py` and run its backfill: days stored with another grid are
drawn again. Until then each day still carries its own west, north, width and height.

The one-year file of a glider line is counted back from its own newest dive.

## Looking at it

`Data` in the admin console shows which dates every source and station covers, and `Browse files` steps through the
bucket: folders, files, and what is inside a file, with maps and time series drawn (`handlers/inventory.py`). Admins
only, and it only reads. A download link lasts five minutes.

Photos from the cameras are there by camera and month. Those an admin has hidden are in `photos-hidden/`, are counted as
hidden, and say so when opened. A month of photos is listed once and remembered for ten minutes, because there are over
a hundred thousand a year. The small copies and the bucket's own notes (`photos-small/`, `photo-settings/`) are left out.

`How it connects` draws all of it as a network (`handlers/network.py`): who provides each source, its stations, what
they measure, which stations of two sources stand within 40 km of each other, and which dashboards and public pages read
them. Every link is worked out from the collected files, the public routes and the dashboards' own queries, so a new
source joins by itself. A new kind of measurement needs a word in `MEASURES` there, and a color in `networkScene.ts` or none.

## When something fails

- Each station is collected separately. One that fails keeps yesterday's data and the rest update.
- A source that fails completely leaves its panel as it was.
- Either way the run is logged, tried twice more, then emails the alert address.
- A server that cannot be reached is not asked again in that run. That happens to one Lambda machine at a time, so the
  retry often works.
- An instrument that stops reporting is not a failure. Every item carries `newestDataAt`: show it, because
  gliders are out of the water for months and moorings break.

## Commands

```
npm run ingest                     # every source, into .data/ on your computer
npm run ingest -- gliders          # one source
npm run photos                     # the buoy photos NOAA still has, and one from each beach camera
npm run ingest -- --backfill       # the past five years of everything: hours, and gigabytes of maps
aws lambda invoke --function-name nanoos-prod-ingest --invocation-type Event \
  --cli-binary-format raw-in-base64-out --payload '{"source":"gliders"}' /dev/null
```

A new stage has no data until the first scheduled run, or until you run the last command once per source. Use
`{"source":"gliders","backfill":true}` there for the past five years.

## Adding a source

Write a module in `handlers/ingest/` with `ID`, `PANEL_DAYS`, `collect` and `readings`, add it to `PANELS` in `run.py`,
describe it in `catalog.py`, and give it a schedule in `serverless.yml`, a model in `handlers/common/models.py` and
panel and history routes in `handlers/public_api.py`. A new map layer is one more entry in `LAYERS` in `maps.py`, plus
its catalog entry and schedule.

The data workspace finds the files by their shape, listed at the top of `handlers/warehouse.py`, and the entry in
`catalog.py` is how its model knows what the numbers mean.
