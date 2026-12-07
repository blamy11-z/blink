/**
 * Records the demo video's raw material: drives the real app at phone size and logs a timeline.
 *
 *   npx tsx scripts/video/record.ts        (needs the dev server on :5199 and `pip install edge-tts`)
 *   python scripts/video/make.py           (turns .video/ into media/demo.mp4)
 *
 * Nothing in the app is faked. The camera is Chrome's fake capture device playing 4 seconds of a real meter
 * filmed by hand (YouTube, Free Circuit Lab, 6400 imp/kWh): .video/fskx.mjpeg. The demo house is the app's own.
 * Spoken numbers are read off the screen after the app shows them, so the voice always says what you see.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { chromium, type Locator, type Page } from '@playwright/test';

const OUT = resolve('.video');
const TTS = resolve(OUT, 'tts');
const FRAMES = resolve(OUT, 'frames');
const HERO = resolve(OUT, 'hero');
for (const d of [TTS, FRAMES, HERO]) mkdirSync(d, { recursive: true });
const BASE = 'http://localhost:5199/blink/';

const run = promisify(execFile);
const VOICE = 'en-US-AndrewNeural';
async function tts(text: string): Promise<{ file: string; ms: number }> {
  const id = createHash('sha1').update(VOICE + text).digest('hex').slice(0, 12);
  const file = resolve(TTS, `${id}.mp3`);
  if (!existsSync(file)) await run('python', ['-m', 'edge_tts', '--voice', VOICE, '--rate=+3%', '--text', text, '--write-media', file]);
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  return { file, ms: Math.round(parseFloat(stdout) * 1000) };
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function words(n: number): string {
  n = Math.round(n);
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '');
  const h = Math.floor(n / 100);
  const r = n % 100;
  return `${ONES[h]} hundred${r ? ' and ' + words(r) : ''}`;
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

const L = {
  i1: "It's three in the morning. Everyone's asleep. The house isn't.",
  i2: 'TV boxes, consoles, chargers, speakers. Things that are never really off.',
  i3: 'In a study of seventy thousand homes, this always-on power averaged a hundred and sixty-four watts. Nearly a quarter of their electricity.',
  i4: 'Nobody switches it off, because nobody can see it.',
  m1: 'But your electricity meter sees all of it. The little light on it blinks once for every bit of energy your home uses.',
  m2: "The faster it blinks, the more power you're drawing. Blink reads that light with your phone's camera.",
  r0: 'Now a real meter, filmed by hand.',
  r1: 'Blink finds the light by itself, and turns the blinks into watts.',
  d2: 'Now the hunt. Switch one thing off at the wall.',
  p1: "Every number comes from your own meter, so you know which switch is actually worth it. Tick what you'll keep off, and share it.",
  b1: 'Real hands shake. So we tested Blink on thirty-six simulated hand-held clips: shaking, glare, a phone screen in view, someone walking past, the light switching on. Every reading stayed within three percent.',
  b2: 'And with no light in view, it never made one up.',
  o1: 'No sensors. No smart plugs. No account. The video never leaves your phone.',
  o2: "Blink. Find what's using power while you sleep.",
};
await Promise.all(Object.values(L).map(tts));

type Ev = { t: number; type: string; [k: string]: unknown };
const events: Ev[] = [];
const log = (e: Omit<Ev, 't'>) => events.push({ t: Date.now(), ...e } as Ev);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const section = (id: string) => log({ type: 'section', id });
async function narrate(text: string) {
  const { file, ms } = await tts(text);
  log({ type: 'narr', text, file, ms });
  return sleep(ms);
}
async function zoom(loc: Locator, z: number, ms: number) {
  const b = await loc.boundingBox().catch(() => null);
  if (b) log({ type: 'zoom', x: b.x + b.width / 2, y: b.y + b.height / 2, z, ms });
}
const cut = async (wait: Promise<unknown>) => {
  log({ type: 'cutStart' });
  await wait;
  await sleep(250);
  log({ type: 'cutEnd' });
};

const browser = await chromium.launch({
  args: [
    '--mute-audio',
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    `--use-file-for-fake-video-capture=${resolve(OUT, 'fskx.mjpeg')}`,
  ],
});

// ——— 1. The torch-lit hallway, full screen, for the opening and the end. ———
{
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: 'en-US' });
  const page = await ctx.newPage();
  await page.goto(BASE);
  await page.addStyleTag({
    content: `.hero-night{position:fixed!important;inset:0!important;height:100vh!important;border-radius:0!important;margin:0!important;z-index:50}
      .hero-night .meter-wrap{width:min(25vw,430px)!important;left:66%!important}`,
  });
  await page.waitForTimeout(800);
  const hcdp = await ctx.newCDPSession(page);
  const hero: { t: number; file: string }[] = [];
  let k = 0;
  hcdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
    const file = resolve(HERO, `h${String(k++).padStart(5, '0')}.jpg`);
    writeFileSync(file, Buffer.from(data, 'base64'));
    hero.push({ t: Math.round((metadata.timestamp ?? Date.now() / 1000) * 1000), file });
    await hcdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await hcdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  await page.waitForTimeout(40_000);
  await hcdp.send('Page.stopScreencast');
  writeFileSync(resolve(OUT, 'hero.json'), JSON.stringify(hero));
  console.log('hero frames', hero.length);
  await ctx.close();
}

// ——— 2. The app on a phone. ———
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  permissions: ['camera'],
  locale: 'en-US',
  timezoneId: 'America/New_York',
});
await ctx.addInitScript(() => {
  addEventListener('pointerdown', (e) => (window as any).__touch?.(Date.now(), e.clientX, e.clientY), true);
});
await ctx.exposeFunction('__touch', (t: number, x: number, y: number) => events.push({ t, type: 'touch', x, y }));
const page: Page = await ctx.newPage();
await page.goto(BASE);
await page.waitForTimeout(1200);

const cdp = await ctx.newCDPSession(page);
const frames: { t: number; file: string }[] = [];
let n = 0;
cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
  const file = resolve(FRAMES, `f${String(n++).padStart(5, '0')}.jpg`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  frames.push({ t: Math.round((metadata.timestamp ?? Date.now() / 1000) * 1000), file });
  await cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
});
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 780, maxHeight: 1688, everyNthFrame: 2 });
// A pixel that always changes, so the screencast keeps sending frames on still screens.
const keepAlive = () =>
  page.addStyleTag({ content: 'body::after{content:"";position:fixed;right:0;bottom:0;width:1px;height:1px;background:#0e1522;animation:kv .1s steps(2) infinite;z-index:99}@keyframes kv{50%{background:#0e1523}}' });
await keepAlive();
await sleep(400);
const watts = () => page.evaluate(() => (window as any).__blink.watts() as number | null);

// Opening: no phone on screen.
section('intro');
await sleep(600);
await narrate(L.i1);
await sleep(250);
await narrate(L.i2);
await sleep(300);
log({ type: 'stat' });
await narrate(L.i3);
await sleep(300);
await narrate(L.i4);
await sleep(300);

// The meter light, explained with the page's own blinks-to-watts toy.
section('meter');
await sleep(300);
const m1 = narrate(L.m1);
await sleep(1200);
await page.locator('.toy').evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'start' }));
await m1;
const slider = page.locator('.toy input[type=range]');
const sb = (await slider.boundingBox())!;
const m2 = narrate(L.m2);
await page.mouse.move(sb.x + sb.width * 0.4, sb.y + sb.height / 2);
await page.mouse.down();
for (let i = 0; i <= 30; i++) {
  await page.mouse.move(sb.x + sb.width * (0.4 + 0.45 * (i / 30)), sb.y + sb.height / 2);
  await sleep(60);
}
await page.mouse.up();
await m2;
await sleep(300);

// A real meter, through the real camera path.
section('real');
await page.goto(BASE);
await keepAlive();
await sleep(200);
const r0 = narrate(L.r0);
await page.getByRole('button', { name: 'Start at my meter' }).first().click();
await sleep(450);
await page.getByLabel('Other imp/kWh number').fill('6400');
await sleep(400);
await r0;
await page.getByRole('button', { name: 'Open the camera' }).click();
const r1 = narrate(L.r1);
await page.waitForFunction(() => (window as any).__blink.watts() !== null, null, { timeout: 20000 });
await sleep(300);
await zoom(page.locator('.lcd'), 1.5, 1600);
const realW = await watts();
log({ type: 'real', watts: realW });
await r1;
await sleep(100);

// The demo house: read, hunt two things, see the year.
section('demo');
await page.goto(BASE);
await keepAlive();
await sleep(300);
await page.getByRole('button', { name: 'Try the demo house' }).first().click();
await cut(page.locator('.status').filter({ hasText: 'Reading the light' }).waitFor({ timeout: 40000 }));
await cut(page.waitForFunction(() => { const w = (window as any).__blink.watts(); return w !== null && Math.abs(w - 151) < 4; }, null, { timeout: 40000, polling: 500 }));
const base = Math.round((await watts())!);
await zoom(page.locator('.lcd'), 1.4, 3000);
await narrate(`Here's the demo house, read by the same detector. ${cap(words(base))} watts, while everyone sleeps.`);
await sleep(300);
await page.getByRole('button', { name: 'Start the hunt' }).click();
await sleep(400);
const d2 = narrate(L.d2);
await sleep(1400);
await page.getByRole('button', { name: /Set-top box/ }).click();
await d2;
await cut(page.locator('.result-big').waitFor({ timeout: 40000 }));
const stb = Math.round(parseFloat((await page.locator('.result-big').textContent())!));
await zoom(page.locator('.result-big'), 1.6, 3600);
await narrate(`Blink measures exactly what disappeared. ${cap(words(stb))} watts, for a set-top box nobody was watching.`);
await sleep(200);
await page.getByRole('button', { name: 'Save' }).click();
await sleep(500);
await page.getByRole('button', { name: /Game console/ }).click();
await cut(page.locator('.result-big').waitFor({ timeout: 40000 }));
const con = Math.round(parseFloat((await page.locator('.result-big').textContent())!));
await narrate(`The game console, waiting in instant-on mode: ${words(con)} more.`);
await sleep(200);
await page.getByRole('button', { name: 'Save' }).click();
await sleep(700);
await page.getByRole('button', { name: 'See what it adds up to' }).click();
await sleep(600);
const kwh = parseFloat((await page.locator('.year div').first().locator('b').textContent())!.replace(/,/g, ''));
await zoom(page.locator('.year'), 1.35, 5200);
await narrate(`Together, that's about ${words(Math.round(kwh / 10) * 10)} kilowatt-hours a year. With the cost, and the carbon, for your country.`);
await sleep(300);

section('impact');
const p1 = narrate(L.p1);
await sleep(2500);
await page.evaluate(() => window.scrollBy({ top: 380, behavior: 'smooth' }));
await sleep(1800);
await page.getByLabel('Keep Game console off').uncheck();
await sleep(1200);
await page.getByLabel('Keep Game console off').check();
await p1;
await sleep(300);

// Stress test grid and the end: no phone.
section('robust');
await narrate(L.b1);
await sleep(250);
await narrate(L.b2);
await sleep(400);
section('outro');
await narrate(L.o1);
await sleep(350);
await narrate(L.o2);
await sleep(2600);
log({ type: 'end' });

await cdp.send('Page.stopScreencast');
await browser.close();
writeFileSync(resolve(OUT, 'timeline.json'), JSON.stringify({ frames, events, real: realW, base, stb, con, kwh }, null, 1));
console.log({ frames: frames.length, realW, base, stb, con, kwh });
