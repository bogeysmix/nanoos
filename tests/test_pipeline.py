"""The CircleCI pipeline, tested without AWS or CircleCI.

The deploy script CircleCI runs is copied to a temporary folder and run for real, with a pretend
`aws` command in front of the real one. It keeps a small "account" in a JSON file and writes down
every call, so each test can say what the script did to it. scripts/deploy.sh is swapped for a
stand-in: the real one is exercised by actual deploys, not here.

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
if service == "ssm":
    state["ssm_input"] = open(opt("--cli-input-json")[len("file://"):]).read()
    if state.get("ssm_refused"):
        print("An error occurred (AccessDeniedException) when calling the PutParameter operation: " + state["ssm_input"], file=sys.stderr)
        finish(254)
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
    elif action == "delete-stack":
        if state.get("delete_fails"):
            print("An error occurred (ValidationError): stack cannot be deleted", file=sys.stderr)
            finish(254)
        for gone in nested_of(name) + [name]:
            stacks.pop(gone, None)
finish()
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
        for name, source in (("aws", FAKE_AWS), ("fake-deploy", FAKE_DEPLOY)):
            command = self.bin / name
            command.write_text(source)
            command.chmod(command.stat().st_mode | stat.S_IEXEC)
        (folder / "scripts" / "deploy.sh").write_text('#!/usr/bin/env bash\nexec fake-deploy "$@"\n')
        self.state_path = folder / "state.json"
        self.set(stacks={}, calls=[])

    def set(self, **changes):
        state = json.loads(self.state_path.read_text()) if self.state_path.exists() else {}
        state.update(changes)
        self.state_path.write_text(json.dumps(state))

    @property
    def state(self):
        return json.loads(self.state_path.read_text())

    def run(self, script, *args, **env):
        """Run one of the copied scripts. Nothing from the real environment leaks in."""
        full = {k: v for k, v in os.environ.items()
                if not k.startswith(("CIRCLE", "AWS_")) and k not in ("ALERT_EMAIL", "STAGE", "GITHUB_TOKEN")}
        full.update(PATH=f"{self.bin}{os.pathsep}{os.environ['PATH']}", FAKE_STATE=str(self.state_path), **env)
        return subprocess.run(["bash", str(self.folder / "scripts" / script), *args], env=full, text=True,
                              capture_output=True, timeout=60)

    def shell(self, script):
        """Run a line of bash inside the copy, with the pretend commands in front."""
        full = {**os.environ, "PATH": f"{self.bin}{os.pathsep}{os.environ['PATH']}", "FAKE_STATE": str(self.state_path)}
        return subprocess.run(["bash", "-c", script], cwd=self.folder, env=full, text=True, capture_output=True, timeout=60)

    def calls(self, *prefix):
        return [call for call in self.state["calls"] if call[:len(prefix)] == list(prefix)]


@pytest.fixture
def pipeline(tmp_path):
    return Pipeline(tmp_path)


# ---------- Removing a test copy made by hand ----------
def test_teardown_empties_every_bucket_then_deletes_the_stack_and_waits(pipeline):
    pipeline.set(stacks={"nanoos-pr-12": standing(), "nanoos-prod": standing()})
    result = pipeline.run("teardown-preview.sh", "pr-12")
    assert result.returncode == 0, result.stderr
    emptied = [call[3] for call in pipeline.calls("aws", "s3", "rm")]
    assert emptied == ["s3://public-bucket", "s3://admin-bucket"]
    assert list(pipeline.state["stacks"]) == ["nanoos-prod"]
    assert pipeline.calls("aws", "cloudformation", "wait", "stack-delete-complete")


def test_teardown_finds_a_bucket_inside_a_nested_stack(pipeline):
    # stacks-map.js keeps buckets in the main stack today. If one ever lands in a nested stack
    # and is not emptied, the delete fails and the preview is left half removed.
    pipeline.set(stacks=split("pr-12", Policies=["moved-bucket"]))
    result = pipeline.run("teardown-preview.sh", "pr-12")
    assert result.returncode == 0, result.stderr
    emptied = [call[3] for call in pipeline.calls("aws", "s3", "rm")]
    assert sorted(emptied) == ["s3://admin-bucket", "s3://moved-bucket", "s3://public-bucket"]
    assert pipeline.state["stacks"] == {}


def test_teardown_deletes_the_main_stack_only_and_lets_it_take_the_nested_ones(pipeline):
    pipeline.set(stacks=split("pr-12"))
    assert pipeline.run("teardown-preview.sh", "pr-12").returncode == 0
    deleted = [call[call.index("--stack-name") + 1] for call in pipeline.calls("aws", "cloudformation", "delete-stack")]
    assert deleted == ["nanoos-pr-12"]


def test_bucket_lookup_fails_when_a_nested_stack_cannot_be_read(pipeline):
    # Carrying on with half a list would delete a stack whose buckets were never emptied.
    account = split("pr-12")
    account["nanoos-pr-12"]["nested"].append("nanoos-pr-12-GoneNestedStack-000")
    pipeline.set(stacks=account)
    result = pipeline.run("teardown-preview.sh", "pr-12")
    assert result.returncode == 1
    assert not pipeline.calls("aws", "cloudformation", "delete-stack")


def test_nothing_to_tear_down_is_a_success(pipeline):
    result = pipeline.run("teardown-preview.sh", "pr-12")
    assert result.returncode == 0
    assert not pipeline.calls("aws", "cloudformation", "delete-stack")


def test_a_teardown_that_did_not_work_fails_loudly(pipeline):
    pipeline.set(stacks={"nanoos-pr-12": standing()}, delete_fails=True)
    result = pipeline.run("teardown-preview.sh", "pr-12")
    assert result.returncode == 1
    assert "NOT removed" in result.stderr


def test_teardown_refuses_prod_and_anything_that_is_not_a_test_copy(pipeline):
    pipeline.set(stacks={"nanoos-pr-12": standing(), "nanoos-prod": standing()})
    for stage in ("prod", "", "12", "pr-", "pr-12; rm -rf /"):
        assert pipeline.run("teardown-preview.sh", stage).returncode == 1
    assert pipeline.state["calls"] == []
    assert pipeline.run("teardown-preview.sh", "pr-12").returncode == 0
    assert list(pipeline.state["stacks"]) == ["nanoos-prod"]


def test_the_delete_helper_itself_refuses_production(pipeline):
    pipeline.set(stacks={"nanoos-prod": standing()})
    result = pipeline.shell("source scripts/lib/stage-stack.sh; delete_preview_stack prod")
    assert result.returncode == 1
    assert pipeline.state["calls"] == []


# ---------- Production deploy ----------
def test_a_merge_ships_production_once_it_has_been_launched(pipeline):
    pipeline.set(stacks={"nanoos-prod": standing()})
    result = pipeline.run("ci-deploy-production.sh")
    assert result.returncode == 0, result.stderr
    assert pipeline.calls("deploy.sh") == [["deploy.sh", "prod"]]
    assert "Production is deployed" in result.stdout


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


def test_the_github_token_is_stored_encrypted_and_never_shown(pipeline):
    pipeline.set(stacks={"nanoos-prod": standing()})
    result = pipeline.run("ci-deploy-production.sh", GITHUB_TOKEN="github_pat_pretend\n")
    assert result.returncode == 0, result.stderr
    stored = json.loads(pipeline.state["ssm_input"])
    assert stored == {"Name": "/nanoos/prod/github-token", "Type": "SecureString", "Overwrite": True, "Value": "github_pat_pretend"}
    assert "github_pat" not in result.stdout + result.stderr + json.dumps(pipeline.state["calls"])


def test_a_token_that_cannot_be_stored_does_not_hold_up_the_deploy_and_is_not_shown(pipeline):
    pipeline.set(stacks={"nanoos-prod": standing()}, ssm_refused=True)
    result = pipeline.run("ci-deploy-production.sh", GITHUB_TOKEN="github_pat_pretend")
    assert result.returncode == 0 and pipeline.calls("deploy.sh")
    assert "AccessDeniedException" in result.stdout and "github_pat" not in result.stdout + result.stderr


def test_without_a_token_the_stored_one_is_left_alone(pipeline):
    pipeline.set(stacks={"nanoos-prod": standing()})
    assert pipeline.run("ci-deploy-production.sh").returncode == 0
    assert not pipeline.calls("aws", "ssm")


# ---------- .circleci/config.yml ----------
CONFIG = yaml.safe_load((ROOT / ".circleci" / "config.yml").read_text())
WORKFLOWS = CONFIG["workflows"]
ON_MAIN = {"equal": ["main", "<< pipeline.git.branch >>"]}


def jobs_of(workflow):
    """Each job in the workflow and the settings it is given there."""
    return {name: settings for job in WORKFLOWS[workflow]["jobs"]
            for name, settings in ([(job, {})] if isinstance(job, str) else job.items())}


def step_names(job):
    return [step if isinstance(step, str) else step.get("run", {}).get("name") for step in CONFIG["jobs"][job]["steps"]]


def test_main_deploys_and_every_other_branch_is_only_checked():
    assert WORKFLOWS["production"]["when"] == ON_MAIN
    assert WORKFLOWS["checks"]["when"] == {"not": ON_MAIN}
    assert set(WORKFLOWS) == {"production", "checks"}
    assert set(jobs_of("production")) == {"deploy-production"}
    assert set(jobs_of("checks")) == {"validate-config", "test"}


def test_only_the_production_deploy_holds_any_keys():
    # The checks run code nobody has reviewed, and the repository is public.
    assert jobs_of("production")["deploy-production"]["context"] == ["production-aws"]
    for name, settings in jobs_of("checks").items():
        assert "context" not in settings, name


def test_production_runs_the_checks_in_the_same_job_before_deploying():
    steps = step_names("deploy-production")
    assert steps.index("run-the-checks") < steps.index("Deployment configuration renders") < steps.index("Deploy production")
    assert "run-the-checks" in step_names("test")
    assert "scripts/ci-deploy-production.sh" in CONFIG["jobs"]["deploy-production"]["steps"][-1]["run"]["command"]


def test_the_checks_never_start_serverless():
    # Serverless asks for a key before it does anything, and the checks have none.
    checks = CONFIG["commands"]["run-the-checks"]["steps"] + CONFIG["jobs"]["test"]["steps"]
    assert "serverless" not in json.dumps(checks)


def test_two_production_deploys_never_run_at_once():
    assert jobs_of("production")["deploy-production"]["serial-group"]
