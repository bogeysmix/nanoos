#!/usr/bin/env python3
"""Generate the API contract from the Python models and routes.

Writes:
  docs/openapi.json          - the full API description (routes, roles, request and response shapes)
  shared/src/api-types.ts    - TypeScript types the web apps import

Run `npm run generate:types` after changing handlers/common/models.py or adding a route.
`--check` exits 1 if the files on disk are out of date (used by the tests and CI).
"""
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
os.environ.pop("STAGE", None)
sys.path.insert(0, str(ROOT))

from pydantic.json_schema import models_json_schema  # noqa: E402

from handlers import admin_api, public_api  # noqa: E402
from handlers.common import models  # noqa: E402

OPENAPI_PATH = ROOT / "docs" / "openapi.json"
TYPES_PATH = ROOT / "shared" / "src" / "api-types.ts"
REF = "#/components/schemas/{model}"


def all_models():
    return sorted(models.API_MODELS, key=lambda model: model.__name__)


def build_openapi():
    requests = {route.body for router in (public_api.router, admin_api.router) for route in router.routes if route.body}
    pairs = [(model, "validation" if model in requests else "serialization") for model in all_models()]
    _, definitions = models_json_schema(pairs, ref_template=REF)
    paths = {}
    for router in (public_api.router, admin_api.router):
        for route in router.routes:
            operation = {
                "operationId": route.fn.__name__,
                "summary": (route.fn.__doc__ or route.fn.__name__.replace("_", " ").capitalize()).strip().split("\n")[0],
                "x-roles": list(route.roles),
                "security": [{"cognitoJwt": []}] if route.roles else [],
                "parameters": [{"name": name, "in": "path", "required": True, "schema": {"type": "string"}}
                               for name in re.findall(r"\{(\w+)\}", route.pattern)],
                "responses": {"200": {"description": "OK"}},
            }
            if route.body:
                operation["requestBody"] = {"required": True, "content": {"application/json": {
                    "schema": {"$ref": REF.format(model=route.body.__name__)}}}}
            if route.returns:
                operation["responses"]["200"]["content"] = {"application/json": {
                    "schema": {"$ref": REF.format(model=route.returns.__name__)}}}
            paths.setdefault(route.pattern, {})[route.method.lower()] = operation
    return {
        "openapi": "3.1.0",
        "info": {"title": "NANOOS dashboard API", "version": "1",
                 "description": "Generated from handlers/common/models.py. Do not edit by hand."},
        "paths": dict(sorted(paths.items())),
        "components": {
            "securitySchemes": {"cognitoJwt": {"type": "http", "scheme": "bearer", "bearerFormat": "JWT"}},
            "schemas": dict(sorted(definitions["$defs"].items())),
        },
    }


def ts_type(schema):
    if "$ref" in schema:
        return schema["$ref"].rsplit("/", 1)[-1]
    if "enum" in schema:
        return " | ".join(json.dumps(value) for value in schema["enum"])
    if "const" in schema:
        return json.dumps(schema["const"])
    for key in ("anyOf", "oneOf"):
        if key in schema:
            return " | ".join(dict.fromkeys(ts_type(option) for option in schema[key]))
    kind = schema.get("type")
    if kind == "array":
        inner = ts_type(schema.get("items", {}))
        return f"({inner})[]" if " | " in inner else f"{inner}[]"
    if kind == "object":
        values = schema.get("additionalProperties")
        return f"Record<string, {ts_type(values)}>" if isinstance(values, dict) and values else "Record<string, unknown>"
    return {"string": "string", "integer": "number", "number": "number", "boolean": "boolean", "null": "null"}.get(kind, "unknown")


def build_types(openapi):
    lines = ["// GENERATED FILE. Do not edit by hand.",
             "// Source: handlers/common/models.py. Regenerate with: npm run generate:types", ""]
    for name, schema in openapi["components"]["schemas"].items():
        if schema.get("description"):
            lines.append(f"/** {schema['description'].strip().splitlines()[0]} */")
        if schema.get("type") != "object" or "properties" not in schema:
            lines += [f"export type {name} = {ts_type(schema)};", ""]
            continue
        required = set(schema.get("required", []))
        lines.append(f"export interface {name} {{")
        for prop, prop_schema in schema["properties"].items():
            lines.append(f"  {prop}{'' if prop in required else '?'}: {ts_type(prop_schema)};")
        lines += ["}", ""]
    return "\n".join(lines)


def main():
    openapi = build_openapi()
    outputs = {OPENAPI_PATH: json.dumps(openapi, indent=2) + "\n", TYPES_PATH: build_types(openapi)}
    if "--check" in sys.argv:
        stale = [str(path.relative_to(ROOT)) for path, text in outputs.items() if not path.exists() or path.read_text() != text]
        if stale:
            print("Out of date: " + ", ".join(stale) + ". Run: npm run generate:types")
            return 1
        return 0
    for path, text in outputs.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        print(f"wrote {path.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
