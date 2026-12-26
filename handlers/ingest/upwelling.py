"""How strongly deep water rises along the coast: NOAA's Coastal Upwelling Transport Index (CUTI), daily since 1988.

The index has a value for every degree of latitude from 31 to 47 north, averaged here over the same four stretches of
coast as the sea temperature since 1981. NOAA adds to it every few weeks or months, and may revise it, so every run
reads the whole of it.

DO NOT take the older index from coastwatch.pfeg.noaa.gov (erd_upwell_daily_*). In December 2026 its latitudes were in
reverse: the file for 48 N followed NOAA's own monthly index for 36 N, and the other way round, in every decade.
"""
from collections import defaultdict
from statistics import mean, quantiles

from handlers.ingest import fetch
from handlers.ingest.oisst import STRETCHES

ID = "upwelling"
HISTORY = False  # every run reads the whole record
SERVER = "https://upwell.pfeg.noaa.gov/erddap"
DATASET, VARIABLE = "erdCUTIdaily", "CUTI"
NORMAL = range(1991, 2021)
SEASON = ("04-01", "09-30")  # when upwelling is strongest from Washington to northern California
SEASON_COUNTS_FROM = "05-15"  # with fewer days, the newest season says too little and last year's is shown


def _daily(body):
    """day -> latitude -> index."""
    lines = body.decode().split("\n")
    if lines[0] != f"time,latitude,{VARIABLE}":
        raise fetch.SourceError(f"unexpected answer: {lines[0][:200]!r}")
    days = defaultdict(dict)
    for line in lines[2:]:
        if line:
            at, latitude, value = line.split(",")
            if (value := fetch.number(value)) is not None:
                days[at[:10]][float(latitude)] = value
    return days


def _stretch(days, stretch, name, low, high):
    here = {}
    for day, by_latitude in sorted(days.items()):
        values = [value for latitude, value in by_latitude.items() if low <= latitude < high]
        if values:
            here[day] = mean(values)
    if not here:
        raise fetch.SourceError("no latitude of the index lies in this stretch")
    first, newest = min(here), max(here)

    by_month = defaultdict(list)
    for day, value in here.items():
        by_month[day[:7]].append(value)
    months = {month: mean(values) for month, values in by_month.items()}
    normal = {number: mean(months[f"{year}-{number:02}"] for year in NORMAL) for number in range(1, 13)}

    # Every season is counted up to the same day, so that one still under way can be set beside the others.
    counts = newest[5:] >= SEASON_COUNTS_FROM
    last_year = int(newest[:4]) - (not counts)
    until = min(newest[5:], SEASON[1]) if counts else SEASON[1]
    seasons = [{"year": year, "upwelling": round(mean(value for day, value in here.items()
                                                      if f"{year}-{SEASON[0]}" <= day <= f"{year}-{until}"), 3)}
               for year in range(int(first[:4]), last_year + 1)]
    usual = [season["upwelling"] for season in seasons if season["year"] in NORMAL]
    low_third, high_third = quantiles(usual, n=3)
    now = seasons[-1]["upwelling"]
    return {
        "id": stretch, "name": name, "lat": (low + high) / 2, "lon": -124.0 if low >= 38 else -121.0,
        "south": low, "north": high, "latitudes": sorted({at for found in days.values() for at in found if low <= at < high}),
        "newestDataAt": f"{newest}T00:00:00Z", "firstDataAt": f"{first}T00:00:00Z",
        "latest": {"season": now, "normalSeason": round(mean(usual), 3),
                   "against": "stronger" if now > high_third else "weaker" if now < low_third else "usual"},
        "seasonFrom": f"{last_year}-{SEASON[0]}", "seasonTo": f"{last_year}-{until}",
        "months": [{"month": month, "upwelling": round(value, 3), "normal": round(normal[int(month[5:])], 3),
                    "days": len(by_month[month])} for month, value in months.items()],
        "seasons": seasons,
    }


def collect(now, keep_raw, days=None, get=fetch.get):
    read = {}

    def build(*stretch):
        if not read:  # one answer holds every stretch
            body = get(fetch.griddap_url(SERVER, DATASET, VARIABLE))
            keep_raw(f"{DATASET}.csv", body)
            read.update(_daily(body))
        return _stretch(read, *stretch)

    for stretch in STRETCHES:
        yield stretch[0], lambda stretch=stretch: build(*stretch)


def readings(item):
    return {"unit": "square metres a second, April to September", "values": {
                key: item["latest"][key] for key in ("season", "normalSeason")},
            "name": item["name"], "lat": item["lat"], "lon": item["lon"]}
