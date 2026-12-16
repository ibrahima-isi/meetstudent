import { adminSessionKey, backoffice, expect, loginAdmin, loginStudent, test, web, webSessionKey } from './fixtures.mjs';

for (const app of [
  { name: 'site', origin: web, key: webSessionKey, login: loginStudent, role: 'STUDENT', other: 'SWITCH_STUDENT', destination: '/fr/profile', loginPath: '/fr/login' },
  { name: 'back-office', origin: backoffice, key: adminSessionKey, login: loginAdmin, role: 'ADMIN', other: 'SWITCH_ADMIN', destination: '/settings', loginPath: '/login' },
]) {
  test(app.name + ' • une publication refusée ne mélange pas le profil avec la session gagnante', async ({ page, context, request }) => {
    await app.login(page);
    if (app.role === 'ADMIN') {
      const admin = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), app.key);
      const promoted = await request.patch(app.origin + '/api/v1/users/' + process.env.SWITCH_ADMIN_ID + '/role', {
        headers: { Authorization: 'Bearer ' + admin.token }, data: { roleId: admin.user.role.id },
      });
      expect(promoted.status()).toBe(200);
    }
    const email = process.env[app.other + '_EMAIL'];
    const authenticated = await request.post(app.origin + '/api/v1/auth', {
      data: { username: email, password: process.env[app.other + '_PASSWORD'] },
    });
    expect(authenticated.status()).toBe(200);
    const issued = await authenticated.json();
    const profile = await request.get(app.origin + '/api/v1/users/email?email=' + encodeURIComponent(email), {
      headers: { Authorization: 'Bearer ' + issued.accessToken },
    });
    expect(profile.status()).toBe(200);
    const winner = { user: await profile.json(), token: issued.accessToken, refreshToken: issued.refreshToken, sessionId: 'winning-session' };
    await page.goto(app.origin + app.loginPath);
    await page.evaluate(({ key, winner }) => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (target, value) {
        if (this === localStorage && target === key) {
          Storage.prototype.setItem = write;
          write.call(this, key, JSON.stringify(winner));
          throw new DOMException('Quota', 'QuotaExceededError');
        }
        return write.call(this, target, value);
      };
    }, { key: app.key, winner });
    await page.getByLabel('Adresse e-mail').fill(process.env[app.role + '_EMAIL']);
    await page.locator('#password').fill(process.env[app.role + '_PASSWORD']);
    await page.locator('button[type=submit]').click();
    await expect(page.getByText('Le compte a changé. Continuer avec le nouveau compte ?')).toBeVisible();
    expect(await page.evaluate(({ key, winner }) => {
      const current = JSON.parse(localStorage.getItem(key));
      return current?.user.id === winner.user.id && current.token === winner.token &&
        current.refreshToken === winner.refreshToken && current.sessionId === winner.sessionId;
    }, { key: app.key, winner })).toBe(true);
    const fresh = await context.newPage();
    await fresh.goto(app.origin + app.destination);
    await expect(fresh.getByText('Aminata Fall', { exact: true }).first()).toBeVisible();
  });
}
