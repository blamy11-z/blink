/**
 * Finding the meter's pulse LED in small grayscale frames, and reading its brightness.
 *
 * An LED blink is a small, compact spot that gets much brighter than it usually is for a frame or a few,
 * then goes back — again and again at the same place. A lamp is bright but steady; a moving edge (shaky
 * hand) changes along thin lines at random places. So we keep a slow per-pixel background, look for small
 * compact blobs that jump above it, and count how many separate times each place flashes.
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
}

export interface Roi {
  x: number;
  y: number;
  r: number;
}

/** Red-friendly brightness: pulse LEDs are nearly always red, glare is white. */
export function toGray(rgba: Uint8ClampedArray | Uint8Array, out: Uint8Array): Uint8Array {
  for (let i = 0, j = 0; j < out.length; i += 4, j++) {
    out[j] = (rgba[i] * 0.6 + rgba[i + 1] * 0.25 + rgba[i + 2] * 0.15) | 0;
  }
  return out;
}

const BG_ALPHA = 0.06;
/** Jump above background (gray levels) that can be a flash. */
const JUMP = 28;
/** A real LED blob is small: at most this share of the frame. */
const MAX_BLOB_SHARE = 0.03;
/** If this share of the frame jumped at once, it's motion or a light switch — skip the frame. */
const MAX_FRAME_SHARE = 0.25;
/** Pixels at the frame border are unreliable while the picture moves. */
const MARGIN = 3;
/** Largest hand shake between two frames we follow, in pixels of the small frame. */
const MAX_SHIFT = 4;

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
function shiftImage(img: Float32Array, cur: Uint8Array, w: number, h: number, dx: number, dy: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = x - dx;
      const sy = y - dy;
      out[y * w + x] = sx >= 0 && sy >= 0 && sx < w && sy < h ? img[sy * w + sx] : cur[y * w + x];
    }
  }
  return out;
}

export class LedFinder {
  private bg: Float32Array;
  private ready = 0;
  private mask: Uint8Array;
  private stack: Int32Array;
  /** Pixels of the blob being filled. */
  private seen: Int32Array;
  private cands: (Candidate & { active: number; quiet: number })[] = [];

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.bg = new Float32Array(w * h);
    this.mask = new Uint8Array(w * h);
    this.stack = new Int32Array(w * h);
    this.seen = new Int32Array(w * h);
  }

  /** How far the picture moved in the latest frame (hand shake), in pixels. */
  shift = { dx: 0, dy: 0 };
  private prev: Uint8Array | null = null;

  push(gray: Uint8Array, t: number): void {
    const { w, h, mask } = this;
    if (this.ready === 0 || !this.prev) {
      this.bg = Float32Array.from(gray);
      this.ready = 1;
      this.prev = gray.slice();
      this.shift = { dx: 0, dy: 0 };
      return;
    }
    // Follow the hand: move the background and the candidates along with the picture.
    this.shift = estimateShift(this.prev, gray, w, h);
    this.prev!.set(gray);
    if (this.shift.dx || this.shift.dy) {
      this.bg = shiftImage(this.bg, gray, w, h, this.shift.dx, this.shift.dy);
      for (const c of this.cands) {
        c.x += this.shift.dx;
        c.y += this.shift.dy;
      }
    }
    const bg = this.bg;
    let jumped = 0;
    for (let i = 0; i < bg.length; i++) {
      const x = i % w;
      const y = (i / w) | 0;
      const edge = x < MARGIN || y < MARGIN || x >= w - MARGIN || y >= h - MARGIN;
      const on = !edge && gray[i] - bg[i] > JUMP ? 1 : 0;
      mask[i] = on;
      jumped += on;
    }
    const blobs = jumped <= MAX_FRAME_SHARE * w * h && this.ready > 4 ? this.blobs(gray) : [];
    // Background follows the scene (fast at first); pixels of a flash barely move it.
    const a = this.ready < 15 ? 0.3 : BG_ALPHA;
    for (let i = 0; i < bg.length; i++) bg[i] += (gray[i] - bg[i]) * (mask[i] === 3 ? a * 0.2 : a);
    this.ready++;

    for (const c of this.cands) c.active = 0;
    for (const b of blobs) {
      let best: (typeof this.cands)[number] | null = null;
      let bestD = Infinity;
      for (const c of this.cands) {
        const d = Math.hypot(c.x - b.x, c.y - b.y);
        if (d < Math.max(4, c.r * 1.5 + 2) && d < bestD) {
          best = c;
          bestD = d;
        }
      }
      if (!best) {
        best = { x: b.x, y: b.y, r: b.r, blinks: 0, last: t, active: 0, quiet: 99 };
        this.cands.push(best);
      }
      best.x += (b.x - best.x) * 0.3;
      best.y += (b.y - best.y) * 0.3;
      best.r += (b.r - best.r) * 0.3;
      if (best.quiet >= 2) {
        best.blinks++;
        best.last = t;
      }
      best.active = 1;
    }
    for (const c of this.cands) c.quiet = c.active ? 0 : c.quiet + 1;
    if (this.cands.length > 60) {
      this.cands.sort((a, b) => b.blinks - a.blinks || b.last - a.last);
      this.cands.length = 40;
    }
  }

  /** Compact connected blobs in the jump mask. */
  private blobs(gray: Uint8Array): { x: number; y: number; r: number }[] {
    const { w, h, mask, stack, bg } = this;
    const out: { x: number; y: number; r: number }[] = [];
    const maxArea = MAX_BLOB_SHARE * w * h;
    for (let start = 0; start < mask.length; start++) {
      if (mask[start] !== 1) continue;
      let sp = 0;
      stack[sp++] = start;
      mask[start] = 2;
      let n = 0, sx = 0, sy = 0, sWeight = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
      const seen = this.seen;
      while (sp) {
        const p = stack[--sp];
        seen[n] = p;
        const px = p % w;
        const py = (p / w) | 0;
        const wgt = gray[p] - bg[p];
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
      // A light is brighter than what's around it right now; an edge that moved is not.
      if (peakOverRing(gray, w, h, cx, cy, r) < JUMP) continue;
      out.push({ x: cx, y: cy, r });
      for (let k = 0; k < n; k++) mask[seen[k]] = 3;
    }
    return out;
  }

  /** Places that flashed at least `min` separate times, most flashes first. */
  candidates(min = 2): Candidate[] {
    return this.cands
      .filter((c) => c.blinks >= min)
      .sort((a, b) => b.blinks - a.blinks || b.last - a.last)
      .map(({ x, y, r, blinks, last }) => ({ x, y, r, blinks, last }));
  }

  reset(): void {
    this.cands = [];
    this.ready = 0;
    this.prev = null;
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
