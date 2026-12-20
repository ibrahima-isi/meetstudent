import { randomUUID } from 'node:crypto';
import { backoffice, expect, loginAdmin, test } from './fixtures.mjs';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMITVsFAAJ5AWa1m/pHAAAAAElFTkSuQmCC',
  'base64',
);

test('an administrator can remove a school logo and cover independently', async ({ page }) => {
  const name = 'School image removal ' + randomUUID();
  const logo = page.locator('[data-preview="logo"]');
  const cover = page.locator('[data-preview="cover"]');
  const removeLogo = page.getByRole('button', { name: 'Retirer le logo' });
  const removeCover = page.getByRole('button', { name: 'Retirer la couverture' });
  const save = page.getByRole('button', { name: 'Enregistrer', exact: true });

  async function searchForSchool() {
    await page.getByRole('searchbox', { name: 'Rechercher une école par nom' }).fill(name);
    await page.getByRole('button', { name: 'Rechercher', exact: true }).click();
  }

  async function editSchool() {
    await page.getByRole('row').filter({ hasText: name }).getByRole('button', { name: 'Modifier' }).click();
    await expect(page.getByRole('heading', { name: "Modifier l'école" })).toBeVisible();
  }

  await loginAdmin(page);
  await page.goto(backoffice + '/schools');
  await page.getByRole('button', { name: 'Nouvelle école' }).click();
  await page.getByLabel('Nom *', { exact: true }).fill(name);
  await page.getByLabel('Logo', { exact: true }).setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: png });
  await page.getByLabel('Image de couverture').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: png });
  await save.click();
  await expect(page.getByText('École enregistrée.')).toBeVisible();

  await searchForSchool();
  await editSchool();
  await expect(logo).toHaveJSProperty('naturalWidth', 1);
  await expect(cover).toHaveJSProperty('naturalWidth', 1);
  await removeLogo.click();
  await expect(logo).toHaveCount(0);
  await page.getByRole('button', { name: 'Annuler' }).click();

  await editSchool();
  await expect(logo).toBeVisible();
  await removeLogo.click();
  await expect(cover).toBeVisible();
  await save.click();
  await expect(page.getByText('École enregistrée.')).toBeVisible();

  await page.reload();
  await searchForSchool();
  await editSchool();
  await expect(logo).toHaveCount(0);
  await expect(cover).toBeVisible();
  await removeCover.click();
  await expect(cover).toHaveCount(0);
  await save.click();
  await expect(page.getByText('École enregistrée.')).toBeVisible();

  await page.reload();
  await searchForSchool();
  await editSchool();
  await expect(logo).toHaveCount(0);
  await expect(cover).toHaveCount(0);
});
