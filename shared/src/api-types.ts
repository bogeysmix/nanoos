// GENERATED FILE. Do not edit by hand.
// Source: handlers/common/models.py. Regenerate with: npm run generate:types

export interface AnalystModel {
  id: string;
  label: string;
  note: string;
}

export interface AuditEntry {
  auditId: string;
  at: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  target: string;
  detail?: Record<string, unknown>;
  outcome?: string;
}

export interface AuditList {
  entries: AuditEntry[];
}

export interface BeatAnswer {
  session: RunningSession | null;
  lead: boolean;
}

export interface BudgetPatch {
  budget?: number | null;
}

/** Degrees C and metres. Lists hold one mean per `stepHours` from `startAt`; null is a gap, and some buoys lack one. */
export interface Buoy {
  id: string;
  name: string;
  lat: number;
  lon: number;
  newestDataAt: string;
  state: string;
  latest: BuoyLatest;
  startAt: string;
  stepHours?: number;
  temperature: (number | null)[];
  waveHeight: (number | null)[];
  waveHeightMax?: (number | null)[] | null;
}

/** Null when that instrument has been silent for hours while the other still reports. */
export interface BuoyLatest {
  temperature: number | null;
  waveHeight: number | null;
}

export interface BuoyPanel {
  id: string;
  generatedAt: string;
  items: Buoy[];
}

export interface Camera {
  id: string;
  kind: "beach" | "buoy";
  name: string;
  state: string;
  lat: number;
  lon: number;
  url: string;
  stream: string | null;
  credit: string;
  photo?: Photo | null;
}

/** Everything the console's page about photos shows first. */
export interface CameraDesk {
  cameras: CameraState[];
  tokenAt: string | null;
  past: PastPhotos | null;
}

export interface CameraList {
  cameras: Camera[];
}

/** The months with photos, as 2026-12, in UTC. */
export interface CameraMonths {
  camera: Camera;
  months: string[];
}

export interface CameraPatch {
  collect?: boolean | null;
  listed?: boolean | null;
}

export interface CameraState {
  camera: Camera;
  collect: boolean;
  listed: boolean;
  triedAt?: string | null;
  problem?: string | null;
}

export interface Catalog {
  datasets: CatalogEntry[];
}

/** What a dataset is and what to watch out for, for people and for tools that read the data. */
export interface CatalogEntry {
  id: string;
  title: string;
  kind: "panel" | "map";
  measures: string;
  provider: string;
  url: string;
  caveats: string;
  fields: Record<string, string>;
  firstDataAt: string | null;
  newestDataAt: string | null;
}

/** `lat` and `lon` are the middle of its first zone, and null if its zones could not be looked up. */
export interface CoastalWarning {
  id: string;
  name: string;
  headline: string;
  severity: string;
  areas: string;
  issuedAt: string;
  startsAt: string;
  endsAt: string;
  newestDataAt: string;
  lat: number | null;
  lon: number | null;
  description: string | null;
  instruction: string | null;
  office: string;
  zones: WarningZone[];
}

/** Two photos from one camera that an admin has put on the public site. */
export interface Comparison {
  id: string;
  title: string;
  caption: string;
  camera: Camera;
  first: Photo;
  second: Photo;
  mode: "slide" | "fade" | "flip" | "difference";
  view: number;
  shift: Shift;
  tone: Tone;
}

export interface ComparisonList {
  comparisons: Comparison[];
}

export interface CostDay {
  day: string;
  amount: number;
  settled: boolean;
}

/** US dollars. The averages are None until there is one whole, settled day. */
export interface CostReport {
  today: string;
  fetchedAt: string;
  days: CostDay[];
  monthSoFar: number;
  dailyAverage: number | null;
  monthProjected: number | null;
  fullMonth: number | null;
  services: CostService[];
  budget: number | null;
  pretend: boolean;
}

export interface CostService {
  name: string;
  amount: number;
}

export interface DashboardChoice {
  turnId: string;
}

export interface DashboardData {
  turnId: string;
  results: Record<string, QueryResult>;
}

/** Run again each time the dashboard is opened, so it always shows the newest data. */
export interface DashboardQuery {
  name: string;
  sql: string;
  mapDays?: number;
  mapUntil?: string | null;
}

export interface DataCatalog {
  sources: DataSource[];
}

export interface DataItem {
  id: string;
  name: string;
  newestDataAt: string | null;
}

export interface DataSource {
  id: string;
  title: string;
  measures: string;
  provider: string;
  url: string;
  caveats: string;
  newestDataAt: string | null;
  items: DataItem[];
  tables: DataTable[];
}

export interface DataTable {
  name: string;
  about: string;
  columns: string[];
  meanings: Record<string, string>;
}

/** One issue on GitHub that was sent from the console (handlers/feature_requests.py). */
export interface FeatureRequest {
  number: number;
  title: string;
  details: string;
  url: string;
  status: "open" | "done" | "declined";
  askedAt: string;
}

export interface FeatureRequestList {
  connected: boolean;
  public: boolean;
  requests: FeatureRequest[];
}

export interface FileFolder {
  key: string;
  about: string;
  entries: FolderEntry[];
}

export interface FileLink {
  url: string;
}

/** `level` is the highest reached, and `height` the day's highest water, metres above mean sea level. */
export interface FloodDay {
  date: string;
  level: "minor" | "moderate" | "major";
  height: number;
}

export interface FloodGauge {
  id: string;
  name: string;
  lat: number;
  lon: number;
  newestDataAt: string;
  state: string;
  firstDataAt: string;
  latest: FloodLatest;
  levels: FloodLevels;
  years: FloodYear[];
  floods: FloodDay[];
  outlook: FloodOutlook[];
}

export interface FloodLatest {
  daysThisYear: number;
}

/** Metres above mean sea level, as in the tide gauge panel. */
export interface FloodLevels {
  minor: number | null;
  moderate: number | null;
  major: number | null;
}

/** Minor flood days NOAA expects from May of `year` to the next April. */
export interface FloodOutlook {
  year: number;
  low: number | null;
  high: number | null;
}

export interface FloodPanel {
  id: string;
  generatedAt: string;
  items: FloodGauge[];
}

/** Days that reached each level. A moderate day is also a minor one. */
export interface FloodYear {
  year: number;
  minor: number;
  moderate: number;
  major: number;
  daysMeasured: number;
}

export interface FolderEntry {
  name: string;
  key: string;
  label: string | null;
  folder: boolean;
  files: number;
  bytes: number;
  modified: string;
}

export interface ForecastLatest {
  temperature: number | null;
  windHigh: number | null;
  rainChance: number | null;
}

export interface ForecastPanel {
  id: string;
  generatedAt: string;
  items: PlaceForecast[];
}

/** Half a day. Degrees C, metres a second and percent. */
export interface ForecastPeriod {
  name: string;
  startAt: string;
  endAt: string;
  daytime: boolean;
  temperature: number | null;
  windLow: number | null;
  windHigh: number | null;
  windFrom: string | null;
  rainChance: number | null;
  summary: string;
  detail: string;
}

/** Twelve hours of a glider's dives. temperature[i] covers depths from i * depthStep metres down one step. */
export interface GliderColumn {
  at: string;
  lat: number | null;
  lon: number | null;
  temperature: (number | null)[];
}

export interface GliderLine {
  id: string;
  name: string;
  lat: number;
  lon: number;
  newestDataAt: string;
  deployments: string[];
  depthStep: number;
  columns: GliderColumn[];
}

export interface GliderPanel {
  id: string;
  generatedAt: string;
  items: GliderLine[];
}

/** How one run of one data source went. Rows delete themselves after 90 days (expiresAt). */
export interface IngestRun {
  source: string;
  startedAt: string;
  status: "ok" | "partial" | "failed";
  itemsUpdated: number;
  problems?: Record<string, string>;
  newestDataAt?: string | null;
}

export interface IngestRunList {
  runs: IngestRun[];
}

export interface InterviewAnswer {
  text: string;
  revision: number;
}

export interface InterviewList {
  interviews: InterviewRow[];
}

export interface InterviewMessage {
  by: "agent" | "person";
  text: string;
  at: string;
  covered?: string[];
}

export interface InterviewRow {
  interviewId: string;
  userId: string;
  personName: string;
  status: "open" | "finished";
  answers: number;
  updatedAt: string;
}

export interface InterviewTopic {
  key: string;
  label: string;
  covered: boolean;
}

export interface InterviewView {
  interviewId: string;
  userId: string;
  personName: string;
  status: "open" | "finished";
  messages: InterviewMessage[];
  summary?: string | null;
  revision: number;
  updatedAt: string;
  topics: InterviewTopic[];
  waiting: boolean;
}

export interface Inventory {
  files: number;
  bytes: number;
  sources: InventorySource[];
}

export interface InventoryItem {
  id: string;
  name: string;
  key: string | null;
  since?: string | null;
  until?: string | null;
  readings?: number;
  photos?: number;
  hidden?: number;
}

export interface InventorySource {
  id: string;
  title: string;
  files: number;
  bytes: number;
  since: string | null;
  until: string | null;
  mapDays: number;
  readings: number;
  photos: number;
  hidden: number;
  items: InventoryItem[];
  places: string[];
}

export interface Invitation {
  name: string;
  email: string;
}

export interface LinkSwitch {
  on: boolean;
}

/** React code the model wrote. It only ever runs inside the sealed frame (admin-app/frame/). */
export interface LiveDashboard {
  turnId: string;
  title: string;
  summary?: string;
  code: string;
  queries: DashboardQuery[];
}

/** One day of one layer. `values` run west to east, row by row from the north; null is land or no data. */
export interface MapField {
  id: string;
  date: string;
  unit: string;
  west: number;
  north: number;
  step: number;
  width: number;
  height: number;
  issuedAt?: string | null;
  values: (number | null)[];
}

/** `baseline` says what "normal" is, and is empty where the values are not differences from one. `dates` are the */
export interface MapLayer {
  id: string;
  title: string;
  unit: string;
  source: string;
  baseline: string;
  every: "day" | "month";
  issuedAt: string | null;
  newestDataAt: string | null;
  dates: string[];
}

export interface MapLayerList {
  layers: MapLayer[];
}

export interface Me {
  user: User;
}

export interface MonthForAdmins {
  photos: Photo[];
  hidden: Photo[];
}

export interface MonthOfPhotos {
  photos: Photo[];
}

/** Degrees C near the surface. The list holds one mean per `stepHours` from `startAt`; null is a gap. */
export interface Mooring {
  id: string;
  name: string;
  lat: number;
  lon: number;
  newestDataAt: string;
  latest: MooringLatest;
  startAt: string;
  stepHours?: number;
  temperature: (number | null)[];
}

export interface MooringLatest {
  temperature: number;
  depth: number;
}

export interface MooringPanel {
  id: string;
  generatedAt: string;
  items: Mooring[];
}

export interface Network {
  nodes: NetworkNode[];
  links: NetworkLink[];
}

export interface NetworkLink {
  start: string;
  end: string;
  kind: "provides" | "station" | "measures" | "feeds" | "near";
  km?: number | null;
  same?: boolean;
}

export interface NetworkNode {
  id: string;
  kind: "provider" | "source" | "station" | "measure" | "dashboard" | "site";
  name: string;
  about?: string;
  measures?: string[];
  lat?: number | null;
  lon?: number | null;
  since?: string | null;
  until?: string | null;
  readings?: number;
  mapDays?: number;
  photos?: number;
  hidden?: number;
  bytes?: number;
  file?: string | null;
  url?: string | null;
  workspace?: string | null;
}

export interface NewComparison {
  title: string;
  caption?: string;
  camera: string;
  first: string;
  second: string;
  mode?: "slide" | "fade" | "flip" | "difference";
  view?: number;
  shift?: Shift;
  tone?: Tone;
}

export interface NewFeatureRequest {
  title: string;
  details?: string;
}

export interface NewPublication {
  title: string;
  authors: string[];
  year: number;
  kind: "article" | "conference" | "thesis" | "dataset" | "talk" | "story";
  venue?: string;
  url: string;
  doi?: string | null;
  picture?: string | null;
  summary?: string;
}

export interface NewTodo {
  title: string;
  note?: string;
}

export interface OpenFile {
  key: string;
  bytes: number;
  modified: string;
  kind: "table" | "json" | "text" | "image" | "none";
  columns?: string[];
  rows?: string[][];
  first?: number;
  total?: number;
  value?: unknown;
  text?: string;
  cut?: boolean;
  url?: string;
  hidden?: boolean;
}

export interface PastCamera {
  saved: number;
  since: string | null;
  next: string;
  done: boolean;
  problem: string | null;
}

export interface PastPhotos {
  askedAt: string;
  finishedAt: string | null;
  problem: string | null;
  cameras: Record<string, PastCamera>;
}

export interface Photo {
  at: string;
  url: string;
  small: string;
}

export interface PhotosToHide {
  at: string[];
  hidden: boolean;
}

/** A part of the dashboard that a question is about, as the page read it off the screen. */
export interface PickedPart {
  kind: "hero" | "panel" | "number" | "other";
  title: string;
  text?: string;
}

export interface Picture {
  picture: string | null;
}

export interface PictureOf {
  turnId: string;
  picture: string;
}

export interface PlaceForecast {
  id: string;
  name: string;
  lat: number;
  lon: number;
  newestDataAt: string;
  state: string;
  issuedAt: string;
  firstDataAt: string;
  latest: ForecastLatest;
  periods: ForecastPeriod[];
}

export interface PlanktonLatest {
  anomaly: number;
  above: number;
}

/** `anomaly` is the median near the shore, mg of chlorophyll per cubic metre. `above` is the share above normal. */
export interface PlanktonMonth {
  month: string;
  anomaly: number;
  above: number;
}

export interface PlanktonPanel {
  id: string;
  generatedAt: string;
  items: PlanktonStretch[];
}

export interface PlanktonStretch {
  id: string;
  name: string;
  lat: number;
  lon: number;
  newestDataAt: string;
  south: number;
  north: number;
  latest: PlanktonLatest;
  months: PlanktonMonth[];
}

/** One tile in the hall of fame (handlers/publications.py). */
export interface Publication {
  publicationId: string;
  title: string;
  authors: string[];
  year: number;
  kind: "article" | "conference" | "thesis" | "dataset" | "talk" | "story";
  venue?: string;
  url: string;
  doi?: string | null;
  picture?: string | null;
  credit?: string | null;
  summary?: string;
  hidden?: boolean;
  addedAt?: string | null;
  addedBy?: string | null;
}

/** What was found at a link, for a person to check. `note` says what was not. */
export interface PublicationDraft {
  title: string;
  authors: string[];
  year?: number | null;
  kind: "article" | "conference" | "thesis" | "dataset" | "talk" | "story";
  venue: string;
  url: string;
  doi?: string | null;
  picture?: string | null;
  summary: string;
  note?: string | null;
}

export interface PublicationLink {
  link: string;
}

export interface PublicationPatch {
  hidden: boolean;
}

export interface PublicationWall {
  lead: string;
  publications: Publication[];
}

export interface QueryResult {
  columns?: string[];
  rows?: unknown[][];
  more?: boolean;
  problem?: string | null;
}

export interface Question {
  text: string;
  model: string;
  kind?: "question" | "repair";
  about?: PickedPart | null;
}

/** The newest good reading of one station, mooring or glider line. */
export interface Reading {
  seriesId: string;
  source: string;
  name: string;
  lat: number;
  lon: number;
  at: string;
  unit: string;
  values: Record<string, number | null>;
  ingestedAt: string;
}

export interface ReadingList {
  readings: Reading[];
}

export interface RunningSession {
  camera: string;
  startedAt: string;
  endsAt: string;
}

export interface RunningSessions {
  sessions: RunningSession[];
}

export interface SeaLatest {
  temperature: number;
  anomaly: number;
}

/** Degrees C. `days` is how many daily maps went into the month, which is all of them only when it is over. */
export interface SeaMonth {
  month: string;
  temperature: number;
  anomaly: number;
  days: number;
}

export interface SeaPanel {
  id: string;
  generatedAt: string;
  items: SeaStretch[];
}

/** The sea within about 120 km of the shore, between the latitudes `south` and `north`. */
export interface SeaStretch {
  id: string;
  name: string;
  lat: number;
  lon: number;
  newestDataAt: string;
  south: number;
  north: number;
  latest: SeaLatest;
  months: SeaMonth[];
}

/** One part of the dashboard (handlers/sections.py). */
export interface Section {
  id: string;
  title: string;
  summary: string;
  status: "planned" | "live";
}

export interface SectionList {
  sections: Section[];
}

export interface SentReadings {
  summary: WaveSummary;
  waves: SentWave[];
  samples: SentSample[];
}

export interface SentSample {
  ago: number;
  crests: number;
  white?: number | null;
  between?: number | null;
}

export interface SentWave {
  id: number;
  ago: number;
  height?: number | null;
  speed?: number | null;
}

export interface Share {
  userId: string;
  shared: boolean;
}

/** Everything a public link gives: what draws the dashboard, and the rows it draws. */
export interface SharedDashboard {
  title: string;
  code: string;
  results: Record<string, SharedRows>;
}

export interface SharedRows {
  columns: string[];
  rows: unknown[][];
  problem: boolean;
}

/** How the second photo is laid over the first, for a camera that has been moved. Parts of the picture's width. */
export interface Shift {
  x?: number;
  y?: number;
  scale?: number;
  turn?: number;
}

/** One thing the analyst did on the way to an answer, in the order it happened. */
export interface Step {
  kind: "thinking" | "note" | "query" | "file" | "dashboard";
  text?: string;
  sql?: string | null;
  columns?: string[];
  rows?: unknown[][];
  count?: number | null;
  problem?: string | null;
}

export interface Summary {
  usersActive: number;
  usersTotal: number;
  sections: Section[];
}

/** Metres above mean sea level. Lists hold one mean per `stepHours` from `startAt`; null is a gap. */
export interface TideGauge {
  id: string;
  name: string;
  lat: number;
  lon: number;
  newestDataAt: string;
  state: string;
  latest: TideLatest;
  startAt: string;
  stepHours?: number;
  observed: (number | null)[];
  predicted: (number | null)[];
  anomaly: (number | null)[];
  anomalyMax?: (number | null)[] | null;
}

export interface TideGaugePanel {
  id: string;
  generatedAt: string;
  items: TideGauge[];
}

export interface TideLatest {
  observed: number;
  predicted: number | null;
  anomaly: number | null;
}

/** One thing for the people who run the site to do (handlers/todos.py). */
export interface Todo {
  todoId: string;
  title: string;
  note?: string;
  addedAt: string;
  addedBy?: string | null;
  doneAt?: string | null;
  doneBy?: string | null;
}

export interface TodoList {
  todos: Todo[];
}

export interface TodoTick {
  done: boolean;
}

export interface Tone {
  brightness?: number;
  contrast?: number;
}

export interface TracedWave {
  id: string;
  second: number;
  height?: number | null;
  speed?: number | null;
}

/** One question and everything done to answer it (handlers/analyst.py). */
export interface Turn {
  workspaceId: string;
  turnId: string;
  kind: "question" | "repair";
  question: string;
  about?: PickedPart | null;
  model: string;
  status: "queued" | "working" | "done" | "failed" | "stopped";
  steps?: Step[];
  writing?: string | null;
  answer?: string;
  problem?: string | null;
  dashboard?: LiveDashboard | null;
  askedAt: string;
  updatedAt: string;
  tokensIn?: number;
  tokensOut?: number;
  revision: number;
}

/** `against` is "usual" inside the middle third of the 1991 to 2020 seasons. */
export interface UpwellingLatest {
  season: number;
  normalSeason: number;
  against: "stronger" | "usual" | "weaker";
}

/** Square metres a second: above zero deep water rises, below zero surface water is pushed down. */
export interface UpwellingMonth {
  month: string;
  upwelling: number;
  normal: number;
  days: number;
}

export interface UpwellingPanel {
  id: string;
  generatedAt: string;
  items: UpwellingStretch[];
}

export interface UpwellingSeason {
  year: number;
  upwelling: number;
}

/** Every season runs from April 1 to the same day of the year, which is the one in `seasonTo`. */
export interface UpwellingStretch {
  id: string;
  name: string;
  lat: number;
  lon: number;
  newestDataAt: string;
  south: number;
  north: number;
  latitudes: number[];
  firstDataAt: string;
  latest: UpwellingLatest;
  seasonFrom: string;
  seasonTo: string;
  months: UpwellingMonth[];
  seasons: UpwellingSeason[];
}

export interface User {
  userId: string;
  name: string;
  email?: string | null;
  role: "admin" | "viewer";
  status: "active" | "disabled";
  createdAt?: string | null;
  invitedAt?: string | null;
  joinedAt?: string | null;
}

export interface UserList {
  users: User[];
}

export interface UserPatch {
  status: "active" | "disabled";
}

/** The most severe first. `generatedAt` is when the service was last asked: if that is long ago, do not say that */
export interface WarningPanel {
  id: string;
  generatedAt: string;
  items: CoastalWarning[];
}

/** A forecast zone: its middle and its edges. */
export interface WarningZone {
  id: string;
  name: string;
  lat: number;
  lon: number;
  west: number;
  south: number;
  east: number;
  north: number;
}

/** What a browser on a camera's page says every few seconds. */
export interface WaveBeat {
  who: string;
  start?: boolean;
  readings?: SentReadings | null;
}

/** Lists hold one value per hour from `startAt`, 16 days ahead: metres, seconds, and degrees the waves come from. */
export interface WaveForecast {
  id: string;
  name: string;
  lat: number;
  lon: number;
  newestDataAt: string;
  state: string;
  issuedAt: string;
  firstDataAt: string;
  latest: WaveForecastLatest;
  startAt: string;
  stepHours: number;
  waveHeight: (number | null)[];
  wavePeriod: (number | null)[];
  waveDirection: (number | null)[];
}

export interface WaveForecastLatest {
  waveHeight: number;
  wavePeriod: number | null;
  waveDirection: number | null;
}

export interface WaveForecastPanel {
  id: string;
  generatedAt: string;
  items: WaveForecast[];
}

export interface WaveSample {
  second: number;
  crests: number;
  white?: number | null;
  between?: number | null;
}

export interface WaveSessionList {
  sessions: WaveSessionRow[];
}

export interface WaveSessionRow {
  sessionId: string;
  camera: string;
  cameraName: string;
  startedAt: string;
  endsAt: string;
  savedAt: string;
  helpers: number;
  summary: WaveSummary;
  filmed: boolean;
  running: boolean;
  seconds: number;
}

export interface WaveSessionView {
  session: WaveSessionRow;
  waves: TracedWave[];
  samples: WaveSample[];
  playlist: string | null;
  videoSeconds: number;
}

/** Heights in metres, speeds in metres a second, times in seconds. All but `waves` are None until there is enough to say. */
export interface WaveSummary {
  waves?: number;
  height?: number | null;
  speed?: number | null;
  between?: number | null;
  white?: number | null;
}

/** Null where the station has no such instrument, or it has been silent for hours. */
export interface WeatherLatest {
  windSpeed: number | null;
  windGust: number | null;
  windDirection: number | null;
  airTemperature: number | null;
  pressure: number | null;
  visibility: number | null;
}

export interface WeatherPanel {
  id: string;
  generatedAt: string;
  items: WeatherStation[];
}

/** Metres a second, degrees the wind comes from, degrees C, hPa, and kilometres up to 16.1 ("10 miles or more"). */
export interface WeatherStation {
  id: string;
  name: string;
  lat: number;
  lon: number;
  newestDataAt: string;
  state: string;
  latest: WeatherLatest;
  startAt: string;
  stepHours?: number;
  windSpeed: (number | null)[];
  windGust: (number | null)[];
  windDirection: (number | null)[];
  airTemperature: (number | null)[];
  pressure: (number | null)[];
  visibility: (number | null)[];
  windGustMax?: (number | null)[] | null;
}

export interface WebcoosToken {
  token: string;
}

export interface WorkspaceList {
  workspaces: WorkspaceRow[];
  models: AnalystModel[];
}

export interface WorkspacePatch {
  title?: string | null;
  archived?: boolean | null;
}

export interface WorkspaceRow {
  workspaceId: string;
  userId: string;
  personName: string;
  title: string;
  archived: boolean;
  sharedWith?: string[];
  updatedAt: string;
  picture?: string | null;
}

export interface WorkspaceView {
  workspaceId: string;
  userId: string;
  personName: string;
  title: string;
  model: string;
  archived?: boolean;
  dashboard?: LiveDashboard | null;
  lastTurnId?: string | null;
  sharedWith?: string[];
  publicLink?: string | null;
  revision: number;
  updatedAt: string;
  turns: Turn[];
}
