import { test } from '@playwright/test';
import path from 'node:path';
test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${path.resolve('testdata', 'meter-1200w.mjpeg')}`] } });
test('debug camera', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Start at my meter' }).click();
  await page.getByRole('button', { name: 'Open the camera' }).click();
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(1000);
    console.log(JSON.stringify(await page.evaluate(() => (window as any).__blink.debug())));
  }
  await page.screenshot({ path: '.scratch/debug-cam.png' });
});
