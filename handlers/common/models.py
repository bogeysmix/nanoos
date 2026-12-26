"""Every shape that is stored, received or sent. docs/openapi.json and shared/src/api-types.ts are generated
from this file: run `npm run generate:types` after changing it."""
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

Role = Literal["admin"]
UserStatus = Literal["active", "disabled"]
SectionStatus = Literal["planned", "live"]
InterviewStatus = Literal["open", "finished"]

# A whole interview is one row, and DynamoDB takes 400 KB in one.
ANSWERS_AT_MOST = 50
ANSWER_LETTERS = 4000


class Model(BaseModel):
    """A stored row or a response. Fields that are not listed are dropped, never sent."""

    model_config = ConfigDict(extra="ignore")


class Request(BaseModel):
    """A request body. Fields that are not listed are refused."""

    model_config = ConfigDict(extra="forbid")


# ---------- Stored ----------
class User(Model):
    userId: str
    name: str
    email: str | None = None
    role: Role
    status: UserStatus
    createdAt: str | None = None


class AuditEntry(Model):
    auditId: str
    at: str
    actorId: str
    actorName: str
    actorRole: str
    action: str
    target: str
    detail: dict[str, Any] = {}
    outcome: str = "ok"


class Reading(Model):
    """The newest good reading of one station, mooring or glider line."""

    seriesId: str
    source: str
    name: str
    lat: float
    lon: float
    at: str
    unit: str
    values: dict[str, float | None]
    ingestedAt: str


class IngestRun(Model):
    """How one run of one data source went. Rows delete themselves after 90 days (expiresAt)."""

    source: str
    startedAt: str
    status: Literal["ok", "partial", "failed"]
    itemsUpdated: int
    problems: dict[str, str] = {}
    newestDataAt: str | None = None


class InterviewMessage(Model):
    by: Literal["agent", "person"]
    text: str
    at: str
    covered: list[str] = []  # on the agent's: the topics covered by then (handlers/interview_brief.py)


class Interview(Model):
    interviewId: str
    userId: str
    personName: str
    status: InterviewStatus
    messages: list[InterviewMessage]
    summary: str | None = None
    revision: int
    updatedAt: str


# ---------- Public site ----------
class Section(Model):
    """One part of the dashboard (handlers/sections.py)."""

    id: str
    title: str
    summary: str
    status: SectionStatus


class SectionList(Model):
    sections: list[Section]


class ReadingList(Model):
    readings: list[Reading]


class PanelItem(Model):
    """`newestDataAt` is when the instrument last had good data, which can be long before the panel was made."""

    id: str
    name: str
    lat: float
    lon: float
    newestDataAt: str


class TideLatest(Model):
    observed: float
    predicted: float | None
    anomaly: float | None


class TideGauge(PanelItem):
    """Metres above mean sea level. Lists hold one mean per hour from `startAt`; null is a gap."""

    state: str
    latest: TideLatest
    startAt: str
    observed: list[float | None]
    predicted: list[float | None]
    anomaly: list[float | None]


class MooringLatest(Model):
    temperature: float
    depth: float


class Mooring(PanelItem):
    """Degrees C near the surface. The list holds one mean per hour from `startAt`; null is a gap."""

    latest: MooringLatest
    startAt: str
    temperature: list[float | None]


class GliderColumn(Model):
    """Twelve hours of a glider's dives. temperature[i] covers depths from i * depthStep metres down one step."""

    at: str
    lat: float | None
    lon: float | None
    temperature: list[float | None]


class GliderLine(PanelItem):
    deployments: list[str]
    depthStep: int
    columns: list[GliderColumn]


class BuoyLatest(Model):
    """Null when that instrument has been silent for hours while the other still reports."""

    temperature: float | None
    waveHeight: float | None


class Buoy(PanelItem):
    """Degrees C and metres. Lists hold one mean per hour from `startAt`; null is a gap, and some buoys lack one."""

    state: str
    latest: BuoyLatest
    startAt: str
    temperature: list[float | None]
    waveHeight: list[float | None]


class TideGaugePanel(Model):
    id: str
    generatedAt: str
    items: list[TideGauge]


class MooringPanel(Model):
    id: str
    generatedAt: str
    items: list[Mooring]


class GliderPanel(Model):
    id: str
    generatedAt: str
    items: list[GliderLine]


class BuoyPanel(Model):
    id: str
    generatedAt: str
    items: list[Buoy]


class MapLayer(Model):
    """`baseline` says what "normal" is. `dates` are the days there is a map for, oldest first."""

    id: str
    title: str
    unit: str
    source: str
    baseline: str
    newestDataAt: str | None
    dates: list[str]


class MapLayerList(Model):
    layers: list[MapLayer]


class MapField(Model):
    """One day of one layer. `values` run west to east, row by row from the north; null is land or no data.

    `west` and `north` are the centre of the first cell, and `step` is degrees from one cell to the next."""

    id: str
    date: str
    unit: str
    west: float
    north: float
    step: float
    width: int
    height: int
    values: list[float | None]


class Camera(Model):
    id: str
    name: str
    state: str
    lat: float
    lon: float
    url: str
    credit: str


class CameraList(Model):
    cameras: list[Camera]


class CatalogEntry(Model):
    """What a dataset is and what to watch out for, for people and for tools that read the data."""

    id: str
    title: str
    kind: Literal["panel", "map"]
    measures: str
    provider: str
    url: str
    caveats: str
    fields: dict[str, str]


class Catalog(Model):
    datasets: list[CatalogEntry]


# ---------- Admin console ----------
class Me(Model):
    user: User


class Summary(Model):
    usersActive: int
    usersTotal: int
    sections: list[Section]


class UserList(Model):
    users: list[User]


class UserPatch(Request):
    status: UserStatus


class AuditList(Model):
    entries: list[AuditEntry]


class IngestRunList(Model):
    runs: list[IngestRun]


class InterviewTopic(Model):
    key: str
    label: str
    covered: bool


class InterviewView(Interview):
    topics: list[InterviewTopic]
    waiting: bool  # the last word is the person's: the interviewer still owes a reply


class InterviewRow(Model):
    interviewId: str
    userId: str
    personName: str
    status: InterviewStatus
    answers: int
    updatedAt: str


class InterviewList(Model):
    interviews: list[InterviewRow]


class InterviewAnswer(Request):
    text: str = Field(min_length=1, max_length=ANSWER_LETTERS, pattern=r"\S")
    revision: int  # the interview as the person saw it when they answered


API_MODELS = (User, AuditEntry, Section, SectionList, Me, Summary, UserList, UserPatch, AuditList,
              InterviewMessage, InterviewTopic, InterviewView, InterviewRow, InterviewList, InterviewAnswer,
              Reading, ReadingList, TideGaugePanel, MooringPanel, GliderPanel, BuoyPanel,
              MapLayerList, MapField, CameraList, Catalog, IngestRun, IngestRunList)
STORED = {"users": User, "audit": AuditEntry, "interviews": Interview,
          "readings": Reading, "runs": IngestRun}


def validate_stored(table, item):
    STORED[table].model_validate(item)


def friendly_error(err):
    first = err.errors()[0]
    where = ".".join(str(part) for part in first["loc"]) or "body"
    return f"{where}: {first['msg']}"
