# MeetStudent backoffice

Light ADMIN-only back office (Angular 20, plain SPA, no SSR, UI in French and English). `apps/web` serves students and experts; only `ROLE_ADMIN` accounts can sign in here.

## Commands (run from `apps/backoffice`)

```bash
npm install
npm start       # ng serve on http://localhost:4200
npm test        # Karma + Jasmine (watch)
npm test -- --no-watch --browsers=ChromeHeadless   # what CI runs
npm run build   # static files in dist/backoffice/browser
```

If `ng serve` of `apps/web` is also running, pass another port: `npm start -- --port 4300`.

## Language and profile

The login form and header offer French (default) and English. The switch updates the UI in place, including the document language and recovery links. Only the locale is saved under `meetstudent:backoffice:language`. Translation uses local labels. User content stays in its original language. My profile is at the bottom of the sidebar, including in the mobile menu and for staff without module permissions.

## API URL

`src/environments/environment.ts` holds the default (`http://localhost:8080/api/v1`). To change it per deployment **without rebuilding**, serve a `config.json` next to `index.html`:

```json
{ "apiUrl": "https://api.example.com/api/v1", "webUrl": "https://example.com" }
```

Static media (`Media.publicUrl`, e.g. school logos) is relative to the **server root**, not to `/api/v1`. The `SERVER_URL` token is derived from the API URL by dropping `/api/v1` (a relative `/api/v1` means same origin); set `"serverUrl"` in `config.json` to override it. Inject `SERVER_URL` (or use `MediaService.publicUrl()`) to build image URLs.

It is fetched at bootstrap; if it is missing or invalid the build-time default applies. In `ng serve`, put it in `public/config.json` (do not commit it).

## Password recovery

The login page links to the public web app's recovery journey in the selected language (`/fr/forgot-password` or `/en/forgot-password`), shared by all roles. `webUrl` in `config.json` selects that app's root URL; it must be an absolute HTTP(S) URL without credentials, query or fragment. The development default is `http://localhost:4200`. Docker renders `BO_WEB_URL` into the runtime config; production Compose sets it to `https://${DOMAIN}`, independently of the backoffice's `BO_DOMAIN`. Custom deployments must set it to their public web URL.

## Deploying

Serve `dist/backoffice/browser` as static files with a fallback to `index.html` for unknown paths (SPA routing). The API must allow this origin in CORS.

## Forum page

`/forum` (menu « Forum ») is the moderation queue of the public forum, served by `ForumAdminService` (`/api/v1/admin/forum`). Tabs Ouverts / Traités / Rejetés list the reports, 10 per page, newest first. Each card shows the reason, the reporter's first name, the reported excerpt **and** the current excerpt, with a warning when the message changed since the report. Actions: Masquer/Démasquer, Verrouiller/Déverrouiller (threads), Supprimer (final, asks for confirmation, also removes the reports on it), Clore/Rejeter (open reports). Everything user-written (titles, excerpts, reasons, first names) is bound as text only and the admin never edits someone else's text. Known limits: no per-target report counter (the API has none) and the API does not say whether a thread is locked, so both lock buttons are offered.

## Conventions

Same rules as `apps/web/AGENTS.md` (signals, `inject()`, `OnPush`, native control flow, zoneless). Layout: `features/<area>/` pages (lazy-loaded in `app.routes.ts`, children of the `Shell` route behind `adminGuard`), `services/` one per backend resource, `shared/components/` reusable UI (`app-alert`), aliases `@services/*`, `@models/*`, `@shared/*`, `@guards/*`. Use `API_URL` (never `environment.apiUrl` directly) to build request URLs.
