"""The rules at the top of handlers/wave_sessions.py."""
from datetime import datetime, timedelta, timezone

import pytest

from handlers import wave_sessions
from handlers.ingest.files import LocalFiles

ADMIN, VAL = "u-admin", "u-viewer"
ONE, TWO = "a" * 32, "b" * 32
AT, DESK = "/public/wave-sessions", "/admin/wave-sessions"
CAMERA = "bastendorff"
NOON = datetime(2026, 12, 26, 20, 0, tzinfo=timezone.utc)
SUMMARY = {"waves": 2, "height": 1.2, "speed": 3.5, "between": None, "white": 0.2}


class Coast:
    """A clock, a camera's stream that follows it, and a bucket."""

    def __init__(self, folder):
        self.now, self.live, self.answers, self.files = NOON, True, True, LocalFiles(folder)

    def wait(self, seconds):
        self.now += timedelta(seconds=seconds)

    def fetch(self, url):
        if not self.answers:
            raise OSError("no answer")
        if url.endswith("hls.m3u8"):
            return b"#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nmedia_0.m3u8\n"
        if not url.endswith(".m3u8"):
            return url.rsplit("/", 1)[-1].encode()
        end = self.now if self.live else NOON - timedelta(hours=9)
        first = int(end.timestamp()) // 6 - 5
        rows = "".join(f"#EXTINF:6.0,\n#EXT-X-PROGRAM-DATE-TIME:{datetime.fromtimestamp(n * 6, timezone.utc):%Y-%m-%dT%H:%M:%S.000+0000}\n{n}.m4s\n"
                       for n in range(first, first + 5))
        return f'#EXTM3U\n#EXT-X-MAP:URI="init.m4s"\n{rows}'.encode()


@pytest.fixture
def coast(tmp_path, monkeypatch):
    made = Coast(tmp_path)
    monkeypatch.setattr(wave_sessions, "get_files", lambda: made.files)
    monkeypatch.setattr(wave_sessions, "_now", lambda: made.now)
    monkeypatch.setattr(wave_sessions, "fetch", made.fetch)
    return made


@pytest.fixture
def beat(call):
    def _beat(who=ONE, camera=CAMERA, start=False, waves=None, **more):
        body = {"who": who, "start": start}
        if waves is not None:
            body["readings"] = {"summary": SUMMARY, "waves": waves, "samples": [{"ago": 1, "crests": 3, "white": 0.2}], **more}
        return call(None, "POST", f"{AT}/{camera}", body)

    return _beat


def sessions(call):
    return call(ADMIN, "GET", DESK)[1]["sessions"]


def test_a_visitor_starts_a_session_and_others_join_it(call, coast, beat):
    assert call(None, "GET", AT)[1]["sessions"] == []
    assert beat() == (200, {"session": None, "lead": False})
    _, first = beat(start=True)
    _, second = beat(TWO, start=True)
    assert first["lead"] and not second["lead"] and first["session"] == second["session"]
    assert first["session"]["endsAt"] == "2026-12-26T20:30:00.000Z"
    assert call(None, "GET", AT)[1]["sessions"] == [first["session"]] and len(sessions(call)) == 1


def test_a_camera_that_is_not_live_cannot_be_recorded(call, coast, beat):
    coast.live = False
    assert beat(start=True)[0] == 409
    coast.live, coast.answers = True, False
    assert beat(start=True)[0] == 409 and sessions(call) == []
    assert beat(camera="buoy-46041", start=True)[0] == 404


def test_a_session_ends_after_half_an_hour_and_the_next_can_start(call, coast, beat):
    beat(start=True)
    for _ in range(119):
        coast.wait(15)
        assert beat(waves=[])[1]["session"]
    coast.wait(15)
    assert beat(waves=[])[1] == {"session": None, "lead": False}
    row, = sessions(call)
    assert row["running"] is False and row["seconds"] == 1785
    assert beat(start=True)[1]["lead"] and len(sessions(call)) == 2


def test_when_the_lead_leaves_the_next_one_takes_over(call, coast, beat):
    beat(start=True)
    coast.wait(15)
    beat(waves=[{"id": 1, "ago": 5}])
    coast.wait(30)
    assert beat(TWO, waves=[])[1]["lead"] is False
    coast.wait(15)
    assert beat(TWO, waves=[])[1]["lead"] is True
    coast.wait(15)
    beat(TWO, waves=[{"id": 1, "ago": 5}])
    assert beat(ONE, waves=[{"id": 9, "ago": 0}])[1]["lead"] is False
    _, seen = call(ADMIN, "GET", f"{DESK}/{sessions(call)[0]['sessionId']}")
    assert [(wave["id"], wave["second"]) for wave in seen["waves"]] == [("1-1", 10), ("2-1", 70)]
    assert seen["session"]["helpers"] == 2


def test_a_session_everybody_left_is_over(call, coast, beat):
    beat(start=True)
    coast.wait(wave_sessions.OVER)
    assert call(None, "GET", AT)[1]["sessions"] == [] and sessions(call)[0]["running"] is False


def test_messages_count_only_so_often_and_only_with_sensible_numbers(call, coast, beat):
    beat(start=True)
    coast.wait(15)
    beat(waves=[{"id": 1, "ago": 5}])
    coast.wait(2)
    beat(waves=[{"id": 2, "ago": 1}])
    assert len(coast.files.list("waves/")) == 1
    for waves in ([{"id": 1, "ago": 1, "height": 99}], [{"id": 1, "ago": 1, "note": "hello"}], [{"id": n, "ago": 1} for n in range(301)]):
        assert beat(waves=waves)[0] == 400
    assert call(None, "POST", f"{AT}/{CAMERA}", {"who": "Zed", "start": True})[0] == 400


def test_the_video_comes_from_the_camera_each_piece_once_and_plays_back_in_order(call, coast, beat):
    beat(start=True)
    for _ in range(4):
        coast.wait(15)
        beat(waves=[])
    pieces = [key for key in coast.files.list("wave-video/") if key.endswith(".m4s")]
    assert 12 <= len(pieces) <= 16 and len([key for key in coast.files.list("wave-video/") if key.endswith("start.mp4")]) == 1
    _, seen = call(ADMIN, "GET", f"{DESK}/{sessions(call)[0]['sessionId']}")
    assert seen["videoSeconds"] == 6 * len(pieces) and seen["playlist"].count("#EXTINF:6.000,") == len(pieces)
    assert "DISCONTINUITY" not in seen["playlist"] and seen["playlist"].index("EXT-X-MAP") < seen["playlist"].index("EXTINF")


def test_a_camera_that_stops_answering_costs_video_but_no_numbers(call, coast, beat):
    beat(start=True)
    coast.answers = False
    coast.wait(15)
    assert beat(waves=[{"id": 1, "ago": 5}])[1]["lead"]
    coast.answers = True
    coast.wait(90 - 15)
    beat(waves=[{"id": 2, "ago": 5}])
    _, seen = call(ADMIN, "GET", f"{DESK}/{sessions(call)[0]['sessionId']}")
    assert len(seen["waves"]) == 2 and seen["playlist"]


def test_only_so_many_sessions_a_day_are_filmed(call, coast, beat):
    for _ in range(wave_sessions.FILMS_A_DAY + 1):
        beat(start=True)
        coast.wait(100)
    filmed = [row["filmed"] for row in sessions(call)]
    assert filmed == [False] + [True] * wave_sessions.FILMS_A_DAY
    coast.wait(24 * 3600)
    beat(start=True)
    assert sessions(call)[0]["filmed"] is True


def test_only_admins_see_or_remove_sessions(call, coast, beat):
    beat(start=True)
    coast.wait(15)
    beat(waves=[])
    at = f"{DESK}/{sessions(call)[0]['sessionId']}"
    assert {call(who, *ask)[0] for who in (VAL, None) for ask in (("GET", DESK), ("GET", at), ("POST", f"{at}/removal"))} == {401, 403}
    assert call(ADMIN, "POST", f"{at}/removal")[0] == 200
    assert call(ADMIN, "GET", at)[0] == 404 and coast.files.list("wave") == []
