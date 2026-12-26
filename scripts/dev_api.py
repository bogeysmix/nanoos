#!/usr/bin/env python3
"""Local API for development. Runs the real Lambda handlers on http://localhost:8797
against fixture data. Nothing here touches AWS.

The interview is answered by a stand-in. To talk to the real model, and be billed for it by Amazon Bedrock:
  INTERVIEW_MODEL=us.anthropic.claude-sonnet-5 AWS_PROFILE=<profile> AWS_REGION=us-east-1 npm run dev:api

The data workspace is too. For the real models there, set ANALYST_MODELS the same way, to the list that
`node -p "require('./stage-config.js').buildStageConfig('prod').analystModels"` prints.

Instead of Cognito, the admin console sends `X-Dev-User: <userId from handlers/fixtures/users.json>`
and this server builds the same token claims the pre-token trigger would produce.
"""
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qsl, urlsplit

os.environ.pop("STAGE", None)
os.environ.pop("DATA_BUCKET", None)
os.environ.pop("ANALYST_FUNCTION", None)
os.environ.pop("USER_POOL_ID", None)
os.environ.pop("WEBCOOS_TOKEN_NAME", None)
os.environ.pop("USERS_TABLE", None)  # never a deployed stage's tables, whatever is set in this shell
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from handlers import admin_api, public_api  # noqa: E402
from handlers.auth import pre_token  # noqa: E402
from handlers.common.store import get_store  # noqa: E402
from handlers.ingest.files import get_files  # noqa: E402

PORT = int(os.environ.get("DEV_API_PORT", "8797"))


class Handler(BaseHTTPRequestHandler):
    def _send(self, status, payload, kind="application/json"):
        self.send_response(status)
        self.send_header("content-type", kind)
        self.send_header("content-length", str(len(payload)))
        self.send_header("access-control-allow-origin", "*")
        self.send_header("access-control-allow-headers", "content-type, authorization, x-dev-user, x-amz-content-sha256")
        self.send_header("access-control-allow-methods", "GET, POST, PATCH, OPTIONS")
        self.end_headers()
        self.wfile.write(payload)

    def _json(self, status, body):
        self._send(status, json.dumps(body).encode())

    def _handle(self):
        url = urlsplit(self.path)
        if self.command == "OPTIONS":
            return self._send(204, b"")
        if url.path == "/dev/personas":
            return self._json(200, {"personas": get_store().all("users")})
        module = admin_api if url.path.startswith("/admin/") else public_api if url.path.startswith("/public/") else None
        if url.path.startswith(("/photos/", "/photos-small/")):  # CloudFront serves these straight from the bucket
            picture = None if ".." in url.path else get_files().read(url.path[1:])
            kind = "image/webp" if url.path.endswith(".webp") else "image/jpeg"
            return self._send(200, picture, kind) if picture else self._json(404, {"error": "Not found."})
        if url.path.startswith("/dev/files/wave-video/") and ".." not in url.path:  # S3 gives these by signed address
            piece = get_files().read(url.path[len("/dev/files/"):])
            return self._send(200, piece, "video/mp4") if piece else self._json(404, {"error": "Not found."})
        if not module:
            return self._json(404, {"error": "Not found."})
        length = int(self.headers.get("content-length") or 0)
        event = {
            "rawPath": url.path,
            "queryStringParameters": dict(parse_qsl(url.query)) or None,
            "body": self.rfile.read(length).decode() if length else None,
            "requestContext": {"http": {"method": self.command}},
        }
        user_id = self.headers.get("x-dev-user")
        if user_id:
            try:  # run the real sign-in trigger so disabled users behave as in production
                token = pre_token.handler({"request": {"userAttributes": {"sub": user_id}}, "response": {}})
            except Exception as err:
                return self._json(401, {"error": str(err)})
            claims = dict(token["response"]["claimsOverrideDetails"]["claimsToAddOrOverride"], sub=user_id)
            event["requestContext"]["authorizer"] = {"jwt": {"claims": claims}}
        result = module.handler(event)
        self._send(result["statusCode"], result["body"].encode())

    do_GET = do_POST = do_PATCH = do_OPTIONS = _handle

    def log_message(self, fmt, *args):
        sys.stderr.write("dev-api  " + fmt % args + "\n")


if __name__ == "__main__":
    print(f"NANOOS dashboard dev API on http://localhost:{PORT} (sample data, nothing leaves this machine)")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
