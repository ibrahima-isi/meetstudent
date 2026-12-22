import { backoffice, expect, loginAdmin, test, web } from './fixtures.mjs';

async function expectSearchIcon(field) {
  await expect(field).toBeVisible();
  const { backgroundImage, backgroundPositionX, backgroundSize, paddingInlineStart } =
    await field.evaluate(element => {
      const style = getComputedStyle(element);
      return {
        backgroundImage: style.backgroundImage,
        backgroundPositionX: parseFloat(style.backgroundPositionX),
        backgroundSize: parseFloat(style.backgroundSize),
        paddingInlineStart: parseFloat(style.paddingInlineStart),
      };
    });
  expect(backgroundImage).not.toBe('none');
  expect(backgroundPositionX).toBeGreaterThanOrEqual(12);
  expect(paddingInlineStart - backgroundPositionX - backgroundSize).toBeGreaterThanOrEqual(8);
}

async function expectSelectIcon(field) {
  await expect(field).toBeVisible();
  await expect(field).toHaveCSS('background-image', /^url\(/);
  await expect(field).toHaveCSS('background-position-x', /^calc\(100% - 1[6-9]px\)$/);
  expect(await field.evaluate(element => parseFloat(getComputedStyle(element).paddingInlineEnd)))
    .toBeGreaterThanOrEqual(40);
}

test('French desktop navigation and catalogue controls work with the keyboard in dark mode', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(web + '/fr');
  await expect(page.locator('.hero-register.hydrated')).toBeVisible();
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);

  const nav = page.locator('nav.dock');
  await nav.getByRole('link', { name: 'Établissements', exact: true }).click();
  await expect(page).toHaveURL(web + '/fr/schools');
  await expect(nav.getByRole('link', { name: 'Formations', exact: true })).toHaveAttribute('href', '/fr/programs');
  await expect(nav.getByRole('link', { name: 'Cours', exact: true })).toHaveAttribute('href', '/fr/courses');
  const discover = nav.getByRole('button', { name: 'Découvrir' });
  await discover.press('Enter');
  const links = nav.locator('#discover-menu').getByRole('link');
  await expect(links).toHaveText(['Comment ça marche', 'Accréditations', 'Avis', 'À propos', 'Contact']);
  await page.keyboard.press('Tab');
  await expect(links.first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(discover).toBeFocused();
  await expect(discover).toHaveAttribute('aria-expanded', 'false');

  await expectSearchIcon(page.getByRole('textbox', { name: 'Nom ou sigle de l’établissement' }));
  const sort = page.getByRole('combobox', { name: 'Trier les établissements' });
  await expectSelectIcon(sort);
  await sort.selectOption('city');
  await expect(sort).toHaveValue('city');
});

test('English mobile navigation keeps both catalogues directly accessible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(web + '/en');
  await expect(page.locator('.hero-register.hydrated')).toBeVisible();
  await page.locator('#hero-search').press('Enter');
  await expect(page).toHaveURL(web + '/en/schools');
  await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
  await expectSearchIcon(page.getByRole('textbox', { name: 'School name or acronym' }));
  await expectSelectIcon(page.getByRole('combobox', { name: 'Sort schools' }));
  await page.getByRole('button', { name: 'Open menu' }).click();

  const menu = page.locator('#dock-menu');
  await expect(menu.getByRole('link', { name: 'Programmes', exact: true })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Courses', exact: true })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Reviews' })).toBeHidden();
  await menu.locator('summary').press('Space');
  await expect(menu.locator('details').getByRole('link')).toHaveText([
    'How it works', 'Accreditations', 'Reviews', 'About', 'Contact',
  ]);
  await menu.getByRole('link', { name: 'Contact' }).click();
  await expect(page).toHaveURL(web + '/en/contact');
  await expect(menu).toBeHidden();
});

test('Back-office search and programme fields have space for their icons', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await loginAdmin(page);
  await page.goto(backoffice + '/programs');
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  await expectSearchIcon(page.getByRole('searchbox', { name: 'Rechercher une filière par nom' }));

  await page.getByRole('button', { name: 'Nouvelle filière' }).click();
  const school = page.getByRole('combobox', { name: 'École' });
  await expect(school).toHaveAttribute('aria-autocomplete', 'list');
  await expectSearchIcon(school);
  const level = page.getByRole('combobox', { name: 'Niveau' });
  await expectSelectIcon(level);
  await level.selectOption({ index: 1 });
  await expect(level).not.toHaveValue('');
});

test('Direct catalogue entry renders search icons and native chevrons in dark mode', async ({ page }) => {
  await page.setViewportSize({ width: 1680, height: 1050 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(web + '/fr/schools');
  const search = page.getByRole('textbox', { name: 'Nom ou sigle de l’établissement' });
  await expectSearchIcon(search);
  // Wait for Angular to hydrate the server-rendered catalogue before interacting.
  await expect(search).not.toHaveAttribute('jsaction', /.+/);
  const filters = page.getByRole('button', { name: 'Filtres', exact: true });
  await filters.click();
  await expect(filters).toHaveAttribute('aria-expanded', 'true');
  const city = page.getByRole('combobox', { name: 'Ville', exact: true });
  await expect(city).toHaveAttribute('aria-autocomplete', 'list');
  await expectSearchIcon(city);
  const selects = ['Trier les établissements', 'Statut de l’établissement'].map(name =>
    page.getByRole('combobox', { name, exact: true }),
  );
  for (const select of selects) await expectSelectIcon(select);

  // Computed CSS alone cannot detect a blocked or malformed SVG.
  for (const field of [search, city, ...selects]) {
    await field.evaluate(async element => {
      const source = getComputedStyle(element).backgroundImage.match(/^url\("(.+)"\)$/);
      if (!source) throw new Error('Expected a single field icon');
      const icon = new Image();
      icon.src = source[1];
      await icon.decode();
    });
  }
});
