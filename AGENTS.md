# MeetStudent project memory

This file is the single source of truth for agent instructions in this repository (`CLAUDE.md` and `GEMINI.md` import it via `@AGENTS.md`). Read [docs/MONOREPO.md](docs/MONOREPO.md) before changing GitHub protection or CI.

## Jira first

Before implementation, humans, Codex and Claude Code must follow [the tracker guide](docs/agents/issue-tracker.md). Search Jira MS for the work, create a missing ticket under the appropriate Epic and verify its key and scope. Write all tickets in English. Stop if verification is unavailable. Jira tracks work. Code on `main` establishes what has shipped to the repository.

## GitHub Flow

`main` is the only permanent local and remote branch. Use short-lived branches for features, fixes, releases and urgent work. Never commit, push, force-push, or merge locally into `main`. Every change reaches `main` through a GitHub PR with all required checks passing. Never bypass protection.

1. Check Git status and worktrees, then fetch `origin`. Start each task from the latest `origin/main` in a separate worktree. Use one primary verified Jira key per branch. Write all branch names in English: use `feature`, `fix`, `refactor`, `chore` or `docs`, then a slash, the key and a short kebab-case description, e.g. `chore/MS-109-jira-integration`. Name the worktree `MS-109-jira-integration` (parent of the checkout).
2. Implement and run the relevant checks. Write concise Conventional Commits in English with `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, or `ci` and an optional scope. Start every subject after the type and optional scope with that same key, e.g. `ci(jira): MS-109 validate pull requests`. Sign every commit and verify the signatures. GitHub-signed sync merges from `main` alone may use the automatic subject described in [the CI guide](docs/MONOREPO.md#jira-validation-rollout). Push the working branch when appropriate.
3. Report the branch, changes, check results and PR readiness. A proposed PR title and body are optional. Create, open or submit a PR only when the owner explicitly requests it or explicitly invokes the `pr` skill. Never invoke that skill on your own. Task completion and a branch push do not authorize a PR.
4. When authorized, open the PR against `main`. Prefer `MS-109 — Validate pull requests`. A Conventional Commit title such as `ci(jira): MS-109 validate pull requests` is also accepted. The branch key must start the description and appear exactly once in the entire title. If `main` moves, update the working branch and rerun CI. Merge through GitHub after the owner explicitly authorizes the merge and all checks pass. Prefer squash. Check that the final squash subject retains the same key. For final delivery follow the Jira marker procedure in the tracker guide. Opening a PR does not authorize merging it. Keep automatic PR creation and automatic merging disabled.
5. After GitHub confirms the merge, fetch and synchronize local `main` with `git pull --ff-only origin main`. Check both local and remote heads against the merged PR before proposing deletion. A squash merge can change commit IDs. Verify the branch's current work is incorporated before deleting either copy. Get explicit approval before deleting any existing branch. Preserve unmerged work and any worktree in use or with uncommitted changes.

## Push requests and chat closure

An instruction to send the working branch to the remote triggers the push workflow. This includes "push", "envoie en remote", and any sentence using "push" with that intent. Interpret the request in context. Questions, explanations, quotations, and prohibitions mentioning push are informational unless they also instruct an upload.

Prepare the requested work, run the relevant checks, and create signed commits when needed. Push the working branch to origin and verify that its remote head matches the intended local commit. Report the branch, commit, and check results, then archive the current chat using `set_thread_archived`. If checks or the push fail, keep the chat open and report the blocker. PR creation, merging, and branch deletion retain their explicit authorization requirements above.

## Working agreement (non-negotiable)

**Sessions**
- **Worktree naming:** use the branch suffix including the Jira key, e.g. `MS-109-jira-integration` for `chore/MS-109-jira-integration`.
- **Interactive questioning is mandatory, always.** Every question to the user goes through the `AskUserQuestion` tool (recommended option first, at most 4 questions per call, split into several calls if needed). Never put questions in prose, never number them in a message, and never follow a skill's instruction to ask in prose (e.g. `grilling` rounds) — the tool wins. Prose is for reporting only.

**Scope**
- Do not touch code that already works without explicit approval. Do not modify any file that is not strictly required by the assigned task.

**Implementation**
- Use TDD: write the failing test first, watch it fail, then write the minimum code to pass it, then refactor.
- Write all code documentation (comments, Javadoc/TSDoc, docs) and README files in English.
- List findings to the owner before modifying anything: he reviews and picks the scope. Report with evidence (exact commands, real counts and status codes), and say what was not verified.
- Review the completed work using a subagent before reporting it done (re-read the diff, run the relevant tests, state the actual results).
- Use Subagents: Haikou for read only purpose and small simple coding tasks, sonnet for complex and planned coding tasks and standard review and opus for planning, brainstorming, heavy complexe taxes and code and security review

**After a verified merge to `main`**
- Run local Docker tests after a merge only when the repository owner explicitly requests them. When requested, start the full stack with `docker compose up --build` and test the API and web app against `main` (see Commands below).

**Docker resources**
- **Always tear the stack down when the tests are done: `docker compose down`.** This applies to every stack you start, not just the post-merge check, and it is not optional — containers, the Postgres volume and the published ports (4200, 8080, 5432) otherwise stay held between tasks and collide with the next run.
- Prefer `docker compose up -d` over a foreground run when you only need the stack to answer requests, so the teardown is never forgotten because a terminal is blocked.

## Repository layout

MeetStudent is a monorepo assembled with `git subtree`. Each app keeps its own build, dependencies, and agent instructions — there is no root package manager or build orchestration, so always work from inside the relevant app directory.

- `apps/api/` — Spring Boot 3 / Java 21 REST API (Maven). **Read `apps/api/AGENTS.md` before touching backend code** — layered architecture, media/storage split, Flyway rules, test conventions; the API contract quirks are in `apps/api/docs/reference.md`.
- `apps/web/` — Angular 20 SSR frontend (npm). **Read `apps/web/AGENTS.md`** for the mandatory Angular/TypeScript style rules (signals, `inject()`, native control flow, no `ngClass`/`ngStyle`, etc.).
- `apps/backoffice/` — ADMIN-only back office (Angular 20 SPA, no SSR, UI in French), **live and feature-complete for launch**: login (non-admins refused), moderation of documents, schools, programs/courses (+ accreditation links), tags and accreditations, expert approval (Experts), contact messages (Messages), site settings and forum moderation (Forum: reports queue, hide, lock, delete). `apps/web` serves STUDENT and EXPERT. There is no manager role — `V2__data.sql` seeds only `ROLE_ADMIN`, `ROLE_EXPERT`, `ROLE_STUDENT`. **A rewrite in vanilla TypeScript + Vite is planned: read `docs/plans/2026-10-10-backoffice-vite-rewrite.md` before touching or replacing it.** Read `apps/backoffice/README.md` for its commands and conventions.
- `docs/MONOREPO.md` — subtree provenance, branch topology, CI and ruleset conventions. **Read it before touching branches, CI job names or subtree history.**
- `infra/` — production under Coolify: `docker-bake.hcl` (CI images), `coolify/proxy/dynamic/` (Traefik middlewares), `backup/` (backup image), `tests/` (their shell tests).
- `compose.yml` / `compose.dev.yml` — full local stack, and the hot-reload override for the API. `compose.prod.yml` and `compose.coolify.yml` are the production stacks; `scripts/backup.sh` / `restore.sh` and the runbook `docs/DEPLOY.md` complete the production kit; the `prod` env list is `apps/api/docs/production.md`.

Because the apps arrived via subtree, keep changes scoped to a single `apps/<app>` subtree per commit where practical. There is **no upstream remote to pull the subtrees from** — the source repositories no longer exist, so never run `git subtree pull`.

## Commands

Backend (`cd apps/api`):

```bash
./mvnw clean verify                 # unit + integration tests
./mvnw test -Dtest=UserServiceTest  # single unit test class (append #method for one test)
./mvnw spring-boot:run              # dev profile, hot reload
(cd ../.. && docker compose up api) # API + Postgres, see Full stack below
```

Test-name conventions are enforced by the build: `*Test.java` runs under surefire, `*IntegrationTests.java` under failsafe. Anything else never runs.

Frontend (`cd apps/web`):

```bash
npm install
npm start                # ng serve on http://localhost:4200
npm run build            # SSR build into dist/
npm test                 # Karma + Jasmine
npm test -- --include='**/media.service.spec.ts'   # single spec
npm run serve:ssr:frontend
```

CI runs the web tests headless: `npm test -- --no-watch --browsers=ChromeHeadless`.

Full stack (repo root):

```bash
cp .env.example .env             # JWT_SECRET_KEY + POSTGRES_PASSWORD, both required
docker compose up --build        # Postgres 18 + api + web + backoffice, behind one proxy
docker compose up -d api         # api + its Postgres only; naming a service skips the rest

# Hot-reloading API: recompile on the host (IDE or ./mvnw compile) and devtools
# restarts the container in about a second.
docker compose -f compose.yml -f compose.dev.yml up api

docker compose down              # ALWAYS run this once the tests are done
docker compose down -v           # same, plus the Postgres volume — resets the database
```

Front on `http://localhost:4200`, back office on `http://localhost:4300`, API on `http://localhost:8080/api/v1`, Swagger at `/swagger-ui.html`. Postgres is published on 5432.

The front is deliberately absent from the dev override: `ng serve` on the host has far better HMR than a container, and reaches the API through `apps/web/proxy.conf.json`, which forwards `/api` and `/uploads` to `http://localhost:8080`.

## How the two apps fit together

- The API is versioned under `/api/v1/...`; Swagger UI at `http://localhost:8080/swagger-ui.html`.
- The frontend targets it via `src/environments/environment.ts`. Production is **single-origin**: a reverse proxy sends `/api/*` and `/uploads/public/*` to the API and everything else to the web container, so the browser bundle uses **relative** URLs: `apiUrl` `/api/v1`, `serverUrl` `''`, `mediaBaseUrl` `''`. `Media.publicUrl` is relative to the server root, *not* to `/api/v1`, and `MediaService.resolveUrl` prefixes it with `mediaBaseUrl` (never `apiUrl`). `ng serve` gets the same relative behaviour from `proxy.conf.json`.
- A relative URL has no origin to resolve against during SSR, so the web container needs `API_URL` (e.g. `http://api:8080/api/v1`) and `SERVER_URL` (e.g. `http://api:8080`). `applyServerEnvironment(environment, process.env)` applies them server-side only (`apiUrl`/`serverUrl`; `mediaBaseUrl` is deliberately not overridden, because it ends up in server-rendered `<img src>` that the visitor's browser loads) — **in two places, and both are needed**. The build emits `environment.ts` into two server chunks, one reachable from `src/server.ts` and one reachable from the application, so they are separate objects. The call that makes the *services* see the override is the environment initializer in `src/app/app.config.server.ts`, which shares an object with them; `server.ts` covers its own copy. Keep both if you touch either. This path is live, not theoretical: pages fetch in `ngOnInit` and therefore run during SSR — and when it breaks, it breaks quietly, because the pages still render with `ng-server-context="ssr"` and HTTP 200, just with mock or empty data.
- Auth is a dual-token system (short-lived access token + DB-backed rotating refresh token). On the client, `TokenService` publishes a complete JSON session atomically under `meetstudent:web:session` or `meetstudent:backoffice:session` in `localStorage` (guarded for SSR), and `jwtInterceptor` attaches the bearer token. The former split keys are imported once; the non-secret `:migrated` marker stays after logout to prevent their reuse. Web profile updates use a separate cache scoped to the session and user, containing no tokens, so a late profile response cannot overwrite another session's credentials.
- Personal documents (diplomas, certificates, bulletins, videos) are **private**. Fetch them through `GET /api/v1/media/{id}` with the auth header. The API serves public images under `/uploads/public/**` on both disk and S3. See [media storage](apps/api/docs/production.md#media-storage) before changing backends.
- `apps/web/docs/backend-api-integration.md` is the living handoff describing in-flight API contract changes and their frontend impact; check it before assuming a DTO shape.

## Selection controls

On web, back office and future mobile clients, keep the native single-choice picker for up to 10 options. Exclude placeholders and reset actions from the count. Above 10, use a labelled, keyboard- and touch-accessible autocomplete. Search the full list as the user types, ignoring case and accents. Rank matches at the start of the name first, then at the start of any word, then anywhere else in the name. Preserve the original labels and IDs. Commit only an explicit choice or reset. In Angular use the app's shared `NamePicker` for variable-length lists.

## Frontend structure notes

- **The app uses the Angular router, with the locale in the URL.** Every screen lives under `/:lang` (`fr` default, `en`); `localeGuard` validates the segment and `authGuard` protects `home`, `schools/:id` and `profile` (redirect to `/<lang>/login?returnUrl=…`). Guarded routes are rendered **client-side** (`RenderMode.Client` in `app.routes.server.ts`, listed before `**`): the guard cannot see `localStorage` during SSR, so server-rendering them would bounce every reload to the login. A spec fails if a guarded route is missing from the server routes. The landing is the marketing page at `/:lang`; the public school catalogue is `/:lang/schools` (SSR, no guard). The forum is public and server-rendered too: list `/:lang/forum` (with the new-thread panel) and thread `/:lang/forum/:id`; writing is client-side only, for students and approved experts, and the pages show the sign-in invitation or the pending/rejected/read-only reason otherwise. Landing, catalogue, login and register stay server-rendered; all four sit inside the public shell (Dock navbar), and login/register use the split-screen auth layout (brand panel on ≥1024px, `.field-input` form controls).
- i18n is Transloco (runtime, `src/app/i18n/fr.json` + `en.json`, **keys in English**, French is the source language, both files must be updated together). Dark/light is `ThemeService` + a `dark` class on `<html>` (Tailwind `@custom-variant dark`), set before first paint by a script in `index.html`; style with the semantic tokens in `styles.css` (`bg-card`, `text-foreground`, `border-border`…) or pair every raw palette class with a `dark:` class — `shared/dark-mode.guard.spec.ts` fails otherwise.
- `src/app/features/<area>/<page>/` holds page components grouped by audience (`auth`, `public`, `student`); `src/app/services/` holds one service per backend resource; `src/app/shared/components/` holds reusable UI.
- TS path aliases are configured: `@services/*`, `@models/*`, `@shared/*`, `@i18n/*`. Use them instead of deep relative imports. There is **no mock data**: a failing API shows the shared `error-state` with a retry, never fake schools.
- Roles reach the client as `ROLE_STUDENT` / `ROLE_EXPERT` / `ROLE_ADMIN` (`models/roles.ts`). The wishlist is by **school** and by **program** (formation). Students and experts can rate schools. Only approved experts can rate programs and courses.
- The app is **zoneless** (`provideZonelessChangeDetection`) with client hydration and event replay — state must flow through signals; code relying on Zone.js change detection will not update the view.
- Angular styling is Tailwind v4 via `@tailwindcss/postcss` (`.postcssrc.json`), no `tailwind.config` file.

## Project state

The reference for the P2 implementation ([MS-89](https://groupeisi-ibrahimadiallo.atlassian.net/browse/MS-89)–[MS-103](https://groupeisi-ibrahimadiallo.atlassian.net/browse/MS-103)) is `origin/main` at `da503ed` (verified 2026-12-16). That baseline includes the public forum and moderation, Expert approval, Coolify deployment, audit fixes #227–#241 (including image ownership, refresh reuse detection and login limits), and disk/S3 media support. For P2 work, check Jira MS and run [`./e2e/run.sh`](e2e/run.sh) from the repository root for browser checks. Verify delivery against current `origin/main` and the deployed image tag separately.

**Coolify.** The first deployment record ([MS-65](https://groupeisi-ibrahimadiallo.atlassian.net/browse/MS-65)) confirms image publication, the webhook and TLS. For the remaining operator checks (tracked in [MS-125](https://groupeisi-ibrahimadiallo.atlassian.net/browse/MS-125)), use the [deployment runbook](docs/DEPLOY.md#9-coolify-production-on-the-hetzner-vps).

1. Sign in as the bootstrap administrator and open a private PDF under the active CSP (§§4–5).
2. Configure [encrypted off-site backups](docs/adr/0004-encrypted-offsite-backups-r2-eu.md) and the scheduled task. Run a backup manually, restore into a disposable stack and open a restored document (§§9.4–9.5).
3. Test [image rollback](docs/adr/0003-coolify-raw-compose-ghcr.md) with a previous commit that uses SHA-tagged images, then resume tracking `main` (§9.6). Qualify production S3 cutover ([MS-104](https://groupeisi-ibrahimadiallo.atlassian.net/browse/MS-104)–[MS-107](https://groupeisi-ibrahimadiallo.atlassian.net/browse/MS-107)) separately.

**Web CSP.** P2 moves enforcement to the SSR server with a fresh nonce per HTML response and reports to `/api/v1/csp-report`. Before deployment, manually copy the updated Traefik dynamic file per [§9.1](docs/DEPLOY.md#91-proxy-configuration). After deployment, check two public `/fr` responses for distinct nonces and a single enforcing policy as in the [CSP smoke test](e2e/csp.spec.mjs).

## Known gaps and lessons

- Production email delivery requires working SMTP and `MAIL_ENABLED=true` ([setup and checks](docs/DEPLOY.md#2b-email-providers-test-checklist-troubleshooting)). Registration attempts automatic sign-in. Unverified users can sign in, but when mail is enabled, forum writes require verified email. Self-registered Experts start `PENDING`. Admin approval applies on the next guarded request.
- Changing your password or deleting your account requires your current password. Password changes and resets revoke all sessions ([ADR 0001](docs/adr/0001-credential-session-version.md)). Each device session expires independently after seven days of inactivity ([ADR 0002](docs/adr/0002-session-inactivity.md)).
- Web and back-office tabs synchronize within the same origin. [MS-99](https://groupeisi-ibrahimadiallo.atlassian.net/browse/MS-99) covers serialization of concurrent refreshes. Without `navigator.locks`, storage events alone cannot prevent simultaneous requests. [MS-100](https://groupeisi-ibrahimadiallo.atlassian.net/browse/MS-100) covers logout with a rotated secret. Verify revocation of that session and continued access on other devices, since the logout response alone cannot distinguish an unknown secret.
- Back up before applying V24, which keeps the latest rating per user and target. V39 stops on shared school, program or course images. Resolve the reported duplicate before retrying.
- For missing files, orphaned files, unreferenced images or invalid public extensions, use the read-only admin [media report](apps/api/docs/reference.md#media-details). Follow `nextCursor` even on empty pages.
- Capacity, fees, level and description belong to programs. Schools have an address but no contact email or phone. `MediaDTO` lacks owner and upload date. The back-office Escape shortcut listens on the shell, so focus outside the shell bypasses it.

**API contract quirks** (status codes, PATCH-like `PUT`, limits, filters) live in one place: `apps/api/docs/reference.md`. Read it before writing a client or changing a contract.

**Process lessons:** before a production-sensitive PR merges, run the whole stack natively (Postgres in Docker, API jar, SSR server, static backoffice, a Traefik replica of `compose.prod.yml`) and drive it with Playwright: unit tests missed the 302 login blocker, the SSR guard bounce and the role-name mismatch. Subagents work best one task per branch in isolated worktrees (`isolation: worktree`) with explicit TDD and a report format; remove `.claude/worktrees/*` when they finish or the stop hook keeps flagging untracked files.

## Agent instruction files

`AGENTS.md` is the single source of truth at the repo root, in `apps/api/AGENTS.md`, and in `apps/web/AGENTS.md`. Each corresponding `CLAUDE.md` and `GEMINI.md` (`CLAUDE.md`, `GEMINI.md`, `apps/api/CLAUDE.md`, `apps/api/GEMINI.md`, `apps/web/.claude/CLAUDE.md`, `apps/web/GEMINI.md`) imports its `AGENTS.md` via `@AGENTS.md` (or `@../AGENTS.md` from `apps/web/.claude/CLAUDE.md`).

## Agent skills

### Issue tracker

Jira MS is the single work tracker (`.scratch/` is untracked and gitignored). Code on `main` determines implementation. Read [the tracker guide](docs/agents/issue-tracker.md) before ticket work. Keep verification evidence in unit, integration and smoke tests.

### Triage labels

Use the five default triage labels. Before triaging issues, read `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one shared root glossary and root ADR directory. Before exploring domain concepts or decisions, read `docs/agents/domain.md`.

### Communication

Respond in French, simply and very briefly. Use a very short analogy when helpful. Ask questions through interactive inline input tools.
