# NANOOS coastal ocean dashboard

A public dashboard of coastal ocean conditions for Washington and Oregon, and the console that runs it.
This is the skeleton: both apps, the API, sign-in and the pipeline work, the data is collected, and no data panel is drawn yet.

| Folder | What it is |
|---|---|
| `public-app/` | The public site. No sign-in. |
| `admin-app/` | The admin console. Sign-in required, and nobody can create their own account. |
| `shared/` | Brand, components and the API client both apps use. Sign-in is a separate import that only the console loads. |
| `handlers/` | The API: Python Lambdas. `public_api.py` is open and read-only, `admin_api.py` needs an admin. |
| `handlers/ingest/` | The data pipeline: pulls public ocean data in every day. [How it works](docs/data-pipeline.md). |
| `serverless.yml`, `stage-config.js` | The whole AWS stack, and everything that differs between stages. |
| `scripts/`, `.circleci/` | Deploys, previews and the pipeline. |
| `docs/` | [Architecture](docs/adr/0001-architecture.md), [brand](docs/brand.md) and the generated API description. |

## Run it on your computer

Needs Node 22 or newer and Python 3.10 or newer. No AWS account and no keys.

```
npm install
npm run dev
```

- Public site: http://localhost:5183
- Admin console: http://localhost:5184 (choose a sample user to sign in as)
- API: http://localhost:8797, running the real handlers on sample data

To see real data locally, run `npm run ingest`. It takes about a minute, reads the public data servers and
writes to `.data/`, which the local API serves from.

## Check it

```
npm test             # backend, pipeline and stage switch
npm run typecheck
npm run build
```

After changing `handlers/common/models.py`, run `npm run generate:types`. The pipeline fails if you forget.

## Stages

One stack per stage, named `nanoos-<stage>`. The stage is `prod`, or `pr-<number>` for a pull request's
preview; `stage-config.js` refuses anything else. Tables are named `<Table>-nanoos-<stage>`, for example
`Users-nanoos-prod`. Production keeps its tables and user pool even if the stack is deleted. A preview
takes everything with it.

## Deploy (first time)

You need the AWS CLI signed in to the account, and `npx serverless login` once.

```
export AWS_PROFILE=bogeysmix
npm run deploy -- prod
bash scripts/seed-root-user.sh prod you@example.org "Your Name"
```

The last command makes the first admin; AWS emails them a temporary password. The deploy prints nothing
secret, and the addresses of both sites are in the stack's outputs, `PublicUrl` and `AdminUrl`.

The first production deploy is always by hand. After that, merging a pull request into `main` ships it.

## Continuous integration

| When | What happens |
|---|---|
| A pull request is opened or pushed to | Checks run and the pull request gets its own preview, with a comment linking to it |
| A pull request is closed | Its preview is removed |
| A pull request is merged into `main` | Checks run again, then production is deployed |
| Every night | Previews left behind are removed |

### One-time setup in CircleCI

1. Install the CircleCI GitHub App on this repository and create the project from `.circleci/config.yml`.
2. Give the project three triggers:
   - GitHub, "PR opened or pushed to, default branch and tag pushes".
   - GitHub, "PR merged or closed".
   - A nightly schedule on `main` with the pipeline parameter `run-preview-sweep` set to `true`.
3. In the project's settings, turn **auto-cancel redundant workflows off**, and keep **pass secrets to builds
   from forked pull requests off**. This repository is public: with that second setting on, anyone could
   open a pull request that reads the AWS keys.
4. Create these contexts in the organization:

| Context | Variables |
|---|---|
| `preview-aws` | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` for previews, and `PREVIEW_LOGIN_PASSWORD`, the password of the sample admin on every preview |
| `production-aws` | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` for production, and `ALERT_EMAIL`, who is emailed when production needs looking at |
| `serverless-license` | `SERVERLESS_ACCESS_KEY` |
| `github-pr-comment` | `GITHUB_TOKEN`, a fine-grained token for this repository with pull requests: read and write |

## Putting it on a domain

Until this is done, every stage runs on its own `cloudfront.net` addresses and everything works.

1. Register the domain, or have a subdomain delegated, and make a Route 53 hosted zone for it.
2. Make the two certificates. Run this once with `Kind=prod` and once with `Kind=preview`:

   ```
   aws cloudformation deploy --region us-east-1 --stack-name nanoos-edge-cert-prod \
     --template-file infra/edge-certificate-stack.yml \
     --parameter-overrides RootDomain=example.org Kind=prod HostedZoneId=ZONE_ID
   ```

3. Put the domain and both certificate ARNs at the top of `stage-config.js` and deploy.

The public site is then at the domain itself and the console at `admin.` in front of it.

## The interview

`Interview` in the admin console is an AI interviewer. Its goal is to learn what success looks like to the
person who leads the dashboard, and then which public features would get there. It works on a phone, saves
every answer before the model is asked anything, and ends with a summary the person can correct. Every admin
can read every interview.

- What it knows, asks and must not do is all in `handlers/interview_brief.py`. **This repository is public**, so
  that file holds a short version of the plan and names nobody.
- The model is Claude Sonnet 5 on Amazon Bedrock, set by `INTERVIEW_MODEL` in `stage-config.js`. Amazon bills
  each reply to this AWS account. The model is never sent a name or an email address.
- On your computer a stand-in answers, marked "(Pretend)". `scripts/dev_api.py` says how to try the real model.

To invite somebody, make them an account. AWS emails them a temporary password, and they open `Interview`:

```
bash scripts/seed-root-user.sh prod someone@example.org "Their Name"
```

To use another model, change `INTERVIEW_MODEL`. A model this account has never used has to be used once by
somebody signed in to AWS who may subscribe to it. Claude Opus 5.6 also needs 30-day data retention turned on
for the account in Amazon Bedrock.

## Before launch

- Get both organizations' approval of the name and branding ([docs/brand.md](docs/brand.md)).
- Take out the `noindex` line in `public-app/index.html` and the `Disallow` in `public-app/public/robots.txt`.
  Until then search engines are asked to stay away.
