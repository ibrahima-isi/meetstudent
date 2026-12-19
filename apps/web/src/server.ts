import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import express from 'express';
import { randomBytes } from 'node:crypto';
import { isDevMode } from '@angular/core';
import { join } from 'node:path';
import { environment } from './environments/environment';
import {
  applyServerEnvironment,
  isBackendPath,
  readAllowedHosts,
  TRUSTED_PROXY_HEADERS,
} from './environments/server-environment';

/**
 * Applies the override to *this* bundle's copy of `environment`, for anything
 * read here rather than inside the application.
 *
 * It is not what makes the application's services see it: the build emits
 * `environment.ts` into two chunks, so `app.config.server.ts` applies the same
 * override to the copy they actually import. Changing one without the other
 * leaves server-side requests pointing at `localhost`.
 */
applyServerEnvironment(environment, process.env);

const browserDistFolder = join(import.meta.dirname, '../browser');

const app = express();
const angularApp = new AngularNodeAppEngine({
  allowedHosts: readAllowedHosts(process.env),
  trustProxyHeaders: TRUSTED_PROXY_HEADERS,
});

/**
 * API paths are not pages. Reaching this server with one means nothing in front
 * routes `/api` and `/uploads` to the API (see `isBackendPath`).
 */
app.use((req, res, next) => {
  if (!isBackendPath(req.path)) {
    next();
    return;
  }
  res
    .status(404)
    .type('text/plain')
    .send('Not served here: /api and /uploads belong to the API. Check the reverse proxy in front of the web server.');
});

/**
 * Never serve the raw client shell as an asset. Express decodes route
 * parameters, so encoded file extensions are covered too.
 */
app.get<{ path: string[] }>('/*path', (req, res, next) => {
  if (/\.html?(?:\/|$)/i.test(req.params.path.join('/'))) {
    res.sendStatus(404);
    return;
  }
  next();
});

app.use(
  express.static(browserDistFolder, {
    maxAge: '1y',
    index: false,
    redirect: false,
  }),
);

/**
 * Handle all other requests by rendering the Angular application.
 */
app.use(async (req, res, next) => {
  const nonce = randomBytes(18).toString('base64');
  const context = { nonce, rendered: false };
  let response = await angularApp.handle(req, context);
  if (!response) return next();

  if (/^\/(fr|en)\/auth\/callback\//.test(req.path)) {
    res.set('Referrer-Policy', 'no-referrer');
  }
  res.set('Cache-Control', 'no-store');
  res.set('Content-Security-Policy', [
    "default-src 'self'",
    `script-src 'nonce-${nonce}' 'strict-dynamic'`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "report-uri /api/v1/csp-report",
  ].join('; '));

  // Client-only routes skip Angular bootstrap and return the CLI's static
  // index.csr.html. Never substitute markers in a server-rendered document.
  if (!context.rendered && response.headers.get('content-type')?.startsWith('text/html')) {
    const shell = await response.text();
    const html = shell.replaceAll(/(\s(?:ngcsp)?nonce=)"APP_NONCE"/gi, `$1"${nonce}"`);
    response = new Response(html, response);
  }
  if (isDevMode() && response.headers.get('content-type')?.startsWith('text/html')) {
    // The CLI inserts its trusted client before SSR. Keep this exception exact
    // and development-only; never authorize arbitrary scripts in rendered HTML.
    const html = (await response.text()).replace(
      '<script type="module" src="/@vite/client"></script>',
      `<script type="module" src="/@vite/client" nonce="${nonce}"></script>`,
    );
    response = new Response(html, response);
  }
  return writeResponseToNodeResponse(response, res);
});

/**
 * Start the server if this module is the main entry point, or it is ran via PM2.
 * The server listens on the port defined by the `PORT` environment variable, or defaults to 4000.
 */
if (isMainModule(import.meta.url) || process.env['pm_id']) {
  const port = process.env['PORT'] || 4000;
  app.listen(port, (error) => {
    if (error) {
      throw error;
    }

    console.log(`Node Express server listening on http://localhost:${port}`);
  });
}

/**
 * Request handler used by the Angular CLI (for dev-server and during build) or Firebase Cloud Functions.
 */
export const reqHandler = createNodeRequestHandler(app);
