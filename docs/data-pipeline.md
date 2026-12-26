# Data pipeline

Once a day, at 13:00 UTC (5 or 6 in the morning on the west coast), one Lambda per source pulls public data in.

```
data server -> raw file in S3 -> panel file in S3   -> /public/panels/<source>          -> public site
                              -> history file in S3 -> /public/history/<source>/<item>
                              -> map file in S3     -> /public/maps/<layer>/<date>
                              -> latest reading and run log in DynamoDB
```

| What | Where | Why there |
|---|---|---|
| Exactly what each server sent, compressed | S3, `raw/<source>/<date>/` | NOAA revises recent readings and deployments disappear, so this is our record |
| What the site draws, one file per source | S3, `panels/<source>.json` | One small read per page view, however long the history |
| The past year of each station, in the same shape as its panel item | S3, `history/<source>/<item>.json` | Read only when someone looks further back |
| One day of one map layer | S3, `maps/<layer>/<date>.json` | The page loads one day at a time |
| The newest good reading per station | DynamoDB `Readings` | For a map |
| How each run went, for 90 days | DynamoDB `Runs`, shown by `/admin/ingest-runs` | To see what failed and why |

Production keeps the bucket and tables if the stack is deleted. A preview takes them with it.

## Sources

Checked against the live servers on 2026-12-25 and 2026-12-26.

| Source | Server | What we keep | Worth knowing |
|---|---|---|---|
| `tide-gauges` | NOAA CO-OPS | 23 gauges from Washington to San Diego, 30 days, hourly: observed, predicted, difference, in metres above mean sea level | NOAA's own hourly product lags by about a month, so hours are averaged from 6-minute preliminary readings |
| `chaba-surface-temperature` | UW (`nwem.apl.uw.edu`, dataset `chaba_ctd_nrt`) | A year of hourly surface temperature | The 1.0 m sensor has no good readings. The 1.5 m sensor does, up to 2026-11-17 |
| `gliders` | IOOS (`gliders.ioos.us`) | Each line's newest 90 days, temperature by depth every 12 hours | NANOOS's copy of these is months behind. Deployments are found by their description, never by a fixed name. Scripps does not say which line its gliders fly, so its four California lines are found by where a glider went. Its gliders that run along the shore between lines are not collected |
| `buoys` | NOAA CoastWatch's copy of NDBC (`cwwcNDBCMet`) | 31 buoys, 30 days, hourly: water temperature and wave height | St Georges and Stonewall Bank send no water temperature, Oregon offshore's stopped 2026-09-23, and Cape Mendocino has been silent since 2026-11-08 |
| `sst-anomaly` | NOAA CoastWatch (`jplMURSST41anom1day`) | A daily map, 0.05 degree cells, 32 to 50 N and 132 to 117 W | "Normal" is the 2003 to 2014 average for the day of the year. The newest map is about 3 days old |
| `ssh-anomaly` | NOAA CoastWatch (`noaacwBLENDEDsshDaily`) | A daily map, 0.25 degree cells, same area | "Normal" is one 20-year mean, so the seasonal rise and fall is included. The server needs 35 seconds to answer anything, so a backfill reads a faster copy (`nesdisSSH1day`, same values, weeks behind) first. Some days do not exist |

What each field means, for people and for the data chat, is in `handlers/ingest/catalog.py` and at `/public/catalog`.

The beach cameras (`handlers/cameras.py`, `/public/cameras`) are a fixed list. The site plays each camera's
public stream straight from WebCOOS, with credit, and nothing passes through or is stored by us. The archive of
one-minute photos needs a WebCOOS account and token.

**Not collected: total water level and flooding.** The USGS and NOAA forecast covers the Gulf and Atlantic coasts only.

## One stretch of coast

`?box=west,south,east,north` on a panel or a map answers with only the stations, or the cells, inside it. The areas a
visitor can choose are the public site's business: the data does not name them.

## The past year

Each daily run lays its fresh window over the stored year, so history grows by itself. To fill the year at once, run
each source once with `"backfill": true`. That leaves the panels alone and is safe to repeat. Maps only read the days
they are missing. If a map backfill runs out of time it is logged as `partial`, and the automatic retry goes on from there.

To change a map layer's area, edit `LAYERS` in `maps.py` and run its backfill: days stored with another grid are
drawn again. Until then each day still carries its own west, north, width and height.

Glider history is a year counted back from each line's own newest dive.

## Looking at it

`Data` in the admin console shows which dates every source and station covers, and `Browse files` steps through the
bucket: folders, files, and what is inside a file, with maps and time series drawn (`handlers/inventory.py`). Admins
only, and it only reads. A download link lasts five minutes.

## When something fails

- Each station is collected separately. One that fails keeps yesterday's data and the rest update.
- A source that fails completely leaves its panel as it was.
- Either way the run is logged, tried twice more, then emails the alert address.
- An instrument that stops reporting is not a failure. Every item carries `newestDataAt`: show it, because
  gliders are out of the water for months and moorings break.

## Commands

```
npm run ingest                     # every source, into .data/ on your computer
npm run ingest -- gliders          # one source
npm run ingest -- --backfill       # the past year of everything
aws lambda invoke --function-name nanoos-prod-ingest --invocation-type Event \
  --cli-binary-format raw-in-base64-out --payload '{"source":"gliders"}' /dev/null
```

A new stage has no data until the first scheduled run, or until you run the last command once per source. Use
`{"source":"gliders","backfill":true}` there for the past year.

## Adding a source

Write a module in `handlers/ingest/` with `ID`, `PANEL_DAYS`, `collect` and `readings`, add it to `PANELS` in `run.py`,
describe it in `catalog.py`, and give it a schedule in `serverless.yml`, a model in `handlers/common/models.py` and
panel and history routes in `handlers/public_api.py`. A new map layer is one more entry in `LAYERS` in `maps.py`, plus
its catalog entry and schedule.

The data workspace finds the files by their shape, listed at the top of `handlers/warehouse.py`, and the entry in
`catalog.py` is how its model knows what the numbers mean.
