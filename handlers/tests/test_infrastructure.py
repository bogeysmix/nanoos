"""serverless.yml against the code that runs on it. None of this needs AWS or the Serverless program:
it reads the file. It cannot tell whether a deploy will succeed, only that the two agree with each other."""
from pathlib import Path

import pytest

from handlers.common import store
from handlers.ingest.run import SOURCES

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


def test_every_address_in_api_gateway_needs_a_sign_in(service):
    for name, function in service["functions"].items():
        for event in function.get("events", []):
            if "schedule" in event:
                continue  # not an address anyone can call; see the test below
            route = event["httpApi"]
            assert route["authorizer"] == {"name": "cognitoJwt"} and route["path"].startswith("/admin/"), name


def test_the_public_api_answers_only_what_our_own_cloudfront_has_signed(service):
    resources = service["resources"]["Resources"]
    assert resources["PublicApiUrl"]["Properties"]["AuthType"] == "AWS_IAM"
    may_call = [r["Properties"] for r in resources.values()
                if r["Type"] == "AWS::Lambda::Permission" and r["Properties"]["Principal"] == "cloudfront.amazonaws.com"]
    assert {p["Action"] for p in may_call} == {"lambda:InvokeFunctionUrl", "lambda:InvokeFunction"}
    assert all(p["SourceArn"]["Sub"].endswith("distribution/${PublicDistribution}") for p in may_call)
    assert resources["PublicApiAccessControl"]["Properties"]["OriginAccessControlConfig"]["SigningBehavior"] == "always"


def test_one_visitor_cannot_flood_the_public_api_or_get_past_the_kept_answers(service):
    resources = service["resources"]["Resources"]
    site = resources["PublicDistribution"]["Properties"]["DistributionConfig"]
    assert site["WebACLId"] == {"GetAtt": "PublicFirewall.Arn"}
    assert [rule["PathPattern"] for rule in site["CacheBehaviors"]] == ["/photos*", "/public/wave-sessions*", "/public/*"]
    asked = resources["PublicApiCachePolicy"]["Properties"]["CachePolicyConfig"]["ParametersInCacheKeyAndForwardedToOrigin"]
    assert asked["QueryStringsConfig"]["QueryStringBehavior"] == "whitelist" and asked["EnableAcceptEncodingGzip"] is True
    assert "CustomErrorResponses" not in site  # they would answer the API's "not found" with a page
    assert service["resources"]["extensions"]["HttpApiStage"]["Properties"]["DefaultRouteSettings"]["ThrottlingRateLimit"] <= 100


def test_every_source_is_collected_on_a_schedule(service):
    ingest = service["functions"]["ingest"]
    asked = [event["schedule"]["input"] for event in ingest["events"]]
    assert sorted(each["source"] for each in asked if not each.get("live")) == sorted(SOURCES)
    assert sorted(each["source"] for each in asked if each.get("live")) == ["buoys", "weather"]


def test_collected_data_outlives_the_stack(service):
    bucket = service["resources"]["Resources"]["DataBucket"]
    assert bucket["DeletionPolicy"] == bucket["UpdateReplacePolicy"] == "${self:custom.stageConfig.retainPolicy}"
    assert service["provider"]["environment"]["DATA_BUCKET"] == {"Ref": "DataBucket"}


def test_only_the_two_folders_of_public_photos_can_be_read_from_the_data_bucket(service):
    statement, = service["resources"]["Resources"]["DataBucketPolicy"]["Properties"]["PolicyDocument"]["Statement"]
    assert statement["Resource"] == [{"Sub": "${DataBucket.Arn}/photos/*"}, {"Sub": "${DataBucket.Arn}/photos-small/*"}]
    assert statement["Action"] == "s3:GetObject"
    assert statement["Condition"]["StringEquals"]["AWS:SourceArn"]["Sub"].endswith("distribution/${PublicDistribution}")
    leave = [s for s in service["provider"]["iam"]["role"]["statements"] if "s3:DeleteObject" in s["Action"]]
    assert len(leave) == 1 and all("/photos" in resource["Sub"] or "/wave" in resource["Sub"] for resource in leave[0]["Resource"])


def test_wave_videos_are_deleted_after_a_while_and_their_numbers_are_not(service):
    rules = service["resources"]["Resources"]["DataBucket"]["Properties"]["LifecycleConfiguration"]["Rules"]
    assert [rule["Prefix"] for rule in rules if "ExpirationInDays" in rule] == ["wave-video/"]


def test_photos_are_collected_every_hour_and_gaps_filled_before_noaa_deletes_them(service):
    inputs = [event["schedule"]["input"] for event in service["functions"]["photos"]["events"]]
    assert {"job": "hour"} in inputs and {"job": "past"} in inputs and any(i.get("hoursBack", 0) >= 72 for i in inputs)


def test_nobody_can_sign_themselves_up(service):
    pool = service["resources"]["Resources"]["UserPool"]["Properties"]
    assert pool["AdminCreateUserConfig"]["AllowAdminCreateUserOnly"] is True


def test_accounts_can_only_be_made_in_our_own_pool(service):
    statement, = service["resources"]["Resources"]["AccountsPolicy"]["Properties"]["PolicyDocument"]["Statement"]
    assert statement["Resource"] == {"GetAtt": "UserPool.Arn"}
    assert statement["Action"] == ["cognito-idp:AdminCreateUser", "cognito-idp:AdminGetUser"]
    assert service["functions"]["adminApi"]["environment"]["USER_POOL_ID"] == {"Ref": "UserPool"}
    # The pool needs the sign-in trigger and its role. If either needed the pool, AWS would refuse the deploy.
    assert "UserPool" not in str(service["provider"]["environment"]) + str(service["provider"]["iam"])


def test_the_invitation_says_who_to_sign_in_as_with_what_and_where(service):
    pool = service["resources"]["Resources"]["UserPool"]["Properties"]
    message = pool["AdminCreateUserConfig"]["InviteMessageTemplate"]["EmailMessage"]["Sub"][0]
    assert all(part in message for part in ("{username}", "{####}", "${Url}"))  # Cognito refuses it without the first two


def test_only_the_place_of_the_github_token_is_written_down(service):
    place = "/nanoos/${sls:stage}/github-token"
    assert service["functions"]["adminApi"]["environment"]["GITHUB_TOKEN_NAME"] == place
    leave, = [s for s in service["provider"]["iam"]["role"]["statements"] if "github-token" in str(s["Resource"])]
    assert leave["Action"] == ["ssm:GetParameter"]
    assert leave["Resource"] == [{"Sub": "arn:aws:ssm:${AWS::Region}:${AWS::AccountId}:parameter" + place}]
    assert "env:" not in (ROOT / "serverless.yml").read_text()  # a value from the pipeline would end up in the template


def test_every_bucket_is_private_and_encrypted(service):
    buckets = [r["Properties"] for r in service["resources"]["Resources"].values() if r["Type"] == "AWS::S3::Bucket"]
    assert len(buckets) == 3
    for bucket in buckets:
        assert all(bucket["PublicAccessBlockConfiguration"].values()) and bucket["BucketEncryption"]


def test_the_analyst_can_only_be_started_by_name_and_has_no_address(service):
    name = "nanoos-${sls:stage}-analyst"
    assert service["provider"]["environment"]["ANALYST_FUNCTION"] == name
    assert "events" not in service["functions"]["analyst"] and service["functions"]["analyst"]["timeout"] <= 900
    leave = [s for s in service["provider"]["iam"]["role"]["statements"] if "lambda:InvokeFunction" in s["Action"]]
    assert len(leave) == 1 and leave[0]["Resource"] == [{"Sub": "arn:aws:lambda:${AWS::Region}:${AWS::AccountId}:function:" + name}]


def test_everything_carries_the_label_the_costs_are_told_apart_by(service):
    assert service["provider"]["stackTags"] == {"Service": "nanoos"}
    leave, = [s for s in service["provider"]["iam"]["role"]["statements"] if any(a.startswith("ce:") for a in s["Action"])]
    assert leave["Action"] == ["ce:GetCostAndUsage"]
