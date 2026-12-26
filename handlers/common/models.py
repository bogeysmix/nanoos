"""Every shape that is stored, received or sent. docs/openapi.json and shared/src/api-types.ts are generated
from this file: run `npm run generate:types` after changing it."""
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict

Role = Literal["admin"]
UserStatus = Literal["active", "disabled"]
SectionStatus = Literal["planned", "live"]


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


# ---------- Public site ----------
class Section(Model):
    """One part of the dashboard (handlers/sections.py)."""

    id: str
    title: str
    summary: str
    status: SectionStatus


class SectionList(Model):
    sections: list[Section]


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


API_MODELS = (User, AuditEntry, Section, SectionList, Me, Summary, UserList, UserPatch, AuditList)
STORED = {"users": User, "audit": AuditEntry}


def validate_stored(table, item):
    STORED[table].model_validate(item)


def friendly_error(err):
    first = err.errors()[0]
    where = ".".join(str(part) for part in first["loc"]) or "body"
    return f"{where}: {first['msg']}"
