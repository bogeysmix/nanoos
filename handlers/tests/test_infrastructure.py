"""serverless.yml against the code that runs on it. None of this needs AWS or the Serverless program:
it reads the file. It cannot tell whether a deploy will succeed, only that the two agree with each other."""
from pathlib import Path

import pytest

from handlers.common import store

ROOT = Path(__file__).resolve().parent.parent.parent
yaml = pytest.importorskip("yaml")


class Loader(yaml.SafeLoader):
    """Reads CloudFormation's short forms (!Ref, !Sub, !GetAtt...) as {"Ref": ...} and so on."""


def _short_form(loader, suffix, node):
    if isinstance(node, yaml.ScalarNode):
        value = loader.construct_scalar(node)
    elif isinstance(node, yaml.SequenceNode):
        value = loader.construct_sequence(node, deep=True)
    else:
        value = loader.construct_mapping(node, deep=True)
    return {suffix: value}


Loader.add_multi_constructor("!", _short_form)


@pytest.fixture(scope="module")
def service():
    return yaml.load((ROOT / "serverless.yml").read_text(), Loader=Loader)


def logical(table):
    return f"{table.capitalize()}Table"


def test_every_table_the_code_uses_is_declared_named_and_permitted(service):
    resources, provider = service["resources"]["Resources"], service["provider"]
    allowed = [arn["GetAtt"] for arn in provider["iam"]["role"]["statements"][0]["Resource"]]
    for table, (partition, sort) in store.TABLES.items():
        name = logical(table)
        declared = resources[name]
        keys = {key["KeyType"]: key["AttributeName"] for key in declared["Properties"]["KeySchema"]}
        assert keys == ({"HASH": partition, "RANGE": sort} if sort else {"HASH": partition})
        assert declared["Properties"]["PointInTimeRecoverySpecification"]["PointInTimeRecoveryEnabled"] is True
        assert declared["DeletionPolicy"] == declared["UpdateReplacePolicy"] == "${self:custom.stageConfig.retainPolicy}"
        assert provider["environment"][f"{table.upper()}_TABLE"] == {"Ref": name}
        assert f"{name}.Arn" in allowed
    declared_tables = {name for name, resource in resources.items() if resource["Type"] == "AWS::DynamoDB::Table"}
    assert declared_tables == {logical(table) for table in store.TABLES}


def test_nothing_is_allowed_on_every_resource(service):
    for statement in service["provider"]["iam"]["role"]["statements"]:
        assert "*" not in statement["Resource"] and not any(action.endswith("*") for action in statement["Action"])


def test_only_the_public_api_is_open_and_it_only_reads(service):
    for name, function in service["functions"].items():
        for event in function.get("events", []):
            route = event["httpApi"]
            if name == "publicApi":
                assert "authorizer" not in route and route["method"] == "GET" and route["path"].startswith("/public/")
            else:
                assert route["authorizer"] == {"name": "cognitoJwt"} and route["path"].startswith("/admin/")


def test_nobody_can_sign_themselves_up(service):
    pool = service["resources"]["Resources"]["UserPool"]["Properties"]
    assert pool["AdminCreateUserConfig"]["AllowAdminCreateUserOnly"] is True


def test_the_invitation_says_who_to_sign_in_as_with_what_and_where(service):
    pool = service["resources"]["Resources"]["UserPool"]["Properties"]
    message = pool["AdminCreateUserConfig"]["InviteMessageTemplate"]["EmailMessage"]["Sub"][0]
    assert all(part in message for part in ("{username}", "{####}", "${Url}"))  # Cognito refuses it without the first two


def test_every_bucket_is_private_and_encrypted(service):
    buckets = [r["Properties"] for r in service["resources"]["Resources"].values() if r["Type"] == "AWS::S3::Bucket"]
    assert len(buckets) == 2
    for bucket in buckets:
        assert all(bucket["PublicAccessBlockConfiguration"].values()) and bucket["BucketEncryption"]
