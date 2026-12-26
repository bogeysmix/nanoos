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
              Reading, ReadingList, TideGaugePanel, MooringPanel, GliderPanel, IngestRun, IngestRunList)
STORED = {"users": User, "audit": AuditEntry, "interviews": Interview,
          "readings": Reading, "runs": IngestRun}


def validate_stored(table, item):
    STORED[table].model_validate(item)


def friendly_error(err):
    first = err.errors()[0]
    where = ".".join(str(part) for part in first["loc"]) or "body"
    return f"{where}: {first['msg']}"
