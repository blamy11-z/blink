/** Pictures: the meter face and the torch-lit first screen. Colours come from CSS variables (theme.css). */
import { sevenSvg } from './seven';

function el(html: string): HTMLElement {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
}

/**
 * A static electronic meter, drawn with some care: LCD window, nameplate text, the pulse LED with its label,
 * the optical port, seal screws, terminal cover. Colours come from CSS variables (--m-*), so every look
 * paints it its own way.
 */
export function meterFace(imp = 1000, opts: { lcd?: string; id?: string } = {}): string {
  const id = opts.id ?? 'mf';
  const lcd = opts.lcd ?? '0042137';
  return `
  <svg class="meter-face" viewBox="0 0 260 330" role="img" aria-label="An electricity meter. Its small light sits next to the text ${imp} imp/kWh.">
    <defs>
      <linearGradient id="${id}-body" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="var(--m-body-hi)"/><stop offset="1" stop-color="var(--m-body)"/>
      </linearGradient>
      <radialGradient id="${id}-bloom"><stop offset="0" stop-color="var(--m-led-on)" stop-opacity=".95"/><stop offset=".35" stop-color="var(--m-led-on)" stop-opacity=".35"/><stop offset="1" stop-color="var(--m-led-on)" stop-opacity="0"/></radialGradient>
    </defs>
    <rect x="14" y="8" width="232" height="314" rx="18" fill="var(--m-edge)"/>
    <rect x="18" y="12" width="224" height="306" rx="15" fill="url(#${id}-body)"/>
    <!-- LCD -->
    <rect x="36" y="32" width="188" height="62" rx="7" fill="var(--m-bezel)"/>
    <rect x="44" y="40" width="172" height="46" rx="3" fill="var(--m-lcd)"/>
    ${sevenSvg(lcd, 7, 'var(--m-lcd-ink)', 'var(--m-lcd-ghost)').replace('<svg ', '<svg x="52" y="47" width="136" height="32" ')}
    <text x="208" y="80" text-anchor="end" class="mf-small" fill="var(--m-lcd-ink)">kWh</text>
    <!-- nameplate -->
    <text x="38" y="120" class="mf-text">1~ 230 V  50 Hz</text>
    <text x="38" y="136" class="mf-text">5(60) A   Cl. B</text>
    <text x="38" y="152" class="mf-faint">No. 21 4471 08</text>
    <g class="mf-barcode" fill="var(--m-ink)">${Array.from({ length: 22 }, (_, i) => `<rect x="${38 + i * 3.3}" y="160" width="${[1, 2, 1, 1, 2, 1, 3, 1][i % 8] * 0.8}" height="14"/>`).join('')}</g>
    <!-- pulse LED -->
    <circle class="mf-bloom" cx="196" cy="140" r="34" fill="url(#${id}-bloom)"/>
    <circle cx="196" cy="140" r="9.5" fill="var(--m-led-ring)"/>
    <circle class="mf-led" cx="196" cy="140" r="6.5" fill="var(--m-led-off)"/>
    <text x="196" y="168" text-anchor="middle" class="mf-label">${imp} imp/kWh</text>
    <!-- optical port -->
    <circle cx="130" cy="214" r="17" fill="none" stroke="var(--m-edge)" stroke-width="3"/>
    <circle cx="130" cy="214" r="9" fill="var(--m-port)"/>
    <circle cx="126.5" cy="210.5" r="2.4" fill="var(--m-body-hi)" opacity=".6"/>
    <!-- terminal cover -->
    <path d="M18 252 H242 V303 Q242 318 227 318 H33 Q18 318 18 303 Z" fill="var(--m-cover)"/>
    <line x1="18" y1="252" x2="242" y2="252" stroke="var(--m-edge)" stroke-width="2"/>
    ${[52, 92, 168, 208].map((x) => `<circle cx="${x}" cy="285" r="7" fill="var(--m-edge)"/><line x1="${x - 4}" y1="${285 - 4}" x2="${x + 4}" y2="${285 + 4}" stroke="var(--m-body)" stroke-width="1.6"/>`).join('')}
  </svg>`;
}

/** Night: the meter in a dark hallway, lit by a phone torch that wavers in the hand. */
function nightHero(): HTMLElement {
  return el(`
  <div class="hero hero-night" aria-hidden="true">
    <div class="torch-scene">
      <div class="wall"></div>
      <div class="meter-wrap">${meterFace(1000, { id: 'hn' })}</div>
      <div class="dark"></div>
    </div>
  </div>`);
}

export function hero(): HTMLElement {
  return nightHero();
}

/** The picture on the "find the light" screen: the meter face, any look. */
export function setupArt(imp: number): HTMLElement {
  return el(`<div class="setup-art" aria-hidden="false">${meterFace(imp, { id: 'sa' })}</div>`);
}
