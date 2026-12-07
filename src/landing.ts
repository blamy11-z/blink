/**
 * The rest of the first screen, below the buttons: how it works, a live "blinks → watts" toy, why the
 * always-on load matters (with sources), questions people ask, and the buttons again at the end.
 */
import { sevenSvg } from './seven';

function el(html: string): HTMLElement {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
}

const fmt = (n: number, d = 0) => n.toLocaleString('en', { maximumFractionDigits: d, minimumFractionDigits: d });

function steps(): HTMLElement {
  return el(`
  <section class="land steps" aria-labelledby="how">
    <header><h2 id="how">How it works</h2></header>
    <ol>
      <li>
        <div class="step-pic pic-led" aria-hidden="true"><span class="pl-led"></span><span class="pl-text">1000 imp/kWh</span></div>
        <div><h3>Find the light</h3>
        <p>Almost every electronic meter has a small LED next to a number like <b>1000 imp/kWh</b>. It blinks once for every fixed bit of energy your home uses.</p></div>
      </li>
      <li>
        <div class="step-pic pic-phone" aria-hidden="true"><span class="pp-screen"><span class="pp-lcd">${sevenSvg('152', 3, 'currentColor', 'rgba(26,36,18,.08)')}<i>W</i></span></span></div>
        <div><h3>Hold your phone to it</h3>
        <p>Blink finds the light by itself and times the gaps between blinks. The faster it blinks, the more power your whole home is drawing right now.</p></div>
      </li>
      <li>
        <div class="step-pic pic-list" aria-hidden="true">
          <span><i>TV box</i><b>−17&nbsp;W</b></span><span><i>Console</i><b>−12&nbsp;W</b></span><span><i>Speaker</i><b>−8&nbsp;W</b></span>
        </div>
        <div><h3>Switch things off, one at a time</h3>
        <p>Pull a plug, tap a button. Blink measures how many watts disappeared, and adds up what they cost you over a year.</p></div>
      </li>
    </ol>
  </section>`);
}

/** Drag the power, watch the meter light keep time. */
function toy(): HTMLElement {
  const root = el(`
  <section class="land toy" aria-labelledby="toy">
    <header><h2 id="toy">One blink, one watt-hour</h2>
    <p>On a 1000 imp/kWh meter each blink is exactly 1 Wh. So the gap between two blinks tells the power. Drag to see.</p></header>
    <div class="toy-box">
      <div class="toy-meter" aria-hidden="true">
        <span class="toy-led"></span>
        <span class="toy-gap"></span>
      </div>
      <div class="toy-lcd" aria-live="off"><span class="toy-seg"></span><i>W</i></div>
      <label class="toy-range"><span class="visually-hidden">Power</span><input type="range" min="0" max="1000" value="560" /></label>
      <p class="toy-math"></p>
    </div>
  </section>`);
  const input = root.querySelector('input') as HTMLInputElement;
  const led = root.querySelector('.toy-led') as HTMLElement;
  const gapEl = root.querySelector('.toy-gap') as HTMLElement;
  const seg = root.querySelector('.toy-seg') as HTMLElement;
  const math = root.querySelector('.toy-math') as HTMLElement;
  // Slider is logarithmic: 40 W … 4000 W.
  const watts = () => Math.round(40 * Math.pow(100, Number(input.value) / 1000) / 5) * 5;
  let timer = 0;
  const flash = () => {
    led.classList.remove('on');
    void led.offsetWidth;
    led.classList.add('on');
  };
  const schedule = () => {
    clearTimeout(timer);
    if (!root.isConnected) return;
    const gap = 3600 / watts();
    timer = window.setTimeout(() => {
      flash();
      schedule();
    }, gap * 1000);
  };
  const render = () => {
    const w = watts();
    const gap = 3600 / w;
    seg.innerHTML = sevenSvg(String(w), 4, 'currentColor', 'rgba(26,36,18,.08)');
    gapEl.textContent = `a blink every ${fmt(gap, gap < 10 ? 1 : 0)} s`;
    math.textContent = `3,600,000 ÷ (1000 imp/kWh × ${fmt(gap, gap < 10 ? 2 : 1)} s) = ${fmt(w)} W`;
    input.setAttribute('aria-valuetext', `${w} watts, a blink every ${fmt(gap, 1)} seconds`);
  };
  input.addEventListener('input', () => {
    render();
    flash();
    schedule();
  });
  render();
  requestAnimationFrame(() => {
    flash();
    schedule();
  });
  return root;
}

function why(): HTMLElement {
  return el(`
  <section class="land why" aria-labelledby="why">
    <header><h2 id="why">The power nobody sees</h2></header>
    <div class="why-body">
    <div class="why-card">
      <div class="why-lcd" aria-hidden="true">${sevenSvg('164', 3, 'currentColor', 'rgba(26,36,18,.08)')}<i>W</i></div>
      <p>The average always-on load measured in 70,000 California homes: things that were “off” or idle, drawing power around the clock. That was about <b>23% of their electricity</b>, roughly <b>$165 a year</b> per home.
      <a href="https://www.nrdc.org/resources/home-idle-load-devices-wasting-huge-amounts-electricity-when-not-active-use" target="_blank" rel="noopener">NRDC, 2015</a></p>
    </div>
    <div class="why-pair">
      <div><b>9–10 W</b><span>a game console waiting in “Instant On”</span></div>
      <div><b>under 1 W</b><span>the same console set to “Energy saving”</span></div>
    </div>
    <p class="why-src">Measured on an Xbox Series S. <a href="https://www.nrdc.org/resources/latest-generation-video-game-consoles-how-much-energy-do-they-waste-when-youre-not-playing" target="_blank" rel="noopener">NRDC</a>. Your home is different: that's why Blink measures it.</p>
    </div>
  </section>`);
}

const QA: [string, string][] = [
  [
    'Does my meter have this light?',
    'Electronic (digital) meters almost always do: a small LED, usually red, next to a number with imp/kWh. If there are two, use the one marked kWh, not kvarh. Old meters with a spinning disc have none; use tap mode and tap each time the mark on the disc passes.',
  ],
  [
    'How accurate is it?',
    'Each blink is an exact amount of energy, counted by the meter you pay by, so only the timing can be off. We tested Blink on 36 hand-held clips with shaking hands, glare, a phone screen in view, someone walking past and the light switching on: every reading was within 3%.',
  ],
  [
    'Does the video leave my phone?',
    'No. Everything runs in your browser. There is no account and nothing is uploaded. Found devices are saved on this phone only.',
  ],
  [
    'Why at night?',
    "When you're asleep almost nothing should be running. What's left is the always-on load: routers, boxes, consoles, chargers, appliances with clocks. It runs 8,760 hours a year, which is why a few watts add up.",
  ],
  [
    'The fridge kicked in while I was measuring.',
    'Fridges and freezers switch on and off by themselves. Wait until it goes quiet, or repeat the step. If a change is too small to tell apart from the rest of your home, Blink says so instead of guessing.',
  ],
];

function faq(): HTMLElement {
  return el(`
  <section class="land faq" aria-labelledby="faq">
    <header><h2 id="faq">Questions</h2></header>
    <div class="faq-list">${QA.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
  </section>`);
}

export function landing(start: () => void, demo: () => void): HTMLElement[] {
  const end = el(`
  <section class="land end">
    <h2>Ten minutes at the meter</h2>
    <p>Do it tonight, with the house the way it is when you sleep.</p>
    <div class="actions"><button class="btn primary" type="button">Start at my meter</button><button class="btn" type="button">Try the demo house</button></div>
    <p class="foot">Free and open source. <a href="https://github.com/blamy11-z/blink" target="_blank" rel="noopener">Code on GitHub</a></p>
  </section>`);
  const [b1, b2] = end.querySelectorAll('button');
  b1.addEventListener('click', start);
  b2.addEventListener('click', demo);
  return [steps(), toy(), why(), faq(), end];
}
