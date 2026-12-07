import './style.css';
import { Hunt, type StepResult } from './core/hunt';
import { Meter } from './core/meter';
import { PowerEstimator } from './core/power';
import { annualKwh, co2Kg, COUNTRIES, formatMoney, money } from './core/totals';
import { DEMO_IMP, DemoHouse } from './demo';
import { sevenSvg } from './seven';
import { shareCard } from './share';
import { CameraSource, CanvasSource, type Frame, type Source } from './source';
import { countryOf, load, save } from './store';

// ---------- tiny DOM helpers ----------
type Child = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'html') el.innerHTML = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}
function add(parent: Element, ...children: Child[]) {
  for (const c of children) if (c !== null && c !== undefined && c !== false) parent.append(c);
}
const app = document.getElementById('app')!;
const fmtW = (w: number) => (w >= 10 || w === 0 ? Math.round(w).toString() : w.toFixed(1));
const fmtInt = (n: number) => new Intl.NumberFormat('en').format(Math.round(n));
const now = () => performance.now() / 1000;

// ---------- state ----------
const saved = load();
let source: Source | null = null;
let demo: DemoHouse | null = null;
let meter: Meter | null = null;
/** Tap mode: the user taps on every blink. */
let taps: { blinks: number[]; power: PowerEstimator } | null = null;
let hunt = new Hunt(saved.imp);
hunt.devices = saved.devices;
hunt.start = saved.start;
let loop = 0;
let wake: WakeLockSentinel | null = null;
let onBlink: (() => void) | null = null;

function persist() {
  if (demo) return; // the demo house never overwrites your own results
  saved.devices = hunt.devices;
  saved.start = hunt.start;
  save(saved);
}

const reader = () => (meter ? { blinks: meter.blinks, power: meter.power } : taps);
const imp = () => (demo ? DEMO_IMP : saved.imp);

function stopEverything() {
  source?.stop();
  source = null;
  meter = null;
  taps = null;
  cancelAnimationFrame(loop);
  wake?.release().catch(() => undefined);
  wake = null;
}

async function keepAwake() {
  try {
    wake = await navigator.wakeLock?.request('screen');
  } catch {
    /* not supported or denied: the phone may dim, measuring still works while the page is visible */
  }
}

// ---------- screens ----------
function show(...nodes: Node[]) {
  app.replaceChildren(...nodes);
  window.scrollTo(0, 0);
}

function meterArt(): SVGElement {
  const wrap = h('div', {
    class: 'art',
    html: `<svg viewBox="0 0 240 200" role="img" aria-label="An electricity meter with a small red light next to the text 1000 imp/kWh">
      <rect x="20" y="8" width="200" height="184" rx="14" fill="#dedad1" stroke="#c4bfb3" stroke-width="2"/>
      <rect x="36" y="24" width="168" height="54" rx="6" fill="#c9c5bb"/>
      <rect x="48" y="34" width="144" height="34" rx="3" fill="#a5b394"/>
      ${sevenSvg('04213.7', 6, '#27301f', '#27301f').replace('<svg ', '<svg x="58" y="39" width="124" height="24" ')}
      <line x1="40" y1="100" x2="132" y2="100" stroke="#bdb8ad" stroke-width="5" stroke-linecap="round"/>
      <line x1="40" y1="116" x2="110" y2="116" stroke="#bdb8ad" stroke-width="5" stroke-linecap="round"/>
      <circle class="art-glow" cx="168" cy="118" r="16" fill="#ff3b2f" opacity="0.25"/>
      <circle class="art-led" cx="168" cy="118" r="6" fill="#e0362c"/>
      <text x="168" y="146" text-anchor="middle" font-family="IBM Plex Sans, sans-serif" font-weight="600" font-size="11" fill="#4d4a44">1000 imp/kWh</text>
      <circle cx="40" cy="176" r="6" fill="#bab5a9"/><circle cx="200" cy="176" r="6" fill="#bab5a9"/>
    </svg>`,
  });
  return wrap.firstElementChild as SVGElement;
}

function realHunt() {
  hunt = new Hunt(saved.imp);
  hunt.devices = saved.devices;
  hunt.start = saved.start;
}

function intro() {
  stopEverything();
  if (demo) {
    demo = null;
    realHunt();
  }
  const hasFound = hunt.devices.length > 0;
  show(
    h(
      'section',
      { class: 'screen intro' },
      h('p', { class: 'brand' }, h('span', { class: 'brand-dot' }), 'Blink'),
      h('h1', {}, "Find what's using power while you sleep."),
      h(
        'p',
        { class: 'lead' },
        'Your electricity meter has a small light that blinks every time you use a bit of energy. Point your phone at it: Blink turns the blinks into watts for your whole home. Then switch things off one by one and see what each was costing you.',
      ),
      h('div', { class: 'art-box' }, meterArt()),
      h(
        'div',
        { class: 'actions' },
        h('button', { class: 'btn primary', onclick: () => setup() }, 'Start at my meter'),
        h('button', { class: 'btn', onclick: () => startDemo() }, 'Try the demo house'),
        hasFound && h('button', { class: 'btn quiet', onclick: () => results() }, 'My results'),
      ),
      h(
        'ul',
        { class: 'facts' },
        h('li', {}, h('b', {}, 'No gadgets. '), 'Just the phone camera and the light on your meter.'),
        h('li', {}, h('b', {}, 'Private. '), 'The camera picture never leaves your phone.'),
        h('li', {}, h('b', {}, 'Real numbers. '), 'Each blink is a fixed bit of energy, so the watts are measured, not guessed.'),
      ),
    ),
  );
}

const IMP_CHOICES = [1000, 2000, 500, 800, 1600, 3200, 10000];

function setup() {
  stopEverything();
  if (demo) {
    demo = null;
    realHunt();
  }
  let chosen = saved.imp;
  const other = h('input', {
    class: 'input',
    type: 'number',
    inputmode: 'numeric',
    min: '1',
    placeholder: 'Other number',
    'aria-label': 'Other imp/kWh number',
    value: IMP_CHOICES.includes(chosen) ? '' : String(chosen),
  }) as HTMLInputElement;
  const chips = IMP_CHOICES.map((n) =>
    h(
      'button',
      {
        class: `chip${n === chosen ? ' on' : ''}`,
        'aria-pressed': String(n === chosen),
        onclick: () => {
          chosen = n;
          other.value = '';
          chips.forEach((c) => {
            const on = c.dataset.n === String(n);
            c.classList.toggle('on', on);
            c.setAttribute('aria-pressed', String(on));
          });
        },
        'data-n': String(n),
      },
      fmtInt(n),
    ),
  );
  other.addEventListener('input', () => {
    const v = Number(other.value);
    if (v > 0) {
      chosen = v;
      chips.forEach((c) => (c.classList.remove('on'), c.setAttribute('aria-pressed', 'false')));
    }
  });
  const err = h('p', { class: 'error', role: 'alert' });
  show(
    h(
      'section',
      { class: 'screen setup' },
      h('button', { class: 'back', onclick: () => intro(), 'aria-label': 'Back' }, '←'),
      h('h2', {}, 'Find the little light on your meter'),
      h('div', { class: 'art-box small' }, meterArt()),
      h('p', {}, 'Next to it is a number with ', h('b', {}, 'imp/kWh'), ' (sometimes imp/kWh written as "1000 imp/kWh" or "Imp/kWh 1000"). Which number is on yours?'),
      h('div', { class: 'chips', role: 'group', 'aria-label': 'imp/kWh number' }, ...chips, other),
      h('p', { class: 'hint' }, 'Most meters in Europe say 1000. If there are two lights, use the one marked kWh, not kvarh.'),
      h(
        'div',
        { class: 'actions' },
        h(
          'button',
          {
            class: 'btn primary',
            onclick: async () => {
              saved.imp = chosen;
              hunt.imp = chosen;
              persist();
              err.textContent = '';
              try {
                await startCamera();
              } catch (e) {
                err.textContent =
                  e instanceof DOMException && e.name === 'NotAllowedError'
                    ? 'Blink needs the camera to see the light. Allow it in your browser, or use tap mode below.'
                    : 'Could not open the camera. You can still use tap mode below.';
              }
            },
          },
          'Open the camera',
        ),
        h('button', { class: 'btn quiet', onclick: () => startTaps() }, "No camera? Tap along with the light"),
      ),
      err,
    ),
  );
}

async function startCamera() {
  const cam = new CameraSource();
  await cam.start((f) => frame(f));
  source = cam;
  meter = null;
  // A new session: the old starting reading is stale, the found devices stay.
  hunt.start = null;
  live();
}

async function startDemo() {
  stopEverything();
  demo = new DemoHouse();
  hunt = new Hunt(DEMO_IMP);
  const src = new CanvasSource(demo);
  source = src;
  await src.start((f) => frame(f));
  live();
}

function startTaps() {
  stopEverything();
  if (demo) {
    demo = null;
    realHunt();
  }
  hunt.start = null;
  taps = { blinks: [], power: new PowerEstimator(saved.imp) };
  live();
}

let frameCount = 0;
let lastFrameT = 0;
function frame(f: Frame) {
  frameCount++;
  lastFrameT = f.t;
  if (!meter || meter.w !== f.w || meter.h !== f.h) meter = new Meter(f.w, f.h, imp());
  const b = meter.frame(f.gray, f.t);
  if (b !== null) onBlink?.();
}

// ---------- live screen (meter + hunt) ----------
function live() {
  keepAwake();
  if (!demo && hunt.imp !== saved.imp) hunt.imp = saved.imp;
  const status = h('p', { class: 'status', 'aria-live': 'polite' });
  const overlay = h('canvas', { class: 'overlay', 'aria-hidden': 'true' });
  const finder = h('div', { class: 'finder' });
  const lcdValue = h('span', { class: 'lcd-value visually-hidden' }, '----');
  const lcdSeg = h('span', { class: 'lcd-seg', html: sevenSvg('----', 4) });
  let lcdShown = '----';
  const setLcd = (text: string) => {
    lcdValue.textContent = text;
    if (text !== lcdShown) {
      lcdShown = text;
      lcdSeg.innerHTML = sevenSvg(text, 4);
    }
  };
  const lcdUnit = h('span', { class: 'lcd-unit' }, 'W');
  const lcdLed = h('span', { class: 'lcd-led', 'aria-hidden': 'true' });
  const lcdSub = h('p', { class: 'lcd-sub' }, 'Waiting for the light');
  const lcd = h(
    'div',
    { class: 'lcd', role: 'group', 'aria-label': 'Power now' },
    lcdLed,
    h('div', { class: 'lcd-digits' }, lcdSeg, lcdValue),
    lcdUnit,
  );
  const panel = h('div', { class: 'panel' });

  if (taps) {
    const tapBtn = h(
      'button',
      {
        class: 'tap-target',
        onpointerdown: (e: Event) => {
          e.preventDefault();
          const t = now();
          taps!.blinks.push(t);
          taps!.power.addPulse(t);
          onBlink?.();
        },
      },
      h('span', {}, 'Tap'),
      h('small', {}, 'every time the light blinks'),
    );
    finder.append(tapBtn);
    finder.classList.add('tap-mode');
  } else if (source) {
    finder.append(source.view, overlay);
    finder.addEventListener('click', (e) => {
      if (!meter) return;
      const p = toFrame(e as MouseEvent, finder);
      if (p) meter.lockAt(p.x, p.y);
    });
  }

  const zoomBtn = h('button', { class: 'zoom', hidden: true }, '2×');
  if (source instanceof CameraSource) {
    const range = source.zoomRange();
    if (range && range.max >= 2) {
      let z = range.min;
      zoomBtn.hidden = false;
      zoomBtn.addEventListener('click', () => {
        z = z >= 2 ? range.min : 2;
        zoomBtn.textContent = z >= 2 ? '1×' : '2×';
        (source as CameraSource).setZoom(z);
        meter?.search();
      });
    }
  }
  if (!taps) finder.append(zoomBtn, status);

  const header = h(
    'header',
    { class: 'bar' },
    h('button', { class: 'back', onclick: () => (demo || taps ? intro() : setup()), 'aria-label': 'Back' }, '←'),
    h('span', { class: 'bar-title' }, demo ? 'Demo house' : taps ? 'Tap mode' : 'Your meter'),
    h('span', { class: 'bar-imp' }, `${fmtInt(imp())} imp/kWh`),
  );

  show(h('section', { class: 'screen live' }, header, finder, lcd, lcdSub, panel));

  onBlink = () => {
    lcdLed.classList.remove('flash');
    void lcdLed.offsetWidth;
    lcdLed.classList.add('flash');
  };

  let panelKey = '';
  let lastW: number | null = null;
  const tick = () => {
    const r = reader();
    const t = now();
    // Status over the picture.
    if (meter && !taps) {
      const waited = meter.blinks.length ? 0 : t - (meterStart ?? t);
      status.textContent =
        meter.state === 'searching'
          ? waited > 25
            ? "Still looking. Get closer, keep it steady, or tap the light if you can see it."
            : 'Looking for the blinking light…'
          : meter.state === 'choose'
            ? 'Two lights blink here. Tap the one marked kWh.'
            : 'Reading the light';
      status.dataset.state = meter.state;
      drawOverlay(overlay, finder, meter);
    }
    // LCD.
    // Until the user picks between two lights, no number: it might be the wrong light.
    const choosing = meter?.state === 'choose';
    const w = choosing ? null : (r?.power.watts() ?? null);
    const ub = r?.power.upperBound(t) ?? null;
    const eta = r?.power.nextPulseEta(t) ?? null;
    if (w !== null) {
      const shown = ub !== null && ub < w ? ub : w;
      setLcd(fmtW(shown));
      lcd.classList.toggle('falling', ub !== null && ub < w);
      lcdSub.textContent =
        ub !== null && ub < w
          ? `Below ${fmtW(ub)} W and falling: waiting for the next blink`
          : eta !== null && eta > 2
            ? `Next blink in about ${Math.ceil(eta)} s`
            : `${r!.blinks.length} blinks read`;
      lastW = shown;
    } else if (!choosing && lastW !== null && r && r.blinks.length >= 2) {
      // Just after a switch: keep the old number, dimmed, until fresh blinks arrive.
      setLcd(fmtW(lastW));
      lcd.classList.add('falling');
      lcdSub.textContent = 'Updating after your switch…';
    } else {
      setLcd('----');
      lcd.classList.remove('falling');
      lcdSub.textContent = choosing
        ? 'Tap the light marked kWh first'
        : r && r.blinks.length === 1
          ? 'One blink. Waiting for the next one…'
          : taps
            ? 'Tap on the next blink'
            : 'Waiting for the light';
    }
    // Panel: only rebuild when its state changes.
    const res = hunt.result(r?.blinks ?? []);
    const key = [hunt.start === null ? 'pre' : 'hunt', hunt.stepping ? res.status : 'idle', w === null ? 'nw' : 'w', hunt.devices.length, demo ? demo.devices.map((d) => +d.on).join('') : ''].join('|');
    if (key !== panelKey) {
      panelKey = key;
      renderPanel(panel, w, res);
    } else {
      updatePanel(panel, w, res);
    }
    loop = requestAnimationFrame(tick);
  };
  const meterStart = now();
  loop = requestAnimationFrame(tick);
}

/** Pointer position → detector frame coordinates (the view uses object-fit: cover). */
function toFrame(e: MouseEvent, box: HTMLElement): { x: number; y: number } | null {
  if (!source || !meter) return null;
  const rect = box.getBoundingClientRect();
  const { w: vw, h: vh } = source.size();
  const scale = Math.max(rect.width / vw, rect.height / vh);
  const ox = (rect.width - vw * scale) / 2;
  const oy = (rect.height - vh * scale) / 2;
  const fx = ((e.clientX - rect.left - ox) / scale) * (meter.w / vw);
  const fy = ((e.clientY - rect.top - oy) / scale) * (meter.w / vw);
  return { x: fx, y: fy };
}

function drawOverlay(c: HTMLCanvasElement, box: HTMLElement, m: Meter) {
  const rect = box.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (c.width !== Math.round(rect.width * dpr)) {
    c.width = Math.round(rect.width * dpr);
    c.height = Math.round(rect.height * dpr);
  }
  const ctx = c.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);
  if (!source) return;
  const { w: vw, h: vh } = source.size();
  const scale = Math.max(rect.width / vw, rect.height / vh);
  const ox = (rect.width - vw * scale) / 2;
  const oy = (rect.height - vh * scale) / 2;
  const k = (vw / m.w) * scale;
  const ring = (x: number, y: number, r: number, color: string, dash = false) => {
    ctx.beginPath();
    ctx.setLineDash(dash ? [5, 5] : []);
    ctx.arc(ox + x * k, oy + y * k, Math.max(14, r * k + 8), 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  };
  if (m.state === 'choose') for (const c2 of m.leds()) ring(c2.x, c2.y, c2.r, '#ffffff', true);
  if (m.roi && m.state !== 'searching') ring(m.roi.x, m.roi.y, m.roi.r, '#ffd9a8');
}

const NAMES = ['TV', 'Set-top box', 'Game console', 'Router', 'Computer', 'Monitor', 'Soundbar', 'Printer', 'Coffee machine', 'Microwave', 'Chargers'];

function renderPanel(panel: HTMLElement, w: number | null, res: StepResult) {
  panel.replaceChildren();
  const r = reader();
  if (hunt.start === null) {
    add(panel, 
      h('h3', {}, 'Step 1. Get a steady reading'),
      h('p', {}, 'Leave everything as it normally is at night. When the number settles, start the hunt.'),
      h(
        'button',
        {
          class: 'btn primary',
          disabled: w === null,
          onclick: () => {
            const ww = reader()?.power.watts();
            if (ww == null) return;
            hunt.begin(ww);
            persist();
          },
        },
        'Start the hunt',
      ),
      !taps && !demo && h('p', { class: 'hint' }, 'Tip: lean the phone against something so it stays pointed at the light.'),
    );
    return;
  }
  const found = hunt.devices.reduce((s, d) => s + d.watts, 0);
  add(panel, 
    h(
      'div',
      { class: 'tally' },
      h('div', {}, h('small', {}, 'Started at'), h('b', {}, `${fmtW(hunt.start)} W`)),
      h('div', {}, h('small', {}, 'Found so far'), h('b', { class: 'found' }, `${fmtW(found)} W`)),
    ),
  );

  if (!hunt.stepping) {
    if (demo) {
      add(panel, 
        h('p', { class: 'demo-note' }, 'In the demo house, switch things off here. Blink only sees the meter light.'),
        h(
          'div',
          { class: 'switches' },
          ...demo.devices.map((d) =>
            h(
              'button',
              {
                class: `switch${d.on ? ' on' : ''}`,
                disabled: !d.on || hunt.stepping,
                'aria-pressed': String(!d.on),
                onclick: () => {
                  const ww = reader()?.power.watts();
                  if (ww == null) return;
                  demo!.toggle(d.id, false);
                  demoName = d.name;
                  beginStep(ww);
                },
              },
              h('span', { class: 'switch-name' }, d.name),
              h('span', { class: 'switch-state' }, d.on ? 'on standby' : 'off'),
            ),
          ),
        ),
      );
    } else {
      add(panel, 
        h('h3', {}, 'Step 2. Switch one thing off'),
        h('p', {}, 'Pick something that sits on standby: TV, console, speakers, a computer. Switch it off at the wall or pull the plug, then tap:'),
        h(
          'button',
          {
            class: 'btn primary',
            disabled: w === null,
            onclick: () => {
              const ww = reader()?.power.watts();
              if (ww == null) return;
              beginStep(ww);
            },
          },
          'I switched something off',
        ),
      );
    }
  } else if (res.status !== 'done') {
    add(panel, 
      h('h3', {}, 'Measuring…'),
      h('p', { class: 'measure-line' }, ''),
      h('div', { class: 'dots' }, ...[0, 1, 2].map(() => h('span', {}))),
      h('button', { class: 'btn quiet', onclick: () => (hunt.cancel(), demo && restoreDemo()) }, 'Cancel'),
    );
  } else {
    const saving = Math.max(0, res.saved ?? 0);
    const small = saving < Math.max(0.5, res.resolution);
    let name = demo ? demoName : '';
    const input = h('input', { class: 'input', placeholder: 'What was it?', value: name, 'aria-label': 'Name of the device' }) as HTMLInputElement;
    input.addEventListener('input', () => (name = input.value));
    add(panel, 
      h('p', { class: 'result-big' }, small ? 'No change' : `${fmtW(saving)} W`),
      h('p', {}, small
          ? `Less than ${fmtW(Math.max(0.5, res.resolution))} W, too small to tell apart from the rest of your home. Maybe it was already off.`
          : `That's ${fmtInt(annualKwh(saving))} kWh a year if it stays plugged in.`),
      !small &&
        h(
          'div',
          { class: 'chips' },
          ...NAMES.map((n) =>
            h(
              'button',
              {
                class: `chip${n === name ? ' on' : ''}`,
                onclick: (e: Event) => {
                  name = n;
                  input.value = n;
                  panel.querySelectorAll('.chips .chip').forEach((c) => c.classList.toggle('on', c === e.currentTarget));
                },
              },
              n,
            ),
          ),
        ),
      !small && input,
      h(
        'div',
        { class: 'row' },
        !small &&
          h(
            'button',
            {
              class: 'btn primary',
              onclick: () => {
                hunt.save(name, r?.blinks ?? []);
                persist();
              },
            },
            'Save',
          ),
        h('button', { class: 'btn quiet', onclick: () => (hunt.cancel(), demo && restoreDemo()) }, small ? 'OK' : 'Discard'),
      ),
    );
  }

  if (hunt.devices.length) {
    add(panel, 
      h(
        'ul',
        { class: 'found-list' },
        ...hunt.devices.map((d) => h('li', {}, h('span', {}, d.name), h('b', {}, `${fmtW(d.watts)} W`))),
      ),
      h('button', { class: 'btn', onclick: () => results() }, 'See what it adds up to'),
    );
  }
  if (hunt.stepping) panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

let demoName = '';

/** The user switched something off just now. */
function beginStep(before: number) {
  const t = now();
  hunt.startStep(t, before);
  reader()?.power.restartAt(t);
}
function restoreDemo() {
  // A cancelled demo step: put the device back on so the house matches what Blink saw.
  const d = demo?.devices.find((x) => x.name === demoName);
  if (d) d.on = true;
}

function updatePanel(panel: HTMLElement, _w: number | null, res: StepResult) {
  const line = panel.querySelector('.measure-line');
  if (line) {
    const r = reader();
    const t = now();
    const eta = r?.power.nextPulseEta(t);
    line.textContent =
      res.status === 'waiting'
        ? 'Waiting for the first blink after the switch'
        : res.want > 2 && res.intervals >= 2
          ? `The change is small, reading a few more blinks to be sure${eta && eta > 2 ? ` · next in about ${Math.ceil(eta)} s` : ''}`
          : `Read ${res.intervals} of 2 blinks${eta && eta > 2 ? ` · next in about ${Math.ceil(eta)} s` : ''}`;
    const dots = panel.querySelector('.dots');
    if (dots) {
      const total = res.want + 1;
      while (dots.children.length < total) dots.append(h('span', {}));
      const lit = res.status === 'waiting' ? 0 : res.intervals + 1;
      [...dots.children].forEach((d, i) => d.classList.toggle('on', i < lit));
    }
  }
}

// ---------- results ----------
function results() {
  // The camera keeps running underneath, so "Back to the meter" continues where you were.
  cancelAnimationFrame(loop);
  onBlink = null;
  const render = () => {
    const c = countryOf(saved);
    const watts = hunt.savedWatts();
    const kwh = annualKwh(watts);
    const list = hunt.devices.slice().sort((a, b) => b.watts - a.watts);
    const select = h(
      'select',
      { class: 'input', 'aria-label': 'Country' },
      ...COUNTRIES.map((k) => h('option', { value: k.code, selected: k.code === saved.country }, k.name)),
    ) as HTMLSelectElement;
    select.addEventListener('change', () => {
      saved.country = select.value;
      saved.price = null;
      persist();
      render();
    });
    const price = h('input', {
      class: 'input',
      type: 'number',
      step: '0.01',
      min: '0',
      inputmode: 'decimal',
      value: String(c.price),
      'aria-label': `Price per kWh in ${c.currency}`,
    }) as HTMLInputElement;
    price.addEventListener('change', () => {
      const v = Number(price.value);
      saved.price = v > 0 ? v : null;
      persist();
      render();
    });
    show(
      h(
        'section',
        { class: 'screen results' },
        h('button', { class: 'back', onclick: () => intro(), 'aria-label': 'Back' }, '←'),
        h('p', { class: 'eyebrow' }, 'Standby you can cut'),
        h('p', { class: 'big', 'aria-label': `${fmtW(watts)} watts` }, h('span', { class: 'big-seg', html: sevenSvg(fmtW(watts), Math.max(2, fmtW(watts).replace('.', '').length)) }), h('span', { class: 'visually-hidden' }, fmtW(watts)), h('span', { class: 'unit' }, ' W')),
        h('p', { class: 'lead' }, 'Running all day, every day, that adds up to:'),
        h(
          'div',
          { class: 'year' },
          h('div', {}, h('b', {}, fmtInt(kwh)), h('small', {}, 'kWh a year')),
          h('div', {}, h('b', {}, formatMoney(money(kwh, c), c.currency)), h('small', {}, 'a year')),
          h('div', {}, h('b', {}, fmtInt(co2Kg(kwh, c))), h('small', {}, 'kg CO₂ a year')),
        ),
        list.length
          ? h(
              'ul',
              { class: 'devices' },
              ...list.map((d) => {
                const box = h('input', { type: 'checkbox', checked: d.keepOff, 'aria-label': `Keep ${d.name} off` }) as HTMLInputElement;
                box.addEventListener('change', () => {
                  d.keepOff = box.checked;
                  persist();
                  render();
                });
                return h(
                  'li',
                  { class: d.keepOff ? '' : 'skip' },
                  h('label', {}, box, h('span', { class: 'name' }, d.name)),
                  h('span', { class: 'w' }, `${fmtW(d.watts)} W`),
                  h('span', { class: 'm' }, `${formatMoney(money(annualKwh(d.watts), c), c.currency)}/yr`),
                  h(
                    'button',
                    {
                      class: 'x',
                      'aria-label': `Remove ${d.name}`,
                      onclick: () => {
                        hunt.remove(d.id);
                        persist();
                        render();
                      },
                    },
                    '×',
                  ),
                );
              }),
            )
          : h('p', { class: 'hint' }, 'Nothing found yet. Go back to the meter and switch something off.'),
        h('p', { class: 'hint' }, 'Untick what you will keep on. Easy wins: a switchable power strip for the TV corner, and "eco" or "energy saving" standby in console and TV settings.'),
        h(
          'div',
          { class: 'settings' },
          h('label', {}, h('span', {}, 'Where you live'), select),
          h('label', {}, h('span', {}, `Price per kWh (${c.currency})`), price),
        ),
        h(
          'div',
          { class: 'actions' },
          watts > 0 &&
            h('button', { class: 'btn primary', onclick: () => shareCard({ watts, kwh, money: formatMoney(money(kwh, c), c.currency), co2: co2Kg(kwh, c), devices: list.filter((d) => d.keepOff) }) }, 'Share my result'),
          h('button', { class: 'btn', onclick: () => (source || taps ? live() : setup()) }, 'Back to the meter'),
          h(
            'button',
            {
              class: 'btn quiet',
              onclick: () => {
                if (demo) {
                  intro();
                  return;
                }
                hunt = new Hunt(saved.imp);
                persist();
                intro();
              },
            },
            'Start over',
          ),
        ),
        h('p', { class: 'small' }, `Prices and grid CO₂ are typical values for ${c.name}; edit the price to match your bill. CO₂: ${c.gco2} g per kWh (Ember).`),
      ),
    );
  };
  render();
}

// For end-to-end tests: read-only peek at the live numbers.
(window as unknown as { __blink: unknown }).__blink = {
  watts: () => reader()?.power.watts() ?? null,
  state: () => meter?.state ?? null,
  blinks: () => reader()?.blinks.length ?? 0,
  devices: () => hunt.devices,
  debug: () => ({
    frames: frameCount,
    lastT: lastFrameT,
    size: meter ? [meter.w, meter.h] : null,
    cands: meter?.finder.candidates(1).map((c) => [Math.round(c.x), Math.round(c.y), c.blinks, c.times.map((x) => +x.toFixed(2))]),
    jumped: meter?.finder.debug.jumped,
  }),
};

intro();
