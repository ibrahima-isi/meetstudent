import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createCredentials, redactCredentials, redactOutput, playwrightEnvironment } from './credentials.mjs';

// This file is also runnable directly, outside the redacting stack launcher.
delete process.env.DEBUG;
delete process.env.PWDEBUG;
const { chromium } = await import('@playwright/test');

test('encoded identifiers are masked in protocol diagnostics', () => {
  const credentials = { EMAIL: 'probe+mail@example.test', PASSWORD: 'probe % password' };
  const values = Object.values(credentials).flatMap(value => [value, encodeURIComponent(value)]);
  const diagnostic = values.join(' | ');
  const masked = redactCredentials(diagnostic, credentials);
  assert.equal(values.every(value => !masked.includes(value)), true);
});

test('Playwright subprocesses cannot inherit unfiltered debugging', () => {
  const environment = playwrightEnvironment({ DEBUG: 'pw:*', PWDEBUG: 'console', KEEP: 'kept' });
  assert.equal(environment.DEBUG, undefined);
  assert.equal(environment.PWDEBUG, undefined);
  assert.equal(environment.KEEP, 'kept');
});

test('real stdout and stderr hide raw and encoded credentials with debugging requested', { timeout: 30_000 }, async () => {
  const credentials = createCredentials();
  const email = credentials.SWITCH_STUDENT_EMAIL;
  const password = credentials.SWITCH_STUDENT_PASSWORD;
  const script = `
    import { chromium } from '@playwright/test';
    const email = process.env.PROBE_EMAIL, password = process.env.PROBE_PASSWORD;
    const browser = await chromium.launch({ channel: 'chrome' });
    try {
      const page = await browser.newPage();
      await page.route('https://fixture.test/**', route => route.fulfill({ contentType: 'text/html', body: '<input disabled>' }));
      await page.goto('https://fixture.test/');
      await page.evaluate(email => fetch('/api/users/email?email=' + encodeURIComponent(email)), email);
      console.error('stderr profile=' + encodeURIComponent(email));
      try { await page.locator('input').fill(password, { timeout: 100 }); }
      catch (error) { console.log('stdout ' + error.message); }
    } finally { await browser.close(); }
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
    cwd: import.meta.dirname,
    env: playwrightEnvironment({ ...process.env, DEBUG: 'pw:api,pw:protocol', PROBE_EMAIL: email, PROBE_PASSWORD: password }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    const lines = [];
    const drained = redactOutput([child.stdout, child.stderr], credentials, line => lines.push(line));
    const [status] = await once(child, 'exit');
    await drained;
    assert.equal(status, 0);
    const output = lines.join('\n');
    assert.equal([email, password, encodeURIComponent(email)].every(value => !output.includes(value)), true);
    assert.equal(output.includes('stderr profile=[redacted]'), true);
    assert.equal(output.includes('stdout '), true);
    assert.equal(output.includes('fill("[redacted]")'), true);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
  }
});

test('all accounts used by the journeys are generated centrally and masked', () => {
  const credentials = createCredentials();
  for (const role of ['ADMIN', 'STUDENT', 'SWITCH_ADMIN', 'SWITCH_STUDENT']) {
    assert.equal(typeof credentials[role + '_EMAIL'], 'string', role + ' email is generated');
    assert.equal(typeof credentials[role + '_PASSWORD'], 'string', role + ' password is generated');
  }
  assert.equal(new Set(Object.values(credentials)).size, 8);
  const line = Object.values(credentials).join(' ');
  assert.equal(redactCredentials(line, credentials) === Array(8).fill('[redacted]').join(' '), true);
});

test('a real Playwright fill failure cannot expose a secondary account password', async () => {
  const credentials = createCredentials();
  assert.equal(typeof credentials.SWITCH_STUDENT_PASSWORD, 'string');
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    await page.setContent('<input disabled>');
    let diagnostic;
    try {
      await page.locator('input').fill(credentials.SWITCH_STUDENT_PASSWORD, { timeout: 100 });
    } catch (error) {
      diagnostic = error.message;
    }
    assert.equal(typeof diagnostic, 'string');
    assert.equal(diagnostic.includes(credentials.SWITCH_STUDENT_PASSWORD), true);
    const safe = redactCredentials(diagnostic, credentials);
    assert.equal(safe.includes(credentials.SWITCH_STUDENT_PASSWORD), false);
    assert.equal(safe.includes('[redacted]'), true);
  } finally {
    await browser.close();
  }
});
