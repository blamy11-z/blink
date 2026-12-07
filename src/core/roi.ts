/**
 * Finding the meter's pulse LED in small grayscale frames, and reading its brightness.
 *
 * A blink is a short spike: a small, compact spot is brighter for one to three frames than both just before
 * and just after. Slow changes (auto-exposure), lasting changes (a lamp switched on) and steady lights are not
 * spikes. Hand shake is followed by aligning the recent frames to the current one. A pulse LED then spikes at
 * the same place again and again, at fairly regular intervals (the load is fairly steady) — random flicker
 * does not.
 */

export interface Candidate {
  x: number;
  y: number;
  /** Blob radius in pixels. */
  r: number;
  /** Separate flashes seen at this place. */
  blinks: number;
  /** Time of the latest flash. */
  last: number;
  /** Recent flash times, oldest first. */
  times: number[];
}

export interface Roi {
  x: number;
  y: number;
  r: number;
}

/**
 * Red-weighted brightness: pulse LEDs are nearly always red, glare and reflections are white. A pure red
 * light comes out ~1.7× brighter than white of the same level; other colours still show.
 */
export function toGray(rgba: Uint8ClampedArray | Uint8Array, out: Uint8Array): Uint8Array {
  for (let i = 0, j = 0; j < out.length; i += 4, j++) {
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const redness = r - (g + b) / 2;
    const v = r * 0.35 + g * 0.15 + b * 0.05 + (redness > 0 ? redness * 0.6 : 0);
    out[j] = v > 255 ? 255 : v;
  }
  return out;
}

/** Spike height (gray levels) that can be a flash. */
const JUMP = 22;
/** A real LED blob is small: at most this share of the frame. */
const MAX_BLOB_SHARE = 0.03;
/** If this share of the frame spiked at once, it's glare or the camera re-exposing — skip the frame. */
const MAX_FRAME_SHARE = 0.25;
/** Pixels at the frame border are unreliable while the picture moves. */
const MARGIN = 3;
/** Largest hand shake between two frames we follow, in pixels of the small frame. */
const MAX_SHIFT = 4;
/** Neighbourhood radius (px) for "brighter than anything nearby": covers what alignment can't. */
const NEAR = 2;
/** Re-key the pose tracker past this offset (px), or when the match is this bad (mean abs difference). */
const REKEY = 8;
const LOST_ERR = 18;
/** Key frames remembered for re-anchoring. */
const MAX_KEYS = 24;
/** Camera moved more than this (px) across the 5-frame window: skip it. */
const FAST = 3;
/** Other flashes within this radius (px) make a spot "busy"; remembered this long (s). */
const BUSY_RADIUS = 10;
const EVENT_MEMORY = 90;
/**
 * Typical flash height needed to pick a place on our own. Meter LEDs measured 51–80 (real phone footage and
 * synthetic), edges flickering as the hand shakes 23–31. A dimmer LED can still be tapped.
 */
const AMP_MIN = 36;
/** Frames kept: [before, spike, spike, spike, after]. */
const HISTORY = 5;

/**
 * Global shift of `cur` against `prev` (cur(x, y) ≈ prev(x − dx, y − dy)), by the smallest mean absolute
 * difference over a sparse grid.
 */
export function estimateShift(prev: Uint8Array, cur: Uint8Array, w: number, h: number): { dx: number; dy: number } {
  return shiftAround(prev, cur, w, h, 0, 0, MAX_SHIFT);
}

/** Best whole-pixel shift of `cur` against `prev`, searched within ±r of (cx, cy). */
export function shiftAround(
  prev: Uint8Array,
  cur: Uint8Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  r: number,
): { dx: number; dy: number; err: number } {
  let best = Infinity;
  let bdx = cx;
  let bdy = cy;
  let berr = 0;
  const m = Math.max(Math.abs(cx), Math.abs(cy)) + r + 1;
  for (let dy = cy - r; dy <= cy + r; dy++) {
    for (let dx = cx - r; dx <= cx + r; dx++) {
      let sad = 0;
      let n = 0;
      for (let y = m; y < h - m; y += 2) {
        const row = y * w;
        const prow = (y - dy) * w - dx;
        for (let x = m; x < w - m; x += 2) {
          const d = cur[row + x] - prev[prow + x];
          sad += d < 0 ? -d : d;
          n++;
        }
      }
      // Tiny preference for the expected place, so a flat, still scene doesn't wander.
      const score = sad / n + 0.05 * (Math.abs(dx - cx) + Math.abs(dy - cy));
      if (score < best) {
        best = score;
        bdx = dx;
        bdy = dy;
        berr = sad / n;
      }
    }
  }
  return { dx: bdx, dy: bdy, err: berr };
}

/** `img` moved by (dx, dy); pixels that come in from outside take the current frame's value. */
function shiftImage(img: Uint8Array, cur: Uint8Array, w: number, h: number, dx: number, dy: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = x - dx;
      const sy = y - dy;
      out[y * w + x] = sx >= 0 && sy >= 0 && sx < w && sy < h ? img[sy * w + sx] : cur[y * w + x];
    }
  }
  return out;
}

/** In-place max filter with a (2r+1)² square, separable. */
function dilate(img: Uint8Array, tmp: Uint8Array, w: number, h: number, r: number): void {
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let m = 0;
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) if (img[row + k] > m) m = img[row + k];
      tmp[row + x] = m;
    }
  }
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      let m = 0;
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) if (tmp[k * w + x] > m) m = tmp[k * w + x];
      img[y * w + x] = m;
    }
  }
}

/**
 * Do these flash times look like a meter? Every interval must match the typical one (or a whole multiple of
 * it — a blink the camera missed) within frame-timing jitter, and together they must span a little time, so
 * a burst of fast flicker doesn't pass.
 */
export function regular(times: number[], frameDt: number): boolean {
  return steady(times, frameDt) !== null;
}

/**
 * These flash times as a steady meter rhythm, or null. One stray flash on top of the LED (a glint, someone's
 * torch) shouldn't hide it: it is left out.
 */
export function steady(times: number[], frameDt: number): number[] | null {
  if (period(times, frameDt) !== null) return times;
  if (times.length < 5) return null;
  for (let i = 0; i < times.length; i++) {
    const rest = [...times.slice(0, i), ...times.slice(i + 1)];
    if (period(rest, frameDt) !== null) return rest;
  }
  return null;
}

/**
 * The blink period of these flash times, or null when they are not the steady ticking of a meter LED.
 *
 * At most two blinks in a row may be missed (k ≤ 3), at least two intervals must be direct (k = 1) and agree,
 * the period must be at least 4 frames, and every interval must sit within 5 % + 1.5 frames of a whole number
 * of periods. Random flashes (glints, edges flickering as the hand shakes) almost never pass all of that.
 */
export function period(times: number[], frameDt: number): number | null {
  if (times.length < 3) return null;
  if (times[times.length - 1] - times[0] < MIN_SPAN) return null;
  const iv = times.slice(1).map((t, i) => t - times[i]);
  const fits = (x: number, p: number) => {
    const k = Math.round(x / p);
    return k >= 1 && k <= 3 && Math.abs(x - k * p) <= 0.05 * k * p + 1.5 * frameDt;
  };
  // Try each interval as the period (the shortest direct ones are the best guess), refine, check all.
  for (const guess of [...iv].sort((x, y) => x - y)) {
    if (guess < 4 * frameDt) continue;
    const direct = iv.filter((x) => Math.round(x / guess) === 1 && fits(x, guess));
    if (direct.length < 2) continue;
    const p = direct.reduce((s, x) => s + x, 0) / direct.length;
    // A meter LED is rarely missed: at most one missed blink per two seen ones.
    const missed = iv.reduce((s, x) => s + Math.round(x / p) - 1, 0);
    if (missed * 2 > direct.length) continue;
    if (iv.every((x) => fits(x, p))) return p;
  }
  return null;
}

/** Seconds the flashes used for a decision must cover. */
const MIN_SPAN = 1.2;

type Track = Candidate & {
  active: number;
  quiet: number;
  /** Typical flash height here. */
  amp: number;
};

type KeyFrame = { img: Uint8Array; pose: { x: number; y: number } };

export class LedFinder {
  /** Recent frames, aligned to the latest one; newest last. */
  private hist: Uint8Array[] = [];
  /** The same frames as they came from the camera, and where the camera pointed for each. */
  private raw: Uint8Array[] = [];
  private poses: { x: number; y: number }[] = [];
  private key: Uint8Array | null = null;
  private keyPose = { x: 0, y: 0 };
  /** Earlier key frames: when the hand sways back, the pose is tied to the same frame again, so it can't drift. */
  private keys: KeyFrame[] = [];
  private pose = { x: 0, y: 0 };
  /** Camera motion per frame, smoothed: where to look for the next frame. */
  private vel = { x: 0, y: 0 };
  /** Every counted flash anywhere (scene coordinates), for telling a lone LED from a noisy patch. */
  private events: { x: number; y: number; t: number }[] = [];
  private times: number[] = [];
  private spike: Int16Array;
  private mask: Uint8Array;
  private stack: Int32Array;
  /** Pixels of the blob being filled. */
  private seen: Int32Array;
  private cands: Track[] = [];
  private around: Uint8Array;
  private tmp: Uint8Array;
  /** Typical time between frames. */
  frameDt = 1 / 30;
  /** How far the picture moved in the latest frame (hand shake), in pixels. */
  shift = { dx: 0, dy: 0 };
  /** Last frame's internals, for tools. */
  debug: { jumped: number; blobs: { x: number; y: number; r: number }[] } = { jumped: 0, blobs: [] };

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.spike = new Int16Array(w * h);
    this.mask = new Uint8Array(w * h);
    this.stack = new Int32Array(w * h);
    this.seen = new Int32Array(w * h);
    this.around = new Uint8Array(w * h);
    this.tmp = new Uint8Array(w * h);
  }

  push(gray: Uint8Array, t: number): void {
    const { w, h, mask, spike } = this;
    // Where the camera points, against a key frame: absolute, so sub-pixel drift never piles up.
    let pose = { x: 0, y: 0 };
    if (this.key) {
      // Expect the hand to keep moving as it just did (a dropped frame doubles the step).
      const gap = this.frameDt > 0 && this.times.length ? Math.min(3, Math.max(1, Math.round((t - this.times[this.times.length - 1]) / this.frameDt))) : 1;
      const ex = this.pose.x + Math.round(this.vel.x * gap) - this.keyPose.x;
      const ey = this.pose.y + Math.round(this.vel.y * gap) - this.keyPose.y;
      const rel = shiftAround(this.key, gray, w, h, ex, ey, 3);
      pose = { x: this.keyPose.x + rel.dx, y: this.keyPose.y + rel.dy };
      if (rel.err > LOST_ERR || Math.abs(rel.dx) > REKEY || Math.abs(rel.dy) > REKEY) {
        // Far from the key but still matching it: that match is absolute, keep it. Lost (a big jerk):
        // all we have is the step from the last frame.
        if (rel.err > LOST_ERR) {
          const jump = estimateShift(this.raw[this.raw.length - 1] ?? gray, gray, w, h);
          pose = { x: this.pose.x + jump.dx, y: this.pose.y + jump.dy };
        }
        pose = this.rekey(gray, pose);
      }
    } else {
      this.key = gray.slice();
      this.keyPose = pose;
      this.keys = [{ img: this.key, pose }];
    }
    this.shift = { dx: pose.x - this.pose.x, dy: pose.y - this.pose.y };
    {
      const lastT = this.times[this.times.length - 1];
      const steps = lastT !== undefined && this.frameDt > 0 ? Math.max(1, Math.round((t - lastT) / this.frameDt)) : 1;
      this.vel = { x: this.vel.x * 0.5 + (this.shift.dx / steps) * 0.5, y: this.vel.y * 0.5 + (this.shift.dy / steps) * 0.5 };
    }
    this.pose = pose;
    if (this.shift.dx || this.shift.dy) {
      for (const c of this.cands) {
        c.x += this.shift.dx;
        c.y += this.shift.dy;
      }
    }
    const lastT = this.times[this.times.length - 1];
    if (lastT !== undefined && t > lastT) this.frameDt += (t - lastT - this.frameDt) * 0.1;
    this.raw.push(gray.slice());
    this.poses.push(pose);
    this.times.push(t);
    if (this.raw.length > HISTORY) {
      this.raw.shift();
      this.poses.shift();
      this.times.shift();
    }
    // Every older frame lined up with the newest one, using its own pose.
    this.hist = this.raw.map((f, k) => {
      const dx = pose.x - this.poses[k].x;
      const dy = pose.y - this.poses[k].y;
      return dx || dy ? shiftImage(f, gray, w, h, dx, dy) : f;
    });
    if (this.hist.length < HISTORY) return;
    // Moving fast (re-gripping the phone): smeared frames, no trustworthy flashes in this window.
    const first = this.poses[0];
    if (Math.abs(pose.x - first.x) > FAST || Math.abs(pose.y - first.y) > FAST) {
      this.debug = { jumped: -1, blobs: [] };
      for (const c of this.cands) c.quiet++;
      return;
    }

    const [b, s1, s2, s3, a] = this.hist;
    // Brightest anything nearby was just before and just after: a moved edge never beats it, a flash does.
    const around = this.around;
    for (let i = 0; i < around.length; i++) around[i] = b[i] > a[i] ? b[i] : a[i];
    dilate(around, this.tmp, w, h, NEAR);
    let jumped = 0;
    for (let i = 0; i < spike.length; i++) {
      const x = i % w;
      const y = (i / w) | 0;
      const peak = Math.max(s1[i], s2[i], s3[i]);
      const v = peak - around[i];
      spike[i] = v;
      const on = v > JUMP && x >= MARGIN && y >= MARGIN && x < w - MARGIN && y < h - MARGIN ? 1 : 0;
      mask[i] = on;
      jumped += on;
    }
    const blobs = jumped <= MAX_FRAME_SHARE * w * h ? this.blobs(s1, s2, s3) : [];
    this.debug = { jumped, blobs };
    // A flash is first counted when it sits in the newest spike slot: that frame is when it started.
    const when = this.times[3];

    for (const c of this.cands) c.active = 0;
    for (const bl of blobs) {
      let best: Track | null = null;
      let bestD = Infinity;
      for (const c of this.cands) {
        const d = Math.hypot(c.x - bl.x, c.y - bl.y);
        if (d < Math.max(4, c.r * 1.5 + 2) && d < bestD) {
          best = c;
          bestD = d;
        }
      }
      if (!best) {
        best = { x: bl.x, y: bl.y, r: bl.r, blinks: 0, last: -Infinity, times: [], active: 0, quiet: 99, amp: bl.peak };
        this.cands.push(best);
      }
      best.x += (bl.x - best.x) * 0.3;
      best.y += (bl.y - best.y) * 0.3;
      best.r += (bl.r - best.r) * 0.3;
      // One flash shows up in up to three windows in a row: count it once.
      if (best.quiet >= 2 && when > best.last + 2 * this.frameDt) {
        best.blinks++;
        best.last = when;
        best.amp += (bl.peak - best.amp) * (best.blinks > 1 ? 0.3 : 1);
        this.events.push({ x: best.x - this.pose.x, y: best.y - this.pose.y, t: when });
        best.times.push(when);
        if (best.times.length > 8) best.times.shift();
      }
      best.active = 1;
    }
    for (const c of this.cands) c.quiet = c.active ? 0 : c.quiet + 1;
    while (this.events.length && this.events[0].t < when - EVENT_MEMORY) this.events.shift();
    if (this.cands.length > 60) {
      this.cands.sort((p, q) => q.blinks - p.blinks || q.last - p.last);
      this.cands.length = 40;
    }
  }

  /** Compact connected blobs in the spike mask that stand out as lights in the spike frame. */
  private blobs(s1: Uint8Array, s2: Uint8Array, s3: Uint8Array): { x: number; y: number; r: number; peak: number }[] {
    const { w, h, mask, stack, spike, seen } = this;
    const out: { x: number; y: number; r: number; peak: number }[] = [];
    const maxArea = MAX_BLOB_SHARE * w * h;
    for (let start = 0; start < mask.length; start++) {
      if (mask[start] !== 1) continue;
      let sp = 0;
      stack[sp++] = start;
      mask[start] = 2;
      let n = 0, sx = 0, sy = 0, sWeight = 0, x0 = w, x1 = 0, y0 = h, y1 = 0, pk = 0;
      while (sp) {
        const p = stack[--sp];
        seen[n] = p;
        const px = p % w;
        const py = (p / w) | 0;
        const wgt = spike[p];
        if (wgt > pk) pk = wgt;
        n++;
        sx += px * wgt;
        sy += py * wgt;
        sWeight += wgt;
        if (px < x0) x0 = px;
        if (px > x1) x1 = px;
        if (py < y0) y0 = py;
        if (py > y1) y1 = py;
        if (px > 0 && mask[p - 1] === 1) (mask[p - 1] = 2), (stack[sp++] = p - 1);
        if (px < w - 1 && mask[p + 1] === 1) (mask[p + 1] = 2), (stack[sp++] = p + 1);
        if (py > 0 && mask[p - w] === 1) (mask[p - w] = 2), (stack[sp++] = p - w);
        if (py < h - 1 && mask[p + w] === 1) (mask[p + w] = 2), (stack[sp++] = p + w);
      }
      const bw = x1 - x0 + 1;
      const bh = y1 - y0 + 1;
      if (n > maxArea) continue;
      // Thin or ragged shapes are edges of a moving scene, not a light.
      if (n >= 4 && (n / (bw * bh) < 0.35 || Math.max(bw, bh) / Math.min(bw, bh) > 3)) continue;
      const cx = sx / sWeight;
      const cy = sy / sWeight;
      const r = Math.max(1, Math.sqrt(n / Math.PI));
      // A light is brighter than what's around it in the frame it flashed in; an edge that moved is not.
      const stand = Math.max(
        peakOverRing(s1, w, h, cx, cy, r),
        peakOverRing(s2, w, h, cx, cy, r),
        peakOverRing(s3, w, h, cx, cy, r),
      );
      if (stand < JUMP) continue;
      out.push({ x: cx, y: cy, r, peak: pk });
    }
    return out;
  }

  /** Places that flashed at least `min` separate times, regularly, most flashes first. */
  /**
   * A meter LED is the only thing flashing where it sits. Flashes close by that aren't its own (an edge
   * flickering as the hand shakes, a barcode, a screen) mean this spot is noise, however regular it looks.
   */
  private quietAround(c: Track): boolean {
    const t0 = c.times[0] - 1;
    const x = c.x - this.pose.x;
    const y = c.y - this.pose.y;
    let extra = 0;
    for (const e of this.events) {
      if (e.t < t0 || Math.hypot(e.x - x, e.y - y) > BUSY_RADIUS) continue;
      if (c.times.some((t) => Math.abs(t - e.t) <= 2.5 * this.frameDt)) continue;
      extra++;
    }
    return extra <= 1 + Math.floor(c.times.length / 4);
  }

  /** For tuning: every tracked place with its numbers. */
  stats() {
    return this.cands.map((c) => ({ x: +c.x.toFixed(1), y: +c.y.toFixed(1), blinks: c.blinks, amp: Math.round(c.amp), regular: regular(c.times, this.frameDt), quietAround: this.quietAround(c), times: c.times.map((t) => +t.toFixed(2)) }));
  }

  /** Flashes are clearly bright (edges flickering with shake only just pass JUMP), and nothing else flashes around. */
  private clean(c: Track): boolean {
    return c.amp >= AMP_MIN && this.quietAround(c);
  }

  candidates(min = 2): Candidate[] {
    return this.cands
      .filter((c) => c.blinks >= min && (min < 3 || (regular(c.times, this.frameDt) && this.clean(c))))
      .sort((p, q) => q.blinks - p.blinks || q.last - p.last)
      .map(({ x, y, r, blinks, last, times }) => ({ x, y, r, blinks, last, times: steady(times, this.frameDt) ?? [...times] }));
  }

  /** A new key near `est`: an earlier key frame that still matches here, or this frame. Returns the pose. */
  private rekey(gray: Uint8Array, est: { x: number; y: number }): { x: number; y: number } {
    const { w, h } = this;
    let best: { k: KeyFrame; dx: number; dy: number; err: number } | null = null;
    for (const k of this.keys) {
      const ex = est.x - k.pose.x;
      const ey = est.y - k.pose.y;
      if (Math.abs(ex) > REKEY - 2 || Math.abs(ey) > REKEY - 2) continue;
      const r = shiftAround(k.img, gray, w, h, ex, ey, 2);
      if (r.err <= LOST_ERR && (!best || r.err < best.err)) best = { k, ...r };
    }
    if (best) {
      this.key = best.k.img;
      this.keyPose = best.k.pose;
      return { x: best.k.pose.x + best.dx, y: best.k.pose.y + best.dy };
    }
    this.key = gray.slice();
    this.keyPose = est;
    this.keys.push({ img: this.key, pose: est });
    if (this.keys.length > MAX_KEYS) this.keys.shift();
    return est;
  }

  reset(): void {
    this.cands = [];
    this.hist = [];
    this.raw = [];
    this.poses = [];
    this.key = null;
    this.keys = [];
    this.vel = { x: 0, y: 0 };
    this.pose = { x: 0, y: 0 };
    this.events = [];
    this.times = [];
  }
}

/** Brightest pixel in the disc minus the median of a ring just outside it. */
function peakOverRing(gray: Uint8Array, w: number, h: number, cx: number, cy: number, r: number): number {
  const r1 = r + 1.5;
  const r2 = r + 4;
  let peak = 0;
  const ring: number[] = [];
  for (let y = Math.max(0, Math.floor(cy - r2)); y <= Math.min(h - 1, Math.ceil(cy + r2)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r2)); x <= Math.min(w - 1, Math.ceil(cx + r2)); x++) {
      const d = Math.hypot(x - cx, y - cy);
      const v = gray[y * w + x];
      if (d <= r + 0.5) peak = Math.max(peak, v);
      else if (d >= r1 && d <= r2) ring.push(v);
    }
  }
  if (!ring.length) return 0;
  ring.sort((a, b) => a - b);
  return peak - ring[ring.length >> 1];
}

/** Disc radius used to read an LED of blob radius r: covers the glow that grows around a saturated core. */
export function roiFor(c: { x: number; y: number; r: number }): Roi {
  return { x: c.x, y: c.y, r: Math.max(2.5, c.r * 1.8) };
}

/**
 * LED brightness: mean of the disc minus the median of a ring around it, so a room light switching on
 * (which lifts both) doesn't look like a blink.
 */
export function sampleRoi(gray: Uint8Array, w: number, h: number, roi: Roi): number {
  const r = roi.r;
  const r1 = r + 2;
  const r2 = r + 5;
  let sum = 0;
  let n = 0;
  const ring: number[] = [];
  const xa = Math.max(0, Math.floor(roi.x - r2));
  const xb = Math.min(w - 1, Math.ceil(roi.x + r2));
  const ya = Math.max(0, Math.floor(roi.y - r2));
  const yb = Math.min(h - 1, Math.ceil(roi.y + r2));
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const d = Math.hypot(x - roi.x, y - roi.y);
      const v = gray[y * w + x];
      if (d <= r) {
        sum += v;
        n++;
      } else if (d >= r1 && d <= r2) ring.push(v);
    }
  }
  if (!n) return 0;
  ring.sort((a, b) => a - b);
  const bgv = ring.length ? ring[ring.length >> 1] : 0;
  return sum / n - bgv;
}

/** Move the reading disc towards where the light actually is (follows a slowly drifting phone). */
export function recenter(gray: Uint8Array, w: number, h: number, roi: Roi): Roi {
  const R = roi.r * 2;
  let sx = 0, sy = 0, sw = 0, peak = 0;
  const xa = Math.max(0, Math.floor(roi.x - R));
  const xb = Math.min(w - 1, Math.ceil(roi.x + R));
  const ya = Math.max(0, Math.floor(roi.y - R));
  const yb = Math.min(h - 1, Math.ceil(roi.y + R));
  for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) peak = Math.max(peak, gray[y * w + x]);
  const cut = peak * 0.8;
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const v = gray[y * w + x] - cut;
      if (v > 0) {
        sx += x * v;
        sy += y * v;
        sw += v;
      }
    }
  }
  if (!sw) return roi;
  return { x: roi.x + (sx / sw - roi.x) * 0.3, y: roi.y + (sy / sw - roi.y) * 0.3, r: roi.r };
}
