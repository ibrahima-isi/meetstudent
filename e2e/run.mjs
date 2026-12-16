import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { createCredentials, redactOutput, playwrightEnvironment } from './credentials.mjs';

// The launcher itself loads Express and SSR outside the child-output filter.
delete process.env.DEBUG;
delete process.env.PWDEBUG;

// Reuse the web server's own Express dependency.
const express = createRequire(resolve('../apps/web/package.json'))('express');
const host = '127.0.0.1';
const secret = () => randomBytes(24).toString('hex');
const credentials = createCredentials();
const directory = mkdtempSync(resolve(tmpdir(), 'meetstudent-e2e-'));
const servers = [];
const abort = new AbortController();
let container, api, tests;

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    abort.abort();
    tests?.kill('SIGINT');
  });
}

function docker(...args) {
  return execFileSync('docker', args, { encoding: 'utf8' }).trim();
}

async function postgres(password) {
  container = execFileSync('docker', [
    'run', '-d', '--rm', '-p', host + '::5432', '-e', 'POSTGRES_PASSWORD', 'postgres:18-alpine',
  ], { env: { ...process.env, POSTGRES_PASSWORD: password }, encoding: 'utf8' }).trim();
  for (let attempt = 0; attempt < 60; attempt++) {
    abort.signal.throwIfAborted();
    try {
      docker('exec', container, 'pg_isready', '-h', host, '-U', 'postgres');
      return 'jdbc:postgresql://' + docker('port', container, '5432/tcp') + '/postgres';
    } catch {
      await sleep(500);
    }
  }
  throw new Error('PostgreSQL did not become ready');
}

async function listen(app) {
  const server = app.listen(0, host);
  servers.push(server);
  await once(server, 'listening');
  return 'http://' + host + ':' + server.address().port;
}

async function startApi(web, backoffice) {
  const password = secret();
  const url = await postgres(password);
  api = spawn('java', [
    '-jar', resolve('../apps/api/target/meetstudent.jar'),
    '--logging.level.org.springframework.boot.web.embedded.tomcat.TomcatWebServer=INFO',
  ], {
    cwd: directory, stdio: ['ignore', 'pipe', 'ignore'],
    // Never inherit a developer's database, media or mail settings.
    env: {
      PATH: process.env.PATH, JAVA_HOME: process.env.JAVA_HOME,
      SPRING_PROFILES_ACTIVE: 'prod', SERVER_ADDRESS: host, SERVER_PORT: '0',
      SPRING_DATASOURCE_URL: url, SPRING_DATASOURCE_USERNAME: 'postgres',
      SPRING_DATASOURCE_PASSWORD: password, JWT_SECRET_KEY: secret(),
      ADMIN_EMAIL: credentials.ADMIN_EMAIL, ADMIN_PASSWORD: credentials.ADMIN_PASSWORD,
      CORS_ALLOWED_ORIGINS: [web, backoffice].join(','),
    },
  });
  const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(90_000)]);
  const lines = createInterface({ input: api.stdout, signal });
  // Let Tomcat bind an ephemeral port itself. Never print application logs or credentials.
  for await (const line of lines) {
    const match = line.match(/Tomcat started on port (\d+)/);
    if (match) {
      api.stdout.resume();
      return 'http://' + host + ':' + match[1];
    }
  }
  throw new Error('Production API failed to start');
}

function gateway(origin) {
  return (req, res, next) => {
    if (!/^\/(api|uploads)(\/|$)/.test(req.path)) return next();
    const upstream = request(origin + req.url, { method: req.method, headers: req.headers }, response => {
      res.writeHead(response.statusCode, response.headers);
      response.pipe(res);
    });
    upstream.on('error', () => res.writeHead(502).end());
    req.pipe(upstream);
  };
}

async function run() {
  const site = express();
  const admin = express();
  const web = await listen(site);
  const backoffice = await listen(admin);
  const origin = await startApi(web, backoffice);
  // Create once per stack, so retries and --repeat-each reuse the same test accounts.
  let switchAdminId;
  for (const role of ['STUDENT', 'SWITCH_STUDENT', 'SWITCH_ADMIN']) {
    const created = await fetch(origin + '/api/v1/users', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        firstname: role === 'STUDENT' ? 'Awa' : 'Aminata',
        lastname: role === 'STUDENT' ? 'Ndiaye' : 'Fall', email: credentials[role + '_EMAIL'],
        password: credentials[role + '_PASSWORD'], confirmedPassword: credentials[role + '_PASSWORD'],
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (created.status !== 201) throw new Error(role + ' registration returned ' + created.status);
    if (role === 'SWITCH_ADMIN') switchAdminId = String((await created.json()).id);
  }

  process.env.API_URL = origin + '/api/v1';
  process.env.SERVER_URL = origin;
  process.env.ALLOWED_HOSTS = host;
  const { reqHandler } = await import('../apps/web/dist/frontend/server/server.mjs');
  site.use(gateway(origin), reqHandler);
  const root = resolve('../apps/backoffice/dist/backoffice/browser');
  admin.use(gateway(origin));
  admin.get('/config.json', (_, res) => res.json({ apiUrl: '/api/v1', webUrl: web }));
  admin.use(express.static(root));
  admin.get('/{*path}', (_, res) => res.sendFile('index.html', { root }));

  abort.signal.throwIfAborted();
  console.log('Web', web, 'Back-office', backoffice, 'API', origin);
  tests = spawn(process.execPath, [
    'node_modules/@playwright/test/cli.js', 'test', ...process.argv.slice(2),
    '--output', resolve(directory, 'results'),
  ], {
    env: playwrightEnvironment({ ...process.env, ...credentials, SWITCH_ADMIN_ID: switchAdminId, E2E_WEB: web, E2E_BACKOFFICE: backoffice }),
  });
  // Even a failing fill() may include its argument in Playwright's diagnostics.
  const output = redactOutput([tests.stdout, tests.stderr], credentials, line => console.log(line));
  const [status] = await once(tests, 'exit');
  await output;
  process.exitCode = status ?? 1;
}

try {
  await run();
} finally {
  for (const server of servers) {
    server.close();
    server.closeAllConnections();
  }
  try {
    if (api?.kill()) await once(api, 'exit');
  } finally {
    rmSync(directory, { recursive: true, force: true });
    if (container) docker('rm', '-f', container);
  }
}
