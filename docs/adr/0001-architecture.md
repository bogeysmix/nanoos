# ADR 0001: Architecture

Date: 2026-12-25. Status: accepted for the skeleton.

## Context

A public dashboard needs a site anyone can open and a console where a few people run it. No feature is
decided yet, so this sets up the structure and nothing else.

## Decisions

1. **One environment, production**, as one Serverless Framework v4 stack. Pull requests are checked and not
   deployed. A separate copy (`pr-<n>`) can be made by hand; the differences are in `stage-config.js`.
2. **Two apps instead of one with a hidden admin area.** The public site has no sign-in and does not
   contain the sign-in library. The console has its own address.
3. **Two APIs with separate doors.** `/public/*` needs no sign-in, accepts only GET, and is reached through the public
   site's CloudFront, which signs each request and limits each visitor. `/admin/*` is in API Gateway and needs a Cognito token. The router refuses a public route that names a role and an admin route that names none,
   so nothing is opened to everyone by leaving a word out.
4. **Nobody can sign themselves up.** Admins are made with `scripts/seed-root-user.sh`, and admins invite viewers from
   the console. A viewer only opens the workspaces shared with them. A route is closed to viewers unless it says otherwise.
5. **Python Lambdas, DynamoDB, and one schema.** `handlers/common/models.py` generates the API description
   and the TypeScript types, so the apps and the API cannot drift apart.
6. **Private buckets behind CloudFront.** The apps are static files. Nothing in S3 is public.
7. **Merging ships, but never launches.** The pipeline updates production and refuses to create it.
8. **The interviewer is a conversation, not an agent with tools.** It has one goal, a fixed first question and
   five topics. The model writes the next question and says which topics are covered; the code keeps the
   transcript, the progress and the limits. It runs in the admin API and may ask one Bedrock model.
9. **Data sources arrive one at a time** ([data pipeline](../data-pipeline.md)). The API lists the planned sections and says each is planned. It never shows
   sample ocean data on a deployed site.
