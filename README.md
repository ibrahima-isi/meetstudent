# MeetStudent

Monorepo for **MeetStudent** — a platform for discovering schools and academic programs, sharing ratings and forum discussions between students and verified experts, uploading personal documents, and moderating content from an admin back office.

## Repository layout

| Path | Stack | Description |
| --- | --- | --- |
| [apps/api/](apps/api/Readme.md) | Spring Boot 3.5, Java 21, PostgreSQL 18, Flyway | Versioned REST API (`/api/v1`), JWT dual-token auth, media storage (disk or S3), Swagger UI |
| [apps/web/](apps/web/README.md) | Angular 20 (SSR), Tailwind v4, Transloco (`fr`/`en`) | Public web app for visitors, `ROLE_STUDENT` and `ROLE_EXPERT` |
| [apps/backoffice/](apps/backoffice/README.md) | Angular 20 (SPA) | Admin-only moderation back office (`ROLE_ADMIN`) |
| `e2e/` | Playwright | End-to-end browser verification suite (`./e2e/run.sh`) |
| `infra/` & `scripts/` | Traefik, Docker Bake, Shell | Production Coolify stack, Traefik middlewares, backup/restore and CI validation scripts |
| `docs/` | Markdown | Monorepo conventions, ADRs, deployment, media migration and workflow guides |

Each app manages its own dependencies and build; there is no root package manager.

## Quick start (Docker)

Prerequisites: Docker with Compose (`docker compose`), plus Java 21 (see [.sdkmanrc](.sdkmanrc)) and Node.js/npm if you run apps directly on the host.

```bash
cp .env.example .env       # set JWT_SECRET_KEY and POSTGRES_PASSWORD
docker compose up --build  # Postgres 18 + API + web (via Traefik) + backoffice
```

Useful variants:

```bash
docker compose up -d api                                    # API + Postgres only
docker compose -f compose.yml -f compose.dev.yml up api     # hot-reloading API (devtools)
docker compose --profile mail up                            # include local Mailpit inbox
docker compose down                                         # stop containers and release ports
docker compose down -v                                      # stop and reset the Postgres volume
```

### Local endpoints

| Service | URL |
| --- | --- |
| Web front (via Traefik proxy) | `http://localhost:4200` |
| Back office (`ROLE_ADMIN` only) | `http://localhost:4300` |
| REST API | `http://localhost:8080/api/v1` |
| Swagger UI | `http://localhost:8080/swagger-ui.html` |
| PostgreSQL | `localhost:5432` |
| Mailpit UI (`--profile mail`) | `http://localhost:8025` |

## Running apps and tests individually

### API (`cd apps/api`)

```bash
./mvnw clean verify                 # unit (*Test.java) + integration (*IntegrationTests.java)
./mvnw test -Dtest=UserServiceTest  # single test class
./mvnw spring-boot:run              # dev profile with hot reload
```

### Web (`cd apps/web`)

```bash
npm install
npm start                                        # ng serve on http://localhost:4200 (proxies /api and /uploads)
npm run build                                    # SSR build into dist/
npm test -- --no-watch --browsers=ChromeHeadless # headless unit tests (CI mode)
```

### Back office (`cd apps/backoffice`)

```bash
npm install
npm start -- --port 4300                         # ng serve on http://localhost:4300
npm run build                                    # static build in dist/backoffice/browser
npm test -- --no-watch --browsers=ChromeHeadless # headless unit tests (CI mode)
```

### End-to-end (`repo root`)

```bash
./e2e/run.sh
```

## Documentation

- [AGENTS.md](AGENTS.md) — Single source of truth for agent instructions, GitHub Flow and working agreement (`CLAUDE.md` and `GEMINI.md` import it)
- [GLOSSARY.md](GLOSSARY.md) — Domain terminology
- [docs/MONOREPO.md](docs/MONOREPO.md) — Subtree provenance, branch topology, CI and branch protection
- [docs/DEPLOY.md](docs/DEPLOY.md) — Production deployment, SMTP, encrypted backups and rollback runbook
- [docs/MEDIA_MIGRATION.md](docs/MEDIA_MIGRATION.md) — Disk/S3 media migration and rollback guide
- [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md) — Jira MS tracking and automation rules
- [apps/api/docs/reference.md](apps/api/docs/reference.md) — API contract quirks and feature details
- [apps/api/docs/production.md](apps/api/docs/production.md) — Production environment variables for the API
