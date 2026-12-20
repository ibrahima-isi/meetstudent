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
  await expect(recognitions.getByRole('heading', { name: /CAMES/ }).first()).toBeVisible();
  await expect(recognitions.getByText(/Estimated expiry in 2030/).first()).toBeVisible();
  await expect(recognitions.getByRole('link', { name: /4211/ })).toHaveAttribute('href', /^https:\/\/www\.lecames\.org\//);
});
