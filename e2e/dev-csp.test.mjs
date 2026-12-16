import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { chromium } from '@playwright/test';

test('ng serve authorizes its own Vite client on server and client rendered pages', { timeout: 120_000 }, async () => {
  const web = resolve(import.meta.dirname, '../apps/web');
  const server = spawn(process.execPath, [resolve(web, 'node_modules/@angular/cli/bin/ng.js'),
    'serve', '--host', 'localhost', '--port', '0'], { cwd: web, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let browser;
  const terminate = () => {
    if (server.exitCode === null && server.signalCode === null) {
      try { process.kill(-server.pid, 'SIGTERM'); } catch (error) {
        if (error.code !== 'ESRCH') throw error;
      }
    }
  };
  const interrupt = () => {
    terminate();
    void browser?.close().catch(() => {});
  };
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  process.once('exit', terminate);
  try {
    const origin = await new Promise((resolveOrigin, reject) => {
      let output = '';
      const timeout = setTimeout(() => reject(new Error('ng serve did not start')), 90_000);
      const inspect = chunk => {
        output += chunk.toString().replace(/\x1b\[[0-9;]*m/g, '');
        const match = output.match(/http:\/\/localhost:\d+/);
        if (match) { clearTimeout(timeout); resolveOrigin(match[0]); }
      };
      server.stdout.on('data', inspect);
      server.stderr.on('data', inspect);
      server.once('error', error => { clearTimeout(timeout); reject(error); });
      server.once('exit', code => { clearTimeout(timeout); reject(new Error('ng serve exited: ' + code)); });
    });
    browser = await chromium.launch({ channel: 'chrome' });
    const page = await browser.newPage();
    await page.addInitScript(() => {
      window.cspViolations = [];
      document.addEventListener('securitypolicyviolation', event => {
        window.cspViolations.push({ directive: event.effectiveDirective, blocked: event.blockedURI });
      });
    });
    for (const path of ['/fr', '/fr/home']) {
      const response = await page.goto(origin + path);
      assert.equal(response.status(), 200);
      const policy = response.headers()['content-security-policy'];
      const nonce = policy.match(/'nonce-([^']+)'/)[1];
      const vite = page.locator('script[src="/@vite/client"]');
      assert.equal(await vite.count(), 1);
      assert.equal(await vite.evaluate(tag => tag.nonce), nonce);
      assert.deepEqual(await page.evaluate(() => window.cspViolations.filter(item =>
        item.blocked.includes('/@vite/client'))), []);
    }
  } finally {
    try {
      await browser?.close();
    } finally {
      if (server.exitCode === null && server.signalCode === null) {
        const exited = once(server, 'exit');
        terminate();
        await exited;
      }
      process.removeListener('SIGINT', interrupt);
      process.removeListener('SIGTERM', interrupt);
      process.removeListener('exit', terminate);
    }
  }
});
