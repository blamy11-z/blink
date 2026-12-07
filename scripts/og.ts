/** Renders public/og.png (1200×630) from the app's own drawing code. Needs the dev server on :5199. */
import { chromium } from '@playwright/test';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: 'light' });
await page.goto('http://localhost:5199/blink/');
await page.evaluate(async () => {
  const { sevenSvg } = await import('/blink/src/seven.ts');
  document.body.innerHTML = `
  <div style="width:1200px;height:630px;box-sizing:border-box;padding:72px 84px;background:#f2eee5;color:#1e1c18;
              font-family:'IBM Plex Sans',sans-serif;display:grid;grid-template-columns:1fr 470px;gap:56px;align-items:center">
    <div>
      <div style="display:flex;align-items:center;gap:16px;font-weight:600;font-size:34px">
        <span style="width:22px;height:22px;border-radius:50%;background:#e0362c;box-shadow:0 0 22px 6px rgba(224,54,44,.45)"></span>Blink
      </div>
      <div style="font-size:58px;line-height:1.08;font-weight:600;margin-top:34px;letter-spacing:-.01em">Find what's using power while you sleep.</div>
      <div style="font-size:27px;line-height:1.4;color:#6b665c;margin-top:26px">Point your phone at the meter's blinking light. Switch things off one by one.</div>
    </div>
    <div style="background:#b9c4a7;border-radius:22px;padding:40px 34px 30px;color:#1f2a1c;box-shadow:inset 0 2px 0 rgba(255,255,255,.35)">
      <div style="display:flex;align-items:flex-end;gap:14px;justify-content:flex-end">
        <div style="height:150px;color:#1f2a1c">${sevenSvg('151', 4, '#1f2a1c', 'rgba(31,42,28,.09)').replace('<svg', '<svg style="height:150px;width:auto"')}</div>
        <div style="font-size:44px;font-weight:600;padding-bottom:8px">W</div>
      </div>
      <div style="font-family:'IBM Plex Mono',monospace;font-size:22px;margin-top:22px;display:flex;justify-content:space-between">
        <span>at 3 a.m.</span><span>1,323 kWh / year</span>
      </div>
    </div>
  </div>`;
  document.body.style.margin = '0';
  await document.fonts.ready;
});
await page.screenshot({ path: 'public/og.png' });
await browser.close();
console.log('public/og.png');
