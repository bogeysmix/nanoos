"""The CircleCI pipeline, tested without AWS, GitHub or CircleCI.

The scripts CircleCI runs (scripts/ci-*.sh) are copied to a temporary folder and run for
real, with pretend `aws` and `curl` commands in front of the real ones. The pretend commands
keep a small "account" in a JSON file and write down every call, so each test can say what
the script did to it. scripts/deploy.sh is swapped for a stand-in: the real one is exercised
by actual deploys, not here.

The last section reads .circleci/config.yml and pins the rules that keep it safe.
"""
import json
import os
import re
import shutil
import stat
import subprocess
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parent.parent

FAKE_AWS = r'''#!/usr/bin/env python3
import json, os, re, sys
path = os.environ["FAKE_STATE"]
state = json.load(open(path))
args = sys.argv[1:]
state["calls"].append(["aws"] + args)
def finish(code=0):
    json.dump(state, open(path, "w"))
    sys.exit(code)
def opt(name):
    return args[args.index(name) + 1] if name in args else ""
if state.get("aws_down"):
    print("Unable to locate credentials.", file=sys.stderr)
    finish(255)
service, action = args[0], args[1]
stacks = state["stacks"]
# A nested stack is named by its full address, as CloudFormation reports it.
name = re.sub(r"^arn:aws:cloudformation:[^/]+/([^/]+)/.*$", r"\1", opt("--stack-name"))
def nested_of(parent):
    found = []
    for child in stacks.get(parent, {}).get("nested", []):
        found += [child] + nested_of(child)
    return found
if service == "cloudformation":
    if action == "describe-stacks":
        if name not in stacks:
            print("An error occurred (ValidationError) when calling the DescribeStacks operation: "
                  "Stack with id %s does not exist" % name, file=sys.stderr)
            finish(254)
        key = re.search(r"OutputKey=='(\w+)'", opt("--query"))
        if key:
            print(stacks[name].get("outputs", {}).get(key.group(1), "None"))
        else:
            print(stacks[name]["status"])
    elif action == "list-stack-resources":
        # Rows of "type <tab> physical id", the way the real command prints them, with a
        # resource that is neither a bucket nor a stack and one that has no id yet.
        rows = [("AWS::DynamoDB::Table", "Users-table"), ("AWS::Lambda::Function", "None")]
        rows += [("AWS::S3::Bucket", bucket) for bucket in stacks[name].get("buckets", [])]
        rows += [("AWS::CloudFormation::Stack",
                  "arn:aws:cloudformation:us-east-1:111111111111:stack/%s/0a1b2c3d" % child)
                 for child in stacks[name].get("nested", [])]
        print("\n".join("\t".join(row) for row in rows))
    elif action == "list-stacks":
        # Nested stacks are listed alongside the stacks that own them, as in a real account.
        print("\n".join(stacks))
    elif action == "delete-stack":
        if state.get("delete_fails"):
            print("An error occurred (ValidationError): stack cannot be deleted", file=sys.stderr)
            finish(254)
        for gone in nested_of(name) + [name]:
            stacks.pop(gone, None)
elif service == "cognito-idp" and action == "admin-get-user":
    if not state.get("login_exists"):
        print("An error occurred (UserNotFoundException)", file=sys.stderr)
        finish(254)
    print("sub-existing")
elif service == "cognito-idp" and action == "admin-create-user":
    print("sub-new")
finish()
'''

FAKE_CURL = r'''#!/usr/bin/env python3
import json, os, re, sys
path = os.environ["FAKE_STATE"]
state = json.load(open(path))
args = sys.argv[1:]
method, url = args[args.index("--request") + 1], args[-1]
body = ""
if "--data" in args:
    body = json.load(open(args[args.index("--data") + 1].lstrip("@")))
    body = body.get("body", body)  # GitHub is sent {"body": <the comment>}
state["calls"].append(["curl", method, url, body])
if not any(arg.startswith("Authorization:") for arg in args):
    state.setdefault("anonymous", []).append(url)
json.dump(state, open(path, "w"))
if state.get("github_down"):
    print('{"message": "Bad credentials"}')
    sys.exit(22)
if state.get("github_answer") is not None:
    print(state["github_answer"])
elif method == "GET" and re.search(r"/repos/[^/]+/[^/]+$", url):
    # The repository itself, as GitHub answers a caller with no identity: found only when it is public.
    if state.get("repo_public"):
        print(json.dumps({"full_name": url.split("/repos/")[1], "private": False}))
    else:
        print('{"message": "Not Found"}')
        sys.exit(22)
elif method == "GET" and "/pulls?" in url:
    page = int(re.search(r"[?&]page=(\d+)", url).group(1))
    print(json.dumps([{"number": n} for n in state["open_pulls"]] if page == 1 else []))
elif method == "GET" and "/comments" in url:
    print(json.dumps(state["comments"]))
else:
    print("{}")
'''

# Stands in for scripts/deploy.sh: writes down that it ran and "creates" the stack.
FAKE_DEPLOY = r'''#!/usr/bin/env python3
import json, os, sys
path = os.environ["FAKE_STATE"]
state = json.load(open(path))
stage = sys.argv[1]
state["calls"].append(["deploy.sh", stage])
if state.get("deploy_output"):
    print(state["deploy_output"])
code = state.get("deploy_exit", 0)
if code == 0:
    host = "app.example.test" if stage == "prod" else stage + "-public.preview.example.test"
    state["stacks"]["nanoos-" + stage] = {
        "status": "UPDATE_COMPLETE", "buckets": ["public-bucket", "admin-bucket"],
        "outputs": {"PublicUrl": "https://" + host, "AdminUrl": "https://admin-" + host,
                    "UserPoolId": "pool-1", "UsersTableName": "Users-table"}}
json.dump(state, open(path, "w"))
sys.exit(code)
'''


def standing(status="UPDATE_COMPLETE"):
    return {"status": status, "buckets": ["public-bucket", "admin-bucket"],
            "outputs": {"PublicUrl": "https://public.example.test", "AdminUrl": "https://admin.example.test",
                        "UserPoolId": "pool-1", "UsersTableName": "Users-table"}}


def split(stage, **nested_buckets):
    """A preview the way serverless-plugin-split-stacks lays it out: the main stack plus nested
    stacks named <main stack>-<Name>NestedStack-<random>. `nested_buckets` puts buckets in one."""
    main = "nanoos-" + stage
    account = {main: dict(standing(), nested=[])}
    for name in ("2", "14", "Permissions", "Policies", "Versions"):
        child = "%s-%sNestedStack-1A2B3C4D5E6F" % (main, name)
        account[main]["nested"].append(child)
        account[child] = {"status": "UPDATE_COMPLETE", "buckets": nested_buckets.get(name, [])}
    return account


class Pipeline:
    """A throwaway copy of scripts/ plus the pretend commands and the pretend account."""

    def __init__(self, folder):
        self.folder = folder
        shutil.copytree(ROOT / "scripts", folder / "scripts", ignore=shutil.ignore_patterns("__pycache__"))
        self.bin = folder / "fakebin"
        self.bin.mkdir()
        for name, source in (("aws", FAKE_AWS), ("curl", FAKE_CURL), ("fake-deploy", FAKE_DEPLOY)):
            command = self.bin / name
            command.write_text(source)
            command.chmod(command.stat().st_mode | stat.S_IEXEC)
        (folder / "scripts" / "deploy.sh").write_text('#!/usr/bin/env bash\nexec fake-deploy "$@"\n')
        self.state_path = folder / "state.json"
        self.set(stacks={}, calls=[], open_pulls=[], comments=[])

    def set(self, **changes):
        state = json.loads(self.state_path.read_text()) if self.state_path.exists() else {}
        state.update(changes)
        self.state_path.write_text(json.dumps(state))

    @property
    def state(self):
        return json.loads(self.state_path.read_text())

    def run(self, script, *args, token="token", **env):
        """Run one of the copied scripts. Nothing from the real environment leaks in."""
        full = {k: v for k, v in os.environ.items()
                if not k.startswith(("CIRCLE", "AWS_", "GITHUB_")) and k not in ("PR_NUMBER", "STAGE")}
        full.update(PATH=f"{self.bin}{os.pathsep}{os.environ['PATH']}", FAKE_STATE=str(self.state_path),
                    GITHUB_REPO="example-org/example-repo", **env)
        if token:
            full["GITHUB_TOKEN"] = token
        return subprocess.run(["bash", str(self.folder / "scripts" / script), *args], env=full, text=True,
                              capture_output=True, timeout=60)

    def shell(self, script):
        """Run a line of bash inside the copy, with the pretend commands in front."""
        full = {**os.environ, "PATH": f"{self.bin}{os.pathsep}{os.environ['PATH']}", "FAKE_STATE": str(self.state_path)}
        return subprocess.run(["bash", "-c", script], cwd=self.folder, env=full, text=True, capture_output=True, timeout=60)

    def calls(self, *prefix):
        return [call for call in self.state["calls"] if call[:len(prefix)] == list(prefix)]

    def comment_states(self):
        """What the pull request was told, in order: the heading of each comment written."""
        return [call[3].splitlines()[1] for call in self.state["calls"]
                if call[0] == "curl" and call[1] in ("POST", "PATCH") and "api.github.com" in call[2]]


@pytest.fixture
def pipeline(tmp_path):
    return Pipeline(tmp_path)


# ---------- Preview deploy ----------
SECRET = "kept-in-circleci-not-in-the-repo"


def test_first_push_builds_the_preview_seeds_the_sign_in_and_comments(pipeline):
    result = pipeline.run("ci-deploy-preview.sh", PR_NUMBER="12", PREVIEW_LOGIN_PASSWORD=SECRET)
    assert result.returncode == 0, result.stderr
    assert pipeline.calls("deploy.sh") == [["deploy.sh", "pr-12"]]
    assert pipeline.calls("aws", "cognito-idp", "admin-create-user"), "the reviewer sign-in was not created"
    assert pipeline.calls("aws", "cognito-idp", "admin-set-user-password")
    assert pipeline.calls("aws", "dynamodb", "put-item")
    assert pipeline.comment_states() == ["### Preview `pr-12` is building", "### Preview `pr-12` is ready"]
    ready = pipeline.calls("curl")[-1][3]
    assert "https://pr-12-public.preview.example.test" in ready
    assert "preview-admin@nanoos.example" in ready
    # The password goes to Cognito and nowhere a person could read it: not the comment, not the job's output.
    assert pipeline.calls("aws", "cognito-idp", "admin-set-user-password")[0][-2:] == [SECRET, "--permanent"]
    assert SECRET not in ready and SECRET not in result.stdout + result.stderr
    assert "PREVIEW_LOGIN_PASSWORD" in ready


def test_without_a_password_in_the_environment_a_preview_gets_no_shared_sign_in(pipeline):
    result = pipeline.run("ci-deploy-preview.sh", PR_NUMBER="12")
    assert result.returncode == 0, result.stderr
    assert "PREVIEW_LOGIN_PASSWORD is not set, so pr-12 has no shared sign-in." in result.stdout
    for action in ("admin-create-user", "admin-set-user-password"):
        assert not pipeline.calls("aws", "cognito-idp", action)
    assert not pipeline.calls("aws", "dynamodb", "put-item")
    ready = pipeline.calls("curl")[-1][3]
    assert "No shared sign-in" in ready
    assert "is an admin of this preview" not in ready


def test_a_sign_in_is_taken_away_when_the_password_is_no_longer_set(pipeline):
    pipeline.set(stacks={"nanoos-pr-12": standing()}, login_exists=True)
    result = pipeline.run("seed-preview-login.sh", "pr-12")
    assert result.returncode == 0, result.stderr
    assert pipeline.calls("aws", "cognito-idp", "admin-delete-user")
    assert pipeline.calls("aws", "dynamodb", "delete-item")
    assert not pipeline.calls("aws", "cognito-idp", "admin-set-user-password")


def test_no_password_is_written_in_the_repository():
    source = (ROOT / "scripts/lib/preview-login.sh").read_text()
    assert 'PREVIEW_LOGIN_PASSWORD="${PREVIEW_LOGIN_PASSWORD:-}"' in source


def test_a_later_push_edits_the_same_comment_instead_of_adding_one(pipeline):
    pipeline.set(stacks={"nanoos-pr-12": standing()}, login_exists=True,
                 comments=[{"id": 1, "body": "looks good"}, {"id": 77, "body": "<!-- preview-environment -->\nold"}])
    result = pipeline.run("ci-deploy-preview.sh", PR_NUMBER="12", PREVIEW_LOGIN_PASSWORD=SECRET)
    assert result.returncode == 0, result.stderr
    writes = [call for call in pipeline.calls("curl") if call[1] != "GET"]
    assert [call[1] for call in writes] == ["PATCH", "PATCH"]
    assert all(call[2].endswith("/issues/comments/77") for call in writes)
    assert not pipeline.calls("aws", "cognito-idp", "admin-create-user"), "an existing sign-in is kept, not remade"


def test_a_stack_the_last_run_left_unusable_is_removed_then_rebuilt(pipeline):
    pipeline.set(stacks={"nanoos-pr-12": standing("ROLLBACK_COMPLETE")})
    result = pipeline.run("ci-deploy-preview.sh", PR_NUMBER="12")
    assert result.returncode == 0, result.stderr
    order = [call[:3] for call in pipeline.state["calls"] if call[:2] in (["aws", "s3"], ["deploy.sh", "pr-12"])
             or call[:3] == ["aws", "cloudformation", "delete-stack"]]
    assert order == [["aws", "s3", "rm"], ["aws", "s3", "rm"], ["aws", "cloudformation", "delete-stack"], ["deploy.sh", "pr-12"]]


def test_a_deploy_already_running_stops_with_75_and_says_the_branch_is_fine(pipeline):
    pipeline.set(stacks={"nanoos-pr-12": standing("UPDATE_IN_PROGRESS")})
    result = pipeline.run("ci-deploy-preview.sh", PR_NUMBER="12")
    assert result.returncode == 75
    assert not pipeline.calls("deploy.sh")
    assert pipeline.comment_states()[-1] == "### Preview `pr-12` was already being deployed"


def test_two_runs_colliding_mid_deploy_is_also_75_not_a_broken_branch(pipeline):
    pipeline.set(deploy_exit=1, deploy_output="Stack:arn:aws:x is in UPDATE_IN_PROGRESS state and can not be updated.")
    assert pipeline.run("ci-deploy-preview.sh", PR_NUMBER="12").returncode == 75


def test_a_failed_deploy_fails_the_job_and_tells_the_pull_request(pipeline):
    pipeline.set(deploy_exit=75, deploy_output="TypeError: something in the branch is broken")
    result = pipeline.run("ci-deploy-preview.sh", PR_NUMBER="12")
    assert result.returncode == 1, "75 is reserved for a collision; a real failure must not use it"
    assert pipeline.comment_states()[-1] == "### Preview `pr-12` failed to deploy"
    assert not pipeline.calls("aws", "cognito-idp"), "no sign-in is seeded into a preview that failed"


def test_an_unknown_stack_state_is_refused_rather_than_deployed_over(pipeline):
    pipeline.set(stacks={"nanoos-pr-12": standing("SOMETHING_NEW")})
    assert pipeline.run("ci-deploy-preview.sh", PR_NUMBER="12").returncode == 1
    assert not pipeline.calls("deploy.sh")


def test_aws_being_unreadable_is_not_mistaken_for_no_stack(pipeline):
    pipeline.set(aws_down=True)
    assert pipeline.run("ci-deploy-preview.sh", PR_NUMBER="12").returncode == 1
    assert not pipeline.calls("deploy.sh")


def test_github_trouble_never_fails_a_good_deploy(pipeline):
    pipeline.set(github_down=True)
    assert pipeline.run("ci-deploy-preview.sh", PR_NUMBER="12").returncode == 0
    assert pipeline.run("ci-deploy-preview.sh", token=None, PR_NUMBER="12").returncode == 0


@pytest.mark.parametrize("number", ["", "abc", "12; rm -rf /", "prod", "-1"])
def test_anything_that_is_not_a_pull_request_number_touches_nothing(pipeline, number):
    for script in ("ci-deploy-preview.sh", "ci-teardown-preview.sh"):
        assert pipeline.run(script, PR_NUMBER=number).returncode == 1
    assert pipeline.state["calls"] == []


# ---------- Preview teardown ----------
def test_teardown_empties_every_bucket_then_deletes_the_stack_and_waits(pipeline):
    pipeline.set(stacks={"nanoos-pr-12": standing(), "nanoos-prod": standing()})
    result = pipeline.run("ci-teardown-preview.sh", PR_NUMBER="12")
    assert result.returncode == 0, result.stderr
    emptied = [call[3] for call in pipeline.calls("aws", "s3", "rm")]
    assert emptied == ["s3://public-bucket", "s3://admin-bucket"]
    assert list(pipeline.state["stacks"]) == ["nanoos-prod"]
    assert pipeline.calls("aws", "cloudformation", "wait", "stack-delete-complete")


def test_teardown_finds_a_bucket_inside_a_nested_stack(pipeline):
    # stacks-map.js keeps buckets in the main stack today. If one ever lands in a nested stack
    # and is not emptied, the delete fails and the preview is left half removed.
    pipeline.set(stacks=split("pr-12", Policies=["moved-bucket"]))
    result = pipeline.run("ci-teardown-preview.sh", PR_NUMBER="12")
    assert result.returncode == 0, result.stderr
    emptied = [call[3] for call in pipeline.calls("aws", "s3", "rm")]
    assert sorted(emptied) == ["s3://admin-bucket", "s3://moved-bucket", "s3://public-bucket"]
    assert pipeline.state["stacks"] == {}


def test_teardown_deletes_the_main_stack_only_and_lets_it_take_the_nested_ones(pipeline):
    pipeline.set(stacks=split("pr-12"))
    assert pipeline.run("ci-teardown-preview.sh", PR_NUMBER="12").returncode == 0
    deleted = [call[call.index("--stack-name") + 1] for call in pipeline.calls("aws", "cloudformation", "delete-stack")]
    assert deleted == ["nanoos-pr-12"]


def test_bucket_lookup_fails_when_a_nested_stack_cannot_be_read(pipeline):
    # Carrying on with half a list would delete a stack whose buckets were never emptied.
    account = split("pr-12")
    account["nanoos-pr-12"]["nested"].append("nanoos-pr-12-GoneNestedStack-000")
    pipeline.set(stacks=account)
    result = pipeline.run("ci-teardown-preview.sh", PR_NUMBER="12")
    assert result.returncode == 1
    assert not pipeline.calls("aws", "cloudformation", "delete-stack")


def test_nothing_to_tear_down_is_a_success(pipeline):
    result = pipeline.run("ci-teardown-preview.sh", PR_NUMBER="12")
    assert result.returncode == 0
    assert not pipeline.calls("aws", "cloudformation", "delete-stack")


def test_a_teardown_that_did_not_work_fails_loudly(pipeline):
    pipeline.set(stacks={"nanoos-pr-12": standing()}, delete_fails=True)
    result = pipeline.run("ci-teardown-preview.sh", PR_NUMBER="12")
    assert result.returncode == 1
    assert "NOT removed" in result.stderr


def test_the_by_hand_teardown_is_the_same_script_and_refuses_prod(pipeline):
    pipeline.set(stacks={"nanoos-pr-12": standing(), "nanoos-prod": standing()})
    assert pipeline.run("teardown-preview.sh", "prod").returncode == 1
    assert pipeline.state["calls"] == []
    assert pipeline.run("teardown-preview.sh", "pr-12").returncode == 0
    assert list(pipeline.state["stacks"]) == ["nanoos-prod"]


def test_the_delete_helper_itself_refuses_production(pipeline):
    pipeline.set(stacks={"nanoos-prod": standing()})
    result = pipeline.shell("source scripts/lib/stage-stack.sh; delete_preview_stack prod")
    assert result.returncode == 1
    assert pipeline.state["calls"] == []


# ---------- Nightly sweep ----------
SWEEP_ACCOUNT = {
    "nanoos-pr-1": standing(), "nanoos-pr-11": standing(), "nanoos-pr-12": standing(),
    "nanoos-prod": standing(), "nanoos-edge-cert-prod": standing(), "another-project-pr-9": standing(),
    "nanoos-pr-12-extra": standing(),
}


def test_the_sweep_removes_only_previews_whose_pull_request_is_not_open(pipeline):
    pipeline.set(stacks=SWEEP_ACCOUNT, open_pulls=[11, 40])
    result = pipeline.run("ci-sweep-previews.sh")
    assert result.returncode == 0, result.stderr
    assert sorted(pipeline.state["stacks"]) == sorted(
        name for name in SWEEP_ACCOUNT if name not in ("nanoos-pr-1", "nanoos-pr-12"))


def test_the_sweep_treats_a_split_preview_as_one_preview(pipeline):
    # Nested stacks show up in the account's stack list under names that start with the
    # preview's. They are never previews of their own: removing the main stack removes them.
    pipeline.set(stacks=dict(split("pr-11"), **split("pr-12")), open_pulls=[11])
    result = pipeline.run("ci-sweep-previews.sh")
    assert result.returncode == 0, result.stderr
    assert "Previews standing: 2." in result.stdout
    deleted = [call[call.index("--stack-name") + 1] for call in pipeline.calls("aws", "cloudformation", "delete-stack")]
    assert deleted == ["nanoos-pr-12"]
    assert sorted(pipeline.state["stacks"]) == sorted(split("pr-11"))


def test_an_open_pull_request_keeps_its_preview_however_old(pipeline):
    pipeline.set(stacks=SWEEP_ACCOUNT, open_pulls=[1, 11, 12])
    assert pipeline.run("ci-sweep-previews.sh").returncode == 0
    assert not pipeline.calls("aws", "cloudformation", "delete-stack")


@pytest.mark.parametrize("trouble", [
    {"github_down": True},
    {"github_answer": '{"message": "Not Found"}'},
    {"github_answer": "<html>proxy error</html>"},
    {"github_answer": ""},
])
def test_the_sweep_removes_nothing_when_github_cannot_be_read(pipeline, trouble):
    pipeline.set(stacks=SWEEP_ACCOUNT, **trouble)
    assert pipeline.run("ci-sweep-previews.sh").returncode == 1
    assert not pipeline.calls("aws", "cloudformation", "delete-stack")
    assert not pipeline.calls("aws", "s3")


def test_the_sweep_removes_nothing_without_a_token_unless_github_says_the_repository_is_public(pipeline):
    """A private repository answers a caller with no identity "Not Found", which reads like "nothing is open"."""
    pipeline.set(stacks=SWEEP_ACCOUNT)
    result = pipeline.run("ci-sweep-previews.sh", token=None)
    assert result.returncode == 1 and "did not say that example-org/example-repo is public" in result.stderr
    assert not pipeline.calls("aws"), "nothing in the account was looked at, let alone removed"
    assert [call[2] for call in pipeline.calls("curl")] == ["https://api.github.com/repos/example-org/example-repo"]


def test_the_sweep_reads_a_public_repository_without_a_token(pipeline):
    pipeline.set(stacks=SWEEP_ACCOUNT, open_pulls=[4], repo_public=True)
    with_token = Pipeline(pipeline.folder.parent / "with-token")
    with_token.set(stacks=SWEEP_ACCOUNT, open_pulls=[4])
    assert with_token.run("ci-sweep-previews.sh").returncode == 0

    result = pipeline.run("ci-sweep-previews.sh", token=None)
    assert result.returncode == 0, result.stderr
    assert "is public, so its open pull requests are read without one" in result.stderr
    assert sorted(pipeline.state["stacks"]) == sorted(with_token.state["stacks"]), "it removes exactly what it removes with a token"
    assert len(pipeline.state["anonymous"]) == len(pipeline.calls("curl")) >= 2, "no call carried an identity it did not have"
    assert not with_token.state.get("anonymous"), "with a token every call is made as that identity"


def test_a_public_repository_that_stops_answering_still_stops_the_sweep(pipeline):
    pipeline.set(stacks=SWEEP_ACCOUNT, repo_public=True, github_answer='{"message": "API rate limit exceeded"}')
    assert pipeline.run("ci-sweep-previews.sh", token=None).returncode == 1
    assert not pipeline.calls("aws", "cloudformation", "delete-stack")


def test_one_preview_refusing_to_go_fails_the_sweep_but_not_the_others(pipeline):
    pipeline.set(stacks=SWEEP_ACCOUNT, delete_fails=True)
    result = pipeline.run("ci-sweep-previews.sh")
    assert result.returncode == 1
    assert len(pipeline.calls("aws", "cloudformation", "delete-stack")) == 3, "each leftover is still attempted"


# ---------- Production deploy ----------
def test_a_merge_ships_production_once_it_has_been_launched(pipeline):
    pipeline.set(stacks={"nanoos-prod": standing()})
    result = pipeline.run("ci-deploy-production.sh", PR_NUMBER="31")
    assert result.returncode == 0, result.stderr
    assert pipeline.calls("deploy.sh") == [["deploy.sh", "prod"]]
    assert "Production is deployed" in result.stdout
    assert not pipeline.calls("curl"), "a production deploy talks to nobody but AWS"


def test_the_pipeline_never_creates_production_by_itself(pipeline):
    result = pipeline.run("ci-deploy-production.sh")
    assert result.returncode == 78, "78 is what .circleci/config.yml reads as 'not launched yet'"
    assert "has not been launched" in result.stdout
    assert not pipeline.calls("deploy.sh")


@pytest.mark.parametrize("status", ["UPDATE_IN_PROGRESS", "UPDATE_ROLLBACK_FAILED", "ROLLBACK_COMPLETE"])
def test_production_in_a_bad_state_is_never_deployed_over_or_deleted(pipeline, status):
    pipeline.set(stacks={"nanoos-prod": standing(status)})
    assert pipeline.run("ci-deploy-production.sh").returncode == 1
    assert not pipeline.calls("deploy.sh")
    assert "nanoos-prod" in pipeline.state["stacks"]


def test_the_production_script_refuses_any_other_stage(pipeline):
    assert pipeline.run("ci-deploy-production.sh", STAGE="pr-12").returncode == 1
    assert pipeline.state["calls"] == []


def test_the_reviewer_sign_in_can_never_be_seeded_into_production(pipeline):
    pipeline.set(stacks={"nanoos-prod": standing()})
    assert pipeline.run("seed-preview-login.sh", "prod").returncode == 1
    assert pipeline.state["calls"] == []


# ---------- Small pieces ----------
@pytest.mark.parametrize("url", [
    "https://github.com/bogeysmix/nanoos.git",
    "https://github.com/bogeysmix/nanoos",
    "git@github.com:bogeysmix/nanoos.git",
    "git@github-alias:bogeysmix/nanoos.git",
])
def test_the_repository_is_read_from_any_form_of_the_git_address(url):
    script = f'source scripts/lib/github.sh; github_repo_from_url "{url}"'
    result = subprocess.run(["bash", "-c", script], cwd=ROOT, text=True, capture_output=True)
    assert result.stdout.strip() == "bogeysmix/nanoos"


# ---------- .circleci/config.yml ----------
CONFIG = yaml.safe_load((ROOT / ".circleci" / "config.yml").read_text())
WORKFLOWS = CONFIG["workflows"]
IS_PULL_REQUEST = {"equal": ["pull_request", "<< pipeline.event.name >>"]}
NOT_THE_SWEEP = {"not": "<< pipeline.parameters.run-preview-sweep >>"}
IS_CLOSED = {"equal": ["closed", "<< pipeline.event.action >>"]}


def contexts_of(workflow):
    found = set()
    for job in WORKFLOWS[workflow]["jobs"]:
        if isinstance(job, dict):
            for settings in job.values():
                found.update(settings.get("context", []))
    return found


def job_names(workflow):
    return [job if isinstance(job, str) else next(iter(job)) for job in WORKFLOWS[workflow]["jobs"]]


def test_every_pull_request_workflow_checks_the_event_first_and_is_never_the_sweep():
    # A push to main carries no pull request. Reading a pull request value on one fails the
    # whole pipeline, so the event check has to come before anything else.
    for name in ("pull-request", "pull-request-closed", "pull-request-merged"):
        conditions = WORKFLOWS[name]["when"]["and"]
        assert conditions[0] == IS_PULL_REQUEST, name
        assert conditions[1] == NOT_THE_SWEEP, name


def test_open_and_closed_pull_requests_run_opposite_workflows():
    assert WORKFLOWS["pull-request"]["when"]["and"][2] == {"not": IS_CLOSED}
    assert WORKFLOWS["pull-request-closed"]["when"]["and"][2] == IS_CLOSED
    assert job_names("pull-request-closed") == ["teardown-preview"], "a closed pull request must not get its preview back"
    assert "deploy-preview" in job_names("pull-request")


def test_production_ships_only_on_a_pull_request_merged_into_main():
    assert WORKFLOWS["pull-request-merged"]["when"]["and"][2:] == [
        IS_CLOSED, "<< pipeline.event.github.pull_request.merged >>",
        {"equal": ["main", "<< pipeline.event.github.pull_request.base.ref >>"]}]
    for name in WORKFLOWS:
        has_production = "deploy-production" in job_names(name) or "production-aws" in contexts_of(name)
        assert has_production == (name == "pull-request-merged"), name
    assert "preview-aws" not in contexts_of("pull-request-merged")


def test_production_runs_the_checks_in_the_same_job_before_deploying():
    steps = CONFIG["jobs"]["deploy-production"]["steps"]
    deploy = next(i for i, step in enumerate(steps) if isinstance(step, dict) and step.get("run", {}).get("name") == "Deploy production")
    assert "run-the-checks" in steps[:deploy]
    assert "run-the-checks" in CONFIG["jobs"]["test"]["steps"]
    assert "scripts/ci-deploy-production.sh" in steps[deploy]["run"]["command"]


def test_every_job_that_runs_the_checks_holds_the_serverless_key():
    # Rendering serverless.yml (the first check) needs the Serverless key. A job without it fails there.
    checked = []
    for workflow in WORKFLOWS.values():
        for job in workflow["jobs"]:
            name, settings = (job, {}) if isinstance(job, str) else next(iter(job.items()))
            if "run-the-checks" in CONFIG["jobs"][name]["steps"]:
                held = set(settings.get("context", []))
                assert "serverless-license" in held, name
                assert held & {"preview-aws", "production-aws"}, f"{name} has no AWS identity"
                checked.append(name)
    assert sorted(checked) == ["deploy-production", "test"]


def test_the_pull_request_workflow_never_holds_the_production_identity():
    # It runs a pull request's own code, before anyone has reviewed it.
    assert contexts_of("pull-request") == {"preview-aws", "serverless-license", "github-pr-comment"}
    assert contexts_of("pull-request-merged") == {"production-aws", "serverless-license"}


def test_the_sweep_runs_only_when_asked_for():
    assert CONFIG["parameters"]["run-preview-sweep"] == {"type": "boolean", "default": False}
    assert WORKFLOWS["preview-sweep"]["when"] == "<< pipeline.parameters.run-preview-sweep >>"
    assert job_names("preview-sweep") == ["sweep-previews"]


def test_jobs_on_a_closed_pull_request_check_out_the_base_branch():
    # The pull request's own branch is usually deleted by then, and checkout would fail on it.
    for job in ("teardown-preview", "deploy-production"):
        environment = CONFIG["jobs"][job]["environment"]
        assert environment["CIRCLE_BRANCH"] == "<< pipeline.event.github.pull_request.base.ref >>", job
        assert environment["CIRCLE_SHA1"] == "<< pipeline.event.github.pull_request.base.sha >>", job


def test_the_orb_is_pinned_to_an_exact_version():
    for name, orb in CONFIG.get("orbs", {}).items():
        assert orb.split("@")[1].count(".") == 2, f"{name} must be pinned like @1.2.3, got {orb}"
