# Data pipeline

Once a day, at 13:00 UTC (5 or 6 in the morning on the west coast), one Lambda per source pulls public data in.

```
data server -> raw file in S3 -> panel file in S3 -> /public/panels/<source> -> public site
                              -> latest reading and run log in DynamoDB
```

| What | Where | Why there |
|---|---|---|
| Exactly what each server sent, compressed | S3, `raw/<source>/<date>/` | NOAA revises recent readings and deployments disappear, so this is our record |
| What the site draws, one file per source | S3, `panels/<source>.json` | One small read per page view, however long the history |
| The newest good reading per station | DynamoDB `Readings` | For a map |
| How each run went, for 90 days | DynamoDB `Runs`, shown by `/admin/ingest-runs` | To see what failed and why |

Production keeps the bucket and tables if the stack is deleted. A preview takes them with it.

## Sources

Checked against the live servers on 2026-12-25.

| Source | Server | What we keep | Worth knowing |
|---|---|---|---|
| `tide-gauges` | NOAA CO-OPS | 12 gauges, 30 days, hourly: observed, predicted, difference, in metres above mean sea level | NOAA's own hourly product lags by about a month, so hours are averaged from 6-minute preliminary readings |
| `chaba-surface-temperature` | UW (`nwem.apl.uw.edu`, dataset `chaba_ctd_nrt`) | A year of hourly surface temperature | The 1.0 m sensor has no good readings. The 1.5 m sensor does, up to 2026-11-17 |
| `gliders` | IOOS (`gliders.ioos.us`) | Each line's newest 90 days, temperature by depth every 12 hours | NANOOS's copy of these is months behind. Deployments are found by their description, never by a fixed name |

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
aws lambda invoke --function-name nanoos-prod-ingest --invocation-type Event \
  --cli-binary-format raw-in-base64-out --payload '{"source":"gliders"}' /dev/null
```

A new stage has no data until the first scheduled run, or until you run the last command once per source.

## Adding a source

Write a module in `handlers/ingest/` with `ID`, `collect` and `readings`, add it to `SOURCES` in `run.py`, give it
a schedule in `serverless.yml`, a model in `handlers/common/models.py` and a route in `handlers/public_api.py`.

Describe it in `handlers/ingest/catalog.py`: units and what to be careful about. The data workspace finds the files by
themselves, and this is how the model knows what they mean. A test fails if a source has no entry. The shapes it
reads are listed at the top of `handlers/warehouse.py`.
