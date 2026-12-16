import { expect, test } from '@playwright/test';

export { test, expect };
export const web = process.env.E2E_WEB;
export const backoffice = process.env.E2E_BACKOFFICE;
export const webSessionKey = 'meetstudent:web:session';
export const adminSessionKey = 'meetstudent:backoffice:session';

export function sessionRefresh(page, key) {
  return page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null')?.refreshToken ?? null, key);
}

export function sessionCleared(page, key) {
  return page.evaluate(key => localStorage.getItem(key) === null &&
    ['auth_user', 'auth_token', 'refresh_token', 'auth_refresh_token', 'auth_session_id']
      .every(old => localStorage.getItem(old) === null), key);
}

export async function restoreLegacySession(page, key) {
  await page.evaluate(key => {
    const session = JSON.parse(localStorage.getItem(key));
    localStorage.setItem('auth_user', JSON.stringify(session.user));
    localStorage.setItem('auth_token', session.token);
    localStorage.setItem(key.includes(':web:') ? 'refresh_token' : 'auth_refresh_token', session.refreshToken);
    localStorage.removeItem('auth_session_id');
    localStorage.removeItem(key);
    localStorage.removeItem(key + ':migrated');
  }, key);
}

async function signIn(page, url, role, destination) {
  await page.goto(url);
  await page.getByLabel('Adresse e-mail').fill(process.env[role + '_EMAIL']);
  await page.locator('#password').fill(process.env[role + '_PASSWORD']);
  await page.locator('button[type=submit]').click();
  await expect(page).toHaveURL(destination);
}

export function loginStudent(page) {
  return signIn(page, web + '/fr/login', 'STUDENT', web + '/fr/home');
}

export function loginAdmin(page) {
  return signIn(page, backoffice + '/login', 'ADMIN', backoffice + '/moderation');
}
