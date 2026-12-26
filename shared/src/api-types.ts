// GENERATED FILE. Do not edit by hand.
// Source: handlers/common/models.py. Regenerate with: npm run generate:types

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

/** Degrees C and metres. Lists hold one mean per hour from `startAt`; null is a gap, and some buoys lack one. */
export interface Buoy {
  id: string;
  name: string;
  lat: number;
  lon: number;
  newestDataAt: string;
  state: string;
  latest: BuoyLatest;
  startAt: string;
  temperature: (number | null)[];
  waveHeight: (number | null)[];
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
  name: string;
  state: string;
  lat: number;
  lon: number;
  url: string;
  credit: string;
}

export interface CameraList {
  cameras: Camera[];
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
  values: (number | null)[];
}

/** `baseline` says what "normal" is. `dates` are the days there is a map for, oldest first. */
export interface MapLayer {
  id: string;
  title: string;
  unit: string;
  source: string;
  baseline: string;
  newestDataAt: string | null;
  dates: string[];
}

export interface MapLayerList {
  layers: MapLayer[];
}

export interface Me {
  user: User;
}

/** Degrees C near the surface. The list holds one mean per hour from `startAt`; null is a gap. */
export interface Mooring {
  id: string;
  name: string;
  lat: number;
  lon: number;
  newestDataAt: string;
  latest: MooringLatest;
  startAt: string;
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

export interface Summary {
  usersActive: number;
  usersTotal: number;
  sections: Section[];
}

/** Metres above mean sea level. Lists hold one mean per hour from `startAt`; null is a gap. */
export interface TideGauge {
  id: string;
  name: string;
  lat: number;
  lon: number;
  newestDataAt: string;
  state: string;
  latest: TideLatest;
  startAt: string;
  observed: (number | null)[];
  predicted: (number | null)[];
  anomaly: (number | null)[];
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

export interface User {
  userId: string;
  name: string;
  email?: string | null;
  role: "admin";
  status: "active" | "disabled";
  createdAt?: string | null;
}

export interface UserList {
  users: User[];
}

export interface UserPatch {
  status: "active" | "disabled";
}
