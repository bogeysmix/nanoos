"""The data pipeline, against answers shaped like the ones the real servers gave. No network."""
import io
import json
import urllib.error
from datetime import datetime, timedelta, timezone

import pytest

from handlers import public_api
from handlers.ingest import chaba, fetch, gliders, run, tide_gauges
from handlers.ingest.files import LocalFiles, read_panel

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
            if "product=predictions" in url:
                answer = {"predictions": [{"t": at, "v": "1.0"} for at in stamps]}
            else:
                answer = {"data": [{"t": at, "v": "1.25", "f": flags(at)} for at in stamps]}
        return answer, json.dumps(answer).encode()

    return get_json


def use(monkeypatch, module, **replacements):
    original = module.collect
    monkeypatch.setattr(module, "collect", lambda now, keep: original(now, keep, **replacements))


# ---------- Tide gauges ----------
def test_a_tide_gauge_run_publishes_the_difference_from_the_predicted_tide(monkeypatch, store, files):
    use(monkeypatch, tide_gauges, get_json=noaa())
    assert run.ingest("tide-gauges", store, files, NOW)["status"] == "ok"
    gauge = read_panel(files, "tide-gauges")["items"][0]
    assert gauge["latest"] == {"observed": 1.25, "predicted": 1.0, "anomaly": 0.25}
    assert len(gauge["anomaly"]) == tide_gauges.HOURS and gauge["anomaly"][-2:] == [0.25, None]  # 4 samples: too few
    assert gauge["newestDataAt"] == "2026-12-25T23:18:00Z"
    assert len(store.all("readings")) == len(tide_gauges.STATIONS)
    assert list(files.root.glob("raw/tide-gauges/2026-12-25/9439040/*.gz"))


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
    body = (",".join(chaba.COLUMNS) + "\nUTC,m,degree_C,\n"
            "2026-12-25T20:00:00Z,1.0,NaN,4\n2026-12-25T20:10:00Z,1.5,10.5,1\n"
            "2026-12-25T21:00:00Z,1.0,11.0,1\n2026-12-25T21:10:00Z,1.5,10.0,1\n"
            "2026-12-25T22:00:00Z,1.5,77365.0,4\n").encode()
    use(monkeypatch, chaba, get=lambda url: body)
    run.ingest(chaba.ID, store, files, NOW)
    item = read_panel(files, chaba.ID)["items"][0]
    assert item["temperature"][-4:] == [10.5, 11.0, None, None]
    assert item["newestDataAt"] == "2026-12-25T21:10:00Z" and len(item["temperature"]) == chaba.HOURS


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
@pytest.mark.parametrize("panel", ["tide-gauges", "chaba-surface-temperature", "gliders"])
def test_a_panel_nobody_has_collected_yet_is_not_found(call, monkeypatch, files, panel):
    monkeypatch.setattr(public_api, "get_files", lambda: files)
    assert call(None, "GET", f"/public/panels/{panel}")[0] == 404


def test_collected_data_reaches_the_site_and_runs_only_the_console(call, monkeypatch, store, files):
    monkeypatch.setattr(public_api, "get_files", lambda: files)
    use(monkeypatch, tide_gauges, get_json=noaa())
    run.ingest("tide-gauges", store, files, NOW)
    status, panel = call(None, "GET", "/public/panels/tide-gauges")
    assert status == 200 and panel["items"][0]["anomaly"][-2] == 0.25
    assert len(call(None, "GET", "/public/readings")[1]["readings"]) == len(tide_gauges.STATIONS)
    assert call(None, "GET", "/admin/ingest-runs")[0] == 401
    assert call("u-admin", "GET", "/admin/ingest-runs")[1]["runs"][0]["status"] == "ok"
