import { adminSessionKey, backoffice, expect, loginAdmin, restoreLegacySession, sessionCleared, sessionRefresh, test } from './fixtures.mjs';

const media = '**/api/v1/media?*';
const logout = '**/api/v1/auth/logout';
const refresh = '**/api/v1/auth/refresh';
const refused = { status: 401, json: {} };

test('un ancien login en attente ne rouvre pas une session héritée fermée ailleurs', async ({ page, context }) => {
  await loginAdmin(page);
  await restoreLegacySession(page, adminSessionKey);
  await page.goto(backoffice + '/moderation');
  const other = await context.newPage();
  await other.goto(backoffice + '/moderation');
  await expect(other.locator('[data-empty], [data-row]').first()).toBeVisible();
  const waiting = Promise.withResolvers();
  await page.route('**/api/v1/users/email?*', async route => {
    waiting.resolve({ route, response: await route.fetch() });
  });
  await page.goto(backoffice + '/login');
  await page.getByLabel('Adresse e-mail').fill(process.env.ADMIN_EMAIL);
  await page.locator('#password').fill(process.env.ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  const pending = await waiting.promise;
  expect(pending.response.status()).toBe(200);
  const profile = await pending.response.json();
  expect(profile.role?.name === 'ROLE_ADMIN' && profile.email === process.env.ADMIN_EMAIL).toBe(true);
  const closed = other.waitForResponse(response => response.url().endsWith('/auth/logout'));
  await other.getByRole('button', { name: 'Se déconnecter' }).click();
  expect((await closed).status()).toBe(204);
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
  await pending.route.fulfill({ response: pending.response });
  await (await pending.route.request().response()).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
  expect(await sessionCleared(page, adminSessionKey)).toBe(true);
  await expect(page).toHaveURL(backoffice + '/login');
});

async function twoTabs(page) {
  await loginAdmin(page);
  const other = await page.context().newPage();
  await other.goto(backoffice + '/moderation');
  for (const tab of [page, other]) await expect(tab.locator('[data-empty], [data-row]').first()).toBeVisible();
  return other;
}

test('une seule rotation suffit aussi pour la lecture déjà partie du deuxième onglet', async ({ page, context }) => {
  const other = await twoTabs(page);
  const auth = [];
  context.on('request', request => {
    if (request.url().includes('/auth/')) auth.push(new URL(request.url()).pathname);
  });

  const waiting = Promise.withResolvers();
  await other.route(media, route => waiting.resolve(route), { times: 1 });
  await other.getByRole('tab', { name: 'Rejeté' }).click();
  const delayed = await waiting.promise;

  await page.route(media, route => route.fulfill(refused), { times: 1 });
  const rotated = page.waitForResponse(res => res.url().includes('/media?') && res.ok());
  await page.getByRole('tab', { name: 'Rejeté' }).click();
  await rotated;
  const retried = other.waitForResponse(res => res.url().includes('/media?') && res.ok());
  await delayed.fulfill(refused);
  await retried;
  expect(auth).toEqual(['/api/v1/auth/refresh']);
  for (const tab of [page, other]) await expect(tab.locator('[data-empty]')).toBeVisible();
});

test('la déconnexion hors ligne ferme les deux onglets et prévient sans garder les accès', async ({ page }) => {
  const other = await twoTabs(page);
  await page.route(logout, route => route.abort('internetdisconnected'));
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page.getByRole('alert')).toContainText('Le serveur n’a pas confirmé la déconnexion');
  for (const tab of [page, other]) {
    await expect(tab.getByRole('button', { name: 'Se connecter' })).toBeVisible();
    expect(await sessionCleared(tab, adminSessionKey)).toBe(true);
  }
});

test('sans réseau et sans page de connexion en cache, aucun onglet ne montre encore les données', async ({ page, context }) => {
  const other = await twoTabs(page);
  await context.setOffline(true);
  await other.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(other.getByRole('alert')).toContainText('Le serveur n’a pas confirmé la déconnexion');
  for (const tab of [page, other]) {
    await expect(tab.getByRole('heading', { name: 'Modération' })).toHaveCount(0);
  }
});

test('accepter ou refuser le changement ne transfère pas le brouillon et préserve la nouvelle session', async ({ page, request }) => {
  const other = await twoTabs(page);
  const email = process.env.SWITCH_ADMIN_EMAIL;
  const password = process.env.SWITCH_ADMIN_PASSWORD;
  const users = backoffice + '/api/v1/users';
  const id = Number(process.env.SWITCH_ADMIN_ID);
  expect(Number.isInteger(id) && id > 0).toBe(true);
  const admin = await page.evaluate(key => {
    const session = JSON.parse(localStorage.getItem(key));
    return { roleId: session.user.role.id, token: session.token };
  }, adminSessionKey);
  const role = await request.patch(users + '/' + id + '/role', {
    headers: { Authorization: 'Bearer ' + admin.token }, data: { roleId: admin.roleId },
  });
  expect(role.status()).toBe(200);

  await page.goto(backoffice + '/settings');
  const field = page.locator('#settings-contactEmail');
  await field.fill('prive@example.test');
  await other.goto(backoffice + '/login');
  await other.getByLabel('Adresse e-mail').fill(email);
  await other.locator('#password').fill(password);
  await other.getByRole('button', { name: 'Se connecter' }).click();
  await expect(other.getByText('Aminata Fall')).toBeVisible();
  await expect(page.getByText('Le compte a changé. Continuer avec le nouveau compte ?')).toBeVisible();
  await expect(field).toHaveCount(0);
  await page.getByRole('button', { name: 'Continuer avec le nouveau compte' }).click();
  await expect(page.getByText('Aminata Fall')).toBeVisible();
  await page.goto(backoffice + '/settings');
  await expect(field).toBeVisible();
  await expect(field).not.toHaveValue('prive@example.test');

  await loginAdmin(other);
  await page.getByRole('button', { name: 'Refuser' }).click();
  await expect(page.getByRole('button', { name: 'Fermer cet onglet' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continuer avec le nouveau compte' })).toBeVisible();
  await expect(field).toHaveCount(0);
  await expect(page.getByText('Aminata Fall')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Fermer cet onglet' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continuer avec le nouveau compte' })).toBeVisible();
  await expect(field).toHaveCount(0);
  await other.reload();
  await expect(other.locator('[data-empty], [data-row]').first()).toBeVisible();
  await page.getByRole('button', { name: 'Continuer avec le nouveau compte' }).click();
  await expect(page.locator('[data-empty], [data-row]').first()).toBeVisible();
});

test('un refus définitif masque les données même si la page de connexion ne peut pas charger', async ({ page, context }) => {
  await loginAdmin(page);
  const active = await context.newPage();
  await active.goto(backoffice + '/settings');
  const field = active.locator('#settings-contactEmail');
  await expect(field).toBeVisible();
  await active.route('**/*.js', route => route.abort('internetdisconnected'));
  await active.route('**/api/v1/site-settings', route =>
    route.request().method() === 'PATCH' ? route.fulfill(refused) : route.continue());
  await active.route(refresh, route => route.fulfill(refused));
  await field.fill('interrompu@example.test');
  await active.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(field).toHaveCount(0);
  await expect(active.getByText('Session fermée.', { exact: true })).toBeVisible();
  expect(await sessionCleared(active, adminSessionKey)).toBe(true);
});

for (const failure of ['503', 'network']) {
  test(`une interruption directe ${failure} conserve la session sans renvoyer la modification`, async ({ page }) => {
    await loginAdmin(page);
    await page.goto(backoffice + '/settings');
    const field = page.locator('#settings-contactEmail');
    await expect(field).toBeVisible();
    const initial = await field.inputValue();
    const before = await sessionRefresh(page, adminSessionKey);
    let writes = 0;
    await page.route('**/api/v1/site-settings', route => {
      if (route.request().method() !== 'PATCH') return route.continue();
      writes++;
      return failure === 'network' ? route.abort('internetdisconnected') : route.fulfill({ status: 503, json: {} });
    });
    await field.fill('interrompu@example.test');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByText(/Connexion interrompue/)).toBeVisible();
    expect(await page.evaluate(({ key, expected }) => !!expected && JSON.parse(localStorage.getItem(key)).refreshToken === expected,
      { key: adminSessionKey, expected: before })).toBe(true);
    const reloaded = page.waitForEvent('load');
    await page.getByRole('button', { name: 'Réessayer' }).click();
    await reloaded;
    await expect(field).toHaveValue(initial);
    expect(writes).toBe(1);
  });
}

test('une panne de renouvellement conserve la session et Réessayer ne rejoue pas une modification', async ({ page }) => {
  await loginAdmin(page);
  await page.goto(backoffice + '/settings');
  const field = page.locator('#settings-contactEmail');
  await expect(field).toBeVisible();
  const initial = await field.inputValue();
  let writes = 0;
  await page.route('**/api/v1/site-settings', route => {
    if (route.request().method() !== 'PATCH') return route.continue();
    writes++;
    return route.fulfill(refused);
  });
  await page.route(refresh, route => route.abort('internetdisconnected'));
  await field.fill('brouillon@example.test');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText(/Connexion interrompue/)).toBeVisible();
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(field).toHaveValue(initial);
  expect(writes).toBe(1);
});

test('une nouvelle connexion au même compte après expiration recharge la page sans renvoyer le brouillon', async ({ page }) => {
  const other = await twoTabs(page);
  await page.goto(backoffice + '/settings');
  const email = page.locator('#settings-contactEmail');
  await expect(email).toBeVisible();
  const initial = await email.inputValue();
  await email.fill('brouillon@example.test');
  let writes = 0;
  await page.route('**/api/v1/site-settings', route => {
    if (route.request().method() !== 'PATCH') return route.continue();
    writes++;
    return route.fulfill(refused);
  });
  await page.route(refresh, route => route.fulfill(refused));
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText(/Votre session a expiré/)).toBeVisible();
  await loginAdmin(other);
  await expect(email).toHaveValue(initial);
  expect(writes).toBe(1);
});
