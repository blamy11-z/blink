import { expect, test } from '@playwright/test';

/** Live watts as the app reads them. */
const watts = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as unknown as { __blink: { watts(): number | null } }).__blink.watts());

test('demo house: read the meter, hunt two devices, see the year', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: /using power while you sleep/ })).toBeVisible();
  await page.getByRole('button', { name: 'Try the demo house' }).first().click();

  // The detector finds the drawn LED on its own and reads 92 + 59 = 151 W.
  await expect(page.locator('.status')).toHaveText('Reading the light', { timeout: 30_000 });
  await expect.poll(() => watts(page), { timeout: 30_000 }).not.toBeNull();
  await expect.poll(async () => Math.abs((await watts(page))! - 151), { timeout: 30_000, intervals: [1000] }).toBeLessThan(151 * 0.03);

  await page.getByRole('button', { name: 'Start the hunt' }).click();
  await expect(page.locator('.tally')).toContainText('Started at');

  // Set-top box: 17 W.
  await page.getByRole('button', { name: /Set-top box/ }).click();
  await expect(page.getByText('Measuring…')).toBeVisible();
  await expect(page.locator('.result-big')).toBeVisible({ timeout: 30_000 });
  const stb = parseFloat((await page.locator('.result-big').textContent())!);
  expect(Math.abs(stb - 17)).toBeLessThanOrEqual(2);
  await expect(page.getByLabel('Name of the device')).toHaveValue('Set-top box');
  await page.getByRole('button', { name: 'Save' }).click();

  // Game console: 12 W.
  await page.getByRole('button', { name: /Game console/ }).click();
  await expect(page.locator('.result-big')).toBeVisible({ timeout: 30_000 });
  const con = parseFloat((await page.locator('.result-big').textContent())!);
  expect(Math.abs(con - 12)).toBeLessThanOrEqual(2);
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page.locator('.found-list li')).toHaveCount(2);
  await page.getByRole('button', { name: 'See what it adds up to' }).click();

  // 29 W all year ≈ 254 kWh.
  const kwh = parseFloat((await page.locator('.year div').first().locator('b').textContent())!.replace(/,/g, ''));
  expect(kwh).toBeGreaterThan(254 * 0.9);
  expect(kwh).toBeLessThan(254 * 1.1);

  // Untick one: the total drops.
  await page.getByLabel('Keep Game console off').uncheck();
  const after = parseFloat((await page.locator('.big').textContent())!);
  expect(Math.abs(after - stb)).toBeLessThan(0.6);

  // The demo never overwrites your own saved results.
  const stored = await page.evaluate(() => localStorage.getItem('blink.v1'));
  expect(stored === null || !stored.includes('Set-top box')).toBe(true);
});
