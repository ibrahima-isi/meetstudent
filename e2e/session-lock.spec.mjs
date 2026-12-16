import { adminSessionKey, backoffice, expect, loginAdmin, loginStudent, restoreLegacySession,
  sessionCleared, sessionRefresh, test, web, webSessionKey } from './fixtures.mjs';

const refused = { status: 401, json: {} };
const refresh = '**/api/v1/auth/refresh';
const site = {
  name: 'site', login: loginStudent, url: web + '/fr/profile',
  read: '**/api/v1/media/mine', ready: 'input[type=file]', session: webSessionKey,
};
const admin = {
  name: 'back-office', login: loginAdmin, url: backoffice + '/moderation',
  read: '**/api/v1/media?*', ready: '[data-empty], [data-row]', session: adminSessionKey,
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
      expect(await sessionCleared(tab, app.session)).toBe(true);
    }
  });

  test(app.name + ' • deux rechargements simultanés après expiration, une seule rotation', async ({ page, context }) => {
    const other = await twoTabs(page, app);
    const before = await sessionRefresh(page, app.session);
    const calls = [];
    context.on('request', request => {
      if (/\/auth\/(refresh|logout)$/.test(request.url())) calls.push(new URL(request.url()).pathname);
    });
    // Keep the real refresh secret. The API rejects the unusable access
    // token on both reloads. Release the rotation only once both tabs wait.
    await page.evaluate(key => {
      const session = JSON.parse(localStorage.getItem(key));
      localStorage.setItem(key, JSON.stringify({ ...session, token: 'expired' }));
    }, app.session);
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
    const current = await sessionRefresh(page, app.session);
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
    expect(await sessionCleared(tab, webSessionKey)).toBe(true);
  }
});

test('site • une réponse de profil ancienne ne recrée rien après fermeture d’une session héritée', async ({ page }) => {
  await loginStudent(page);
  await restoreLegacySession(page, webSessionKey);
  await page.goto(site.url);
  const other = await page.context().newPage();
  await other.goto(site.url);
  await expect(other.locator(site.ready)).toBeAttached();
  const pending = Promise.withResolvers();
  await page.route('**/api/v1/users/*', route => {
    if (route.request().method() !== 'PATCH') return route.continue();
    pending.resolve(route);
  });
  await page.getByRole('button', { name: 'Modifier', exact: true }).first().click();
  await page.getByTestId('profile-firstname').fill('Réponse tardive');
  await page.getByTestId('profile-save').click();
  const update = await pending.promise;
  await signOut(other, site);
  await expect(page).toHaveURL(web + '/fr/login');
  const response = page.waitForResponse(item => item.url() === update.request().url() && item.request().method() === 'PATCH');
  await update.fulfill({ status: 200, json: { id: 1, firstname: 'Réponse tardive' } });
  await (await response).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
  expect(await sessionCleared(page, webSessionKey)).toBe(true);
});

test('site • un refus définitif masque le profil même si le composant de connexion ne charge pas', async ({ page, context }) => {
  await loginStudent(page);
  const active = await context.newPage();
  await active.goto(site.url);
  await expect(active.locator(site.ready)).toBeAttached();
  await active.getByRole('button', { name: 'Modifier', exact: true }).first().click();
  const field = active.getByTestId('profile-firstname');
  await field.fill('Interrompu');
  await active.route('**/*.js', route => route.abort('internetdisconnected'));
  await active.route('**/api/v1/users/*', route =>
    route.request().method() === 'PATCH' ? route.fulfill(refused) : route.continue());
  await active.route(refresh, route => route.fulfill(refused));
  await active.getByTestId('profile-save').click();
  await expect(field).toHaveCount(0);
  await expect(active.getByText('Session fermée.', { exact: true })).toBeVisible();
  expect(await sessionCleared(active, webSessionKey)).toBe(true);
});

for (const failure of ['503', 'network']) {
  test(`site • une modification interrompue directement (${failure}) attend une reprise manuelle`, async ({ page }) => {
    await loginStudent(page);
    await page.goto(site.url);
    const before = await sessionRefresh(page, webSessionKey);
    await page.getByRole('button', { name: 'Modifier', exact: true }).first().click();
    await page.getByTestId('profile-firstname').fill('Interrompu');
    let writes = 0;
    await page.route('**/api/v1/users/*', route => {
      if (route.request().method() !== 'PATCH') return route.continue();
      writes++;
      return failure === 'network' ? route.abort('internetdisconnected') : route.fulfill({ status: 503, json: {} });
    });
    await page.getByTestId('profile-save').click();
    await expect(page.getByText(/Connexion interrompue/)).toBeVisible();
    expect(await page.evaluate(({ key, expected }) => !!expected && JSON.parse(localStorage.getItem(key)).refreshToken === expected,
      { key: webSessionKey, expected: before })).toBe(true);
    const reloaded = page.waitForEvent('load');
    await page.getByRole('alert').filter({ hasText: 'Connexion interrompue' }).getByRole('button', { name: 'Réessayer' }).click();
    await reloaded;
    await expect(page.getByTestId('profile-firstname')).toBeVisible();
    expect(writes).toBe(1);
  });
}

for (const step of ['dépôt', 'renouvellement']) {
  test(`site • panne pendant le ${step} : session conservée sans renvoi automatique du document`, async ({ page }) => {
    const diploma = await page.pdf();
    await loginStudent(page);
    await page.goto(site.url);
    const before = await sessionRefresh(page, webSessionKey);
    let uploads = 0;
    await page.route('**/api/v1/media?category=*', route => {
      uploads++;
      return step === 'dépôt' ? route.fulfill({ status: 503, json: {} }) : route.fulfill(refused);
    });
    await page.route(refresh, route => route.abort('internetdisconnected'));
    await page.locator(site.ready).setInputFiles({ name: 'prive.pdf', mimeType: 'application/pdf', buffer: diploma });
    await expect(page.getByText(/Connexion interrompue/)).toBeVisible();
    expect(await page.evaluate(({ key, expected }) => !!expected && JSON.parse(localStorage.getItem(key)).refreshToken === expected,
      { key: webSessionKey, expected: before })).toBe(true);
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

test('site • accepter ou refuser le changement isole le brouillon et préserve la nouvelle session', async ({ page }) => {
  const other = await twoTabs(page, site);
  const email = process.env.SWITCH_STUDENT_EMAIL;
  const password = process.env.SWITCH_STUDENT_PASSWORD;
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
  await page.reload();
  await expect(page.getByRole('button', { name: 'Fermer cet onglet' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Continuer avec le nouveau compte' })).toBeVisible();
  await expect(field).toHaveCount(0);
  await other.goto(site.url);
  await expect(other.locator(site.ready)).toBeAttached();
  await page.getByRole('link', { name: 'Continuer avec le nouveau compte' }).click();
  await expect(page).toHaveURL(web + '/fr/home');
});
