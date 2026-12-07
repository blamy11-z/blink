import { expect, test } from '@playwright/test';
import path from 'node:path';

/**
 * Real camera path, with Chrome's fake camera playing generated meter footage (scripts/fake_meter.py:
 * 1200 W on a 1000 imp/kWh meter = a blink every 3 s). Generate first: npm run fake
 */
test.use({
  launchOptions: {
    args: [
      '--mute-audio',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-video-capture=${path.resolve('testdata', 'meter-1200w.mjpeg')}`,
    ],
  },
});

const watts = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as unknown as { __blink: { watts(): number | null } }).__blink.watts());

test('finds the light on its own and reads 1200 W within 3 %', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Start at my meter' }).first().click();
  await page.getByRole('button', { name: '1,000' }).click();
  await page.getByRole('button', { name: 'Open the camera' }).click();
  await expect(page.locator('.status')).toHaveText('Reading the light', { timeout: 40_000 });
  await expect
    .poll(async () => Math.abs(((await watts(page)) ?? 0) - 1200), { timeout: 40_000, intervals: [1000] })
    .toBeLessThan(36);
  await expect(page.locator('.lcd-value')).toHaveText(/^1[12]\d\d$/);
  await page.screenshot({ path: 'test-results/camera-1200w.png' });
});

test('hunt with a real camera: a step with no change says so', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Start at my meter' }).first().click();
  await page.getByRole('button', { name: 'Open the camera' }).click();
  await expect.poll(() => watts(page), { timeout: 40_000 }).not.toBeNull();
  await page.getByRole('button', { name: 'Start the hunt' }).click();
  await page.getByRole('button', { name: 'I switched something off' }).click();
  await expect(page.getByText('Measuring…')).toBeVisible();
  // The footage doesn't change: nothing was really switched off.
  await expect(page.locator('.result-big')).toHaveText('No change', { timeout: 30_000 });
  await page.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByRole('button', { name: 'I switched something off' })).toBeVisible();
});
