import { expect, test } from '@playwright/test';
import path from 'node:path';

/** A meter with two blinking lights (kWh at 1200 W, kvarh at 600 W): the app must ask, not guess. */
test.use({
  launchOptions: {
    args: [
      '--mute-audio',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-video-capture=${path.resolve('testdata', 'meter-two-leds.mjpeg')}`,
    ],
  },
});

const peek = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const b = (window as unknown as { __blink: { watts(): number | null; state(): string | null } }).__blink;
    return { watts: b.watts(), state: b.state() };
  });

test('asks which light, then reads the one tapped', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Start at my meter' }).first().click();
  await page.getByRole('button', { name: 'Open the camera' }).click();
  await expect(page.locator('.status')).toHaveText(/Two lights blink here/, { timeout: 60_000 });
  await page.screenshot({ path: 'test-results/camera-two-leds.png' });

  // The kWh LED sits at (300, 250) of the 480×360 footage (shifted by the 20 px crop): tap there.
  const box = (await page.locator('.finder').boundingBox())!;
  const scale = Math.max(box.width / 480, box.height / 360);
  const ox = (box.width - 480 * scale) / 2;
  const oy = (box.height - 360 * scale) / 2;
  await page.mouse.click(box.x + ox + 280 * scale, box.y + oy + 230 * scale);
  await expect.poll(async () => (await peek(page)).state, { timeout: 10_000 }).toBe('locked');
  await expect
    .poll(async () => Math.abs(((await peek(page)).watts ?? 0) - 1200), { timeout: 40_000, intervals: [1000] })
    .toBeLessThan(36);
});
