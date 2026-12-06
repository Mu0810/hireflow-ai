# HireFlow

A full-stack recruitment and applicant-tracking system (ATS). Companies post jobs, screen and
progress applicants through a hiring pipeline, run automated coding tests, schedule interviews, and
message candidates. Candidates build a structured profile, apply, and track their applications.

Built as a TypeScript monorepo: a Next.js 16 web client, an Express 5 REST API, and a shared
package of types and Zod schemas consumed by both, over PostgreSQL via Prisma 7.

---

## Contents

- [Features](#features)
- [Architecture](#architecture)
- [Tech stack](#tech-stack)
- [Data model](#data-model)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [Scripts](#scripts)
- [API reference](#api-reference)
- [Testing](#testing)
- [Continuous integration](#continuous-integration)
- [Deployment](#deployment)
- [Known limitations](#known-limitations)

---

## Features

**Authentication & accounts**
- Email/password registration with bcrypt hashing (cost 12) and email verification
- JWT access + refresh tokens; refresh tokens are persisted in a `Session` row and returned as an
  `httpOnly` cookie, with silent refresh handled by an Axios response interceptor on the client
- Google and GitHub OAuth via Passport, each registered only when its client credentials are present
- Password reset by emailed token; `forgotPassword` responds identically for unknown addresses so it
  cannot be used to enumerate accounts
- Four roles: `SUPER_ADMIN`, `COMPANY_ADMIN`, `RECRUITER`, `CANDIDATE`
- Public sign-up always creates a `CANDIDATE` and can be switched off. Creating a company promotes
  its creator to `COMPANY_ADMIN`; accepting an invite grants `RECRUITER` or `COMPANY_ADMIN`

**Companies**
- Create a company; the creator becomes an `OWNER` and a `FREE`/`ACTIVE` subscription is provisioned
- Invite members by email, accept invites, remove members, change member roles
- Per-company authorization enforced in the service layer against `CompanyMember` role

**Jobs & applications**
- Draft/open/closed job lifecycle with required skills
- Public job listing; candidates apply once per job
- Recruiters advance applications through `APPLIED → SCREENING → INTERVIEW → OFFER → HIRED`/`REJECTED`

**Candidate screening**
- Computes a fit score from the candidate profile against a job's required skills

  ```
  skillScore      = Σ (proficiency × 10 + min(yearsExperience, 5) × 2)  for each matched skill
                    normalised against requiredSkills.length × 70
  experienceScore = min(100, totalYears / 5 × 100)     derived from Experience date ranges
  educationBonus  = 10 if the candidate has any education records
  score           = min(100, round(skillScore × 0.6 + experienceScore × 0.3 + educationBonus))
  ```

  Applications scoring ≥ 50 are moved to `SCREENING`. This is a **deterministic, explainable
  heuristic — not a language model.** There is no LLM dependency or AI API key anywhere in this
  project. See [Known limitations](#known-limitations).

**Coding tests**
- Recruiters attach coding tests with JSON test cases to a job
- Candidates start and submit; submissions are graded against expected output and scored
- One submission per candidate per test, enforced by a composite unique key
- Submitted JavaScript executes in a separate process with **no inherited environment**, a capped
  heap, and a wall-clock SIGKILL, so an infinite loop, an allocation bomb, or a `process.exit()` in
  submitted code cannot affect the API. See [Known limitations](#known-limitations) for what this
  does and does not protect against.

**Interviews, messaging, notifications**
- Phone/video/in-person interviews attached to an application, with scheduling and status
- Threaded messages per interview
- Notifications for application, interview, status-change, and message events

**Analytics & billing**
- Per-company aggregates (applications by status, jobs, interview counts) and a platform-wide
  admin view gated on `SUPER_ADMIN`
- `FREE`/`STARTER`/`PRO` subscription plans and a candidate referral workflow

---

## Architecture

```
hireflow-ai/
├── apps/
│   ├── api/                    @hireflow/api — Express 5 REST API
│   │   └── src/
│   │       ├── config/         env validation (Zod), Prisma client, Passport strategies
│   │       ├── middleware/     authenticate, authorize, validate, rate-limiter
│   │       ├── routes/         11 routers, one per domain
│   │       ├── controllers/    thin HTTP adapters
│   │       ├── services/       all business logic + authorization (~1,800 lines)
│   │       ├── templates/      transactional email HTML
│   │       ├── utils/          tokens, password hashing, mailer
│   │       └── tests/          Supertest integration tests
│   └── web/                    @hireflow/web — Next.js 16 App Router client
│       └── src/
│           ├── app/            25 routes
│           ├── hooks/          8 TanStack Query hook modules
│           ├── stores/         Zustand auth store (persisted)
│           ├── lib/            Axios instance with refresh interceptor
│           └── middleware.ts   cookie-based route guard; forwards visitor addresses to the API
├── packages/
│   └── shared/                 @hireflow/shared — types + Zod schemas for 7 domains
└── prisma/                     schema (25 models), 9 migrations, seed
```

**Request flow:** `route → middleware (authenticate / validate) → controller → service → Prisma`.
Routers never touch the database, and services never touch `req`/`res`. Authorization lives in the
services, so it holds regardless of which route calls in.

**One source of truth for contracts.** `packages/shared` exports the Zod schemas the API validates
against *and* the types the web client compiles against, so a change to a payload shape surfaces as
a type error on both sides rather than a runtime 400.

---

## Tech stack

| Layer | Choice |
| --- | --- |
| Monorepo | Turborepo 2, pnpm workspaces |
| API | Node.js, Express 5, TypeScript |
| Web | Next.js 16 (App Router), React 19, Tailwind CSS v4 |
| Database | PostgreSQL 16, Prisma 7 (`@prisma/adapter-pg` driver adapter) |
| Auth | `jsonwebtoken`, `bcryptjs`, Passport (Google + GitHub OAuth) |
| Validation | Zod, shared between client and server |
| Client state | TanStack Query (server state), Zustand (auth session) |
| Forms | React Hook Form + Zod resolvers |
| Email | Nodemailer |
| Security | Helmet, CORS, cookie-parser, in-memory rate limiter |
| Tests | Vitest, Supertest |
| CI | GitHub Actions with a Postgres 16 service container |

---

## Data model

25 Prisma models and 12 enums across 9 sequential migrations. `User` is the hub.

| Group | Models |
| --- | --- |
| Identity | `User`, `Account`, `Session`, `VerificationToken`, `PasswordReset` |
| Organisations | `Company`, `CompanyMember`, `CompanyInvite` |
| Candidate profile | `CandidateProfile`, `Education`, `Experience`, `Project`, `Certification`, `Skill`, `CandidateSkill` |
| Hiring | `Job`, `JobSkill`, `Application` |
| Assessment | `CodingTest`, `CodingSubmission` |
| Interviewing | `Interview`, `Message` |
| Platform | `Notification`, `Subscription`, `Referral` |

Notable relations:
- `Interview` hangs off `Application`, not directly off `User`, so an interview always carries its
  hiring context.
- `Application` holds the screening output (`aiMatchScore`, `aiNotes`).
- `Company → Subscription` is 1:1 on a unique `companyId`.
- Skills are many-to-many in both directions: `CandidateSkill` (with proficiency and years) and
  `JobSkill` (with a required flag).

The datasource URL is supplied by `prisma.config.ts`, not `schema.prisma` — this is the Prisma 7
convention.

---

## Getting started

**Prerequisites:** Node.js 22 (pinned in `.node-version`), pnpm 10 (`corepack enable`), Docker
(for local Postgres).

```bash
git clone https://github.com/Mu0810/hireflow-ai.git
cd hireflow-ai
pnpm install

cp .env.example .env
# Set DATABASE_URL and both JWT secrets (each must be ≥ 32 characters).
# For the seed, replace both DEMO_*_PASSWORD placeholders with real passwords.

docker compose up -d postgres     # Postgres 16 on :5432

pnpm --filter @hireflow/shared build   # both apps import this package's dist/
pnpm db:generate
pnpm db:migrate
pnpm db:seed                           # optional: recruiter + candidate demo accounts

pnpm dev                               # API on :4000, web on :3000
```

The seed is idempotent. It creates a recruiter who owns the Acme Labs company with one open job,
and a candidate with a full profile, an application in `SCREENING`, an upcoming interview, and a
coding test for that job. Both accounts sign in with email and password. `DEMO_RECRUITER_PASSWORD`
and `DEMO_CANDIDATE_PASSWORD` must each be at least 12 characters with an uppercase letter, a
lowercase letter, and a digit; the seed refuses to run otherwise.

Build `packages/shared` before type-checking or building either app — it publishes `dist/`, and
Turborepo's `dependsOn: ["^build"]` only covers the `build`, `test`, and `lint` tasks.

---

## Environment variables

The API and the seed read the `.env` at the repository root. The web app does not: Next.js loads
`.env*` files from `apps/web`, and local development needs none of them.

**API and seed**

| Variable | Required | Notes |
| --- | --- | --- |
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `JWT_ACCESS_SECRET` | yes | minimum 32 characters |
| `JWT_REFRESH_SECRET` | yes | minimum 32 characters |
| `PORT` | no | API port, default `4000` |
| `NODE_ENV` | no | `development` \| `test` \| `production` |
| `API_URL` or `API_HOST` | in production | the API's public origin, used for OAuth callbacks; `API_HOST` is a bare hostname served over `https` |
| `WEB_URL` or `WEB_HOST` | in production | the web app's origin: CORS, OAuth redirects, and links in emails |
| `JWT_ACCESS_EXPIRES_IN` | no | default `15m` |
| `JWT_REFRESH_EXPIRES_IN` | no | default `7d` |
| `PUBLIC_REGISTRATION_ENABLED` | no | `true`/`false`; default `false` in production, `true` otherwise |
| `CODE_EXECUTION_ENABLED` | no | `true`/`false`; default `false` in production, `true` otherwise. When off, submissions get `503` |
| `PASSWORD_RESET_ENABLED` | no | `true`/`false`; default on only when `SMTP_USER` and `SMTP_PASS` are set |
| `TRUST_PROXY_HOPS` | no | proxies that append to `X-Forwarded-For`; default `1` in production, `0` otherwise |
| `PROXY_SHARED_SECRET` | no | at least 32 characters, same value as the web app's; lets the web app report the visitor's address |
| `DEMO_RECRUITER_EMAIL` / `DEMO_CANDIDATE_EMAIL` | no | seed accounts; default `recruiter@hireflow.demo` / `candidate@hireflow.demo` |
| `DEMO_RECRUITER_PASSWORD` / `DEMO_CANDIDATE_PASSWORD` | for `db:seed` | at least 12 characters with an uppercase letter, a lowercase letter, and a digit |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | no | Google OAuth is skipped if unset |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | no | GitHub OAuth is skipped if unset |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `EMAIL_FROM` | no | without credentials, emails are logged to the console instead of sent |

Startup fails fast: `apps/api/src/config/env.ts` parses `process.env` through a Zod schema, so a
missing or too-short secret is reported immediately rather than at first use.

**Web app**

| Variable | Notes |
| --- | --- |
| `API_URL` or `API_HOST` | where the web app proxies `/api/*`; default `http://localhost:4000` |
| `NEXT_PUBLIC_REGISTRATION_ENABLED` | `false` hides sign-up |
| `NEXT_PUBLIC_PASSWORD_RESET_ENABLED` | `false` hides "Forgot password?" |
| `NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED` / `NEXT_PUBLIC_GITHUB_OAUTH_ENABLED` | `true` shows that sign-in button |
| `NEXT_PUBLIC_DEMO_RECRUITER_EMAIL` / `NEXT_PUBLIC_DEMO_CANDIDATE_EMAIL` | listed on the login page as demo accounts |
| `TRUST_PROXY_HOPS` / `PROXY_SHARED_SECRET` | same values as the API's; used to forward the visitor's address |
| `NEXT_PUBLIC_API_URL` | makes the browser call the API directly; leave it unset when the two apps have different `onrender.com` hosts, because the `SameSite=Strict` refresh cookie is not sent cross-site |

All web variables are optional. `API_URL`, `API_HOST`, and every `NEXT_PUBLIC_*` value are fixed
when `next build` runs, so changing one needs a rebuild.

---

## Scripts

| Scope | Command | Does |
| --- | --- | --- |
| root | `pnpm dev` | runs every workspace's `dev` via Turborepo |
| root | `pnpm build` / `pnpm test` / `pnpm lint` | fans out across workspaces |
| root | `pnpm db:generate` | `prisma generate` |
| root | `pnpm db:migrate` | `prisma migrate dev` |
| root | `pnpm db:deploy` | `prisma migrate deploy` (applies migrations, never creates them) |
| root | `pnpm db:studio` | Prisma Studio |
| root | `pnpm db:seed` | `tsx prisma/seed.ts` |
| root | `pnpm render:build:api` / `render:build:web` | Render build: shared package, Prisma client (API only), app |
| root | `pnpm render:start:api` | Render start: `db:deploy`, `db:seed`, then the API |
| root | `pnpm render:start:web` | Render start: `next start` |
| api | `pnpm --filter @hireflow/api dev` | `tsx watch src/index.ts` |
| api | `pnpm --filter @hireflow/api test` | Vitest integration suite |
| web | `pnpm --filter @hireflow/web dev` | `next dev` |

---

## API reference

Base URL `http://localhost:4000`. All responses are JSON. Authenticated routes expect
`Authorization: Bearer <accessToken>`. `GET /health` is unauthenticated.

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | – | create account |
| POST | `/api/auth/verify-email` | – | confirm email token |
| POST | `/api/auth/login` | – | issue access + refresh tokens |
| POST | `/api/auth/refresh` | cookie | rotate access token |
| POST | `/api/auth/logout` | cookie | delete session |
| POST | `/api/auth/forgot-password` | – | send reset token |
| POST | `/api/auth/reset-password` | – | consume reset token |
| GET | `/api/auth/google` · `/api/auth/github` | – | begin OAuth |
| GET | `/api/users/me` | ✓ | current user |
| GET | `/api/admin/dashboard` | `SUPER_ADMIN` | admin placeholder |
| POST | `/api/companies` | ✓ | create company |
| GET | `/api/companies/my` | ✓ | companies you belong to |
| GET | `/api/companies/:id` | ✓ | company detail |
| PATCH | `/api/companies/:id` | ✓ | update company |
| GET | `/api/companies/:companyId/jobs` | ✓ | jobs for a company |
| POST | `/api/companies/:id/invite` | ✓ | invite a member |
| POST | `/api/companies/accept-invite` | ✓ | accept an invite |
| DELETE | `/api/companies/:id/members/:memberId` | ✓ | remove a member |
| PATCH | `/api/companies/:id/members/role` | ✓ | change a member's role |
| GET | `/api/profiles/me` | ✓ | get or create your profile |
| PATCH | `/api/profiles/me` | ✓ | update profile and nested records |
| GET | `/api/jobs` | – | list open jobs |
| POST | `/api/jobs` | ✓ | create a job |
| GET | `/api/jobs/my` | ✓ | your applications |
| POST | `/api/jobs/apply` | ✓ | apply to a job |
| PATCH | `/api/jobs/applications/status` | ✓ | advance an application |
| POST | `/api/jobs/applications/:id/screen` | ✓ | run screening |
| GET | `/api/jobs/applications/:id/screen` | ✓ | read screening result |
| GET | `/api/jobs/:id` | ✓ | job detail |
| PATCH | `/api/jobs/:id` | ✓ | update a job |
| GET | `/api/jobs/:id/applications` | ✓ | applications for a job |
| POST | `/api/coding/tests` | ✓ | create a coding test |
| GET | `/api/coding/jobs/:jobId/tests` | ✓ | tests for a job |
| GET | `/api/coding/tests/:id` | ✓ | test detail |
| POST | `/api/coding/tests/:id/start` | ✓ | start an attempt |
| POST | `/api/coding/tests/:id/submit` | ✓ | submit and grade |
| GET | `/api/coding/tests/:id/submissions` | ✓ | submissions for a test |
| POST | `/api/interviews` | ✓ | schedule an interview |
| GET | `/api/interviews/my` | ✓ | your interviews |
| GET | `/api/interviews/:id` | ✓ | interview detail |
| PATCH | `/api/interviews/:id` | ✓ | reschedule or set status |
| POST | `/api/interviews/messages` | ✓ | post a message |
| GET | `/api/notifications` | ✓ | all notifications |
| GET | `/api/notifications/unread` | ✓ | unread only |
| PATCH | `/api/notifications/:id/read` | ✓ | mark one read |
| PATCH | `/api/notifications/read-all` | ✓ | mark all read |
| GET | `/api/analytics/companies/:companyId` | ✓ | company analytics |
| GET | `/api/analytics/admin` | `SUPER_ADMIN` | platform analytics |
| GET | `/api/subscriptions/companies/:companyId` | ✓ | read subscription |
| PATCH | `/api/subscriptions/companies/:companyId` | ✓ | change plan |
| POST | `/api/subscriptions/referrals` | ✓ | create a referral |
| GET | `/api/subscriptions/referrals/my` | ✓ | your referrals |
| PATCH | `/api/subscriptions/referrals/:id` | ✓ | update referral status |

Within each router, literal paths are registered before parameterised ones, so
`/api/jobs/applications/status` is not swallowed by `/api/jobs/:id`.

### Error responses

Every failure returns `{ "error": "<message>" }` with a status that describes the *kind* of failure,
so a client can tell a permissions problem from a typo without parsing prose:

| Status | Meaning | Example |
| --- | --- | --- |
| `400` | malformed or invalid request | Zod validation failure (`{ error, issues }`) |
| `401` | no valid credentials | missing bearer token, bad password, unverified email |
| `403` | authenticated but not permitted | not a member of the company |
| `404` | resource absent, or route does not exist | unknown job id, unmatched URL |
| `409` | conflicts with current state | email already registered, slug taken, already applied |
| `429` | rate limit exceeded (production only) | more than 10 `/api/auth/*` requests in 15 minutes from one address |
| `500` | unexpected — logged server-side, generic message returned | — |
| `503` | feature switched off in this deployment | code submission while `CODE_EXECUTION_ENABLED=false` |

Services throw typed errors from `src/utils/errors.ts` (`NotFoundError`, `ForbiddenError`,
`ConflictError`, …), each carrying its own status code. Controllers pass them through `sendError`, and
anything that is *not* one of these is treated as unexpected and reported as a `500` without leaking
internals. Unmatched routes return a JSON `404` rather than Express's default HTML page.

---

## Testing

```bash
docker compose up -d postgres
pnpm --filter @hireflow/api test
```

These are true integration tests, not mocks: Supertest drives the real Express app against a real
Postgres database. `src/tests/setup.ts` applies migrations before the run, and `helpers.ts` truncates
all 26 tables inside a single transaction in foreign-key-safe order between suites. Files run
serially (`fileParallelism: false`) because they share one database.

Covered today: registration (including duplicate and invalid email), login (verified, unverified,
wrong password), `GET /api/users/me`, role enforcement on `/api/admin/dashboard`, company creation
(including owner promotion and automatic subscription), duplicate slug rejection, member invite and
accept, and profile get-or-create plus nested update.

`http-semantics.test.ts` additionally pins the status-code contract described above — JSON 404s for
unmatched routes, 404 for a missing resource, 403 for an authenticated-but-forbidden action, 409 for
state conflicts, and 400 reserved for validation failures — so the distinction cannot regress.

Not yet covered: jobs, applications, screening, coding tests, interviews, notifications, analytics,
subscriptions, referrals, OAuth callbacks, and token refresh/logout.

---

## Continuous integration

`.github/workflows/ci.yml` runs on pushes to `main` and `feature/**` branches and on every pull
request. It boots a `postgres:16` service container, installs with pnpm 10 on the Node version in
`.node-version`, builds the shared package, runs `prisma generate` and `prisma migrate deploy`, then
executes the API test suite.

CI does not currently run `build`, `lint`, or the web app's tests.

---

## Deployment

`render.yaml` is a [Render Blueprint](https://render.com/docs/infrastructure-as-code) for a public
demo: two free web services (the API and the web app) and a free Postgres 16 database. To deploy
your own copy, create a Blueprint from the repository in the Render Dashboard. Render generates the
JWT secrets and `PROXY_SHARED_SECRET`, and asks for `DEMO_RECRUITER_PASSWORD` and
`DEMO_CANDIDATE_PASSWORD` when the Blueprint is created; neither password is stored in the
repository. Each service redeploys after a push to its branch once CI passes.

How the demo is configured:

- **Demo access only.** Public sign-up, password reset, and code execution are switched off. The two
  seeded accounts are listed on the login page.
- **The API restores the demo data on every start.** `render:start:api` runs `prisma migrate deploy`
  and the seed before the server starts. The seeded recruiter, candidate, company, job, and
  application return to their seeded state; records that visitors create are kept.
- **Browser calls stay on the web origin.** The web app proxies `/api/*` to the API through a
  Next.js rewrite, so the `SameSite=Strict` refresh cookie works even though the two services have
  different `onrender.com` hosts.
- **Rate limits apply per visitor.** Render puts three proxy hops in front of each service, so both
  set `TRUST_PROXY_HOPS=3`. The web app forwards each visitor's address to the API with
  `PROXY_SHARED_SECRET`; the API ignores the forwarded address without that secret.

Free-plan limits:

- A free service sleeps after 15 minutes without traffic and needs about a minute to wake; the API
  needs about 90 seconds because migrations and the seed run first. After a sleep, the first sign-in
  takes up to two minutes. The web server pings the API's `/health` as soon as it starts, and the
  web client retries page loads and sign-in on `502`, `504`, or a dropped connection. Other writes
  are not retried.
- Free Postgres databases expire 30 days after creation, and Render deletes them 14 days after that
  unless they are upgraded to a paid plan.
- Free services cannot send mail on ports 25, 465, or 587, which is one reason password reset stays
  off.

---

## Known limitations

Honest inventory of what is unfinished or unsafe. None of this is hidden behind a green badge.

1. **Coding submissions are contained, but not fully isolated.** Candidate code runs in a separate
   process with no inherited environment, a capped heap, and a hard SIGKILL timeout
   (`src/utils/sandbox.ts`), so an escape reaches no secrets and cannot take the API down. It is
   still the same OS user on the same host, so submitted code can open network connections and read
   files that user can read. Genuinely untrusted input needs OS-level isolation — a container per
   submission, gVisor, seccomp, or a hosted execution service. `sandbox.ts` is the seam where that
   swaps in without changing callers.
2. **Only JavaScript is graded.** `PYTHON` and `TYPESCRIPT` are valid `CodingLanguage` values but
   return `"Language not supported yet"`.
3. **Screening is a heuristic, not AI.** The repository name says `hireflow-ai`; the scoring is the
   weighted formula documented above. Nothing here calls a model.
4. **Rate limiting is in-memory and production-only.** The limiter returns immediately unless
   `NODE_ENV === "production"`. Counters live in each process's memory: they reset whenever the API
   restarts or wakes from sleep, and are not shared between instances. Running more than one API
   instance needs Redis or another shared store.
5. **`GET /api/admin/dashboard` is a placeholder** returning a static object.
6. **Registration behaves differently per environment.** In development a new user is auto-verified;
   in production a verification email is sent; in test neither happens.
7. **No account is seeded as `SUPER_ADMIN`.** Sign-up only creates candidates, so the admin
   dashboard and platform analytics are unreachable until an operator sets a user's role in the
   database.
8. **Candidates cannot open coding tests in the web app.** The routes that list and read a job's
   tests admit company members only, so the demo candidate's seeded test is visible to the recruiter
   alone.
9. **Two-factor auth is modelled but not implemented.** `User.twoFactorEnabled` exists and is unused.
10. **Redis is declared in `docker-compose.yml` but unused** by application code.
11. **Shared types are hand-maintained,** not generated from `schema.prisma`, so they can drift.
