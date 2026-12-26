"""The inventory and the file browser: what they count, and that they open our files and nothing else."""
import base64
import gzip
import json

import pytest

from handlers import inventory
from handlers.ingest.files import LocalFiles, write_json, write_panel, write_raw

ME = "u-admin"
BUOY = {"id": "b1", "name": "Buoy One", "startAt": "2026-01-01T00:00:00Z", "wave": [None, 1.0, 2.0, None], "wind": [None, None, 5, None]}


@pytest.fixture(autouse=True)
def files(tmp_path, monkeypatch):
    held = LocalFiles(tmp_path / "data")
    write_panel(held, "buoys", {"items": [{"id": "b1", "name": "Buoy One"}]})
    write_json(held, "history/buoys/b1.json", BUOY)
    write_json(held, "history/gliders/g.json", {"id": "g", "columns": [
        {"at": "2025-03-01T06:00:00Z", "temperature": [9.0, None]}, {"at": "2025-03-02T06:00:00Z", "temperature": [8.0, 7.0]}]})
    write_raw(held, "buoys", "2026-12-26", "b1.csv", b"time,WTMP\nUTC,degree_C\n" + b"2026-12-25T00:00:00Z,9.5\n" * 450)
    for day in ("2025-12-31", "2026-01-02"):
        write_json(held, f"maps/sst-anomaly/{day}.json", {"date": day, "values": [1]})
    held.write("pictures/w1/t1.jpg", b"a dashboard", "image/jpeg")
    (tmp_path / "secret.json").write_text("{}")
    monkeypatch.setattr(inventory, "get_files", lambda: held)
    monkeypatch.setattr(inventory, "_listing", None)
    monkeypatch.setattr(inventory, "_spans", {})
    monkeypatch.setattr(inventory, "_months", {})
    return held


@pytest.fixture
def get(store, claims_of):
    def _get(path, **query):
        event = {"rawPath": path, "queryStringParameters": query or None, "requestContext": {
            "http": {"method": "GET"}, "authorizer": {"jwt": {"claims": claims_of(ME)}}}}
        result = inventory.router.dispatch(event, store=store)
        return result["statusCode"], json.loads(result["body"])
    return _get


def test_the_inventory_says_which_dates_really_have_readings(get):
    found = get("/admin/inventory")[1]
    by_id = {source["id"]: source for source in found["sources"]}
    buoys, gliders, maps = by_id["buoys"], by_id["gliders"], by_id["sst-anomaly"]
    assert found["files"] == 6 and found["bytes"] == sum(source["bytes"] for source in found["sources"])
    assert (buoys["since"], buoys["until"], buoys["readings"]) == ("2026-01-01T01:00:00Z", "2026-01-01T02:00:00Z", 3)
    assert buoys["items"][0]["name"] == "Buoy One" and buoys["places"] == ["history/buoys/", "panels/buoys.json", "raw/buoys/"]
    assert (gliders["since"], gliders["readings"]) == ("2025-03-01T06:00:00Z", 3)
    assert (maps["since"], maps["until"], maps["mapDays"]) == ("2025-12-31T00:00:00Z", "2026-01-02T00:00:00Z", 2)


def test_a_station_with_no_reading_at_all_is_listed_without_dates(files, get):
    write_json(files, "history/buoys/b1.json", {**BUOY, "wave": [None], "wind": []})
    item = get("/admin/inventory")[1]["sources"][0]["items"][0]
    assert item["since"] is None and item["readings"] == 0


def test_folders_are_stepped_through_one_level_at_a_time(get):
    top = {entry["key"]: entry for entry in get("/admin/files")[1]["entries"]}
    assert set(top) == {"history/", "maps/", "panels/", "raw/"} and top["maps/"]["files"] == 2
    assert "day we downloaded" in get("/admin/files", **{"in": "raw/buoys/"})[1]["about"]
    inside = get("/admin/files", **{"in": "raw/buoys/2026-12-26"})[1]["entries"]
    assert [(entry["name"], entry["label"], entry["folder"]) for entry in inside] == [("b1.csv.gz", "Buoy One", False)]
    assert get("/admin/files", **{"in": "raw/nothing/"})[0] == get("/admin/files", **{"in": "pictures/"})[0] == 404


def test_a_table_opens_a_page_at_a_time(get):
    key = "raw/buoys/2026-12-26/b1.csv.gz"
    page = get("/admin/files/open", key=key)[1]
    assert (page["kind"], page["columns"], len(page["rows"]), page["total"]) == ("table", ["time", "WTMP"], 200, 451)
    last = get("/admin/files/open", key=key, **{"from": "400"})[1]
    assert (last["first"], len(last["rows"])) == (400, 51)
    assert get("/admin/files/open", key=key, **{"from": "-1"})[0] == 400


def test_json_text_and_anything_else(files, get):
    assert get("/admin/files/open", key="history/buoys/b1.json")[1]["value"] == BUOY
    files.write("raw/x/notes.txt", b"hello", "text/plain")
    files.write("raw/x/picture.bin", b"\xff\xfe\x00", "x")
    files.write("raw/x/broken.csv.gz", b"not gzip", "x")
    files.write("raw/x/broken.json", b"{", "x")
    kinds = [get("/admin/files/open", key=f"raw/x/{name}")[1]["kind"] for name in ("notes.txt", "picture.bin", "broken.csv.gz", "broken.json")]
    assert kinds == ["text", "none", "none", "none"]


def test_a_download_is_the_file_as_we_hold_it(get):
    url = get("/admin/files/link", key="raw/buoys/2026-12-26/b1.csv.gz")[1]["url"]
    assert gzip.decompress(base64.b64decode(url.split(",")[1])).startswith(b"time,WTMP")


@pytest.mark.parametrize("path", ["/admin/files/open", "/admin/files/link"])
@pytest.mark.parametrize("key", ["../secret.json", "raw/../../secret.json", "raw/buoys/", "raw/buoys/2026-12-26/b1", "", "/etc/passwd", "pictures/w1/t1.jpg"])
def test_nothing_but_our_own_files_can_be_opened(get, path, key):
    assert get(path, key=key)[0] == 404


@pytest.mark.parametrize("path", ["/admin/inventory", "/admin/files", "/admin/files/open", "/admin/files/link"])
def test_only_an_admin_sees_the_files(call, path):
    assert call(None, "GET", path)[0] in (401, 403) and call("u-viewer", "GET", path)[0] == 403


def add_photos(files):
    for month, stamp in (("2025-12", "20251225T2007"), ("2026-12", "20261225T2007"), ("2026-12", "20261225T2107")):
        for folder, kind in (("photos", "jpg"), ("photos-small", "webp")):
            files.write(f"{folder}/siuslaw/{month}/{stamp}.{kind}", b"picture", "image/jpeg")
    files.write("photos/buoy-46029/2026-12/20261224T2010.jpg", b"picture", "image/jpeg")
    for kind in ("jpg", "webp"):
        files.write(f"photos-hidden/siuslaw/2026-12/20261226T2007.{kind}", b"picture", "image/jpeg")


def test_photos_are_counted_by_camera_and_hidden_ones_are_marked(files, get):
    add_photos(files)
    source = next(source for source in get("/admin/inventory")[1]["sources"] if source["id"] == "cameras")
    beach, buoy = sorted(source["items"], key=lambda item: item["name"], reverse=True)
    assert (beach["photos"], beach["hidden"], beach["since"], beach["until"]) == (4, 1, "2025-12-25T20:07:00Z", "2026-12-26T20:07:00Z")
    assert (buoy["name"], buoy["photos"], buoy["hidden"]) == ("Columbia River Bar", 1, 0)
    assert (source["photos"], source["hidden"], source["places"]) == (5, 1, ["photos/", "photos-hidden/"])


def test_photos_are_stepped_through_by_camera_and_month(files, get):
    add_photos(files)
    top = {entry["key"]: entry["files"] for entry in get("/admin/files")[1]["entries"]}
    assert top["photos/"] == 4 and top["photos-hidden/"] == 2 and "photos-small/" not in top
    assert {e["key"]: (e["label"], e["files"]) for e in get("/admin/files", **{"in": "photos/"})[1]["entries"]} == {
        "photos/siuslaw/": ("Siuslaw River mouth", 3), "photos/buoy-46029/": ("Columbia River Bar", 1)}
    assert [e["key"] for e in get("/admin/files", **{"in": "photos/siuslaw/"})[1]["entries"]] == ["photos/siuslaw/2025-12/", "photos/siuslaw/2026-12/"]
    month = get("/admin/files", **{"in": "photos/siuslaw/2026-12/"})[1]["entries"]
    assert [(e["name"], e["label"], e["folder"]) for e in month] == [
        ("20261225T2007.jpg", "Dec 25, 12:07 PM Pacific", False), ("20261225T2107.jpg", "Dec 25, 1:07 PM Pacific", False)]


def test_a_hidden_photo_opens_for_an_admin_and_says_so(files, get):
    add_photos(files)
    seen = get("/admin/files/open", key="photos/siuslaw/2026-12/20261225T2007.jpg")[1]
    hidden = get("/admin/files/open", key="photos-hidden/siuslaw/2026-12/20261226T2007.jpg")[1]
    assert seen["kind"] == hidden["kind"] == "image" and seen["url"] and (seen["hidden"], hidden["hidden"]) == (False, True)


def test_a_station_begins_with_the_oldest_of_its_years(files, get):
    write_json(files, "years/buoys/b1/2022.json", {**BUOY, "startAt": "2022-05-01T00:00:00Z"})
    write_json(files, "years/buoys/b1/2026.json", BUOY)
    buoys = next(source for source in get("/admin/inventory")[1]["sources"] if source["id"] == "buoys")
    assert (buoys["since"], buoys["until"], buoys["readings"]) == ("2022-05-01T01:00:00Z", "2026-01-01T02:00:00Z", 3)
