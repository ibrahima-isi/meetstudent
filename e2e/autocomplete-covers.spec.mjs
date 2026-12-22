import { expect, test, web, backoffice, loginAdmin } from './fixtures.mjs';

for (const [width, colorScheme, lang] of [[390, 'dark', 'fr'], [1440, 'light', 'en']]) {
  test('catalogue covers match the landing gradient and typography at ' + width, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const base = web + '/' + lang;
    await page.goto(base);
    const home = page.locator('app-landing-hero');
    const gradient = await home.locator('app-mesh-background').evaluate(node => getComputedStyle(node).backgroundImage);
    expect(gradient).toContain('radial-gradient');
    const title = await home.locator('h1').evaluate(node => {
      const { fontSize, fontWeight, color } = getComputedStyle(node);
      return { fontSize, fontWeight, color };
    });
    const response = await request.get(web + '/api/v1/programs?size=1');
    expect(response.status()).toBe(200);
    const { content } = await response.json();
    for (const path of [
      'courses', 'schools', 'programs', 'accreditations', 'programs/' + content[0].id,
      'rankings/schools', 'rankings/programs',
    ]) {
      expect((await page.goto(base + '/' + path)).status()).toBe(200);
      const cover = page.locator('app-catalogue-cover');
      await expect(cover.locator('app-mesh-background')).toHaveCSS('background-image', gradient);
      const heading = cover.locator('h1');
      await expect(heading).toBeVisible();
      await expect(heading).toHaveCSS('color', title.color);
      await expect(heading).toHaveCSS('font-size', title.fontSize);
      await expect(heading).toHaveCSS('font-weight', title.fontWeight);
      expect(await heading.evaluate(h => h.scrollWidth <= h.clientWidth)).toBe(true);
    }
  });
}

test('mobile forum accepts a word in a school name, cancels an edit and resets the URL', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(web + '/fr/forum');
  const picker = page.getByTestId('forum-filter');
  await expect(picker).toHaveAttribute('aria-autocomplete', 'list');
  await expect(picker).not.toHaveAttribute('jsaction', /.+/);
  await picker.fill('cheikh anta');
  const option = page.getByRole('option', { name: /Université Cheikh Anta Diop de Dakar/i });
  await expect(option).toBeVisible();
  await option.click();
  await expect(page).toHaveURL(/forum\?school=\d+/);
  await picker.fill('introuvable');
  await expect(page.getByText('Aucun résultat', { exact: true })).toBeVisible();
  await picker.press('Escape');
  await expect(picker).toHaveValue(/Université Cheikh Anta Diop de Dakar/);
  await picker.click();
  await page.getByRole('option', { name: 'Tous les établissements' }).click();
  await expect(page).toHaveURL(web + '/fr/forum');
  await expect(picker).toHaveValue('');
});

test('course creation accepts a typed school by keyboard and keeps the form open', async ({ page }) => {
  await loginAdmin(page);
  await page.goto(backoffice + '/courses');
  const school = page.locator('#schoolId');
  await expect(school).toHaveAttribute('aria-autocomplete', 'list');
  await school.fill('universite cheikh anta');
  await expect(page.getByRole('option').first()).toContainText('Université Cheikh Anta Diop');
  await school.press('Enter');
  await expect(school).toHaveValue(/Université Cheikh Anta Diop/);
  await expect(page.locator('#programId')).toBeVisible();
  await expect(page.locator('#name')).toHaveValue('');
  await expect(page.getByRole('alert')).toHaveCount(0);
});
