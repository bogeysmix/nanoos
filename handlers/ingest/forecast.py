"""The National Weather Service's forecast for the week, in words and numbers, at each of our tide gauges."""
import re

from handlers.ingest import fetch, tide_gauges
from handlers.ingest.timebins import iso, parse

ID = "weather-forecast"
HISTORY = False  # a forecast is replaced, not added to
API = "https://api.weather.gov"
KMH = 1 / 3.6  # in metres a second
STATIONS = tide_gauges.STATIONS


def _wind(said):
    """(lowest, highest) in m/s, from "13 to 37 km/h" or "13 km/h"."""
    speeds = [round(int(number) * KMH, 1) for number in re.findall(r"\d+", said or "")]
    return (min(speeds), max(speeds)) if speeds else (None, None)


def _period(row):
    low, high = _wind(row["windSpeed"])
    return {"name": row["name"], "startAt": iso(parse(row["startTime"])), "endAt": iso(parse(row["endTime"])),
            "daytime": row["isDaytime"], "temperature": row["temperature"], "windLow": low, "windHigh": high,
            "windFrom": row["windDirection"] or None,
            "rainChance": (row.get("probabilityOfPrecipitation") or {}).get("value"),
            "summary": row["shortForecast"], "detail": row["detailedForecast"]}


def collect(now, keep_raw, days=None, get_json=fetch.get_json):
    def build(station, name, state, lat, lon):
        # The service divides the country into squares, and moves them now and then, so it is asked each time.
        point, _ = get_json(f"{API}/points/{lat:.4f},{lon:.4f}")
        answer, raw = get_json(f"{point['properties']['forecast']}?units=si")
        keep_raw(f"{station}.json", raw)
        periods = [_period(row) for row in answer["properties"]["periods"]]
        if not periods:
            raise fetch.SourceError("a forecast without periods")
        issued = iso(parse(answer["properties"]["updateTime"]))
        return {"id": station, "name": name, "state": state, "lat": lat, "lon": lon, "newestDataAt": issued,
                "firstDataAt": issued, "issuedAt": issued,
                "latest": {key: periods[0][key] for key in ("temperature", "windHigh", "rainChance")}, "periods": periods}

    for station in STATIONS:
        yield station[0], lambda station=station: build(*station)


def readings(item):
    return {"unit": "forecast for the coming half day: temperature in degC, windHigh in m/s, rainChance in percent",
            "values": item["latest"], "name": item["name"], "lat": item["lat"], "lon": item["lon"]}
