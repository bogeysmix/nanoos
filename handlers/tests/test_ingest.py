"""The data pipeline, against answers shaped like the ones the real servers gave. No network."""
import base64
import gzip
import io
import json
import struct
import urllib.error
import urllib.parse
from datetime import datetime, timedelta, timezone

import pytest
from PIL import Image

from handlers import public_api
from handlers.ingest import (buoys, chaba, chlorophyll, fetch, flood_days, forecast, gliders, grib, history, maps, oisst, run,
                             tide_gauges, timebins, upwelling, warnings, waves, weather)
from handlers.ingest.catalog import CATALOG
from handlers.ingest.files import LocalFiles, history_key, panel_key, read_json, read_panel

NOW = datetime(2026, 12, 25, 23, 18, tzinfo=timezone.utc)


@pytest.fixture
def files(tmp_path):
    return LocalFiles(tmp_path)


def noaa(broken=(), flags=lambda at: "0,0,0,0"):
    """A pretend CO-OPS: tide is always 1.0 m and the sea 0.25 m above it."""

    def get_json(url):
        if any(f"station={station}" in url for station in broken):
            answer = {"error": {"message": "No data was found."}}
        else:
            times = [NOW - timedelta(minutes=6 * i) for i in range(30)][::-1]
            stamps = [at.strftime("%Y-%m-%d %H:%M") for at in times]
            latest = f"end_date={NOW:%Y%m%d}" in url
            if "product=hourly_height" in url or not latest:
                answer = {"error": {"message": "No data was found."}}
            elif "product=predictions" in url:
                answer = {"predictions": [{"t": at, "v": "1.0"} for at in stamps]}
            else:
                answer = {"data": [{"t": at, "v": "1.25", "f": flags(at)} for at in stamps]}
        return answer, json.dumps(answer).encode()

    return get_json


def use(monkeypatch, module, **replacements):
    original = getattr(module.collect, "original", module.collect)  # a test may change its mind
    pretend = lambda now, keep, days, **live: original(now, keep, days, **live, **replacements)
    pretend.original = original
    monkeypatch.setattr(module, "collect", pretend)


# ---------- Tide gauges ----------
def test_a_tide_gauge_run_publishes_the_difference_from_the_predicted_tide(monkeypatch, store, files):
    use(monkeypatch, tide_gauges, get_json=noaa())
    assert run.ingest("tide-gauges", store, files, NOW)["status"] == "ok"
    gauge = read_panel(files, "tide-gauges")["items"][0]
    assert gauge["latest"] == {"observed": 1.25, "predicted": 1.0, "anomaly": 0.25}
    assert len(gauge["anomaly"]) == tide_gauges.PANEL_DAYS * 24 and gauge["anomaly"][-2:] == [0.25, None]  # 4 samples: too few
    assert gauge["newestDataAt"] == "2026-12-25T23:18:00Z"
    assert len(store.all("readings")) == len(tide_gauges.STATIONS)
    assert list(files.root.glob("raw/tide-gauges/2026-12-25/9439040/*.gz"))


def test_old_hours_come_from_the_checked_record_and_its_gaps_stay_gaps():
    newest = NOW - timedelta(days=60)

    def get_json(url):
        query = {name: value for name, (value,) in urllib.parse.parse_qs(url.split("?")[1]).items()}
        first, last = (datetime.strptime(query[f"{end}_date"], "%Y%m%d %H:%M").replace(tzinfo=timezone.utc)
                       for end in ("begin", "end"))
        hours = [first + timedelta(hours=n) for n in range((last - first) // timedelta(hours=1) + 1)]
        if query["product"] == "hourly_height":  # nothing at all before the year began, and nothing yet for the newest weeks
            rows = [{"t": f"{at:%Y-%m-%d %H:%M}", "v": "1.5" if at.month > 9 else ""} for at in hours if at <= newest]
            return {"data": rows}, b""
        tide = query["product"] == "predictions"
        step = 1 if query.get("interval") == "h" else 10
        times = [at + timedelta(minutes=6 * n) for at in hours for n in range(step)]
        return {"predictions" if tide else "data": [
            {"t": f"{at:%Y-%m-%d %H:%M}", "v": "1.0" if tide else "3.0", "f": "0,0,0,0"} for at in times if at <= NOW]}, b""

    _, build = next(iter(tide_gauges.collect(NOW, lambda *_: None, 200, get_json=get_json)))
    gauge, by_day = build(), {}
    for i, gap in enumerate(gauge["anomaly"]):
        by_day.setdefault((datetime.fromisoformat(gauge["startAt"]) + timedelta(hours=i)).date().isoformat(), set()).add(gap)
    assert by_day["2026-08-01"] == {None}  # the preliminary readings of 3 m are not used
    assert by_day["2026-10-10"] == {0.5}
    assert by_day["2026-12-01"] == {2.0}  # not checked yet


def test_a_faulty_sensor_is_left_out_and_a_storm_surge_is_not(monkeypatch, store, files):
    assert tide_gauges._failed_checks("0,1,0,0") and tide_gauges._failed_checks("0,0,1,0")
    assert not tide_gauges._failed_checks("3,0,0,1")
    use(monkeypatch, tide_gauges, get_json=noaa(flags=lambda at: "0,1,0,0" if at.endswith("23:18") else "0,0,0,0"))
    run.ingest("tide-gauges", store, files, NOW)
    assert read_panel(files, "tide-gauges")["items"][0]["newestDataAt"] == "2026-12-25T23:12:00Z"


def test_a_station_that_fails_keeps_its_old_data_and_the_rest_update(monkeypatch, store, files):
    with monkeypatch.context() as patch:
        use(patch, tide_gauges, get_json=noaa())
        run.ingest("tide-gauges", store, files, NOW)
    use(monkeypatch, tide_gauges, get_json=noaa(broken=["9439040"]))
    with pytest.raises(run.RunFailed):
        run.ingest("tide-gauges", store, files, NOW + timedelta(minutes=1))
    panel = read_panel(files, "tide-gauges")
    assert [item["id"] for item in panel["items"]] == [station[0] for station in tide_gauges.STATIONS]
    log = max(store.all("runs"), key=lambda row: row["startedAt"])
    assert log["status"] == "partial" and "No data was found" in log["problems"]["9439040"]


def test_a_source_that_fails_completely_leaves_its_panel_alone(monkeypatch, store, files):
    with monkeypatch.context() as patch:
        use(patch, tide_gauges, get_json=noaa())
        run.ingest("tide-gauges", store, files, NOW)
    before = read_panel(files, "tide-gauges")
    use(monkeypatch, tide_gauges, get_json=noaa(broken=[station[0] for station in tide_gauges.STATIONS]))
    with pytest.raises(run.RunFailed):
        run.ingest("tide-gauges", store, files, NOW + timedelta(days=1))
    assert read_panel(files, "tide-gauges") == before


# ---------- Cha'Ba ----------
def test_chaba_uses_the_shallowest_sensor_that_has_good_data(monkeypatch, store, files):
    body = (",".join(chaba.COLUMNS) + ",depth\nUTC,degree_C,,m\n"
            "2026-12-25T20:00:00Z,NaN,4,1.0\n2026-12-25T20:10:00Z,10.5,1,1.5\n"
            "2026-12-25T21:00:00Z,11.0,1,1.0\n2026-12-25T21:10:00Z,10.0,1,1.5\n"
            "2026-12-25T22:00:00Z,77365.0,4,1.5\n").encode()
    use(monkeypatch, chaba, get=lambda url: body)
    run.ingest(chaba.ID, store, files, NOW)
    item = read_panel(files, chaba.ID)["items"][0]
    assert item["temperature"][-4:] == [10.5, 11.0, None, None]
    assert item["newestDataAt"] == "2026-12-25T21:10:00Z" and len(item["temperature"]) == chaba.PANEL_DAYS * 24


# ---------- Gliders ----------
def day(text):
    return datetime.fromisoformat(text).replace(tzinfo=timezone.utc)


def test_the_newest_deployments_are_found_without_naming_any():
    chosen, newest = gliders.choose([
        ("osu592-20260915T1700", day("2026-07-30"), day("2026-10-01")),
        ("osu592-20260915T1700-delayed", day("2026-09-15"), day("2026-10-01")),
        ("osu592-20260730T1700", day("2026-07-30"), day("2026-08-12")),
        ("osu1138-20260525T2219-delayed", day("2026-05-24"), day("2026-06-08")),
    ])
    assert [name for name, _, _ in chosen] == ["osu592-20260730T1700", "osu592-20260915T1700-delayed"]
    assert newest == day("2026-10-01")


def test_an_unfinished_delayed_copy_does_not_hide_newer_live_data():
    chosen, _ = gliders.choose([("sg1", day("2026-09-01"), day("2026-12-01")),
                                ("sg1-delayed", day("2026-09-01"), day("2026-10-01"))])
    assert [name for name, _, _ in chosen] == ["sg1"]


@pytest.mark.parametrize("has_qc", [True, False])
def test_glider_dives_become_columns_of_temperature_by_depth(monkeypatch, store, files, has_qc):
    def get(url):
        if "institution" in url:
            return (b"datasetID,minTime,maxTime,minLongitude,maxLongitude\n,UTC,UTC,,\n"
                    b"sp1,2026-12-01T00:00:00Z,2026-12-14T00:00:00Z,-126.0,-124.0\n")
        if "allDatasets" in url:
            return b"datasetID,minTime,maxTime\n,UTC,UTC\nsg1,2026-12-01T00:00:00Z,2026-12-14T00:00:00Z\n"
        if "/info/" in url:
            return b"variable,temperature_qc,,byte,\n" if has_qc else b"variable,temperature,,double,\n"
        assert ("temperature_qc" in url) is has_qc
        rows = [("12.0", "1"), ("14.0", "1"), ("30.0", "4"), ("999", "1")]
        lines = [f"2026-12-13T23:00:00Z,47.0,-125.0,3,{t}" + (f",{q}" if has_qc else "") for t, q in rows if has_qc or q == "1"]
        header = "time,latitude,longitude,depth,temperature" + (",temperature_qc" if has_qc else "")
        return "\n".join([header, ",,,,", *lines]).encode()

    use(monkeypatch, gliders, get=get)
    run.ingest("gliders", store, files, NOW)
    line = read_panel(files, "gliders")["items"][0]
    assert line["deployments"] == ["sg1"] and line["columns"][0]["temperature"][:2] == [13.0, None]


def test_a_glider_on_a_short_part_of_a_line_is_not_mixed_with_one_on_all_of_it():
    kept = gliders.one_at_a_time([("part", day("2026-11-23"), day("2026-12-25"), 2.6),
                                  ("whole", day("2026-11-23"), day("2026-12-25"), 5.4),
                                  ("before", day("2026-08-01"), day("2026-11-25"), 5.4),
                                  ("parked", day("2026-01-01"), day("2026-06-01"), 0.3)])
    assert sorted(name for name, _, _ in kept) == ["before", "whole"]


def test_when_two_gliders_overlap_a_column_comes_from_one_of_them(monkeypatch, store, files):
    def get(url):
        if "institution" in url:
            return b"datasetID,minTime,maxTime,minLongitude,maxLongitude\n,UTC,UTC,,\n"
        if "allDatasets" in url:
            return (b"datasetID,minTime,maxTime\n,UTC,UTC\n"
                    b"sg1,2026-11-01T00:00:00Z,2026-12-14T00:00:00Z\nsg2,2026-12-13T00:00:00Z,2026-12-20T00:00:00Z\n")
        if "/info/" in url:
            return b"variable,temperature,,double,\n"
        rows = "2026-12-13T23:00:00Z,47.0,-125.0,3,12.0" if "/sg1." in url else (
            "2026-12-13T22:00:00Z,45.0,-129.0,3,8.0\n2026-12-15T22:00:00Z,45.0,-129.0,3,8.0")
        return f"time,latitude,longitude,depth,temperature\n,,,,\n{rows}\n".encode()

    use(monkeypatch, gliders, get=get)
    with pytest.raises(run.RunFailed):  # the California lines list no dataset here
        run.ingest("gliders", store, files, NOW)
    columns = read_panel(files, "gliders")["items"][0]["columns"]
    assert [(c["lat"], c["temperature"][0]) for c in columns] == [(47.0, 12.0), (45.0, 8.0)]


# ---------- Buoys ----------
def buoy(*rows):
    return ("time,WTMP,WVHT\nUTC,degree_C,m\n" + "\n".join(rows) + "\n").encode()


def test_a_buoy_keeps_a_year_and_shows_a_month(monkeypatch, store, files):
    use(monkeypatch, buoys, get=lambda url: buoy("2026-11-01T06:00:00Z,12.0,NaN", "2026-12-25T21:50:00Z,10.0,3.1",
                                                 "2026-12-25T22:10:00Z,-98.7,NaN", "2026-12-25T22:20:00Z,10.4,NaN"))
    run.ingest("buoys", store, files, NOW)
    item = read_panel(files, "buoys")["items"][0]
    assert item["latest"] == {"temperature": 10.4, "waveHeight": 3.1}
    assert len(item["temperature"]) == 30 * 24 and item["temperature"][-3:] == [10.0, 10.4, None]
    year = read_json(files, history_key("buoys", item["id"]))
    assert len(year["temperature"]) == history.DAYS * 24 and 12.0 in year["temperature"]


def test_a_buoy_that_went_silent_is_not_a_failure(monkeypatch, store, files):
    use(monkeypatch, buoys, get=lambda url: buoy("2026-09-23T06:00:00Z,14.0,NaN", "2026-11-08T03:00:00Z,NaN,2.0"))
    assert run.ingest("buoys", store, files, NOW)["status"] == "ok"
    item = read_panel(files, "buoys")["items"][0]
    assert item["newestDataAt"] == "2026-11-08T03:00:00Z" and set(item["waveHeight"]) == {None}
    assert item["latest"] == {"temperature": None, "waveHeight": 2.0}


# ---------- Weather ----------
def masts(*rows):
    return "\n".join(["station,time,WSPD,GST,WD,ATMP,BAR", "x,UTC,m s-1,m s-1,degree,degree_C,hPa", *rows, ""]).encode()


def report(hours_ago, **said):
    return {"icaoId": "KAST", "obsTime": int((NOW - timedelta(hours=hours_ago)).timestamp()), **said}


def watch(monkeypatch, rows, reports):
    use(monkeypatch, weather, get=lambda url: masts(*rows), get_json=lambda url: (reports if "KAST" in url else [], b"[]"))


def test_a_live_run_adds_the_past_hours_to_the_panel_and_leaves_the_history_to_the_daily_run(monkeypatch, store, files):
    storm = "46041,2026-12-25T17:10:00Z,15.0,21.0,350.0,9.0,1001.0"
    watch(monkeypatch, [storm], [])
    run.ingest("weather", store, files, NOW)
    key = history_key("weather", "46041")
    before = read_json(files, key)
    watch(monkeypatch, ["46041,2026-12-25T22:10:00Z,12.0,16.0,10.0,8.5,1003.0", "46041,2026-12-25T22:50:00Z,14.0,18.0,350.0,8.5,NaN"], [])
    run.ingest("weather", store, files, NOW, live=True)
    [item] = read_panel(files, "weather")["items"]
    assert item["windGust"][-7:] == [21.0, None, None, None, None, 18.0, None]  # the hour's strongest, and the older hour is still there
    assert item["windDirection"][-2] == 0 and item["windSpeed"][-2] == 13.0
    assert item["latest"] == {"windSpeed": 14.0, "windGust": 18.0, "windDirection": 350, "airTemperature": 8.5,
                              "pressure": 1003.0, "visibility": None}
    assert read_json(files, key) == before
    assert len(store.all("runs")) == 1  # live runs are logged only when something went wrong


def test_an_airport_reports_in_knots_and_miles_and_calm_air_has_no_direction(monkeypatch, store, files):
    watch(monkeypatch, [], [report(2, wspd=10, wdir="VRB", visib="10+", temp=9.4, slp=1012.3),
                            report(1, wspd=0, wdir=0, visib=0.25, temp=8.9, altim=1013)])
    run.ingest("weather", store, files, NOW)
    [item] = read_panel(files, "weather")["items"]
    assert (item["id"], item["windSpeed"][-3], item["visibility"][-3:]) == ("KAST", 5.1, [16.1, 0.4, None])
    assert set(item["windDirection"]) == {None} and item["latest"]["visibility"] == 0.4


def test_directions_are_averaged_around_the_compass():
    assert timebins.bearing([350, 10]) == 0 and timebins.bearing([80, 100]) == 90
    assert timebins.bearing([0, 180]) is None  # as often from one side as from the other


def test_a_forecast_becomes_numbers(monkeypatch, store, files):
    period = {"name": "Tonight", "startTime": "2026-12-25T18:00:00-08:00", "endTime": "2026-12-26T06:00:00-08:00",
              "isDaytime": False, "temperature": 6, "windSpeed": "18 to 36 km/h", "windDirection": "SE",
              "probabilityOfPrecipitation": {"value": None}, "shortForecast": "Rain", "detailedForecast": "Rain after 2am."}

    def get_json(url):
        if "/points/" in url:
            return {"properties": {"forecast": "https://x/forecast"}}, b""
        return {"properties": {"updateTime": "2026-12-25T20:00:00+00:00", "periods": [period]}}, b"{}"

    use(monkeypatch, forecast, get_json=get_json)
    run.ingest("weather-forecast", store, files, NOW)
    first = read_panel(files, "weather-forecast")["items"][0]
    assert first["periods"][0] | {"windLow": 5.0, "windHigh": 10.0, "startAt": "2026-12-26T02:00:00Z"} == first["periods"][0]
    assert first["issuedAt"] == "2026-12-25T20:00:00Z"


def alert(name, event, *zones, **said):
    return {"properties": {
        "id": name, "event": event, "status": "Actual", "messageType": "Alert", "severity": "Moderate", "headline": None,
        "areaDesc": "Somewhere", "sent": "2026-12-25T12:00:00-08:00", "effective": "2026-12-25T12:00:00-08:00", "onset": None,
        "ends": "2026-12-26T12:00:00-08:00", "expires": "2026-12-25T23:00:00-08:00", "description": "d", "instruction": None,
        "senderName": "NWS", "affectedZones": [f"https://x/zones/forecast/{zone}" for zone in zones], **said}}


def test_only_the_coasts_warnings_are_kept_and_they_go_when_they_end(monkeypatch, store, files, call):
    places = {"PZZ156": (-125.0, 47.0), "WAZ021": (-124.1, 46.9), "WAZ040": (-120.0, 47.0)}  # sea, shore, mountains
    alerts = [alert("gale", "Gale Warning", "PZZ156"), alert("wind", "High Wind Warning", "WAZ021", severity="Severe"),
              alert("pass", "High Wind Warning", "WAZ040"), alert("snow", "Winter Storm Warning", "WAZ040"),
              alert("over", "Gale Warning", "PZZ156", ends="2026-12-25T12:00:00-08:00"),
              alert("drill", "Tsunami Warning", "PZZ156", status="Test"), alert("lost", "High Surf Warning", "WAZ999")]

    def get_json(url):
        if "/alerts/" in url:
            return {"features": alerts}, b""
        west, south = places[url.rsplit("/", 1)[1]]
        ring = [[west, south], [west + 0.2, south], [west + 0.2, south + 0.2], [west, south]]
        shape = {"type": "GeometryCollection", "geometries": [{"type": "MultiPolygon", "coordinates": [[ring]]}]}
        return {"geometry": shape, "properties": {"name": "Zone"}}, b""

    found, problems = warnings.refresh(files, NOW, None, get_json)
    items = read_panel(files, "warnings")["items"]
    assert found == 3 and [item["id"] for item in items] == ["wind", "gale", "lost"] and list(problems) == ["lost"]
    assert items[1]["zones"][0]["east"] == -124.8 and items[1]["lat"] == 47.1 and items[2]["lat"] is None
    monkeypatch.setattr(public_api, "get_files", lambda: files)
    south = public_api.handler({"rawPath": "/public/panels/warnings", "queryStringParameters": {"box": "-124.2,32,-117,37"},
                                "requestContext": {"http": {"method": "GET"}}})
    assert [item["id"] for item in json.loads(south["body"])["items"]] == ["lost"]
    alerts.clear()
    warnings.refresh(files, NOW, None, get_json)
    assert call(None, "GET", "/public/panels/warnings")[1]["items"] == []
    assert len(read_json(files, "log/warnings/2026-12.json")["items"]) == 3  # what was in force can still be looked up


def test_warnings_that_cannot_be_read_leave_the_old_ones_up(monkeypatch, store, files):
    def down(url):
        raise fetch.SourceError("HTTP 503")

    storage_panel = {"id": "warnings", "generatedAt": "2026-12-25T23:00:00Z", "items": []}
    files.write("panels/warnings.json", json.dumps(storage_panel).encode(), "application/json")
    monkeypatch.setattr(warnings, "refresh", lambda *asked, original=warnings.refresh: original(*asked, get_json=down))
    with pytest.raises(run.RunFailed):
        run.ingest("warnings", store, files, NOW)
    assert read_panel(files, "warnings") == storage_panel and len(store.all("runs")) == 1


# ---------- A year of history ----------
def test_a_backfill_fills_the_years_and_leaves_the_panel_alone(monkeypatch, store, files):
    use(monkeypatch, tide_gauges, get_json=noaa())
    run.ingest("tide-gauges", store, files, NOW, backfill=True)
    assert read_panel(files, "tide-gauges") is None
    assert len(read_json(files, history_key("tide-gauges", "9439040"))["anomaly"]) == history.DAYS * 24


def test_each_day_adds_to_the_year(monkeypatch):
    def item(start, *values):
        return {"startAt": f"2026-12-01T{start:02}:00:00Z", "newestDataAt": f"2026-12-01T{start + len(values):02}:00:00Z",
                "observed": list(values)}

    old = item(4, 1, 2, 3, 4)
    assert history.merge(old, item(6, 30, None, 5)) == item(4, 1, 2, 30, None, 5)  # the fresh reading wins
    assert history.merge(old, item(10, 7))["observed"] == [1, 2, 3, 4, None, None, 7]
    # What was read can also end before what is stored does, or before it even begins.
    earlier = history.merge(old, item(2, 8, 8, 8))
    assert earlier["observed"] == [8, 8, 8, 2, 3, 4] and earlier["newestDataAt"] == old["newestDataAt"]
    assert history.merge(old, item(1, 9))["observed"] == [9, None, None, 1, 2, 3, 4]
    long = {"startAt": "2025-12-01T00:00:00Z", "observed": list(range(366 * 24))}
    assert history.newest(long, 365)["observed"][0] == 24 and history.newest(long, 365)["startAt"] == "2025-12-02T00:00:00Z"


def test_a_day_has_its_mean_and_its_highest_hour_and_half_days_are_left_alone():
    item = {"startAt": "2026-12-01T06:00:00Z", "wave": [9.0] * 18 + [1.0] * 23 + [7.0] + [2.0] * 11, "calm": [None] * 53}
    days = history.daily(item, ("wave",))
    assert days["startAt"] == "2026-12-02T00:00:00Z" and days["stepHours"] == 24
    assert days["wave"] == [1.25, None] and days["waveMax"] == [7.0, None] and days["calm"] == [None, None]


def test_any_period_can_be_asked_for(monkeypatch, store, files):
    monkeypatch.setattr(public_api, "get_files", lambda: files)
    rows = [f"{NOW - timedelta(hours=n):%Y-%m-%dT%H:00:00Z},{10 + n % 24 / 10},{1 + n % 24}" for n in range(24 * 800)]
    use(monkeypatch, buoys, get=lambda url: buoy(*reversed(rows)))
    run.ingest("buoys", store, files, NOW)
    run.ingest("buoys", store, files, NOW, backfill=True)

    def ask(path, **query):
        answer = public_api.handler({"rawPath": f"/public/{path}", "queryStringParameters": query,
                                     "requestContext": {"http": {"method": "GET"}}})
        return answer["statusCode"], json.loads(answer["body"])

    status, panel = ask("panels/buoys", **{"from": "2025-12-30", "to": "2026-01-02"})  # across two yearly files
    item = panel["items"][0]
    assert status == 200 and item["stepHours"] == 1 and item["startAt"] == "2025-12-30T00:00:00Z"
    assert len(item["temperature"]) == 96 and None not in item["temperature"] and item["waveHeightMax"] is None
    assert item["newestDataAt"] == "2026-12-25T23:00:00Z"
    item = ask("history/buoys/46041", **{"from": "2025-01-01", "to": "2025-12-31"})[1]
    assert item["stepHours"] == 24 and len(item["waveHeight"]) == 365 and set(item["waveHeightMax"]) == {24}
    assert ask("panels/buoys", **{"from": "2022-01-01", "to": "2022-02-01"})[1]["items"] == []
    assert ask("history/buoys/46041", **{"from": "2022-01-01", "to": "2022-02-01"})[0] == 404
    for wrong in ({"from": "2025-01-01"}, {"from": "2025-02-01", "to": "2025-01-01"}, {"from": "x", "to": "y"}):
        assert ask("panels/buoys", **wrong)[0] == 400
    entry = next(e for e in ask("catalog")[1]["datasets"] if e["id"] == "buoys")
    assert entry["firstDataAt"][:7] == "2024-10" and entry["newestDataAt"] == "2026-12-25T23:00:00Z"


def test_long_glider_periods_are_thinned(files):
    columns = [{"at": f"{NOW - timedelta(hours=12 * n):%Y-%m-%dT%H:%M:%SZ}"} for n in range(2000)][::-1]
    item = {"id": "x", "deployments": ["a"], "newestDataAt": columns[-1]["at"], "columns": columns}
    history.add(files, "gliders", item)
    assert len(history.during(files, "gliders", item, NOW - timedelta(days=999), NOW)["columns"]) <= history.COLUMNS_AT_MOST
    assert len(history.during(files, "gliders", item, NOW - timedelta(days=30), NOW)["columns"]) == 60


def test_one_item_can_be_collected_alone(monkeypatch, store, files):
    use(monkeypatch, tide_gauges, get_json=noaa())
    run.ingest("tide-gauges", store, files, NOW)
    assert run.ingest("tide-gauges", store, files, NOW, only="9439040")["itemsUpdated"] == 1
    assert len(read_panel(files, "tide-gauges")["items"]) == len(tide_gauges.STATIONS)
    with pytest.raises(run.RunFailed):
        run.ingest("tide-gauges", store, files, NOW, only="nowhere")


def test_glider_columns_join_without_repeats():
    old = {"deployments": ["a"], "newestDataAt": "2026-09-01T06:00:00Z", "columns": [{"at": "2026-08-01T06:00:00Z"}, {"at": "2026-09-01T06:00:00Z", "v": 1}]}
    fresh = {"deployments": ["a", "b"], "newestDataAt": "2026-10-01T00:00:00Z",
             "columns": [{"at": "2026-09-01T06:00:00Z", "v": 2}, {"at": "2026-09-30T18:00:00Z"}]}
    joined = history.merge(old, fresh)
    assert [c["at"][5:10] for c in joined["columns"]] == ["08-01", "09-01", "09-30"] and joined["columns"][1]["v"] == 2
    assert joined["deployments"] == ["a", "b"] and len(history.newest(joined, 30)["columns"]) == 2


# ---------- Maps ----------
LIVE, ARCHIVE = maps.Dataset("https://live", "d", 3), maps.Dataset("https://archive", "d", 30)
LAYER = maps.Layer("ssh-anomaly", "t", "m", "s", "b", "sla", 40, 41, -125, -124, 1, 1, 3, LIVE, ARCHIVE)


def grid(server_days, asked):
    """A pretend ERDDAP holding 2 by 2 maps, whose values say which corner they are."""

    def get(url):
        server, days = next((name, days) for name, days in server_days.items() if name in url)
        if "?time" in url:
            return ("time\nUTC\n" + "".join(f"{day}T00:00:00Z\n" for day in days)).encode()
        first, last = url.split("(")[1][:10], url.split("(")[2][:10]
        asked.append((server, first, last))
        rows = [f"{day}T00:00:00Z,{lat},{lon},{value}" for day in days if first <= day <= last
                for lat, lon, value in ((40, -125, "0.1234"), (40, -124, "NaN"), (41, -125, "3.0"), (41, -124, "4.0"))]
        return "\n".join(["time,latitude,longitude,sla", "UTC,,,m", *rows, ""]).encode()

    return get


def test_a_map_is_stored_from_the_north_west_and_only_missing_days_are_read(files):
    days, asked = [f"2026-12-{n:02}" for n in range(1, 25)], []
    written, problems = maps.update(LAYER, files, NOW, lambda *a: None, get=grid({"live": days}, asked))
    assert written == days and not problems and all(last[-2:] >= first[-2:] for _, first, last in asked)
    field = read_json(files, maps.map_key("ssh-anomaly", "2026-12-24"))
    assert field["values"] == [3.0, 4.0, 0.123, None] and (field["west"], field["north"]) == (-125, 41)
    written, _ = maps.update(LAYER, files, NOW, lambda *a: None, get=grid({"live": days}, asked))
    assert written == days[-maps.REFRESH_DAYS:]
    assert maps.describe(files, LAYER, NOW)["dates"] == days


def test_a_backfill_redraws_days_stored_with_another_grid(files):
    days = [f"2026-11-{n}" for n in range(10, 14)]
    maps.update(LAYER, files, NOW, lambda *a: None, True, grid({"live": days, "archive": []}, []))
    old = read_json(files, maps.map_key("ssh-anomaly", "2026-11-11"))
    files.write(maps.map_key("ssh-anomaly", "2026-11-11"), json.dumps({**old, "width": 1}).encode(), "application/json")
    later = [*days, *(f"2026-12-{n}" for n in range(10, 17))]
    written, _ = maps.update(LAYER, files, NOW, lambda *a: None, True, grid({"live": later, "archive": []}, []))
    assert written == ["2026-11-11", *later[4:]]


def test_a_map_can_be_cropped_to_a_box():
    field = {"west": -130, "north": 50, "step": 0.5, "width": 4, "height": 3, "values": list(range(12))}
    part = maps.crop(field, -129.6, 49.3, -128.9, 49.6)
    assert (part["west"], part["north"], part["width"], part["height"]) == (-129.5, 49.5, 2, 1) and part["values"] == [5, 6]
    assert maps.crop(field, -140, 40, -100, 60) == field
    assert maps.crop(field, -100, 40, -90, 60)["values"] == []


def test_a_backfill_uses_the_fast_copy_for_all_it_has(files):
    asked, old, new = [], ["2026-05-01", "2026-05-02"], [f"2026-12-{n}" for n in range(10, 20)]
    written, _ = maps.update(LAYER, files, NOW, lambda *a: None, True, grid({"live": old + new, "archive": old}, asked))
    assert written == old + new and asked[0] == ("archive", "2026-05-01", "2026-05-02")
    assert all(first >= "2026-12" for server, first, _ in asked if server == "live")


def test_maps_stop_before_the_lambda_does_and_say_so(files):
    ticks = iter([0, 1, 999])
    written, problems = maps.update(LAYER, files, NOW, lambda *a: None, get=grid({"live": [f"2026-12-{n}" for n in range(10, 20)]}, []),
                                    clock=lambda: next(ticks))
    assert written == ["2026-12-17", "2026-12-18", "2026-12-19"] and "unfinished" in problems


def test_a_map_of_the_wrong_size_is_refused(files):
    get = grid({"live": ["2026-12-20"]}, [])
    written, problems = maps.update(LAYER, files, NOW, lambda *a: None, get=lambda url: get(url).replace(b"4.0\n", b"4.0\n\n").replace(b"2026-12-20T00:00:00Z,41,-124,4.0\n", b""))
    assert not written and "expected maps of 2 by 2" in next(iter(problems.values()))


def test_a_map_server_that_is_down_is_logged(monkeypatch, store, files):
    def down(*args, **kwargs):
        raise fetch.SourceError("HTTP 503")

    monkeypatch.setattr(maps, "update", down)
    with pytest.raises(run.RunFailed):
        run.ingest("sst-anomaly", store, files, NOW)
    assert "HTTP 503" in store.all("runs")[-1]["problems"]["sst-anomaly"]


# ---------- Flood days ----------
def test_flood_days_are_counted_at_every_level_they_passed(monkeypatch, store, files):
    def day(date, feet, minor=0, moderate=0):
        return {"day": date, "maxWL": feet, "minFlag": minor, "modFlag": moderate, "majFlag": 0, "nanFlag": 0}

    missing = {"day": "01/01/1920", "maxWL": None, "minFlag": None, "modFlag": None, "majFlag": None, "nanFlag": 1}

    def get_json(url):
        if "floodlevels" in url:
            return {"nos_minor": 12.0, "nos_moderate": 13.0, "nos_major": None}, b""
        if "datums" in url:
            return {"datums": [{"name": "MSL", "value": 2.0}]}, b""
        if "outlook" in url:
            return {"MetYearAnnualOutlook": [{"metYear": 2026, "highConf": 5}]}, b""  # NOAA leaves out what it has not got
        return {"DailyFloodCount": [missing, day("12/31/2025", 11.0), day("01/02/2026", 12.5, 1),
                                    day("01/03/2026", 13.0, 1, 1)]}, b""

    use(monkeypatch, flood_days, get_json=get_json)
    assert run.ingest("flood-days", store, files, NOW)["itemsUpdated"] == len(tide_gauges.STATIONS) - 5
    gauge = read_panel(files, "flood-days")["items"][0]
    assert gauge["levels"] == {"minor": 3.048, "moderate": 3.353, "major": None}
    assert gauge["years"] == [{"year": 2025, "minor": 0, "moderate": 0, "major": 0, "daysMeasured": 1},
                              {"year": 2026, "minor": 2, "moderate": 1, "major": 0, "daysMeasured": 2}]
    assert gauge["floods"][-1] == {"date": "2026-01-03", "level": "moderate", "height": 3.353}
    assert gauge["outlook"] == [{"year": 2026, "low": None, "high": 5}] and gauge["firstDataAt"][:10] == "2025-12-31"


# ---------- The wave forecast ----------
def bulletin(hours=waves.HOURS + 1):
    line = " | 25 12 | 4.14  2   | * 1.04 11.4  38 |   2.80 16.2 199 |                 |                 |"
    return "\n".join([" Location : 46041", " | day & |  Hst  n x |    Hs   Tp  dir |", *[line] * hours, " +--+"]).encode()


def test_the_newest_complete_wave_forecast_is_read(monkeypatch, store, files):
    def get(url):
        if "gfs.20261225/18/" in url:
            raise fetch.SourceError("HTTP 404 from there")  # still running
        assert "gfs.20261225/12/" in url
        return bulletin()

    use(monkeypatch, waves, get=get)
    run.ingest("wave-forecast", store, files, NOW)
    buoy = read_panel(files, "wave-forecast")["items"][0]
    assert buoy["issuedAt"] == buoy["startAt"] == "2026-12-25T12:00:00Z" and len(buoy["waveHeight"]) == 385
    # The largest system, turned round to where it comes from.
    assert buoy["latest"] == {"waveHeight": 4.14, "wavePeriod": 16.2, "waveDirection": 19}
    assert not files.list("history/wave-forecast/")


def wave_grid(numbers, width, height, sea, tens=2):
    """A GRIB2 message such as NOAA's wave model writes. `sea` says which cells have a value."""
    picture = io.BytesIO()
    Image.frombytes("I;16", (len(numbers), 1), struct.pack(f"<{len(numbers)}H", *numbers)).save(
        picture, "JPEG2000", no_jp2=True, irreversible=False)
    grid = bytearray(72)
    struct.pack_into(">II", grid, 30, width, height)
    struct.pack_into(">II", grid, 46, 50_000_000, 210_000_000)
    struct.pack_into(">II", grid, 55, 49_000_000, 210_000_000 + (width - 1) * 500_000)
    packing = bytearray(23)
    struct.pack_into(">IHfHHB", packing, 5, len(numbers), 40, 0.0, 0x8001, tens, 16)  # times two to the power of -1
    mask = bytearray((len(sea) + 7) // 8)
    for i, wet in enumerate(sea):
        mask[i // 8] |= wet << (7 - i % 8)
    parts = {3: bytes(grid[5:]), 5: bytes(packing[5:]), 6: b"\0" + bytes(mask), 7: picture.getvalue()}
    body = b"".join(struct.pack(">IB", len(part) + 5, number) + part for number, part in parts.items()) + b"7777"
    return b"GRIB\0\0\0\2" + struct.pack(">Q", 16 + len(body)) + body


def test_a_grib_message_becomes_a_grid_with_its_land_left_out():
    field = grib.field(wave_grid([200, 400, 60_000], 2, 2, [1, 0, 1, 1]))
    assert field["values"] == [1.0, None, 2.0, 300.0]
    assert (field["north"], field["west"], field["step"]) == (50, -150, 0.5)
    with pytest.raises(grib.GribError):
        grib.field(b"GRIB")


def test_a_day_of_the_wave_map_is_its_highest_forecast_hour(monkeypatch, files):
    monkeypatch.setattr(waves, "_heights", lambda cycle, hour, get: [None, hour / 100, 5.0])
    monkeypatch.setattr(waves, "_newest", lambda *asked: datetime(2026, 12, 25, 12, tzinfo=timezone.utc))
    written, problems = waves.update_maps(files, NOW, lambda *a: None)
    assert (written[0], written[-1], len(written), problems) == ("2026-12-25", "2027-01-10", 17, {})
    assert read_json(files, maps.map_key(waves.MAP.ID, "2026-12-26"))["values"] == [None, 0.3, 5.0]  # hours 12 to 33
    described = maps.describe(files, waves.MAP, NOW)
    assert described["issuedAt"] == described["newestDataAt"] == "2026-12-25T12:00:00Z"
    assert "2026-12-25" not in waves.update_maps(files, NOW, lambda *a: None)[0]  # half a day must not replace it


# ---------- The sea since 1981 ----------
def test_months_since_1981_are_averaged_and_only_missing_ones_are_read(monkeypatch, files):
    monkeypatch.setattr(oisst, "WIDTH", 3)
    monkeypatch.setattr(oisst, "FIRST_MONTH", (2026, 9))
    days = {oisst.FINAL: ["2026-09-01", "2026-09-02", "2026-10-31", "2026-11-05"], oisst.PRELIMINARY: ["2026-11-05", "2026-12-01"]}
    asked = []

    def get(url):
        dataset = next(name for name in days if name in url)
        if url.endswith(".csv?time"):
            return "\n".join(["time", "UTC", *[f"{day}T12:00:00Z" for day in days[dataset]], ""]).encode()
        first, last = (part[:10] for part in urllib.parse.unquote(url).split("sst[(")[1].split(")][")[0].split("):("))
        asked.append((dataset == oisst.FINAL, first, last))
        rows = [f"{day}T12:00:00Z,0.0,{oisst.SOUTH + row * oisst.STEP},{oisst.WEST + column * oisst.STEP},"
                + ("NaN,NaN" if column == 2 else f"{10 + int(day[-2:])},{row}")
                for day in days[dataset] if first <= day <= last for row in range(oisst.HEIGHT) for column in range(3)]
        return "\n".join(["time,zlev,latitude,longitude,sst,anom", "UTC,m,,,,", *rows, ""]).encode()

    written, problems = oisst.update_maps(files, NOW, lambda *a: None, True, get=get)
    assert written == ["2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"] and not problems
    assert asked == [(True, "2026-09-01", "2026-11-05"), (False, "2026-12-01", "2026-12-01")]
    field = read_json(files, maps.map_key(oisst.MAP.ID, "2026-09-01"))
    assert field["values"][:3] == [71.0, 71.0, None] and field["values"][-3:] == [0.0, 0.0, None]  # north first
    south = read_panel(files, oisst.PANEL)["items"][0]
    assert south["months"][0] == {"month": "2026-09", "temperature": 11.5, "anomaly": 5.5, "days": 2}
    assert maps.describe(files, oisst.MAP, NOW)["every"] == "month"
    asked.clear()
    assert oisst.update_maps(files, NOW, lambda *a: None, get=get)[0] == ["2026-11-01", "2026-12-01"]
    assert len(read_panel(files, oisst.PANEL)["items"][0]["months"]) == 4  # the earlier months are still there


# ---------- What feeds the coast ----------
def cuti(until, value):
    """A pretend index: `value` gives a day's number at one latitude."""
    day, rows = datetime(1988, 1, 1), []
    while day <= until:
        rows += [f"{day:%Y-%m-%d}T00:00:00Z,{latitude}.0,{value(day, latitude)}" for latitude in range(31, 48)]
        day += timedelta(days=1)
    return "\n".join(["time,latitude,CUTI", "UTC,degrees_north,m2 s-1", *rows, ""]).encode()


def test_a_season_of_upwelling_is_compared_up_to_the_same_day(files):
    # 1.0 each day, 2.0 in 2026, and a surge every late September that a season still under way must not be held against.
    body = cuti(datetime(2026, 7, 31), lambda day, latitude: "NaN" if latitude == 46 else
                9 if (day.month, day.day) > (9, 20) else 2 if day.year == 2026 else 1)
    kept, asked = [], []
    items = [build() for _, build in upwelling.collect(NOW, lambda *a: kept.append(a), get=lambda url: asked.append(url) or body)]
    assert len(asked) == len(kept) == 1  # one answer holds every stretch
    oregon = next(item for item in items if item["id"] == "oregon")
    assert oregon["latitudes"] == [42.0, 43.0, 44.0, 45.0] and items[-1]["latitudes"] == [47.0]
    assert (oregon["seasonFrom"], oregon["seasonTo"]) == ("2026-04-01", "2026-07-31")
    assert oregon["latest"] == {"season": 2, "normalSeason": 1, "against": "stronger"}
    assert oregon["months"][-1] == {"month": "2026-07", "upwelling": 2, "normal": 1, "days": 31}


def test_early_in_the_year_the_last_whole_season_is_shown():
    body = cuti(datetime(2026, 4, 20), lambda day, latitude: 0.5 if day.year == 2025 else 1 + day.year % 3 / 10)
    item = next(upwelling.collect(NOW, lambda *a: None, get=lambda url: body))[1]()
    assert (item["seasonFrom"], item["seasonTo"], item["latest"]["against"]) == ("2025-04-01", "2025-09-30", "weaker")
    with pytest.raises(fetch.SourceError):
        next(upwelling.collect(NOW, lambda *a: None, get=lambda url: b"<html>moved"))[1]()


def test_plankton_maps_are_kept_by_month_and_read_near_the_shore(monkeypatch, files):
    monkeypatch.setattr(chlorophyll, "WIDTH", 4)
    monkeypatch.setattr(chlorophyll, "CELLS_FROM_SHORE", 2)
    monkeypatch.setattr(chlorophyll, "CLOUDLESS", "2026-09-01")
    asked = []

    def get(url):
        if url.endswith("csv?time"):
            return b"time\nUTC\n2026-07-16T00:00:00Z\n2026-09-16T00:00:00Z\n2026-10-16T00:00:00Z\n"
        asked.append(urllib.parse.unquote(url).split("[(")[1][:7])
        rows = [f"{asked[-1]}-16T00:00:00Z,0.0,{chlorophyll.SOUTH + row * chlorophyll.STEP},{228 + column * chlorophyll.STEP},{value}"
                for row in range(chlorophyll.HEIGHT) for column, value in enumerate((-9, "NaN" if asked[-1] == "2026-10" and row % 4 else 0.5, -0.1, "NaN"))]
        return "\n".join([f"time,altitude,latitude,longitude,{chlorophyll.VARIABLE}", "UTC,m,,,", *rows, ""]).encode()

    assert chlorophyll.update_maps(files, NOW, lambda *a: None, get=get) == (["2026-09-01", "2026-10-01"], {})
    october = read_panel(files, chlorophyll.PANEL)["items"][0]["months"][-1]
    assert october["month"] == "2026-10" and october["anomaly"] == -0.1  # a hole left by cloud is not the shore
    asked.clear()
    assert chlorophyll.update_maps(files, NOW, lambda *a: None, True, get)[0] == ["2026-07-01", "2026-09-01", "2026-10-01"]
    assert asked == ["2026-10", "2026-09", "2026-07"]
    assert read_json(files, maps.map_key(chlorophyll.MAP.ID, "2026-07-01"))["values"][:4] == [-9, 0.5, -0.1, None]
    oregon = next(item for item in read_panel(files, chlorophyll.PANEL)["items"] if item["id"] == "oregon")
    assert oregon["months"][0] == {"month": "2026-07", "anomaly": 0.2, "above": 0.5} and len(oregon["months"]) == 3
    files.delete(panel_key(chlorophyll.PANEL))  # a run cut short keeps its maps but not its panel
    asked.clear()
    assert len(chlorophyll.update_maps(files, NOW, lambda *a: None, True, get)[0]) == 3 and asked == ["2026-10", "2026-09"]
    assert maps.describe(files, chlorophyll.MAP, NOW)["newestDataAt"] == "2026-10-01T00:00:00Z"


def test_a_server_that_counts_longitude_eastward_is_asked_its_way(files):
    layer = maps.Layer("toxic-algae", "t", "chance", "s", "", "sla", 40, 41, -125, -124, 1, 1, 2, LIVE, eastward=True, starts="2026-12-20T12:00:00Z")
    asked = []

    def get(url):
        asked.append(urllib.parse.unquote(url))
        return grid({"live": ["2026-12-24"]}, [])(url).replace(b"-125", b"235").replace(b"-124", b"236")

    assert maps.update(layer, files, NOW, lambda *a: None, get=get) == (["2026-12-24"], {})
    assert "[(235):1:(236)]" in asked[-1]
    maps.update(layer, files, NOW, lambda *a: None, True, get)
    assert any("time[(2026-12-20T12:00:00Z):(last)]" in url for url in asked)  # and never for what it does not have
    assert read_json(files, maps.map_key("toxic-algae", "2026-12-24"))["west"] == -125


# ---------- Reading the servers ----------
def http_error(code, body=b"busy"):
    return urllib.error.HTTPError("https://x", code, "x", {}, io.BytesIO(body))


def test_a_busy_server_is_asked_again_and_a_refusal_is_not():
    answers = [http_error(503), io.BytesIO(b"ok")]

    def opener(request, timeout):
        answer = answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer

    assert fetch.get("https://x", opener, sleep=lambda s: None) == b"ok"
    answers[:] = [http_error(400), io.BytesIO(b"never")]
    with pytest.raises(fetch.SourceError):
        fetch.get("https://x", opener, sleep=lambda s: None)
    assert len(answers) == 1

    waited = []
    answers[:] = [http_error(403), io.BytesIO(b"forgiven")]
    assert fetch.get("https://x", opener, sleep=waited.append) == b"forgiven" and waited == [30]


def test_a_server_that_cannot_be_reached_is_left_alone_for_the_rest_of_the_run(monkeypatch, store, files):
    asked = []

    def opener(request, timeout):
        asked.append(request.full_url)
        raise urllib.error.URLError("no route")

    use(monkeypatch, buoys, get=lambda url: fetch.get(url, opener, sleep=lambda s: None))
    for tries in (3, 6):  # and the next run starts afresh
        with pytest.raises(run.RunFailed):
            run.ingest("buoys", store, files, NOW)
        assert len(asked) == tries
    assert "could not be reached" in store.all("runs")[-1]["problems"][buoys.STATIONS[-1][0]]


def test_erddap_questions_are_encoded_and_no_match_is_not_an_error():
    assert "time%3E=2026" in fetch.erddap_url("https://s", "d", ["time"], "time>=2026")

    def nothing(url):
        raise fetch.SourceError("HTTP 404: Your query produced no matching results.")

    assert fetch.erddap_rows("https://s", "d", ["time"], fetch=nothing) == ([], b"")


# ---------- What the site and console read ----------
@pytest.mark.parametrize("panel", sorted(run.PANELS))
def test_a_panel_nobody_has_collected_yet_is_not_found(call, monkeypatch, files, panel):
    monkeypatch.setattr(public_api, "get_files", lambda: files)
    assert call(None, "GET", f"/public/panels/{panel}")[0] == 404
    assert call(None, "GET", f"/public/history/{panel}/x")[0] == 404


def test_maps_history_and_cameras_reach_the_site(call, monkeypatch, store, files):
    monkeypatch.setattr(public_api, "get_files", lambda: files)
    monkeypatch.setattr(maps, "LAYERS", (LAYER,))
    today = f"{datetime.now(timezone.utc):%Y-%m-%d}"
    maps.update(LAYER, files, datetime.now(timezone.utc), lambda *a: None, get=grid({"live": [today]}, []))
    assert call(None, "GET", "/public/maps")[1]["layers"][0]["dates"] == [today]
    assert call(None, "GET", f"/public/maps/ssh-anomaly/{today}")[1]["values"][3] is None
    assert call(None, "GET", "/public/maps/ssh-anomaly/1999-01-01")[0] == 404
    use(monkeypatch, tide_gauges, get_json=noaa())
    run.ingest("tide-gauges", store, files, NOW)
    assert call(None, "GET", "/public/history/tide-gauges/9439040")[1]["name"] == "Astoria"
    beach = [camera for camera in call(None, "GET", "/public/cameras")[1]["cameras"] if camera["kind"] == "beach"]
    assert all(camera["url"].startswith("https://webcoos.org/") and camera["stream"].startswith("https://") for camera in beach)
    assert [item["id"] for item in read_panel(files, "cameras")["items"]] == [camera["id"] for camera in beach]


def test_one_stretch_of_coast_loads_without_the_rest(call, monkeypatch, store, files):
    monkeypatch.setattr(public_api, "get_files", lambda: files)
    use(monkeypatch, tide_gauges, get_json=noaa())
    run.ingest("tide-gauges", store, files, NOW)
    ask = lambda box: public_api.handler({"rawPath": "/public/panels/tide-gauges", "queryStringParameters": {"box": box},
                                          "requestContext": {"http": {"method": "GET"}}})
    names = [item["name"] for item in json.loads(ask("-124.2,32,-117,37")["body"])["items"]]
    assert "San Diego" in names and "Seattle" not in names
    assert [ask(box)["statusCode"] for box in ("1,2,3", "-117,32,-124,37", "a,b,c,d", "nan,1,2,3")] == [400] * 4


def test_every_source_is_in_the_catalog_with_its_real_fields(call):
    assert sorted(entry["id"] for entry in CATALOG) == sorted([*run.SOURCES, oisst.PANEL, chlorophyll.PANEL])  # drawn along with their maps
    assert {entry["id"] for entry in CATALOG if entry["kind"] == "map"} == set(run.LAYERS)
    assert call(None, "GET", "/public/catalog")[1]["datasets"][0]["caveats"]


def test_large_answers_are_compressed_only_for_those_who_ask(monkeypatch, files):
    monkeypatch.setattr(public_api, "get_files", lambda: files)
    files.write(maps.map_key("sst-anomaly", "2026-12-20"), json.dumps({
        "id": "x", "date": "2026-12-20", "unit": "m", "west": 0, "north": 0, "step": 1, "width": 9000, "height": 1,
        "values": [0.5] * 9000}).encode(), "application/json")
    event = {"rawPath": "/public/maps/sst-anomaly/2026-12-20", "requestContext": {"http": {"method": "GET"}}}
    plain = public_api.handler(event)
    small = public_api.handler({**event, "headers": {"accept-encoding": "gzip, br"}})
    assert "isBase64Encoded" not in plain and small["headers"]["content-encoding"] == "gzip"
    assert gzip.decompress(base64.b64decode(small["body"])).decode() == plain["body"]


def test_collected_data_reaches_the_site_and_runs_only_the_console(call, monkeypatch, store, files):
    monkeypatch.setattr(public_api, "get_files", lambda: files)
    use(monkeypatch, tide_gauges, get_json=noaa())
    run.ingest("tide-gauges", store, files, NOW)
    status, panel = call(None, "GET", "/public/panels/tide-gauges")
    assert status == 200 and panel["items"][0]["anomaly"][-2] == 0.25
    assert len(call(None, "GET", "/public/readings")[1]["readings"]) == len(tide_gauges.STATIONS)
    assert call(None, "GET", "/admin/ingest-runs")[0] == 401
    assert call("u-admin", "GET", "/admin/ingest-runs")[1]["runs"][0]["status"] == "ok"
