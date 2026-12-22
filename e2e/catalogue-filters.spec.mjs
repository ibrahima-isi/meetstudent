import { expect, test, web } from './fixtures.mjs';

test('school chips combine city and status with a name search on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(web + '/fr/schools?q=Cheikh');
  const dakar = page.getByRole('button', { name: 'Dakar', exact: true });
  const publicStatus = page.getByRole('button', { name: 'Public', exact: true });
  const school = page.getByRole('heading', { name: /Université Cheikh Anta Diop/ });
  await expect(school).toBeVisible();

  const results = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname.endsWith('/schools/search') && url.searchParams.get('name') === 'Cheikh' &&
      url.searchParams.get('city') === 'Dakar' && url.searchParams.get('status') === 'PUBLIC';
  });
  await dakar.focus();
  await dakar.press('Enter');
  await publicStatus.click();

  expect((await results).status()).toBe(200);
  await expect(dakar).toHaveAttribute('aria-pressed', 'true');
  await expect(publicStatus).toHaveAttribute('aria-pressed', 'true');
  await expect(school).toBeVisible();

  await page.getByRole('button', { name: /Filtres/ }).click();
  await expect(page.locator('#catalogue-city')).toHaveValue('Dakar');
  await expect(page.locator('#catalogue-status')).toHaveValue('PUBLIC');
  await dakar.click();
  await expect(page.locator('#catalogue-city')).toHaveValue('');
});

test('program level chip counts match the filtered total and survive a reload', async ({ page }) => {
  // Keep the first browser search pending so the chip can be activated during hydration.
  await page.route('**/api/v1/programs/name/informatique?*', async route => {
    const response = await route.fetch();
    await new Promise(resolve => setTimeout(resolve, 1000));
    // Selecting a level can cancel the request before hydration finishes.
    await route.fulfill({ response }).catch(() => {});
  }, { times: 1 });
  await page.goto(web + '/en/programs?q=informatique');
  const master = page.getByRole('button', { name: /^Master \(\d+\)$/ });
  await expect(master).toBeVisible();
  const count = Number((await master.textContent()).match(/\((\d+)\)/)[1]);
  expect(count).toBeGreaterThan(0);

  const results = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname.endsWith('/programs/search') && url.searchParams.get('level') === 'MASTER' &&
      url.searchParams.get('name') === 'informatique' && url.searchParams.get('page') === '0';
  });
  await master.click();
  const filtered = await results;
  expect(filtered.status()).toBe(200);
  expect((await filtered.json()).totalElements).toBe(count);
  await expect(page).toHaveURL(/level=MASTER/);
  await expect(page.locator('div[aria-live="polite"] > p')).toHaveText(`${count} ${count === 1 ? 'programme' : 'programmes'} found`);

  await page.reload();
  await expect(master).toHaveCount(1);
  await expect(master).toHaveText(`Master (${count})`);
  await expect(master).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('textbox', { name: /programme name or subject/i })).toHaveValue('informatique');

  await master.click();
  await expect(page).toHaveURL(web + '/en/programs?q=informatique');
  await expect(master).toHaveAttribute('aria-pressed', 'false');
});
