"""The pipeline's files as SQL tables: read by their shape, and only read."""
import json

import pytest

from handlers.common.store import FixtureStore
from handlers.ingest.catalog import CATALOG
from handlers.ingest.files import LocalFiles, write_panel
from handlers.ingest.run import SOURCES
from handlers.publication_list import KNOWN
from handlers.warehouse import QueryError, Warehouse

BUOY = {"id": "b1", "name": "Buoy 1", "lat": 46.1, "lon": -124.5, "newestDataAt": "2026-12-25T02:00:00Z",
        "latest": {"wave": 3.0}, "startAt": "2026-12-25T00:00:00Z", "wave": [1.0, None, 3.0]}


@pytest.fixture
def files(tmp_path):
    return LocalFiles(tmp_path)


@pytest.fixture
def house(files):
    write_panel(files, "wave-buoys", {"items": [BUOY]})
    return Warehouse(files, FixtureStore())


def test_every_source_that_is_collected_is_described_for_the_analyst():
    assert set(SOURCES) <= {entry["id"] for entry in CATALOG}


def test_a_source_nobody_has_described_can_be_asked_about_as_soon_as_it_is_collected(house):
    assert house.query("SELECT name, latest_wave FROM wave_buoys")["rows"] == [["Buoy 1", 3.0]]
    assert house.query("SELECT time, wave FROM wave_buoys_hourly")["rows"] == [
        ["2026-12-25T00:00:00Z", 1.0], ["2026-12-25T02:00:00Z", 3.0]]
    source = house.catalog()[0]
    assert source["title"] == "Wave buoys" and source["newestDataAt"] == "2026-12-25T02:00:00Z"
    assert [table["name"] for table in source["tables"]] == ["wave_buoys", "wave_buoys_hourly"]


def test_history_joins_the_panel_without_counting_an_hour_twice(files, house):
    files.write("history/wave-buoys/b1.json", json.dumps(
        {"id": "b1", "startAt": "2026-12-24T22:00:00Z", "wave": [7.0, 8.0, 9.0]}).encode(), "application/json")
    assert house.query("SELECT time, wave FROM wave_buoys_hourly")["rows"] == [
        ["2026-12-24T22:00:00Z", 7.0], ["2026-12-24T23:00:00Z", 8.0],
        ["2026-12-25T00:00:00Z", 1.0], ["2026-12-25T02:00:00Z", 3.0]]


def test_profiles_become_a_row_for_each_depth(files, house):
    write_panel(files, "gliders", {"items": [{"id": "g", "name": "G", "depthStep": 10, "profiles": [
        {"at": "2026-12-25T00:00:00Z", "temperature": [11.0, None, 9.0]}]}]})
    rows = house.query("SELECT time, depth, temperature FROM gliders_profiles")["rows"]
    assert rows == [["2026-12-25T00:00:00Z", 0, 11.0], ["2026-12-25T00:00:00Z", 20, 9.0]]
    files.write("history/gliders/g.json", json.dumps({"id": "g", "profiles": [
        {"at": "2026-12-24T00:00:00Z", "temperature": [8.0]}, {"at": "2026-12-25T00:00:00Z", "temperature": [99.0]}]}).encode(), "x")
    fresh = Warehouse(files, FixtureStore()).query("SELECT time, temperature FROM gliders_profiles")["rows"]
    assert fresh == [["2026-12-24T00:00:00Z", 8.0], ["2026-12-25T00:00:00Z", 11.0], ["2026-12-25T00:00:00Z", 9.0]]


def test_a_map_loads_only_the_days_that_are_asked_for(files, house):
    for n in (1, 2, 3):
        files.write(f"maps/sst/2026-12-0{n}.json", json.dumps({"date": f"2026-12-0{n}", "north": 48.0, "west": -126.0, "step": 0.5, "unit": "degC",
                    "width": 2, "height": 1, "values": [n, None]}).encode(), "application/json")
    ask = "SELECT date, lat, lon, value FROM map_sst ORDER BY date"
    assert house.query(ask)["rows"] == [["2026-12-03", 48.0, -126.0, 3]]
    assert [row[0] for row in house.query(ask, map_days=2, map_until="2026-12-02")["rows"]] == ["2026-12-01", "2026-12-02"]
    assert "degC" in house.catalog()[1]["tables"][0]["meanings"]["value"]
    with pytest.raises(QueryError):
        house.query(ask, map_days=400)


@pytest.mark.parametrize("sql", [
    "DELETE FROM wave_buoys", "DROP TABLE wave_buoys", "ATTACH '/etc/passwd' AS x", "PRAGMA table_info(wave_buoys)",
    "CREATE TABLE t (a)", "SELECT 1; SELECT 2", "SELECT load_extension('x')", "SELECT * FROM users", "", "nonsense"])
def test_nothing_but_one_select_of_the_ocean_data_is_run(house, sql):
    with pytest.raises(QueryError):
        house.query(sql)


def test_a_query_that_never_ends_is_stopped(house, monkeypatch):
    monkeypatch.setattr("handlers.warehouse.QUERY_SECONDS", 0.2)
    with pytest.raises(QueryError, match="stopped after"):
        house.query("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT count(*) FROM n")


def test_the_answer_says_when_rows_were_left_out(house):
    many = "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 10) SELECT i FROM n"
    assert house.query(many, most=10)["more"] is False
    cut = house.query(many, most=4)
    assert cut["more"] is True and len(cut["rows"]) == 4


def test_the_added_statistics_are_right_and_an_infinite_number_is_left_out(house):
    points = "WITH p(x, y) AS (VALUES (1, 3.0), (2, 5.0), (3, 7.0), (4, 9.0)) "
    row = house.query(points + "SELECT median(x), percentile(x, 50), slope(y, x), corr(x, y), stddev(x), 9e999 FROM p")["rows"][0]
    assert row[:4] == pytest.approx([2.5, 2.5, 2.0, 1.0]) and row[4] == pytest.approx(1.29099, abs=1e-4) and row[5] is None
    assert house.query("SELECT median(wave), stddev(wave) FROM wave_buoys_hourly WHERE wave > 99")["rows"] == [[None, None]]


def test_five_years_of_days_are_a_table_of_their_own(files, house):
    files.write("panels/buoys.json", json.dumps({"items": [{"id": "b1", "name": "Buoy One", "lat": 44.6, "lon": -124.5,
        "startAt": "2026-12-25T00:00:00Z", "waveHeight": [2.0, 3.0], "newestDataAt": "2026-12-25T01:00:00Z"}]}).encode(), "application/json")
    assert not any(name.endswith("_daily") for name in house.tables())
    files.write("daily/buoys/b1.json", json.dumps({"id": "b1", "name": "An older name", "startAt": "2022-01-01T00:00:00Z",
        "stepHours": 24, "waveHeight": [1.5, None, 4.0], "waveHeightMax": [2.5, None, 9.1]}).encode(), "application/json")
    house._read.clear()
    assert house.query("SELECT name, date, waveHeight, waveHeightMax FROM buoys_daily ORDER BY date")["rows"] == [
        ["Buoy One", "2022-01-01", 1.5, 2.5], ["Buoy One", "2022-01-03", 4.0, 9.1]]
    table = next(t for source in house.catalog() for t in source["tables"] if t["name"] == "buoys_daily")
    assert "five years" in table["about"] and "highest hour" in table["meanings"]["waveHeightMax"]


def test_the_hall_of_fame_can_be_asked_about_without_who_added_what(house):
    house.store.put("publications", {"publicationId": "p1", "title": "New", "authors": ["Ann", "Bo"], "year": 2026, "kind": "article",
                                     "url": "https://a.example", "addedBy": "Secret Name"})
    house.store.put("publications", {**KNOWN[0], "hidden": True})
    answer = house.query("SELECT * FROM publications ORDER BY year DESC")
    assert answer["rows"][0][answer["columns"].index("authors")] == "Ann; Bo" and len(answer["rows"]) == len(KNOWN)
    assert "Secret" not in str(answer) and KNOWN[0]["publicationId"] not in str(answer["rows"])
    entry = next(source for source in house.catalog() if source["id"] == "publications")
    assert entry["tables"][0]["meanings"]["summary"] and house.catalog()[-1]["id"] == "pipeline"
