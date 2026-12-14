import { expect, loginStudent, test, web } from './fixtures.mjs';

test('a damaged stored profile redirects to sign-in and lets the student recover', async ({ page }) => {
  await loginStudent(page);
  await page.evaluate(() => localStorage.setItem('auth_user', '{broken'));

  await page.reload();
  await expect(page).toHaveURL(web + '/fr/login?returnUrl=%2Ffr%2Fhome');
  await expect(page.getByLabel('Adresse e-mail')).toBeVisible();
  expect(await page.evaluate(() => ['auth_user', 'auth_token', 'refresh_token'].map(key => localStorage.getItem(key))))
    .toEqual([null, null, null]);

  await page.getByLabel('Adresse e-mail').fill(process.env.STUDENT_EMAIL);
  await page.locator('#password').fill(process.env.STUDENT_PASSWORD);
  await page.locator('button[type=submit]').click();
  await expect(page).toHaveURL(web + '/fr/home');
  await page.reload();
  await expect(page.locator('app-home-page')).toBeVisible();
});
