"""The data pipeline, against answers shaped like the ones the real servers gave. No network."""
import base64
import gzip
import io
import json
import urllib.error
import urllib.parse
from datetime import datetime, timedelta, timezone

import pytest

from handlers import public_api
from handlers.ingest import buoys, chaba, fetch, gliders, history, maps, run, tide_gauges
from handlers.ingest.catalog import CATALOG
from handlers.ingest.files import LocalFiles, history_key, read_json, read_panel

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
    original = module.collect
    monkeypatch.setattr(module, "collect", lambda now, keep, days: original(now, keep, days, **replacements))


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
LAYER = maps.Layer("ssh-anomaly", "t", "m", "s", "b", "sla", 0, 40, 41, -125, -124, 1, 1, 3, LIVE, ARCHIVE)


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
    assert all(camera["url"].startswith("https://webcoos.org/") for camera in call(None, "GET", "/public/cameras")[1]["cameras"])
    assert all(camera["stream"].startswith("https://") for camera in call(None, "GET", "/public/cameras")[1]["cameras"])
    assert [item["id"] for item in read_panel(files, "cameras")["items"]] == [c["id"] for c in call(None, "GET", "/public/cameras")[1]["cameras"]]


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
    assert sorted(entry["id"] for entry in CATALOG) == sorted(run.SOURCES)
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
