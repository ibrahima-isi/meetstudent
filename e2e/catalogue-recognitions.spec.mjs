import { expect, loginStudent, test, web } from './fixtures.mjs';

test('school and programme pages display the official decisions and their sources', async ({ page, request }) => {
  const response = await request.get(web + '/api/v1/schools/name/' + encodeURIComponent("Université de l'Entreprise"));
  expect(response.status()).toBe(200);
  const { content } = await response.json();
  const school = content.find(s => s.name === "Université de l'Entreprise");
  expect(school).toBeDefined();

  await loginStudent(page);
  const schoolPage = await page.goto(web + '/fr/schools/' + school.id);
  expect(schoolPage?.status()).toBe(200);
  const recognitions = page.locator('app-recognitions');
  await expect(recognitions.getByRole('heading', { name: 'Décisions officielles' })).toBeVisible();
  const archivedSource = recognitions.getByRole('link', { name: /HA\/006-2017/ });
  await expect(archivedSource).toBeVisible();
  await expect(archivedSource).toHaveAttribute('href', /^https:\/\/web\.archive\.org\/web\/.*#page=\d+$/);
  await expect(recognitions.getByText('Échéance non précisée').first()).toBeVisible();

  const detail = await request.get(web + '/api/v1/schools/' + school.id);
  expect(detail.status()).toBe(200);
  const { programs } = await detail.json();
  const program = programs.find(p => p.name === 'Licence Banque Assurance Finance');
  expect(program).toBeDefined();

  const programPage = await page.goto(web + '/en/programs/' + program.id);
  expect(programPage?.status()).toBe(200);
  await expect(recognitions.getByRole('heading', { name: 'Official records' })).toBeVisible();
  const decision = recognitions.getByRole('listitem').filter({ hasText: '4211' });
  const more = recognitions.getByRole('button', { name: 'Show more records' });
  while (!(await decision.count()) && await more.isVisible()) {
    const count = await recognitions.getByRole('listitem').count();
    await more.click();
    await expect(recognitions.getByRole('listitem')).not.toHaveCount(count);
  }
  await expect(decision.getByRole('heading', { name: /CAMES/ })).toBeVisible();
  await expect(decision.getByText('Expiry not specified', { exact: false })).toBeVisible();
  await expect(recognitions.getByRole('link', { name: /4211/ })).toHaveAttribute('href', /^https:\/\/www\.lecames\.org\//);
});
