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

export interface Me {
  user: User;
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
