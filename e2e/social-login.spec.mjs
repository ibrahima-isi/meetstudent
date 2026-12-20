import { expect, test, web, sessionCleared, webSessionKey } from './fixtures.mjs';

// Only the provider exchange is simulated. Use the real web callback and session storage.
async function providerRedirect(page, provider, lang, query) {
  const state = crypto.randomUUID();
  const verifier = crypto.randomUUID();
  const url = 'https://provider.example.test/authorize';
  await page.route('**/auth/social/providers', route => route.fulfill({ json: [provider] }));
  await page.route('**/auth/social/start', route => {
    expect(route.request().postDataJSON()).toEqual({ provider, lang, purpose: 'login' });
    return route.fulfill({ json: { url, state, verifier } });
  });
  await page.route(url, route => route.fulfill({
    status: 302,
    headers: { location: web + '/' + lang + '/auth/callback/' + provider + '?state=' + state + '&' + query },
  }));
  return { provider, state, verifier };
}

test('Microsoft cancellation keeps the password form usable and removes callback parameters', async ({ page }) => {
  await providerRedirect(page, 'microsoft', 'en', 'error=access_denied');
  let exchanges = 0;
  page.on('request', request => {
    if (request.url().endsWith('/social/exchange')) exchanges++;
  });
  await page.goto(web + '/en/login');
  await page.getByRole('button', { name: 'Continue with Microsoft' }).click();
  await expect(page.getByText('Sign-in cancelled.')).toBeVisible();
  await expect(page).toHaveURL(web + '/en/login');
  await expect(page.locator('#password')).toBeEditable();
  expect(exchanges).toBe(0);
  expect(await sessionCleared(page, webSessionKey)).toBe(true);
});

test('new Google identity opens registration without creating a session', async ({ page }) => {
  const expected = await providerRedirect(page, 'google', 'fr', 'code=sample');
  await page.route('**/auth/social/exchange', route => {
    expect(route.request().postDataJSON()).toEqual({ ...expected, code: 'sample' });
    return route.fulfill({ json: { status: 'register', email: 'student@example.test', proof: 'pending' } });
  });
  await page.goto(web + '/fr/login');
  await page.getByRole('button', { name: 'Continuer avec Google' }).click();
  await expect(page).toHaveURL(web + '/fr/register');
  await expect(page.locator('#email')).toHaveValue('student@example.test');
  expect(await sessionCleared(page, webSessionKey)).toBe(true);
});

test('returning Microsoft identity opens the real student profile with a complete session', async ({ page, request }) => {
  await providerRedirect(page, 'microsoft', 'fr', 'code=sample');
  const response = await request.post(web + '/api/v1/auth', {
    data: { username: process.env.STUDENT_EMAIL, password: process.env.STUDENT_PASSWORD },
  });
  expect(response.ok()).toBe(true);
  const tokens = await response.json();
  await page.route('**/auth/social/exchange', route => route.fulfill({
    json: { ...tokens, status: 'authenticated', email: process.env.STUDENT_EMAIL },
  }));
  await page.goto(web + '/fr/login');
  await page.getByRole('button', { name: 'Continuer avec Microsoft' }).click();
  await expect(page).toHaveURL(web + '/fr/home');
  await page.reload();
  await expect(page).toHaveURL(web + '/fr/home');
  expect(await sessionCleared(page, webSessionKey)).toBe(false);
});
