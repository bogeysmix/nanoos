"""Photos from the cameras: collecting them, serving them, hiding them, and fetching the past."""
import io
import json
from datetime import datetime, timedelta, timezone

import pytest
from PIL import Image

from handlers import camera_photos
from handlers.cameras import BUOY_CAMERAS, CAMERAS, EVERY_CAMERA
from handlers.ingest.fetch import SourceError
from handlers.ingest.files import LocalFiles
from handlers.photos import beach, buoys, collect, past, shelf

NOON = datetime(2026, 12, 25, 20, 7, tzinfo=timezone.utc)  # midday on the west coast
NIGHT = datetime(2026, 12, 26, 9, 7, tzinfo=timezone.utc)
BEACH, BUOY = "bastendorff", "buoy-46029"
ADMIN = "u-admin"


def jpeg(color=(90, 120, 150), size=(1280, 720)):
    made = io.BytesIO()
    Image.new("RGB", size, color).save(made, "JPEG")
    return made.getvalue()


@pytest.fixture
def files(tmp_path, monkeypatch):
    held = LocalFiles(tmp_path)
    monkeypatch.setattr(camera_photos, "get_files", lambda: held)
    monkeypatch.setattr("handlers.public_api.get_files", lambda: held)
    monkeypatch.setattr(past, "_token", past.LocalToken())
    return held


@pytest.fixture
def coast(monkeypatch):
    """Every camera at once: `code_at` is when NOAA's newest picture is from, `gone` are hours NOAA has none for."""
    world = {"code_at": NOON.replace(minute=10) - timedelta(hours=1), "gone": set(), "down": set(), "asked": []}

    def picture(code, at):
        world["asked"].append((code, at))
        return None if at in world["gone"] else jpeg(size=(2880, 300))

    def take(camera, now):
        if camera["id"] in world["down"]:
            raise SourceError("no answer")
        return (now - timedelta(days=40), None) if camera["id"].startswith("oceanshores") else (now, jpeg())

    monkeypatch.setattr(buoys, "newest", lambda: {c["station"]: ("Z58A", world["code_at"]) for c in BUOY_CAMERAS[:4]})
    monkeypatch.setattr(buoys, "picture", picture)
    monkeypatch.setattr(beach, "take", take)
    return world


def add(files, camera, *times):
    for at in times:
        assert shelf.save(files, camera, at, jpeg())
    shelf.write(files, shelf.STATUS, {**shelf.status(files), camera: {"newest": shelf.newest(files, camera)}})


# ---------- Reading a camera ----------
PLAYLIST = """#EXTM3U
#EXT-X-MAP:URI="init.m4s"
#EXTINF:6.0,
#EXT-X-PROGRAM-DATE-TIME:2026-12-25T20:05:00.500+0000
a.m4s
#EXTINF:6.0,
#EXT-X-PROGRAM-DATE-TIME:2026-12-25T20:05:06.500+0000
b.m4s
"""


def test_the_newest_piece_of_video_is_found_with_its_own_time():
    (piece, at), start = beach.newest_piece(PLAYLIST)
    assert (piece, start) == ("b.m4s", "init.m4s") and at == datetime(2026, 12, 25, 20, 5, 6, 500_000, tzinfo=timezone.utc)
    (_, later), _ = beach.newest_piece(PLAYLIST + "#EXTINF:6.0,\nc.m4s\n")  # no time of its own: it follows the one before
    assert later - at == timedelta(seconds=6)


def test_a_camera_that_is_down_gives_no_photo_though_it_still_answers():
    asked = []

    def fetch(url):
        asked.append(url)
        return b"#EXTM3U\nsmall.m3u8\n" if url.endswith("hls.m3u8") else PLAYLIST.encode()

    camera = {"stream": "https://video.example/x/hls.m3u8"}
    at, picture = beach.take(camera, NOON + timedelta(days=2), fetch)
    assert picture is None and at.day == 25
    assert asked == ["https://video.example/x/hls.m3u8", "https://video.example/x/small.m3u8"]


def test_a_picture_comes_out_of_real_video():
    av = pytest.importorskip("av")
    made = io.BytesIO()
    with av.open(made, "w", format="mp4") as film:
        track = film.add_stream("mpeg4", rate=10)
        track.width, track.height, track.pix_fmt = 320, 180, "yuv420p"
        for _ in range(3):
            for packet in track.encode(av.VideoFrame.from_image(Image.new("RGB", (320, 180), (200, 40, 40)))):
                film.mux(packet)
        for packet in track.encode():
            film.mux(packet)
    picture = Image.open(io.BytesIO(beach.first_frame(made.getvalue())))
    assert picture.size == (320, 180) and picture.getpixel((100, 100))[0] > 150
    with pytest.raises(SourceError):
        beach.first_frame(b"not video")


def test_noaas_list_says_which_code_and_when():
    rows = [{"id": "46029", "img": "Z58A_2026_12_25_2010.jpg"}, {"id": "46087", "img": None}, {"id": "1", "img": "odd.jpg"}]
    assert buoys.newest(lambda url: (rows, b"")) == {"46029": ("Z58A", datetime(2026, 12, 25, 20, 10, tzinfo=timezone.utc))}


def test_a_picture_noaa_does_not_have_is_not_an_error_but_trouble_is():
    def fetch(status):
        def get(url):
            raise SourceError(f"HTTP {status} from {url}")
        return get

    assert buoys.picture("Z58A", NOON, fetch(404)) is None
    with pytest.raises(SourceError):
        buoys.picture("Z58A", NOON, fetch(500))


# ---------- Keeping photos ----------
def test_a_photo_is_kept_with_a_small_copy_and_one_of_the_dark_is_not(files):
    assert shelf.save(files, BEACH, NOON, jpeg())
    assert not shelf.save(files, BEACH, NOON + timedelta(hours=1), jpeg((3, 3, 3)))
    assert files.list("photos") == [f"photos-small/{BEACH}/2026-12/20261225T2007.webp", f"photos/{BEACH}/2026-12/20261225T2007.jpg"]
    assert Image.open(io.BytesIO(files.read(shelf.small_key(BEACH, "20261225T2007")))).size == (640, 360)
    with pytest.raises(shelf.Unusable):
        shelf.save(files, BEACH, NOON, b"half a file")


def test_an_hour_gives_one_photo_from_every_working_camera(files, coast):
    result = collect.hour(files, NOON, hours_back=1.5)
    assert result == {"saved": 5 + 4, "failed": []}
    status = shelf.status(files)
    assert "nothing new since 15 November 2026" in status["oceanshores_west"]["problem"]
    assert "no picture" in status[BUOY_CAMERAS[-1]["id"]]["problem"]
    assert status[BEACH] == {"triedAt": "2026-12-25T20:07:00Z", "problem": None, "newest": "20261225T2007"}


def test_running_again_in_the_same_hour_asks_nobody_for_a_photo_we_have(files, coast):
    collect.hour(files, NOON)
    asked = len(coast["asked"])
    assert collect.hour(files, NOON + timedelta(minutes=20))["saved"] == 0 and len(coast["asked"]) == asked


def test_nothing_is_asked_for_at_night(files, coast):
    coast["code_at"] = NIGHT
    assert collect.hour(files, NIGHT, hours_back=2)["saved"] == 0 and coast["asked"] == []


def test_a_missed_hour_is_filled_in_later(files, coast):
    missing = coast["code_at"] - timedelta(hours=1)
    coast["gone"] = {missing}
    collect.hour(files, NOON)
    station = BUOY_CAMERAS[0]["id"]
    assert shelf.stamp_of(missing) not in shelf.stamps(files, station, "2026-12")
    coast["gone"] = set()
    collect.hour(files, NOON + timedelta(minutes=30))
    assert shelf.stamp_of(missing) in shelf.stamps(files, station, "2026-12")


def test_one_cameras_trouble_is_noted_and_all_of_them_failing_is_an_alarm(files, coast, monkeypatch):
    coast["down"] = {BEACH}
    assert collect.hour(files, NOON)["failed"] == [BEACH]
    assert shelf.status(files)[BEACH]["problem"] == "no answer"
    coast["down"] = {camera["id"] for camera in CAMERAS}
    monkeypatch.setattr(buoys, "newest", lambda: 1 / 0)
    with pytest.raises(collect.NothingWorked):
        collect.hour(files, NOON + timedelta(hours=1))


def test_a_camera_switched_off_is_left_alone(files, coast, call):
    assert call(ADMIN, "PATCH", f"/admin/cameras/{BEACH}", {"collect": False})[0] == 200
    collect.hour(files, NOON)
    assert shelf.months(files, BEACH) == []


# ---------- The public site ----------
def test_the_site_lists_beach_cameras_and_the_buoys_that_have_sent_a_picture(files, call):
    add(files, BUOY, NOON)
    cameras = call(None, "GET", "/public/cameras")[1]["cameras"]
    assert [c["id"] for c in cameras] == [*(c["id"] for c in CAMERAS), BUOY]
    assert cameras[-1]["photo"] == {"at": "2026-12-25T20:07:00Z", "url": f"/photos/{BUOY}/2026-12/20261225T2007.jpg",
                                    "small": f"/photos-small/{BUOY}/2026-12/20261225T2007.webp"}
    assert all(c["url"].startswith("https://") for c in EVERY_CAMERA.values())


def test_a_month_of_photos_and_the_months_there_are(files, call):
    add(files, BEACH, NOON.replace(year=2025), NOON - timedelta(hours=1), NOON)
    assert call(None, "GET", f"/public/cameras/{BEACH}/months")[1]["months"] == ["2025-12", "2026-12"]
    photos = call(None, "GET", f"/public/cameras/{BEACH}/photos/2026-12")[1]["photos"]
    assert [photo["at"] for photo in photos] == ["2026-12-25T19:07:00Z", "2026-12-25T20:07:00Z"]
    assert call(None, "GET", f"/public/cameras/{BEACH}/photos/2026-13")[0] == 400
    assert call(None, "GET", "/public/cameras/nowhere/months")[0] == 404


def test_a_camera_taken_off_the_site_is_gone_from_every_public_answer(files, call):
    add(files, BEACH, NOON)
    call(ADMIN, "PATCH", f"/admin/cameras/{BEACH}", {"listed": False})
    assert BEACH not in [c["id"] for c in call(None, "GET", "/public/cameras")[1]["cameras"]]
    assert call(None, "GET", f"/public/cameras/{BEACH}/months")[0] == 404
    assert call(None, "GET", f"/public/cameras/{BEACH}/photos/2026-12")[0] == 404


def test_a_hidden_photo_leaves_its_public_address_and_is_not_fetched_again(files, call, coast):
    collect.hour(files, NOON)
    at, stamp = "2026-12-25T20:07:00Z", "20261225T2007"
    assert call(ADMIN, "POST", f"/admin/cameras/{BEACH}/hidden", {"at": [at], "hidden": True})[1] == {"changed": 1}
    assert files.read(shelf.full_key(BEACH, stamp)) is None and files.read(shelf.small_key(BEACH, stamp)) is None
    assert next(c for c in call(None, "GET", "/public/cameras")[1]["cameras"] if c["id"] == BEACH)["photo"] is None
    collect.hour(files, NOON + timedelta(minutes=10))
    assert shelf.stamps(files, BEACH, "2026-12") == []
    seen = call(ADMIN, "GET", f"/admin/cameras/{BEACH}/months/2026-12")[1]
    assert seen["photos"] == [] and [photo["at"] for photo in seen["hidden"]] == [at]
    call(ADMIN, "POST", f"/admin/cameras/{BEACH}/hidden", {"at": [at], "hidden": False})
    assert shelf.stamps(files, BEACH, "2026-12") == [stamp]


# ---------- Comparisons ----------
def pair(**changes):
    return {"title": "Before and after", "camera": BEACH, "first": "2025-12-25T20:07:00Z", "second": "2026-12-25T20:07:00Z", **changes}


def test_a_comparison_is_published_and_leaves_with_its_photo(files, call):
    add(files, BEACH, NOON.replace(year=2025), NOON)
    status, body = call(ADMIN, "POST", "/admin/comparisons", pair(shift={"x": 0.02, "turn": -1.5}, view=2))
    assert status == 200 and body["comparisons"][0]["shift"] == {"x": 0.02, "y": 0, "scale": 1, "turn": -1.5}
    assert body["comparisons"][0]["view"] == 2
    shown = call(None, "GET", "/public/comparisons")[1]["comparisons"]
    assert shown[0]["title"] == "Before and after" and shown[0]["first"]["url"].endswith("20251225T2007.jpg")
    call(ADMIN, "POST", f"/admin/cameras/{BEACH}/hidden", {"at": [pair()["first"]], "hidden": True})
    assert call(None, "GET", "/public/comparisons")[1]["comparisons"] == []


def test_a_comparison_can_be_taken_off_and_needs_photos_that_exist(files, call):
    add(files, BEACH, NOON)
    assert call(ADMIN, "POST", "/admin/comparisons", pair())[0] == 400
    made = call(ADMIN, "POST", "/admin/comparisons", pair(first="2026-12-25T20:07:00Z"))[1]["comparisons"][0]
    assert call(ADMIN, "POST", f"/admin/comparisons/{made['id']}/removal")[1]["comparisons"] == []
    assert call(ADMIN, "POST", f"/admin/comparisons/{made['id']}/removal")[0] == 404
    assert call(ADMIN, "POST", "/admin/comparisons", pair(shift={"scale": 9}))[0] == 400


# ---------- The past ----------
class Archive:
    """A pretend WebCOOS with a photo each hour since `began`."""

    began = NOON - timedelta(days=5)
    fails = 0

    def __init__(self, token):
        assert token == "a-good-token"

    def services(self):
        return {BEACH: "bastendorff-stills"}

    def since(self, service):
        return self.began

    def photo(self, service, at):
        if Archive.fails:
            Archive.fails -= 1
            raise SourceError("HTTP 500 from WebCOOS")
        return at + timedelta(minutes=1), "https://pictures.example/x.jpg"


def go_on(files, now=NOON, token="a-good-token", clock=lambda: 0):
    return past.go_on(files, CAMERAS, token, now, 60, archive=Archive, download=lambda url: jpeg(), clock=clock)


def test_the_past_is_fetched_one_photo_an_hour_by_daylight(files):
    add(files, BEACH, NOON)
    past.begin(files, CAMERAS, NOON)
    job = go_on(files)
    assert job["finishedAt"] and job["cameras"][BEACH]["done"] and job["cameras"][BEACH]["problem"] is None
    assert "no archive" in job["cameras"]["siuslaw"]["problem"]
    stamps = shelf.stamps(files, BEACH, "2026-12")
    assert job["cameras"][BEACH]["saved"] == len(stamps) - 1
    assert 5 * 9 <= len(stamps) <= 6 * 11 and len({stamp[:11] for stamp in stamps}) == len(stamps)
    assert go_on(files) is None


def test_the_past_goes_on_where_the_last_run_stopped(files):
    past.begin(files, CAMERAS, NOON)
    ticks = iter([0, 0, 100, 100, 100, 100])
    first = go_on(files, clock=lambda: next(ticks))
    assert not first["finishedAt"]
    assert go_on(files)["finishedAt"]


def test_a_bad_minute_at_webcoos_does_not_end_a_camera(files):
    past.begin(files, CAMERAS, NOON)
    Archive.fails = 1
    job = go_on(files)
    assert not job["finishedAt"] and "HTTP 500" in job["cameras"][BEACH]["problem"] and not job["cameras"][BEACH]["done"]
    Archive.fails = 0
    assert go_on(files)["cameras"][BEACH]["problem"] is None


def test_the_archive_is_read_as_webcoos_writes_it():
    asked = []

    def fetch(url, headers):
        asked.append((url, headers["Authorization"]))
        if "/assets/" in url:
            named = lambda slug, **more: {"data": {"common": {"slug": slug}}, **more}  # noqa: E731
            return {"results": [named(BEACH, feeds=[named("raw", products=[
                named("video-archive", services=[named("x-video")]), named("one-minute-stills", services=[named("x-stills")])])])],
                "pagination": {"next": None}}, b""
        if "inventory" in url:
            return {"results": [{"values": [["2025-03-01T00:00:00+00:00", False], ["2025-03-02T00:00:00+00:00", True]]}]}, b""
        return {"results": [{"data": {"extents": {"temporal": {"min": "2026-12-25T20:01:00+00:00"}}, "properties": {"url": "https://p/x.jpg"}}}]}, b""

    archive = past.Archive("secret", fetch)
    assert archive.services() == {BEACH: "x-stills"}
    assert archive.since("x-stills").day == 2
    assert archive.photo("x-stills", NOON) == (datetime(2026, 12, 25, 20, 1, tzinfo=timezone.utc), "https://p/x.jpg")
    assert all(sign == "Token secret" and "secret" not in url for url, sign in asked)


def test_the_token_is_checked_kept_and_never_sent_back(files, call, monkeypatch):
    assert call(ADMIN, "POST", "/admin/past-photos")[0] == 400
    monkeypatch.setattr(past, "accepts", lambda token: token == "a-good-token")
    assert call(ADMIN, "POST", "/admin/camera-token", {"token": "a-wrong-token"})[0] == 400
    status, body = call(ADMIN, "POST", "/admin/camera-token", {"token": "a-good-token"})
    assert status == 200 and body["tokenAt"] and past.get_token().read() == "a-good-token"
    everything = json.dumps([body, call(ADMIN, "GET", "/admin/cameras")[1], call(ADMIN, "GET", "/admin/audit")[1]])
    assert "a-good-token" not in everything and "a-good-token" not in "".join(files.read(key).decode() for key in files.list("photo-settings/"))
    assert call(ADMIN, "POST", "/admin/past-photos")[1]["past"]["finishedAt"] is None
