"""Days the sea reached NOAA's flood levels at each tide gauge, back to 1920 where the record goes that far.

NOAA sets three levels per gauge (minor, moderate, major) and says for every day whether the highest water passed them.
Five of our gauges have no levels, so they are not here: Santa Barbara, Garibaldi, Cape Disappointment, Westport and
La Push. NOAA adds a month once its readings are verified, so this is weeks behind and is read once a week.
"""
from collections import Counter
from datetime import datetime

from handlers.ingest import fetch, tide_gauges

ID = "flood-days"
HISTORY = False  # every run reads the whole record
STATIONS_API = "https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations"
FLOODS_API = "https://api.tidesandcurrents.noaa.gov/dpapi/prod/webapi/htf"
WITHOUT_LEVELS = {"9411340", "9437540", "9440581", "9441102", "9442396"}
STATIONS = [station for station in tide_gauges.STATIONS if station[0] not in WITHOUT_LEVELS]
LEVELS = {"minor": "minFlag", "moderate": "modFlag", "major": "majFlag"}  # lowest first
FIRST_DAY = "19200101"
METRES_PER_FOOT = 0.3048


def collect(now, keep_raw, days=None, get_json=fetch.get_json):
    def build(station_id, name, state, lat, lon):
        def ask(what, url):
            answer, raw = get_json(url)
            keep_raw(f"{station_id}/{what}.json", raw)
            return answer

        limits = ask("levels", f"{STATIONS_API}/{station_id}/floodlevels.json")
        datums = ask("datums", f"{STATIONS_API}/{station_id}/datums.json?units=english")["datums"]
        # Levels and heights come in feet above the station's own zero. The tide gauge panel uses mean sea level.
        sea_level = next(datum["value"] for datum in datums if datum["name"] == "MSL")

        def metres(feet):
            return None if feet is None else round((feet - sea_level) * METRES_PER_FOOT, 3)

        rows = ask("days", f"{FLOODS_API}/htf_daily.json?station={station_id}&start_date={FIRST_DAY}&end_date={now:%Y%m%d}")
        measured = [(datetime.strptime(row["day"], "%m/%d/%Y"), row) for row in rows["DailyFloodCount"]
                    if row["nanFlag"] == 0 and row["maxWL"] is not None]
        if not measured:
            raise fetch.SourceError("no measured days")
        passed = {level: Counter(day.year for day, row in measured if row[flag]) for level, flag in LEVELS.items()}
        counted = Counter(day.year for day, _ in measured)
        floods = [{"date": f"{day:%Y-%m-%d}", "level": [level for level, flag in LEVELS.items() if row[flag]][-1],
                   "height": metres(row["maxWL"])}
                  for day, row in measured if any(row[flag] for flag in LEVELS.values())]
        expected = ask("outlook", f"{FLOODS_API}/htf_met_year_annual_outlook.json?station={station_id}")
        newest = measured[-1][0]
        return {
            "id": station_id, "name": name, "state": state, "lat": lat, "lon": lon,
            "newestDataAt": f"{newest:%Y-%m-%d}T00:00:00Z", "firstDataAt": f"{measured[0][0]:%Y-%m-%d}T00:00:00Z",
            "latest": {"daysThisYear": passed["minor"][newest.year]},
            "levels": {level: metres(limits[f"nos_{level}"]) for level in LEVELS},
            "years": [{"year": year, **{level: passed[level][year] for level in LEVELS}, "daysMeasured": counted[year]}
                      for year in sorted(counted)],
            "floods": floods,
            "outlook": [{"year": row["metYear"], "low": row.get("lowConf"), "high": row.get("highConf")}
                        for row in expected.get("MetYearAnnualOutlook") or []],
        }

    for station in STATIONS:
        yield station[0], lambda station=station: build(*station)


def readings(item):
    return {"unit": "days with flooding this year", "values": item["latest"], "name": item["name"], "lat": item["lat"],
            "lon": item["lon"]}
