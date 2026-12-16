import { expect, test, web, loginStudent } from './fixtures.mjs';

test('SSR sends a fresh enforcing nonce on every document including client-rendered routes', async ({ request }) => {
  const nonces = new Set();
  for (const path of ['/fr', '/fr', '/fr/home']) {
    const response = await request.get(web + path);
    expect(response.status()).toBe(200);
    const policy = response.headers()['content-security-policy'];
    expect(policy).toMatch(/script-src 'nonce-[A-Za-z0-9+/]{22,}={0,2}' 'strict-dynamic'/);
    expect(policy).toContain("connect-src 'self'");
    expect(policy).toContain("object-src 'none'");
    const nonce = policy.match(/'nonce-([^']+)'/)[1];
    expect(nonces.has(nonce)).toBe(false);
    nonces.add(nonce);
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("style-src 'self' 'nonce-" + nonce + "'");
    expect(policy).not.toContain("'unsafe-inline'");
    expect(response.headers()['cache-control']).toContain('no-store');
    const html = await response.text();
    expect(html).toMatch(new RegExp('<app-root[^>]*ngcspnonce="' + nonce.replaceAll('+', '\\+') + '"', 'i'));
    if (path === '/fr') {
      expect(html).toContain('ng-server-context="ssr"');
      expect(html).toContain('window.__jsaction_bootstrap(');
    }
    const tags = html.match(/<(?:script|style)\b[^>]*>/gi);
    for (const tag of tags) {
      // Angular's inert JSON transfer state is data, never executable.
      if (!tag.includes('type="application/json"')) expect(tag).toContain('nonce="' + nonce + '"');
    }
  }
});

test('the static file server never exposes the raw Angular shell', async ({ request }) => {
  for (const path of ['/index.csr.html', '/index.csr%2Ehtml', '/index.csr.html%2F.']) {
    expect((await request.get(web + path)).status()).toBe(404);
  }
});

test('landing, catalogue, contact, sign-in and forum work without CSP violations', async ({ page }) => {
  const violations = [];
  await page.exposeFunction('recordViolation', (path, directive, blocked) => {
    violations.push({ path, directive, blocked });
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', event => {
      window.recordViolation(location.pathname, event.effectiveDirective, event.blockedURI);
    });
  });
  await page.goto(web + '/fr');
  await expect(page.locator('.hero-register.hydrated')).toBeVisible();
  await page.locator('#hero-search').press('Enter');
  await expect(page).toHaveURL(web + '/fr/schools');
  await expect(page.locator('input[maxlength="50"]')).toBeVisible();
  await page.goto(web + '/fr/schools');
  await expect(page.locator('input[maxlength="50"]')).toBeVisible();
  await page.goto(web + '/fr/contact');
  await expect(page.locator('#contact-website')).toBeAttached();
  await loginStudent(page);
  await page.goto(web + '/fr/forum');
  await page.getByTestId('forum-new').click();
  await expect(page.locator('app-forum-composer')).toBeVisible();
  expect(violations).toEqual([]);
});

test('Chrome blocks an injected inline script and delivers its report', async ({ page }) => {
  await page.route(web + '/fr', async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace('</head>', '<script>window.injected = true</script></head>');
    await route.fulfill({ response, body });
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', event => {
      window.violation = [event.effectiveDirective, event.disposition, event.blockedURI];
    });
  });
  const reported = page.waitForResponse(web + '/api/v1/csp-report', { timeout: 10000 });
  await page.goto(web + '/fr');
  await expect(page.locator('.hero-register.hydrated')).toBeVisible();
  expect(await page.evaluate(() => window.injected)).toBeUndefined();
  expect(await page.evaluate(() => window.violation)).toEqual(['script-src-elem', 'enforce', 'inline']);
  const response = await reported;
  expect(response.request().postDataJSON()['csp-report']).toMatchObject({
    'blocked-uri': 'inline',
    'effective-directive': 'script-src-elem',
    disposition: 'enforce',
  });
  expect(response.status()).toBe(204);
});
