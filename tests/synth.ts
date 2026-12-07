/** Synthetic camera frames of a meter: textured panel, edges, pulse LED(s), noise, shake, room light. */

export interface Led {
  x: number;
  y: number;
  /** Blink start times in seconds. */
  pulses: number[];
  /** Blink length in seconds. */
  width?: number;
  /** Brightness when on (added to scene). */
  amp?: number;
  /** Faint glow when off (some meters keep the LED dimly lit). */
  idle?: number;
}

export interface Scene {
  w: number;
  h: number;
  fps: number;
  seconds: number;
  leds: Led[];
  noise?: number;
  /** Peak shake in pixels. */
  shake?: number;
  /** [time, added brightness] — the room light switches at `time`. */
  roomLight?: [number, number];
  /** A steady bright lamp spot. */
  lamp?: { x: number; y: number };
  /** Random frame-time jitter as a share of the frame period. */
  jitter?: number;
  /** Exposure length in seconds (blinks shorter than the gap between exposures can be missed). */
  exposure?: number;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Steady 'watts' load: blink start times. */
export function steady(watts: number, imp: number, seconds: number, t0 = 0.37): number[] {
  const dt = 3_600_000 / (imp * watts);
  const out: number[] = [];
  for (let t = t0; t < seconds; t += dt) out.push(t);
  return out;
}

/** Load that changes: [[watts, untilSecond], ...]. */
export function schedule(parts: [number, number][], imp: number, t0 = 0.37): number[] {
  const out: number[] = [];
  let energy = 0; // in blinks
  let t = 0;
  let prevEnd = 0;
  const step = 0.001;
  for (const [watts, until] of parts) {
    const rate = (watts * imp) / 3_600_000; // blinks per second
    for (t = Math.max(t, prevEnd); t < until; t += step) {
      energy += rate * step;
      if (t >= t0 && energy >= 1) {
        out.push(t);
        energy -= 1;
      }
    }
    prevEnd = until;
  }
  return out;
}

export function* frames(sc: Scene, seed = 1): Generator<{ t: number; gray: Uint8Array }> {
  const { w, h, fps } = sc;
  const r = rng(seed);
  const tex = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Panel with a darker display window and a frame edge.
      let v = 120 + 10 * Math.sin(x * 0.3) * Math.cos(y * 0.2);
      if (x > w * 0.15 && x < w * 0.6 && y > h * 0.2 && y < h * 0.4) v = 55;
      if (x < 6 || y < 6 || x > w - 7 || y > h - 7) v = 30;
      tex[y * w + x] = v;
    }
  }
  const n = Math.floor(sc.seconds * fps);
  const exposure = sc.exposure ?? 1 / fps;
  for (let i = 0; i < n; i++) {
    const t = (i + (sc.jitter ? (r() - 0.5) * sc.jitter : 0)) / fps;
    const sx = sc.shake ? Math.round(Math.sin(t * 7.3) * sc.shake) : 0;
    const sy = sc.shake ? Math.round(Math.cos(t * 5.1) * sc.shake) : 0;
    const room = sc.roomLight && t >= sc.roomLight[0] ? sc.roomLight[1] : 0;
    const gray = new Uint8Array(w * h);
    const levels = sc.leds.map((led) => {
      const width = led.width ?? 0.04;
      // Share of the exposure the LED was on.
      let on = 0;
      for (const p of led.pulses) {
        if (p > t + exposure) break;
        on += Math.max(0, Math.min(t + exposure, p + width) - Math.max(t, p));
      }
      return (led.idle ?? 0) + Math.min(1, on / Math.min(exposure, width)) * (led.amp ?? 160);
    });
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const tx = Math.min(w - 1, Math.max(0, x + sx));
        const ty = Math.min(h - 1, Math.max(0, y + sy));
        let v = tex[ty * w + tx] + room;
        sc.leds.forEach((led, k) => {
          const d2 = (tx - led.x) ** 2 + (ty - led.y) ** 2;
          if (d2 <= 36) v += levels[k] * Math.exp(-d2 / 3);
        });
        if (sc.lamp) {
          const d2 = (tx - sc.lamp.x) ** 2 + (ty - sc.lamp.y) ** 2;
          v += 200 * Math.exp(-d2 / 8);
        }
        v += ((sc.noise ?? 3) * (r() + r() + r() - 1.5)) / 0.5;
        gray[y * w + x] = Math.max(0, Math.min(255, v));
      }
    }
    yield { t, gray };
  }
}
