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
/** Frames kept: [before, spike, spike, spike, after]. */
const HISTORY = 5;

/**
 * Global shift of `cur` against `prev` (cur(x, y) ≈ prev(x − dx, y − dy)), by the smallest mean absolute
 * difference over a sparse grid.
 */
export function estimateShift(prev: Uint8Array, cur: Uint8Array, w: number, h: number): { dx: number; dy: number } {
  let best = Infinity;
  let bdx = 0;
  let bdy = 0;
  const m = MAX_SHIFT + 1;
  for (let dy = -MAX_SHIFT; dy <= MAX_SHIFT; dy++) {
    for (let dx = -MAX_SHIFT; dx <= MAX_SHIFT; dx++) {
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
      // Tiny preference for no movement, so a flat, still scene doesn't wander.
      const score = sad / n + (dx || dy ? 0.05 * (Math.abs(dx) + Math.abs(dy)) : 0);
      if (score < best) {
        best = score;
        bdx = dx;
        bdy = dy;
      }
    }
  }
  return { dx: bdx, dy: bdy };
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
  if (times.length < 3) return false;
  if (times[times.length - 1] - times[0] < MIN_SPAN) return false;
  const iv = times.slice(1).map((t, i) => t - times[i]);
  const med = [...iv].sort((a, b) => a - b)[iv.length >> 1];
  const allowed = 0.06 + (1.2 * frameDt) / med;
  return iv.every((x) => {
    const k = Math.max(1, Math.round(x / med));
    return Math.abs(x / (k * med) - 1) <= allowed;
  });
}

/** Seconds the flashes used for a decision must cover. */
const MIN_SPAN = 1.2;

type Track = Candidate & { active: number; quiet: number };

export class LedFinder {
  /** Recent frames, aligned to the latest one; newest last. */
  private hist: Uint8Array[] = [];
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
    const prev = this.hist[this.hist.length - 1];
    this.shift = prev ? estimateShift(prev, gray, w, h) : { dx: 0, dy: 0 };
    if (this.shift.dx || this.shift.dy) {
      const { dx, dy } = this.shift;
      this.hist = this.hist.map((f) => shiftImage(f, gray, w, h, dx, dy));
      for (const c of this.cands) {
        c.x += dx;
        c.y += dy;
      }
    }
    const lastT = this.times[this.times.length - 1];
    if (lastT !== undefined && t > lastT) this.frameDt += (t - lastT - this.frameDt) * 0.1;
    this.hist.push(gray.slice());
    this.times.push(t);
    if (this.hist.length > HISTORY) {
      this.hist.shift();
      this.times.shift();
    }
    if (this.hist.length < HISTORY) return;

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
        best = { x: bl.x, y: bl.y, r: bl.r, blinks: 0, last: -Infinity, times: [], active: 0, quiet: 99 };
        this.cands.push(best);
      }
      best.x += (bl.x - best.x) * 0.3;
      best.y += (bl.y - best.y) * 0.3;
      best.r += (bl.r - best.r) * 0.3;
      // One flash shows up in up to three windows in a row: count it once.
      if (best.quiet >= 2 && when > best.last + 2 * this.frameDt) {
        best.blinks++;
        best.last = when;
        best.times.push(when);
        if (best.times.length > 8) best.times.shift();
      }
      best.active = 1;
    }
    for (const c of this.cands) c.quiet = c.active ? 0 : c.quiet + 1;
    if (this.cands.length > 60) {
      this.cands.sort((p, q) => q.blinks - p.blinks || q.last - p.last);
      this.cands.length = 40;
    }
  }

  /** Compact connected blobs in the spike mask that stand out as lights in the spike frame. */
  private blobs(s1: Uint8Array, s2: Uint8Array, s3: Uint8Array): { x: number; y: number; r: number }[] {
    const { w, h, mask, stack, spike, seen } = this;
    const out: { x: number; y: number; r: number }[] = [];
    const maxArea = MAX_BLOB_SHARE * w * h;
    for (let start = 0; start < mask.length; start++) {
      if (mask[start] !== 1) continue;
      let sp = 0;
      stack[sp++] = start;
      mask[start] = 2;
      let n = 0, sx = 0, sy = 0, sWeight = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
      while (sp) {
        const p = stack[--sp];
        seen[n] = p;
        const px = p % w;
        const py = (p / w) | 0;
        const wgt = spike[p];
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
      out.push({ x: cx, y: cy, r });
    }
    return out;
  }

  /** Places that flashed at least `min` separate times, regularly, most flashes first. */
  candidates(min = 2): Candidate[] {
    return this.cands
      .filter((c) => c.blinks >= min && (min < 3 || regular(c.times, this.frameDt)))
      .sort((p, q) => q.blinks - p.blinks || q.last - p.last)
      .map(({ x, y, r, blinks, last, times }) => ({ x, y, r, blinks, last, times: [...times] }));
  }

  reset(): void {
    this.cands = [];
    this.hist = [];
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
