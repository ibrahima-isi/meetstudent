import { test, expect, web, loginStudent, loginAdmin } from './fixtures.mjs';

test('un étudiant voit son diplôme vérifié après approbation dans le back-office', async ({ page, browser }) => {
  const diploma = await page.pdf();
  await loginStudent(page);
  await page.goto(web + '/fr/profile');
  await expect(page.getByText('Aucun document', { exact: true })).toBeVisible();
  const name = 'diplome.pdf';
  await page.locator('input[type=file]').setInputFiles({
    name, mimeType: 'application/pdf', buffer: diploma,
  });
  await expect(page.getByText(name)).toBeVisible();
  await expect(page.getByText('En attente', { exact: true })).toBeVisible();

  const admin = await browser.newPage();
  await loginAdmin(admin);
  const row = admin.getByRole('listitem').filter({ hasText: name });
  await row.getByRole('button', { name: 'Approuver' }).click();
  await row.getByRole('button', { name: 'Confirmer' }).click();
  await expect(row).toHaveCount(0);
  await admin.getByRole('tab', { name: 'Vérifié' }).click();
  await expect(row.getByText('Vérifié')).toBeVisible();

  await admin.close();
  await page.reload();
  await expect(page.getByText(name)).toBeVisible();
  await expect(page.getByText('Vérifié', { exact: true })).toBeVisible();
});
