"""The network of all the data: a link is there because the data says so."""
import pytest

from handlers import dashboards, inventory, network
from handlers.ingest.files import LocalFiles, write_json, write_panel

BUOYS = [{"id": "b1", "name": "Both", "lat": 46.0, "lon": -124.5}, {"id": "b2", "name": "Waves only", "lat": 36.0, "lon": -122.5}]


@pytest.fixture
def files(tmp_path, monkeypatch):
    held = LocalFiles(tmp_path)
    write_panel(held, "buoys", {"items": BUOYS})
    write_json(held, "history/buoys/b1.json", {"startAt": "2026-01-01T00:00:00Z", "temperature": [9.0], "waveHeight": [1.0]})
    write_json(held, "history/buoys/b2.json", {"startAt": "2026-01-01T00:00:00Z", "temperature": [None], "waveHeight": [1.0]})
    write_panel(held, "sea-lions", {"items": [{"id": "s", "name": "Rock", "lat": 46.1, "lon": -124.5, "credit": "A. Watcher"}]})
    write_json(held, "maps/sst-anomaly/2026-01-02.json", {"date": "2026-01-02", "values": [1], "width": 1, "north": 46, "west": -124, "step": 1})
    for module in (inventory, network, dashboards):
        monkeypatch.setattr(module, "get_files", lambda: held)
    monkeypatch.setattr(inventory, "_listing", None)
    monkeypatch.setattr(inventory, "_spans", {})
    monkeypatch.setattr(inventory, "_months", {})
    monkeypatch.setattr(dashboards, "_warehouse", None)
    return held


@pytest.fixture
def read(files, call):
    def _read():
        status, found = call("u-admin", "GET", "/admin/network")
        assert status == 200
        return {node["id"]: node for node in found["nodes"]}, {(link["start"], link["end"]): link for link in found["links"]}
    return _read


def test_a_source_leads_from_its_provider_to_its_stations_and_what_they_measure(read):
    nodes, links = read()
    provider = next(node for node in nodes.values() if node["kind"] == "provider" and "Buoy Center" in node["name"])
    assert (provider["id"], "source/buoys") in links and ("source/buoys", "station/buoys/b1") in links
    assert nodes["station/buoys/b1"]["measures"] == nodes["source/buoys"]["measures"] == ["temperature", "waves"]
    assert nodes["station/buoys/b2"]["measures"] == ["waves"]  # its thermometer sends nothing


def test_sources_that_measure_the_same_thing_meet_there(read):
    _, links = read()
    assert ("source/buoys", "measure/temperature") in links and ("source/sst-anomaly", "measure/temperature") in links


def test_a_source_nobody_has_described_is_in_it_too(read):
    nodes, links = read()
    assert nodes["source/sea-lions"]["name"] == "Sea lions" and ("provider/A. Watcher", "source/sea-lions") in links
    assert ("source/sea-lions", "site") not in links and ("source/buoys", "site") in links and ("source/sst-anomaly", "site") in links


def test_only_stations_of_different_sources_that_are_close_are_neighbours(read):
    near = {pair: link["km"] for pair, link in read()[1].items() if link["kind"] == "near"}
    assert near == {("station/buoys/b1", "station/sea-lions/s"): 11.1}


def test_a_dashboard_is_linked_to_the_sources_its_queries_read(store, read):
    def workspace(name, sql, **more):
        store.put("workspaces", {"workspaceId": name, "userId": "u-admin", "personName": "A", "title": name, "model": "m", "revision": 1,
                                 "updatedAt": "2026-01-01T00:00:00Z", "dashboard": {"turnId": "t", "title": "T", "code": "", "queries": [
                                     {"name": "q", "sql": sql}]}, **more})
    workspace("one", "SELECT * FROM buoys JOIN map_sst_anomaly")
    workspace("two", "SELECT * FROM latest_readings WHERE source = 'buoys'")
    workspace("gone", "SELECT * FROM buoys", archived=True)
    nodes, links = read()
    assert {pair for pair in links if pair[1].startswith("dashboard/")} == {
        ("source/buoys", "dashboard/one"), ("source/sst-anomaly", "dashboard/one"), ("source/buoys", "dashboard/two")}
    assert "dashboard/gone" not in nodes


def test_only_an_admin_sees_it(call):
    assert call(None, "GET", "/admin/network")[0] in (401, 403) and call("u-viewer", "GET", "/admin/network")[0] == 403


def test_nothing_collected_is_an_empty_network(tmp_path, read, monkeypatch):
    empty = LocalFiles(tmp_path / "none")
    for module in (inventory, network, dashboards):
        monkeypatch.setattr(module, "get_files", lambda: empty)
    assert read() == ({}, {})


def test_the_air_is_not_the_water(files, read):
    place = {"id": "w1", "name": "Pier", "lat": 40.0, "lon": -124.2}
    write_panel(files, "weather", {"items": [{**place, "airTemperature": [11.0], "windSpeed": [4.0]}]})
    write_panel(files, "weather-forecast", {"items": [{**place, "periods": [{"temperature": 12, "windLow": 3}]}]})
    nodes, _ = read()
    assert nodes["station/weather/w1"]["measures"] == nodes["station/weather-forecast/w1"]["measures"] == ["weather"]


def test_warnings_are_a_source_without_stations(files, read):
    write_panel(files, "warnings", {"items": [{"id": "urn:1", "name": "Gale Warning", "lat": 46.0, "lon": -124.5, "endsAt": "2026-01-02T00:00:00Z"}]})
    nodes, _ = read()
    assert nodes["source/warnings"]["measures"] == ["weather"]
    assert not any(node.startswith("station/warnings/") for node in nodes)


def test_cameras_carry_their_photos_and_every_provider(files, read):
    files.write("photos/siuslaw/2026-12/20261225T2007.jpg", b"picture", "image/jpeg")
    files.write("photos-hidden/siuslaw/2026-12/20261225T2107.jpg", b"picture", "image/jpeg")
    files.write("photos/buoy-46029/2026-12/20261224T2010.jpg", b"picture", "image/jpeg")
    nodes, links = read()
    beach = nodes["station/cameras/siuslaw"]
    assert (beach["photos"], beach["hidden"], beach["file"]) == (2, 1, "photos/siuslaw/")
    assert nodes["source/cameras"]["photos"] == 3
    assert {start for start, end in links if end == "source/cameras"} == {"provider/WebCOOS / NANOOS", "provider/NOAA National Data Buoy Center"}
