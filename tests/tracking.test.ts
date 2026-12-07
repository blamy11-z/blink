import { describe, expect, it } from 'vitest';
import { Meter } from '../src/core/meter';
import { LedFinder } from '../src/core/roi';

const W = 160;
const H = 120;
const M = 40; // scene margin around the camera's view

/** A textured wall (blurred noise, like a meter in torch light), deterministic. */
function wall(seed = 7): Float32Array {
  const sw = W + 2 * M;
  const sh = H + 2 * M;
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const raw = new Float32Array(sw * sh).map(() => 60 + 120 * rnd());
  const out = new Float32Array(sw * sh);
  for (let y = 2; y < sh - 2; y++)
    for (let x = 2; x < sw - 2; x++) {
      let a = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) a += raw[(y + dy) * sw + x + dx];
      out[y * sw + x] = a / 25;
    }
  return out;
}

/** The camera's view at offset (ox, oy) with the LED at scene (lx, ly) lit or not. */
function view(scene: Float32Array, ox: number, oy: number, led?: { x: number; y: number; on: boolean }): Uint8Array {
  const sw = W + 2 * M;
  const g = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const sx = x + M + ox;
      const sy = y + M + oy;
      let v = scene[sy * sw + sx];
      if (led?.on && Math.hypot(sx - led.x, sy - led.y) < 2.5) v = 250;
      g[y * W + x] = Math.max(0, Math.min(255, Math.round(v)));
    }
  return g;
}

/** A hand swaying 20 px away and back, again and again. */
const sway = (i: number) => ({ x: Math.round(14 * Math.sin(i / 9)), y: Math.round(-20 * Math.abs(Math.sin(i / 14))) });

describe('hand-held tracking', () => {
  it('comes back to the same pose when the hand sways back (no drift over many re-keys)', () => {
    const scene = wall();
    const f = new LedFinder(W, H);
    const seen = new Map<number, string>();
    for (let i = 0; i < 900; i++) {
      const p = sway(i);
      f.push(view(scene, p.x, p.y), i / 30);
      const pose = (f as unknown as { pose: { x: number; y: number } }).pose;
      // Pose is the camera offset up to a constant: compare against the first time we were here.
      const key = p.x * 1000 + p.y;
      const rel = `${pose.x - p.x},${pose.y - p.y}`;
      if (!seen.has(key)) seen.set(key, rel);
      else expect(rel).toBe(seen.get(key));
    }
  });

  it('keeps counting a LED while the hand sways (the reading window stays on it)', () => {
    const scene = wall(11);
    const imp = 1000;
    const watts = 3600; // a blink a second
    const m = new Meter(W, H, imp);
    const led = { x: M + 80, y: M + 70, on: false };
    for (let i = 0; i < 30 * 40; i++) {
      const t = i / 30;
      const p = sway(i);
      led.on = t % 1 < 0.04;
      m.frame(view(scene, p.x, p.y, led), t);
    }
    expect(m.blinks.length).toBeGreaterThan(20);
    expect(Math.abs((m.power.watts() ?? 0) - watts) / watts).toBeLessThan(0.03);
  });

  it('keeps counting when the phone drops frames (busy or hot phone)', () => {
    const scene = wall(5);
    const m = new Meter(W, H, 1000);
    const led = { x: M + 70, y: M + 60, on: false };
    let s = 9;
    const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let i = 0; i < 30 * 40; i++) {
      const t = i / 30;
      const p = { x: Math.round(10 * Math.sin(i / 40)), y: Math.round(-12 * Math.abs(Math.sin(i / 55))) };
      led.on = t % 1.5 < 0.07;
      if (rnd() < 0.2) continue; // one frame in five never arrives
      m.frame(view(scene, p.x, p.y, led), t);
    }
    expect(m.blinks.length).toBeGreaterThan(18);
    expect(Math.abs((m.power.watts() ?? 0) - 2400) / 2400).toBeLessThan(0.03);
  });
});
