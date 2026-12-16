import { randomUUID } from 'node:crypto';
import { backoffice, expect, loginAdmin, loginStudent, test, web } from './fixtures.mjs';

const refused = { status: 401, json: {} };
const refresh = '**/api/v1/auth/refresh';
const site = {
  name: 'site', login: loginStudent, url: web + '/fr/profile',
  read: '**/api/v1/media/mine', ready: 'input[type=file]', secret: 'refresh_token',
};
const admin = {
  name: 'back-office', login: loginAdmin, url: backoffice + '/moderation',
  read: '**/api/v1/media?*', ready: '[data-empty], [data-row]', secret: 'auth_refresh_token',
};

async function twoTabs(page, app) {
  await app.login(page);
  const other = await page.context().newPage();
  await Promise.all([page, other].map(async tab => {
    await tab.goto(app.url);
    await expect(tab.locator(app.ready).first()).toBeAttached();
  }));
  return other;
}

async function signOut(tab, app) {
  if (app === site) await tab.locator('button.avatar').click();
  const menu = app === site ? tab.locator('#account-menu') : tab;
  await menu.getByRole('button', { name: 'Se déconnecter' }).click();
}

for (const app of [site, admin]) {
  test(app.name + ' • une réponse de rotation tardive ne rouvre pas la session fermée', async ({ page, context, request }) => {
    const other = await twoTabs(page, app);
    const waiting = Promise.withResolvers();
    await page.route(app.read, route => route.fulfill(refused), { times: 1 });
    await page.route(refresh, async route => waiting.resolve({ route, response: await route.fetch() }));
    await page.reload();
    const { route, response } = await waiting.promise;
    expect(response.ok()).toBe(true);
    const { accessToken, refreshToken } = await response.json();
    const read = () => request.get(new URL('/api/v1/media/mine', response.url()).href, {
      headers: { Authorization: 'Bearer ' + accessToken },
    });
    expect((await read()).status()).toBe(200);
    const closed = context.waitForEvent('response', res => res.url().endsWith('/auth/logout'));
    await signOut(other, app);
    expect((await closed).status()).toBe(204);
    await route.fulfill({ response });
    // Wait for the intercepted request itself, then for the client to finish
    // processing the response before checking both tabs.
    expect((await route.request().response())?.ok()).toBe(true);
    await expect.poll(() => page.evaluate(async () => (await navigator.locks.query()).held.length)).toBe(0);
    expect((await read()).status()).toBe(401);
    expect((await request.post(response.url(), { data: { refreshToken } })).status()).toBe(401);
    for (const tab of [page, other]) {
      await expect(tab).toHaveURL(/\/login/);
      expect(await tab.evaluate(key => ['auth_token', key, 'auth_user'].every(k => !localStorage.getItem(k)), app.secret)).toBe(true);
    }
  });

  test(app.name + ' • deux rechargements simultanés après expiration, une seule rotation', async ({ page, context }) => {
    const other = await twoTabs(page, app);
    const before = await page.evaluate(key => localStorage.getItem(key), app.secret);
    const calls = [];
    context.on('request', request => {
      if (/\/auth\/(refresh|logout)$/.test(request.url())) calls.push(new URL(request.url()).pathname);
    });
    // Keep the real refresh secret. The API rejects the unusable access
    // token on both reloads. Release the rotation only once both tabs wait.
    await page.evaluate(() => localStorage.setItem('auth_token', 'expired'));
    const waiting = Promise.withResolvers();
    await context.route(refresh, route => waiting.resolve(route), { times: 1 });
    const reads = [page, other].map(async tab => {
      const media = response => response.url().includes('/api/v1/media' + (app === site ? '/mine' : '?'));
      const rejected = tab.waitForResponse(response => media(response) && response.status() === 401);
      const success = tab.waitForResponse(response => media(response) && response.ok());
      await tab.reload();
      return Promise.all([rejected, success]);
    });
    const rotation = await waiting.promise;
    await expect.poll(() => page.evaluate(async () => (await navigator.locks.query()).pending.length)).toBeGreaterThan(0);
    await rotation.continue();
    await Promise.all(reads);
    expect(calls).toEqual(['/api/v1/auth/refresh']);
    const current = await page.evaluate(key => localStorage.getItem(key), app.secret);
    expect(!!current && current !== before).toBe(true);
    for (const tab of [page, other]) {
      await expect(tab).toHaveURL(app.url);
      await expect(tab.locator(app.ready).first()).toBeAttached();
    }
  });
}

test('site • hors ligne les deux onglets perdent les accès et la fermeture reste non confirmée', async ({ page, context }) => {
  const other = await twoTabs(page, site);
  await context.setOffline(true);
  await signOut(page, site);
  await expect(page.getByText(/Le serveur n’a pas confirmé la déconnexion/)).toBeVisible();
  for (const tab of [page, other]) {
    await expect(tab.locator(site.ready)).toHaveCount(0);
    expect(await tab.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('auth_') || k === 'refresh_token'))).toEqual([]);
  }
});

for (const step of ['dépôt', 'renouvellement']) {
  test(`site • panne pendant le ${step} : session conservée sans renvoi automatique du document`, async ({ page }) => {
    const diploma = await page.pdf();
    await loginStudent(page);
    await page.goto(site.url);
    const before = await page.evaluate(() => localStorage.getItem('refresh_token'));
    let uploads = 0;
    await page.route('**/api/v1/media?category=*', route => {
      uploads++;
      return step === 'dépôt' ? route.fulfill({ status: 503, json: {} }) : route.fulfill(refused);
    });
    await page.route(refresh, route => route.abort('internetdisconnected'));
    await page.locator(site.ready).setInputFiles({ name: 'prive.pdf', mimeType: 'application/pdf', buffer: diploma });
    await expect(page.getByText(/Connexion interrompue/)).toBeVisible();
    expect(await page.evaluate(value => localStorage.getItem('refresh_token') === value, before)).toBe(true);
    const reloaded = page.waitForEvent('load');
    await page.getByRole('alert').filter({ hasText: 'Connexion interrompue' }).getByRole('button', { name: 'Réessayer' }).click();
    await reloaded;
    await expect(page.locator(site.ready)).toBeAttached();
    expect(uploads).toBe(1);
  });
}

test('site • se reconnecter au même compte recharge les données sans renvoyer le dépôt', async ({ page }) => {
  const diploma = await page.pdf();
  const other = await twoTabs(page, site);
  let uploads = 0;
  await page.route('**/api/v1/media?category=*', route => {
    uploads++;
    return route.fulfill(refused);
  });
  await page.route(refresh, route => route.fulfill(refused));
  await page.locator(site.ready).setInputFiles({ name: 'prive.pdf', mimeType: 'application/pdf', buffer: diploma });
  await expect(page.getByText(/Votre session a expiré/)).toBeVisible();
  await loginStudent(other);
  await expect(page).toHaveURL(site.url);
  await expect(page.locator(site.ready)).toBeAttached();
  expect(uploads).toBe(1);
});

test('site • accepter ou refuser le changement isole le brouillon et préserve la nouvelle session', async ({ page, request }) => {
  const other = await twoTabs(page, site);
  const email = randomUUID() + '@example.test';
  const password = randomUUID();
  const created = await request.post(web + '/api/v1/users', {
    data: { firstname: 'Aminata', lastname: 'Fall', email, password, confirmedPassword: password },
  });
  expect(created.status()).toBe(201);
  const edit = page.getByRole('button', { name: 'Modifier', exact: true }).first();
  const field = page.getByTestId('profile-firstname');
  await edit.click();
  await field.fill('Brouillon');
  await other.goto(web + '/fr/login');
  await other.getByLabel('Adresse e-mail').fill(email);
  await other.locator('#password').fill(password);
  await other.locator('button[type=submit]').click();
  await expect(other).toHaveURL(web + '/fr/home');
  await expect(page.getByText('Le compte a changé. Continuer avec le nouveau compte ?')).toBeVisible();
  await expect(field).toHaveCount(0);
  await page.getByRole('link', { name: 'Continuer avec le nouveau compte' }).click();
  await expect(page).toHaveURL(web + '/fr/home');
  await page.goto(site.url);
  await edit.click();
  await expect(field).toHaveValue('Aminata');
  await loginStudent(other);
  await page.getByRole('button', { name: 'Refuser' }).click();
  await expect(page.getByRole('button', { name: 'Fermer cet onglet' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Continuer avec le nouveau compte' })).toBeVisible();
  await expect(field).toHaveCount(0);
  await expect(page.getByText(/Aminata/)).toHaveCount(0);
  await other.goto(site.url);
  await expect(other.locator(site.ready)).toBeAttached();
});
