import { expect, test } from '@playwright/test';

export { test, expect };
export const web = process.env.E2E_WEB;
export const backoffice = process.env.E2E_BACKOFFICE;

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
