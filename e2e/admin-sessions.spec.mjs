import { randomUUID } from 'node:crypto';
import { backoffice, expect, loginAdmin, test } from './fixtures.mjs';

const media = '**/api/v1/media?*';
const logout = '**/api/v1/auth/logout';
const refresh = '**/api/v1/auth/refresh';
const refused = { status: 401, json: {} };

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
    expect(await tab.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('auth_')))).toEqual([]);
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
  const email = randomUUID() + '@example.test';
  const password = randomUUID();
  const users = backoffice + '/api/v1/users';
  const created = await request.post(users, {
    data: { firstname: 'Aminata', lastname: 'Fall', email, password, confirmedPassword: password },
  });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  const admin = await page.evaluate(() => ({
    roleId: JSON.parse(localStorage.getItem('auth_user')).role.id,
    token: localStorage.getItem('auth_token'),
  }));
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
  await other.reload();
  await expect(other.locator('[data-empty], [data-row]').first()).toBeVisible();
});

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
