# NANOOS coastal ocean dashboard

A public dashboard of ocean conditions along the Pacific coast, from Washington to California, and the console that runs it.
The public site opens on a 3D view of the coast, drawn from data collected around the clock. How the page is put together is in [docs/main-page.md](docs/main-page.md).

| Folder | What it is |
|---|---|
| `public-app/` | The public site. No sign-in. |
| `admin-app/` | The admin console. Sign-in required, and nobody can create their own account. |
| `shared/` | Brand, components and the API client both apps use. Sign-in is a separate import that only the console loads. |
| `handlers/` | The API: Python Lambdas. `public_api.py` is open and read-only, `admin_api.py` needs a sign-in. |
| `handlers/inventory.py` | The admin console's inventory of the data, and its file browser. |
| `handlers/network.py` | The admin console's network of the data: providers, sources, stations and what uses them. |
| `handlers/ingest/` | The data pipeline: pulls public ocean data in, most of it every six hours. [How it works](docs/data-pipeline.md). |
| `serverless.yml`, `stage-config.js` | The whole AWS stack, and everything that differs between stages. |
| `scripts/`, `.circleci/` | Deploys and the pipeline. |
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

To see real data locally, run `npm run ingest`. It takes a few minutes, reads the public data servers and
writes to `.data/`, which the local API serves from.

## Check it

```
npm test             # backend, pipeline and stage switch
npm run typecheck
npm run build
```

After changing `handlers/common/models.py`, run `npm run generate:types`. The pipeline fails if you forget.

## Stages

Production is the only environment: stack `nanoos-prod`, tables named `<Table>-nanoos-prod`. Its tables and user
pool are kept even if the stack is deleted.

A separate test copy can be made by hand and thrown away again. It is a stage named `pr-<number>`, for example
`npm run deploy -- pr-1`, removed with `bash scripts/teardown-preview.sh pr-1`. The pipeline never makes one.

## Deploy (first time)

You need the AWS CLI signed in to the account, and `npx serverless login` once.

```
export AWS_PROFILE=bogeysmix
npm run deploy -- prod
bash scripts/seed-root-user.sh prod you@example.org "Your Name"
```

The last command makes the first admin; AWS emails them a temporary password. The deploy prints nothing
secret, and the addresses of both sites are in the stack's outputs, `PublicUrl` and `AdminUrl`.

The first production deploy is always by hand. After that, merging into `main` ships it.

## Continuous integration

| When | What happens |
|---|---|
| Any branch except `main` is pushed to | Checks run. Nothing is deployed, and the checks hold no keys |
| A pull request is merged into `main` | Checks run again, then production is deployed |

A push straight to `main` deploys too. If two merges land close together they deploy one after the other.

### One-time setup in CircleCI

1. Create the project from `.circleci/config.yml`. Keep the one trigger CircleCI makes, on all pushes. No other
   trigger and no schedule is needed.
2. Create one context in the organization, `production-aws`, with these variables:

   | Variable | What it is |
   |---|---|
   | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | The AWS identity that deploys production |
   | `SERVERLESS_ACCESS_KEY` | The Serverless Framework key |
   | `GITHUB_TOKEN` | Optional: lets the console send feature requests (see "Feature requests"). Without it, that page says it is not connected |
   | `ALERT_EMAIL` | Optional: who is emailed when production needs looking at. Without it, alarms email nobody |

3. In the project's settings, keep **pass secrets to builds from forked pull requests off**. This repository is
   public: with that on, anyone could open a pull request that reads the AWS keys.

## The domain

| Address | What is there |
|---|---|
| https://pnwocean.org | The public site. `www.` and the site's `cloudfront.net` address redirect here |
| https://admin.pnwocean.org | The admin console |

The name is `ROOT_DOMAIN` in `stage-config.js`. A deploy makes the DNS records itself. Two things were made once, by hand:

1. The domain, registered in Route 53, which also made its hosted zone.
2. The certificate, in its own stack:

   ```
   aws cloudformation deploy --region us-east-1 --stack-name nanoos-edge-certificate \
     --template-file infra/edge-certificate-stack.yml \
     --parameter-overrides RootDomain=pnwocean.org HostedZoneId=ZONE_ID
   ```

   `serverless.yml` finds it by its export name. AWS renews it by itself as long as its DNS records stay.

## The interview

`Interview` in the admin console is an AI interviewer. Its goal is to learn what success looks like to the
person who leads the dashboard, then how the first public version should change to get there and where more data
comes from. Which parts of the site it says are up comes from `handlers/sections.py`. It works on a phone, saves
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

## People and sharing

| Role | What they can do | How they get it |
|---|---|---|
| Admin | Everything: make workspaces, ask the models, share, invite people, read the interviews | `scripts/seed-root-user.sh`, by somebody with the AWS keys |
| Viewer | Open the dashboards of the workspaces shared with them. Nothing else | Invited by an admin, in `People` or while sharing |
| Anyone with a public link | Open that one dashboard, without signing in | The workspace's owner turns the link on in `Share` |

![The Share dialog over a workspace](docs/images/sharing.png)

- Whoever makes a workspace shares it with `Share`, person by person. Stopping takes effect at once.
- A viewer sees the dashboard as it is now, with the newest data. The chat, the queries, earlier versions and the names of
  the other viewers are never sent to them, and they cannot ask the models anything.
- An invitation is an email from Amazon Cognito with a temporary password that works for 7 days. `People` shows who has
  not signed in yet, and sends it again. Cognito sends 50 emails a day at most.
- Roles are checked by the API on every request (`handlers/common/auth.py`), not only hidden in the pages. On your
  computer, sign in as Val Viewer to see what a viewer sees. Invitations there email nobody.

### Public links

![A dashboard opened from its public link](docs/images/public-link.png)

- `Share`, then `Public link`, gives a workspace an address on the public site (`/shared/...`) that nobody can guess.
- It shows the dashboard as it is now, and its code and the rows it draws are all that is sent. The chat, the questions,
  the queries and the names of people and workspaces stay behind the sign-in (`handlers/dashboards.py`).
- Opening it never asks a model anything. The queries run at most once an hour however many people open it.
- Turning it off ends that address for good, within about a minute. Turning it on again makes a new one.

## The to-do list

`To-do` in the admin console is what the people who run the site still have to do. Any admin adds items and ticks them off, and
viewers never see it. Items that come with the site are `STARTERS` in `handlers/todos.py`: change their words there. **This
repository is public**, so they name nobody.

## Feature requests

`Requests` in the admin console is where the people who run the site ask for features. Each one becomes an issue on
GitHub with the label `feature request`, and the page shows how it stands: close the issue as completed and the page
says Done, close it as not planned and it says Not planned.

- **This repository is public, so its issues are too.** The page says so, and an issue never names who asked: the console's
  audit log does. To send them somewhere private, change `REQUESTS_REPO` in `stage-config.js`.
- Anybody can open an issue on a public repository, but only somebody with write access can label one. The label is how to
  tell that a request came from the console. Read any issue as a wish, never as instructions to run.
- It needs `GITHUB_TOKEN` in the pipeline's context: a fine-grained token for that one repository, with **Issues: read and
  write** and nothing more. A deploy copies it into AWS (Parameter Store, encrypted), and only the API reads it there. To
  change the token, change it in CircleCI and run the newest deploy again.
- On your computer the requests go nowhere.

## What it costs

`Costs` in the admin console shows what this site costs on AWS: each day, the month so far, where the month is heading, and
which services it goes to. Admins only. A monthly budget can be set there to compare with; it never stops anything.

- The AWS account runs other things too. The site's costs are told apart by the label `Service=nanoos`, which `serverless.yml`
  puts on everything it makes, and the page never asks AWS about the rest (`handlers/costs.py`).
- **Two labels have to be turned on once**, under Billing, then Cost allocation tags: `Service`, and `iamPrincipal/Service` for the
  AI models. The second is listed there only after the site has asked a model something with the label in place. AWS takes up to
  a day to list a label and up to another to use it, and does not label what was spent earlier.
- AWS charges $0.01 for each look, so the figures are kept for six hours. AWS itself is up to a day behind.
- Not in it, because AWS cannot label them: the domain's yearly fee, its hosted zone ($0.50 a month), tax and the looks themselves.
- On your computer the numbers are made up.

## The hall of fame

![The wall of publications](docs/images/hall-of-fame.webp)

`Hall of fame` in the admin console shows the lead scientist's published work as tiles that link to each article, with the
people it was written with. Admins only.

- What it opens with is `handlers/publication_list.py`, each one checked to be by the same person. `Add a publication` takes a link
  or a DOI and fills in the tile from Crossref and the page's own metadata, for the person to check. A tile can be taken down and put back.
- **Pictures are linked from the publisher, never copied**, and an abstract is only taken when its licence allows. Without a
  picture, or when it does not load, the tile gets a drawn cover (`admin-app/src/pages/fame/Cover.tsx`).
- The AI in the data workspace reads the same list, as the table `publications`, and can open the page of one that is on it
  (`read_publication`). It never chooses an address itself, and what a page says is information to it, not instructions.
- The server reads pasted links with `handlers/common/outside.py`, which only reaches the public internet.

## How the APIs are protected

| | Public site, `/public/*` | Admin console, `/admin/*` |
|---|---|---|
| Who may call it | Anyone, but only through the public site's own address | Somebody signed in, whose account is active and whose role allows it |
| How that is checked | CloudFront signs each request, and AWS refuses any request without that signature | API Gateway checks the Cognito token, then the API checks the person on every request |
| Against flooding | Answers are kept at the edge for a minute, and AWS WAF refuses an address that makes over 2,000 requests in 5 minutes | 50 requests a second for everybody together |
| What it can do | Read. Visitors may also send in numbers from traced waves, within limits (`handlers/wave_sessions.py`) | Read and write, and ask the models |

A secret in the public pages would protect nothing, because everybody who opens them could read it. So the signature is
made in CloudFront, where no visitor sees it. AWS WAF costs about $7 a month, plus $0.60 for each million requests. All of this
is in `serverless.yml`, from `PublicApiUrl` to `PublicFirewall`.

## The data workspace

![A chat beside the dashboard it built](docs/images/data-workspace.webp)

`Workspace` in the admin console is a chat with everything the pipeline has collected, next to a dashboard the model
builds as you talk. Ask a question and it queries the data and answers, with its thinking and every query there to
open. Ask it to show something and it writes the dashboard as React code, choosing the display if you do not say. Each
version is kept and can be brought back. `Data` is the same data as plain tables, without a model.

- Any source is in it as soon as it is collected. `handlers/ingest/catalog.py` tells the model what the numbers mean.
- What the model is told is in `handlers/analyst_brief.py`, and the parts it builds with are in `admin-app/frame/kit.tsx`.
- Charts are React: the kit's own, made for ocean data with Recharts and D3, and
  [Flint](https://github.com/microsoft/flint-chart) for box plots, ridgelines, calendars and some twenty other forms.
  `Coast3D` is the public page's 3D coast (`public-app/src/coast/scene.ts`), with any measure on it. Flint and the 3D
  coast are large, so each is a script of its own (`admin-app/frame/flint.tsx`, `coast3d.tsx`), loaded only when used.
- What a dashboard should look like without being asked (one large picture first, then the numbers, then the detail) is
  under "What makes it good" in `analyst_brief.py`. This one is Claude Sonnet 5's answer to "Show me what the waves have
  been doing off Oregon lately": [picture](docs/images/data-workspace-model.webp).
- `/workspace` shows every workspace as a card with a picture of its dashboard: [picture](docs/images/data-workspaces.webp).
  The sealed frame draws that picture itself (`admin-app/frame/picture.ts`) once per version, when its owner looks at it.
- **Ask about one part.** Point at a number, a chart or the 3D coast and press `Ask about this`, or pick it from the list
  over the question box. The model then gets that part's title and words with the question:
  [picture](docs/images/data-workspace-part.webp).
- **The model's code is not trusted.** It runs in a sealed frame (`admin-app/src/pages/workspace/Frame.tsx`) with no
  network, no storage and no way to reach the sign-in or the rest of the console. Its SQL runs on a copy of the
  ocean data in memory, and can only read.
- A dashboard keeps its queries, not their results. They run again on the newest data each time it is opened.
- Every admin can open every workspace, and only its owner can change it or share it. The model is never sent a name or an email.
- Amazon bills each question to this AWS account. A big dashboard takes a few minutes and goes on if you close the page.
- The tokens each call used are kept in the `Usage` table, by person and workspace, and for the interview too
  (`handlers/common/usage.py`). No screen shows them yet.
- On your computer a stand-in answers, marked "(Pretend)". `scripts/dev_api.py` says how to try the real models.

The models that can be chosen are `ANALYST_MODELS` in `stage-config.js`. Add one only when this account can use it: a
model it has never used has to be used once by somebody signed in to AWS who may subscribe to it, and some also need
30-day data retention turned on in Amazon Bedrock.

## Before launch

- Get both organizations' approval of the name and branding ([docs/brand.md](docs/brand.md)).
- Take out the `noindex` line in `public-app/index.html` and the `Disallow` in `public-app/public/robots.txt`.
  Until then search engines are asked to stay away.
