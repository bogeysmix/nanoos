"""Every shape that is stored, received or sent. docs/openapi.json and shared/src/api-types.ts are generated
from this file: run `npm run generate:types` after changing it."""
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field

Role = Literal["admin", "viewer"]  # what each may do: handlers/common/auth.py
UserStatus = Literal["active", "disabled"]
SectionStatus = Literal["planned", "live"]
InterviewStatus = Literal["open", "finished"]
PublicationKind = Literal["article", "conference", "thesis", "dataset", "talk", "story"]

# A whole interview is one row, and DynamoDB takes 400 KB in one.
ANSWERS_AT_MOST = 50
ANSWER_LETTERS = 4000
QUESTION_LETTERS = 6000
TITLE_LETTERS = 80
NAME_LETTERS = 80
TODO_LETTERS = 120
TODO_NOTE_LETTERS = 4000
REQUEST_LETTERS = 120
REQUEST_DETAILS_LETTERS = 6000
PUBLICATION_TITLE_LETTERS = 400
AUTHOR_LETTERS = 80
AUTHORS_AT_MOST = 100
VENUE_LETTERS = 200
SUMMARY_LETTERS = 3000
URL_LETTERS = 1000
WEB_ADDRESS = r"^https://[^\s\"'<>\\]+$"
EMAIL = r"^[^@\s<>\"',;:()\[\]\\]+@[^@\s<>\"',;:()\[\]\\]+\.[A-Za-z]{2,}$"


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
    invitedAt: str | None = None  # when the last invitation was sent. Accounts made by the script have none.
    joinedAt: str | None = None  # when they first signed in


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


class Step(Model):
    """One thing the analyst did on the way to an answer, in the order it happened."""

    kind: Literal["thinking", "note", "query", "file", "dashboard"]
    text: str = ""  # its thinking, what it said, or what the step was for
    sql: str | None = None
    columns: list[str] = []
    rows: list[list[Any]] = []  # the first few only
    count: int | None = None  # how many rows there were
    problem: str | None = None


class DashboardQuery(Model):
    """Run again each time the dashboard is opened, so it always shows the newest data."""

    name: str
    sql: str
    mapDays: int = 1
    mapUntil: str | None = None


class LiveDashboard(Model):
    """React code the model wrote. It only ever runs inside the sealed frame (admin-app/frame/)."""

    turnId: str  # the turn that made this version
    title: str
    summary: str = ""
    code: str
    queries: list[DashboardQuery]


class PickedPart(Model):
    """A part of the dashboard that a question is about, as the page read it off the screen."""

    kind: Literal["hero", "panel", "number", "other"]
    title: str = Field(min_length=1, max_length=120)
    text: str = Field(default="", max_length=500)  # the words and numbers in it


class Turn(Model):
    """One question and everything done to answer it (handlers/analyst.py)."""

    workspaceId: str
    turnId: str
    kind: Literal["question", "repair"]  # repair: the dashboard broke, and the page asked for it to be fixed
    question: str
    about: PickedPart | None = None
    model: str
    status: Literal["queued", "working", "done", "failed", "stopped"]
    steps: list[Step] = []
    writing: str | None = None  # what is being written right now
    answer: str = ""
    problem: str | None = None
    dashboard: LiveDashboard | None = None
    askedAt: str
    updatedAt: str
    tokensIn: int = 0
    tokensOut: int = 0
    revision: int


class Workspace(Model):
    workspaceId: str
    userId: str
    personName: str
    title: str
    model: str
    archived: bool = False
    dashboard: LiveDashboard | None = None
    lastTurnId: str | None = None
    sharedWith: list[str] = []  # the viewers who may open it, by userId. A viewer is never sent this list.
    publicLink: str | None = None  # the last part of its public address, when it has one
    revision: int
    updatedAt: str


class Link(Model):
    """The public link of one workspace (handlers/dashboards.py)."""

    linkId: str
    workspaceId: str
    madeAt: str


class Usage(Model):
    """The tokens one call to a language model used (handlers/common/usage.py)."""

    userId: str
    usageId: str
    at: str
    source: Literal["workspace", "interview"]
    sourceId: str  # the workspace or the interview
    model: str
    inputTokens: int = 0  # without the ones kept from an earlier call, which are cheaper and counted below
    outputTokens: int = 0
    cacheReadTokens: int = 0
    cacheWriteTokens: int = 0


class Todo(Model):
    """One thing for the people who run the site to do (handlers/todos.py)."""

    todoId: str
    title: str
    note: str = ""
    addedAt: str
    addedBy: str | None = None  # None on the ones that come with the site
    doneAt: str | None = None
    doneBy: str | None = None


class DayOfCosts(Model):
    day: str
    services: dict[str, float]  # dollars, by AWS's name for the service


class CostRow(Model):
    """Two rows (handlers/costs.py): "aws" is what AWS last said, and "budget" is what an admin set."""

    costId: Literal["aws", "budget"]
    fetchedAt: str | None = None
    days: list[DayOfCosts] | None = None
    monthly: float | None = None
    setAt: str | None = None


# ---------- Recorded wave tracking (handlers/wave_sessions.py) ----------
class WaveSummary(Model):
    """Heights in metres, speeds in metres a second, times in seconds. All but `waves` are None until there is enough to say."""

    waves: int = Field(0, ge=0, le=5000)
    height: float | None = Field(None, ge=0, le=30)
    speed: float | None = Field(None, ge=0, le=30)
    between: float | None = Field(None, ge=0, le=600)
    white: float | None = Field(None, ge=0, le=1)


class WaveSession(Model):
    """Up to half an hour of traced waves at one camera, sent in by whoever is on that camera's page."""

    sessionId: str
    camera: str
    cameraName: str
    startedAt: str
    endsAt: str
    savedAt: str  # when readings last arrived. A session is over once this is old, or at endsAt
    helpers: int = 1  # how many browsers have sent readings, one after the other
    summary: WaveSummary = WaveSummary()
    filmed: bool = False  # whether its video is being kept


class WaveSlot(Model):
    """What goes on at one camera right now. One row a camera."""

    camera: str
    revision: int
    sessionId: str
    startedAt: str
    endsAt: str
    lead: str  # the random word of the browser whose readings count
    helpers: int = 1
    beatAt: str
    messages: int = 0
    filmed: bool = False
    filmedTo: str | None = None  # the time in the newest piece of video that was kept
    day: str  # with `films`: how many sessions were filmed at this camera that day
    films: int = 0


class TracedWave(Model):
    id: str
    second: float  # of the session
    height: float | None = None
    speed: float | None = None


class WaveSample(Model):
    second: float
    crests: int
    white: float | None = None
    between: float | None = None


class WaveSessionRow(WaveSession):
    helpers: int
    summary: WaveSummary
    filmed: bool
    running: bool
    seconds: float


class WaveSessionList(Model):
    sessions: list[WaveSessionRow]


class WaveSessionView(Model):
    session: WaveSessionRow
    waves: list[TracedWave]
    samples: list[WaveSample]
    playlist: str | None  # an HLS playlist of the kept video, with addresses that work for a few hours
    videoSeconds: float


class RunningSession(Model):
    camera: str
    startedAt: str
    endsAt: str


class RunningSessions(Model):
    sessions: list[RunningSession]


class SentWave(Request):
    id: int = Field(ge=0, le=1_000_000)
    ago: float = Field(ge=0, le=120)  # seconds before this message
    height: float | None = Field(None, ge=0, le=30)
    speed: float | None = Field(None, ge=0, le=30)


class SentSample(Request):
    ago: float = Field(ge=0, le=120)
    crests: int = Field(ge=0, le=200)
    white: float | None = Field(None, ge=0, le=1)
    between: float | None = Field(None, ge=0, le=600)


class SentReadings(Request):
    summary: WaveSummary
    waves: list[SentWave] = Field(max_length=300)
    samples: list[SentSample] = Field(max_length=30)


class WaveBeat(Request):
    """What a browser on a camera's page says every few seconds."""

    who: str = Field(pattern=r"^[0-9a-f]{32}$")  # made up by the browser for this visit. It says nothing about the person
    start: bool = False
    readings: SentReadings | None = None


class BeatAnswer(Model):
    session: RunningSession | None
    lead: bool


class Publication(Model):
    """One tile in the hall of fame (handlers/publications.py)."""

    publicationId: str
    title: str
    authors: list[str]
    year: int
    kind: PublicationKind
    venue: str = ""
    url: str
    doi: str | None = None
    picture: str | None = None  # an address at the publisher's. The picture is never copied.
    credit: str | None = None
    summary: str = ""
    hidden: bool = False
    addedAt: str | None = None  # None on the ones that ship with the site
    addedBy: str | None = None


# ---------- Public site ----------
class SharedRows(Model):
    columns: list[str]
    rows: list[list[Any]]
    problem: bool  # the query behind it did not work


class SharedDashboard(Model):
    """Everything a public link gives: what draws the dashboard, and the rows it draws."""

    title: str
    code: str
    results: dict[str, SharedRows]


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
    """Metres above mean sea level. Lists hold one mean per `stepHours` from `startAt`; null is a gap.

    With steps of 24 hours, `anomalyMax` holds each day's highest hour."""

    state: str
    latest: TideLatest
    startAt: str
    stepHours: int = 1
    observed: list[float | None]
    predicted: list[float | None]
    anomaly: list[float | None]
    anomalyMax: list[float | None] | None = None


class MooringLatest(Model):
    temperature: float
    depth: float


class Mooring(PanelItem):
    """Degrees C near the surface. The list holds one mean per `stepHours` from `startAt`; null is a gap."""

    latest: MooringLatest
    startAt: str
    stepHours: int = 1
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
    """Degrees C and metres. Lists hold one mean per `stepHours` from `startAt`; null is a gap, and some buoys lack one.

    With steps of 24 hours, `waveHeightMax` holds each day's highest hour."""

    state: str
    latest: BuoyLatest
    startAt: str
    stepHours: int = 1
    temperature: list[float | None]
    waveHeight: list[float | None]
    waveHeightMax: list[float | None] | None = None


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


class FloodLatest(Model):
    daysThisYear: int


class FloodLevels(Model):
    """Metres above mean sea level, as in the tide gauge panel."""

    minor: float | None
    moderate: float | None
    major: float | None


class FloodYear(Model):
    """Days that reached each level. A moderate day is also a minor one."""

    year: int
    minor: int
    moderate: int
    major: int
    daysMeasured: int


class FloodDay(Model):
    """`level` is the highest reached, and `height` the day's highest water, metres above mean sea level."""

    date: str
    level: Literal["minor", "moderate", "major"]
    height: float


class FloodOutlook(Model):
    """Minor flood days NOAA expects from May of `year` to the next April."""

    year: int
    low: int | None
    high: int | None


class FloodGauge(PanelItem):
    state: str
    firstDataAt: str
    latest: FloodLatest
    levels: FloodLevels
    years: list[FloodYear]
    floods: list[FloodDay]
    outlook: list[FloodOutlook]


class FloodPanel(Model):
    id: str
    generatedAt: str
    items: list[FloodGauge]


class WaveForecastLatest(Model):
    waveHeight: float
    wavePeriod: float | None
    waveDirection: float | None


class WaveForecast(PanelItem):
    """Lists hold one value per hour from `startAt`, 16 days ahead: metres, seconds, and degrees the waves come from."""

    state: str
    issuedAt: str
    firstDataAt: str
    latest: WaveForecastLatest
    startAt: str
    stepHours: int
    waveHeight: list[float | None]
    wavePeriod: list[float | None]
    waveDirection: list[float | None]


class WaveForecastPanel(Model):
    id: str
    generatedAt: str
    items: list[WaveForecast]


class WeatherLatest(Model):
    """Null where the station has no such instrument, or it has been silent for hours."""

    windSpeed: float | None
    windGust: float | None
    windDirection: float | None
    airTemperature: float | None
    pressure: float | None
    visibility: float | None


class WeatherStation(PanelItem):
    """Metres a second, degrees the wind comes from, degrees C, hPa, and kilometres up to 16.1 ("10 miles or more").

    Lists hold one value per `stepHours` from `startAt`, null for a gap or no instrument: means, a vector mean for the
    direction, and the strongest gust. With steps of 24 hours, `windGustMax` holds each day's strongest."""

    state: str
    latest: WeatherLatest
    startAt: str
    stepHours: int = 1
    windSpeed: list[float | None]
    windGust: list[float | None]
    windDirection: list[float | None]
    airTemperature: list[float | None]
    pressure: list[float | None]
    visibility: list[float | None]
    windGustMax: list[float | None] | None = None


class WeatherPanel(Model):
    id: str
    generatedAt: str
    items: list[WeatherStation]


class ForecastLatest(Model):
    temperature: float | None
    windHigh: float | None
    rainChance: float | None


class ForecastPeriod(Model):
    """Half a day. Degrees C, metres a second and percent."""

    name: str
    startAt: str
    endAt: str
    daytime: bool
    temperature: float | None
    windLow: float | None
    windHigh: float | None
    windFrom: str | None
    rainChance: float | None
    summary: str
    detail: str


class PlaceForecast(PanelItem):
    state: str
    issuedAt: str
    firstDataAt: str
    latest: ForecastLatest
    periods: list[ForecastPeriod]


class ForecastPanel(Model):
    id: str
    generatedAt: str
    items: list[PlaceForecast]


class WarningZone(Model):
    """A forecast zone: its middle and its edges."""

    id: str
    name: str
    lat: float
    lon: float
    west: float
    south: float
    east: float
    north: float


class CoastalWarning(Model):
    """`lat` and `lon` are the middle of its first zone, and null if its zones could not be looked up."""

    id: str
    name: str
    headline: str
    severity: str
    areas: str
    issuedAt: str
    startsAt: str
    endsAt: str
    newestDataAt: str
    lat: float | None
    lon: float | None
    description: str | None
    instruction: str | None
    office: str
    zones: list[WarningZone]


class WarningPanel(Model):
    """The most severe first. `generatedAt` is when the service was last asked: if that is long ago, do not say that
    nothing is in force."""

    id: str
    generatedAt: str
    items: list[CoastalWarning]


class SeaMonth(Model):
    """Degrees C. `days` is how many daily maps went into the month, which is all of them only when it is over."""

    month: str
    temperature: float
    anomaly: float
    days: int


class SeaLatest(Model):
    temperature: float
    anomaly: float


class SeaStretch(PanelItem):
    """The sea within about 120 km of the shore, between the latitudes `south` and `north`."""

    south: float
    north: float
    latest: SeaLatest
    months: list[SeaMonth]


class SeaPanel(Model):
    id: str
    generatedAt: str
    items: list[SeaStretch]


class UpwellingMonth(Model):
    """Square metres a second: above zero deep water rises, below zero surface water is pushed down."""

    month: str
    upwelling: float
    normal: float
    days: int


class UpwellingSeason(Model):
    year: int
    upwelling: float


class UpwellingLatest(Model):
    """`against` is "usual" inside the middle third of the 1991 to 2020 seasons."""

    season: float
    normalSeason: float
    against: Literal["stronger", "usual", "weaker"]


class UpwellingStretch(PanelItem):
    """Every season runs from April 1 to the same day of the year, which is the one in `seasonTo`."""

    south: float
    north: float
    latitudes: list[float]
    firstDataAt: str
    latest: UpwellingLatest
    seasonFrom: str
    seasonTo: str
    months: list[UpwellingMonth]
    seasons: list[UpwellingSeason]


class UpwellingPanel(Model):
    id: str
    generatedAt: str
    items: list[UpwellingStretch]


class PlanktonMonth(Model):
    """`anomaly` is the median near the shore, mg of chlorophyll per cubic metre. `above` is the share above normal."""

    month: str
    anomaly: float
    above: float


class PlanktonLatest(Model):
    anomaly: float
    above: float


class PlanktonStretch(PanelItem):
    south: float
    north: float
    latest: PlanktonLatest
    months: list[PlanktonMonth]


class PlanktonPanel(Model):
    id: str
    generatedAt: str
    items: list[PlanktonStretch]


class MapLayer(Model):
    """`baseline` says what "normal" is, and is empty where the values are not differences from one. `dates` are the
    days there is a map for, oldest first. Where `every` is "month", each is the first of its month. `issuedAt` is only
    for a forecast, whose dates run into the future."""

    id: str
    title: str
    unit: str
    source: str
    baseline: str
    every: Literal["day", "month"]
    issuedAt: str | None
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
    issuedAt: str | None = None
    values: list[float | None]


class Photo(Model):
    at: str
    url: str
    small: str


class Camera(Model):
    id: str
    kind: Literal["beach", "buoy"]
    name: str
    state: str
    lat: float
    lon: float
    url: str
    stream: str | None  # a buoy has pictures and no video
    credit: str
    photo: Photo | None = None  # the newest one we keep


class CameraList(Model):
    cameras: list[Camera]


class CameraMonths(Model):
    """The months with photos, as 2026-12, in UTC."""

    camera: Camera
    months: list[str]


class MonthOfPhotos(Model):
    photos: list[Photo]


class Shift(Request):
    """How the second photo is laid over the first, for a camera that has been moved. Parts of the picture's width."""

    x: float = Field(0, ge=-0.5, le=0.5)
    y: float = Field(0, ge=-0.5, le=0.5)
    scale: float = Field(1, ge=0.5, le=2)
    turn: float = Field(0, ge=-20, le=20)  # degrees


class Tone(Request):
    brightness: float = Field(1, ge=0.4, le=2.5)
    contrast: float = Field(1, ge=0.4, le=2.5)


CompareMode = Literal["slide", "fade", "flip", "difference"]
PHOTO_TIME = r"^\d{4}-\d\d-\d\dT\d\d:\d\d:00Z$"


class NewComparison(Request):
    title: str = Field(min_length=1, max_length=90)
    caption: str = Field("", max_length=400)
    camera: str = Field(max_length=60)
    first: str = Field(pattern=PHOTO_TIME)
    second: str = Field(pattern=PHOTO_TIME)
    mode: CompareMode = "slide"
    view: int = Field(0, ge=0, le=5)  # which of a buoy's six views. A beach camera has one
    shift: Shift = Shift()
    tone: Tone = Tone()


class Comparison(Model):
    """Two photos from one camera that an admin has put on the public site."""

    id: str
    title: str
    caption: str
    camera: Camera
    first: Photo
    second: Photo
    mode: CompareMode
    view: int
    shift: Shift
    tone: Tone


class ComparisonList(Model):
    comparisons: list[Comparison]


class CameraState(Model):
    camera: Camera
    collect: bool
    listed: bool
    triedAt: str | None = None
    problem: str | None = None


class PastCamera(Model):
    saved: int
    since: str | None
    next: str
    done: bool
    problem: str | None


class PastPhotos(Model):
    askedAt: str
    finishedAt: str | None
    problem: str | None
    cameras: dict[str, PastCamera]


class CameraDesk(Model):
    """Everything the console's page about photos shows first."""

    cameras: list[CameraState]
    tokenAt: str | None  # when a WebCOOS token was last entered. The token itself is never sent
    past: PastPhotos | None


class CameraPatch(Request):
    collect: bool | None = None
    listed: bool | None = None


class WebcoosToken(Request):
    token: str = Field(min_length=8, max_length=300, pattern=r"^[A-Za-z0-9._-]+$")


class PhotosToHide(Request):
    at: list[str] = Field(min_length=1, max_length=50)
    hidden: bool


class MonthForAdmins(Model):
    photos: list[Photo]
    hidden: list[Photo]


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
    firstDataAt: str | None
    newestDataAt: str | None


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


class Invitation(Request):
    name: str = Field(min_length=1, max_length=NAME_LETTERS, pattern=r"\S")
    email: str = Field(max_length=254, pattern=EMAIL)


class AuditList(Model):
    entries: list[AuditEntry]


class IngestRunList(Model):
    runs: list[IngestRun]


class TodoList(Model):
    todos: list[Todo]


class NewTodo(Request):
    title: str = Field(min_length=1, max_length=TODO_LETTERS, pattern=r"\S")
    note: str = Field(default="", max_length=TODO_NOTE_LETTERS)


class TodoTick(Request):
    done: bool


class CostDay(Model):
    day: str
    amount: float
    settled: bool  # AWS has finished counting it


class CostService(Model):
    name: str
    amount: float  # this month


class CostReport(Model):
    """US dollars. The averages are None until there is one whole, settled day."""

    today: str  # the day in UTC, which is how AWS counts days and months
    fetchedAt: str
    days: list[CostDay]
    monthSoFar: float
    dailyAverage: float | None
    monthProjected: float | None
    fullMonth: float | None  # thirty days at the daily average
    services: list[CostService]
    budget: float | None  # a month
    pretend: bool


class BudgetPatch(Request):
    budget: float | None = Field(default=None, ge=1, le=100_000)


class PublicationWall(Model):
    lead: str  # whose hall of fame it is
    publications: list[Publication]


class PublicationLink(Request):
    link: str = Field(min_length=4, max_length=URL_LETTERS, pattern=r"\S")


class PublicationDraft(Model):
    """What was found at a link, for a person to check. `note` says what was not."""

    title: str
    authors: list[str]
    year: int | None = None
    kind: PublicationKind
    venue: str
    url: str
    doi: str | None = None
    picture: str | None = None
    summary: str
    note: str | None = None


class NewPublication(Request):
    title: str = Field(min_length=1, max_length=PUBLICATION_TITLE_LETTERS, pattern=r"\S")
    authors: list[Annotated[str, Field(min_length=1, max_length=AUTHOR_LETTERS, pattern=r"\S")]] = Field(
        min_length=1, max_length=AUTHORS_AT_MOST)
    year: int = Field(ge=1900, le=2100)
    kind: PublicationKind
    venue: str = Field(default="", max_length=VENUE_LETTERS)
    url: str = Field(max_length=URL_LETTERS, pattern=WEB_ADDRESS)
    doi: str | None = Field(default=None, max_length=200, pattern=r"^10\.\d{4,9}/\S+$")
    picture: str | None = Field(default=None, max_length=URL_LETTERS, pattern=WEB_ADDRESS)
    summary: str = Field(default="", max_length=SUMMARY_LETTERS)


class PublicationPatch(Request):
    hidden: bool


class FeatureRequest(Model):
    """One issue on GitHub that was sent from the console (handlers/feature_requests.py)."""

    number: int
    title: str
    details: str
    url: str
    status: Literal["open", "done", "declined"]
    askedAt: str


class FeatureRequestList(Model):
    connected: bool  # False until there is a token that GitHub accepts
    public: bool  # anybody can read the requests on GitHub
    requests: list[FeatureRequest]


class NewFeatureRequest(Request):
    title: str = Field(min_length=1, max_length=REQUEST_LETTERS, pattern=r"\S")
    details: str = Field(default="", max_length=REQUEST_DETAILS_LETTERS)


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


class AnalystModel(Model):
    id: str
    label: str
    note: str


class WorkspaceRow(Model):
    workspaceId: str
    userId: str
    personName: str
    title: str
    archived: bool
    sharedWith: list[str] = []
    updatedAt: str
    picture: str | None = None  # the version of its dashboard, which names the picture of it. None without a dashboard.


class WorkspaceList(Model):
    workspaces: list[WorkspaceRow]
    models: list[AnalystModel]  # the first is the usual one


class WorkspaceView(Workspace):
    turns: list[Turn]


class WorkspacePatch(Request):
    title: str | None = Field(default=None, min_length=1, max_length=TITLE_LETTERS, pattern=r"\S")
    archived: bool | None = None


class Share(Request):
    userId: str
    shared: bool


class LinkSwitch(Request):
    on: bool


class Question(Request):
    text: str = Field(min_length=1, max_length=QUESTION_LETTERS, pattern=r"\S")
    model: str
    kind: Literal["question", "repair"] = "question"
    about: PickedPart | None = None


class PictureOf(Request):
    turnId: str  # the version of the dashboard it shows
    picture: str = Field(max_length=200_100, pattern=r"^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$")


class Picture(Model):
    picture: str | None


class DashboardChoice(Request):
    turnId: str


class QueryResult(Model):
    columns: list[str] = []
    rows: list[list[Any]] = []
    more: bool = False
    problem: str | None = None


class DashboardData(Model):
    turnId: str
    results: dict[str, QueryResult]


class DataTable(Model):
    name: str
    about: str
    columns: list[str]
    meanings: dict[str, str]


class DataItem(Model):
    id: str
    name: str
    newestDataAt: str | None


class DataSource(Model):
    id: str
    title: str
    measures: str
    provider: str
    url: str
    caveats: str
    newestDataAt: str | None
    items: list[DataItem]
    tables: list[DataTable]


class DataCatalog(Model):
    sources: list[DataSource]


# ---------- The inventory and the file browser (handlers/inventory.py) ----------
class InventoryItem(Model):
    id: str
    name: str
    key: str | None  # its history file
    since: str | None = None
    until: str | None = None
    readings: int = 0  # in the past year
    photos: int = 0
    hidden: int = 0  # how many of the photos an admin has hidden


class InventorySource(Model):
    id: str
    title: str
    files: int
    bytes: int
    since: str | None
    until: str | None
    mapDays: int
    readings: int
    photos: int
    hidden: int
    items: list[InventoryItem]
    places: list[str]  # its folders, and its panel file


class Inventory(Model):
    files: int
    bytes: int
    sources: list[InventorySource]


class FolderEntry(Model):
    name: str
    key: str  # a folder's ends with /
    label: str | None  # what the name stands for, when the name alone does not say
    folder: bool
    files: int
    bytes: int
    modified: str


class FileFolder(Model):
    key: str
    about: str
    entries: list[FolderEntry]


class OpenFile(Model):
    key: str
    bytes: int
    modified: str
    kind: Literal["table", "json", "text", "image", "none"]
    columns: list[str] = []
    rows: list[list[str]] = []
    first: int = 0
    total: int = 0
    value: Any = None  # what a JSON file holds
    text: str = ""
    cut: bool = False
    url: str = ""  # where the browser finds a picture, for a few minutes
    hidden: bool = False  # a photo that an admin took off the public site


class FileLink(Model):
    url: str


# ---------- The network of all the data (handlers/network.py) ----------
class NetworkNode(Model):
    id: str
    kind: Literal["provider", "source", "station", "measure", "dashboard", "site"]
    name: str
    about: str = ""
    measures: list[str] = []
    lat: float | None = None
    lon: float | None = None
    since: str | None = None
    until: str | None = None
    readings: int = 0
    mapDays: int = 0
    photos: int = 0
    hidden: int = 0  # how many of the photos an admin has hidden
    bytes: int = 0
    file: str | None = None  # its folder or file in the bucket
    url: str | None = None
    workspace: str | None = None


class NetworkLink(Model):
    start: str  # a node's id. Data flows from here to there, except for `near`, which has no direction
    end: str
    kind: Literal["provides", "station", "measures", "feeds", "near"]
    km: float | None = None
    same: bool = False  # the two are at one place


class Network(Model):
    nodes: list[NetworkNode]
    links: list[NetworkLink]


API_MODELS = (User, AuditEntry, Section, SectionList, Me, Summary, UserList, UserPatch, Invitation, AuditList,
              FeatureRequest, FeatureRequestList, NewFeatureRequest,
              InterviewMessage, InterviewTopic, InterviewView, InterviewRow, InterviewList, InterviewAnswer,
              Reading, ReadingList, TideGaugePanel, MooringPanel, GliderPanel, BuoyPanel,
              FloodPanel, WaveForecastPanel, SeaPanel, UpwellingPanel, PlanktonPanel, WeatherPanel, ForecastPanel, WarningPanel,
              MapLayerList, MapField, CameraList, CameraMonths, MonthOfPhotos, ComparisonList, NewComparison, CameraDesk,
              CameraPatch, WebcoosToken, PhotosToHide, MonthForAdmins, Catalog, IngestRun, IngestRunList,
              AnalystModel, WorkspaceRow, WorkspaceList, WorkspaceView, WorkspacePatch, Share, LinkSwitch, SharedRows, SharedDashboard,
              Question, PickedPart, PictureOf, Picture, DashboardChoice,
              Step, DashboardQuery, LiveDashboard, Turn, QueryResult, DashboardData, DataTable, DataItem, DataSource,
              DataCatalog, InventoryItem, InventorySource, Inventory, FolderEntry, FileFolder, OpenFile, FileLink,
              NetworkNode, NetworkLink, Network, Todo, TodoList, NewTodo, TodoTick, CostDay, CostService, CostReport,
              BudgetPatch, Publication, PublicationWall, PublicationLink,
              PublicationDraft, NewPublication, PublicationPatch,
              WaveSessionRow, WaveSessionList, WaveSessionView, RunningSession, RunningSessions, WaveBeat, SentReadings, BeatAnswer)
STORED = {"users": User, "audit": AuditEntry, "interviews": Interview,
          "readings": Reading, "runs": IngestRun, "workspaces": Workspace, "turns": Turn, "links": Link,
          "usage": Usage, "todos": Todo, "publications": Publication, "waves": WaveSession, "slots": WaveSlot,
          "costs": CostRow}


def validate_stored(table, item):
    STORED[table].model_validate(item)


def friendly_error(err):
    first = err.errors()[0]
    where = ".".join(str(part) for part in first["loc"]) or "body"
    return f"{where}: {first['msg']}"
