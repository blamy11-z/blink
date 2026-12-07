import { PowerEstimator } from './power';
import { PulseDetector } from './pulses';
import { type Candidate, LedFinder, recenter, type Roi, roiFor, sampleRoi } from './roi';

export type MeterState = 'searching' | 'choose' | 'locked';

/** Flashes at one place before we trust it is the pulse LED. */
const LOCK_BLINKS = 3;

/**
 * Whole pipeline for one camera: find the LED (or let the user tap it), then turn its blinks into watts.
 */
export class Meter {
  readonly finder: LedFinder;
  readonly detector = new PulseDetector();
  readonly power: PowerEstimator;
  roi: Roi | null = null;
  state: MeterState = 'searching';
  /** Every blink time since locking, oldest first. */
  readonly blinks: number[] = [];
  private lastFrame: Uint8Array | null = null;
  private lastT = -Infinity;
  /** The user picked this LED themselves: don't second-guess it. */
  private confirmed = false;
  /** A suspiciously early blink, waiting for the next one to tell glint from load change. */
  private pending: number | null = null;
  private lastDrop: number | null = null;
  /** Newest flash the finder saw at our LED, and the newest blink we counted (either source). */
  private finderT = -Infinity;
  private counted = -Infinity;
  /** Locked by a tap where no flash was seen yet. */
  private tapped = false;

  constructor(
    readonly w: number,
    readonly h: number,
    imp: number,
  ) {
    this.finder = new LedFinder(w, h);
    this.power = new PowerEstimator(imp);
  }

  /** Feed one frame. Returns the blink time if a blink just finished. */
  frame(gray: Uint8Array, t: number): number | null {
    // The same camera frame delivered twice carries no news (and would confuse timing).
    if (t <= this.lastT) return null;
    this.lastT = t;
    this.lastFrame = gray;
    // Keep looking even after locking: a second blinking LED (kvarh) may show up later, and the finder
    // tracks hand shake for us.
    this.finder.push(gray, t);
    if (this.roi) {
      this.roi = { ...this.roi, x: this.roi.x + this.finder.shift.dx, y: this.roi.y + this.finder.shift.dy };
    }
    if (!this.confirmed) {
      const leds = this.leds();
      if (this.roi === null) {
        if (leds.length === 1) this.lock(leds[0], false);
        else if (leds.length > 1) this.state = 'choose';
        return null;
      }
      if (this.tapped && this.blinks.length === 0) {
        const near = this.nearest(this.roi.x, this.roi.y, 2);
        if (near) this.roi = roiFor(near);
      }
      if (leds.length > 1 && !this.tapped) this.state = 'choose';
    }
    const roi = this.roi!;
    const v = sampleRoi(gray, this.w, this.h, roi);
    let blink = this.detector.push(t, v);
    // The finder lines frames up before it looks, so it still sees blinks the window misses when the hand
    // moves fast or frames drop. A flash it saw at our LED that we didn't count, counts.
    const led = this.nearest(roi.x, roi.y, 3);
    const seen = led ? led.times[led.times.length - 1] : undefined;
    if (blink === null && seen !== undefined && seen > this.finderT) blink = seen;
    if (seen !== undefined) this.finderT = Math.max(this.finderT, seen);
    // The same flash from both: once.
    if (blink !== null && Math.abs(blink - this.counted) <= 4 * this.finder.frameDt) blink = null;
    if (blink !== null) {
      this.counted = blink;
      // Back onto the LED the finder sees (it lines frames up, so a moving hand doesn't smear it). Only
      // without one, the brightest spot here: right after a blink taken mid-motion that can be off by pixels.
      const near = this.nearest(roi.x, roi.y, 3);
      this.roi = near ? { ...roiFor(near), r: roi.r } : recenter(gray, this.w, this.h, roi);
      this.take(blink);
    }
    return blink;
  }

  /**
   * A blink far too early for the steady rhythm is held back: if the next one lands on the old rhythm, the
   * early one was a glint on the LED and is dropped; otherwise the load really went up and both count.
   */
  private take(t: number): void {
    const b = this.blinks;
    const iv = b.slice(-6).slice(1).map((x, i, a) => x - b.slice(-6)[i]);
    const med = iv.length >= 3 ? [...iv].sort((x, y) => x - y)[iv.length >> 1] : 0;
    const last = b[b.length - 1];
    const accept = (x: number) => {
      this.blinks.push(x);
      this.power.addPulse(x);
    };
    if (this.pending !== null) {
      const x = t - last;
      const k = Math.round(x / med);
      const onRhythm = med > 0 && k >= 1 && Math.abs(x - k * med) <= 0.1 * k * med + 2 * this.finder.frameDt;
      if (!onRhythm) accept(this.pending);
      else this.lastDrop = t;
      this.pending = null;
      accept(t);
      return;
    }
    // Early again right after we dropped one: not a glint, the load went up (e.g. exactly doubled, so every
    // other blink still lands on the old rhythm). Take blinks as they come from here on.
    const recentDrop = this.lastDrop !== null && t - this.lastDrop < 3 * med;
    if (med > 0 && t - last < 0.6 * med && !recentDrop) {
      this.pending = t;
      return;
    }
    accept(t);
  }

  /** Places that flashed often enough to be a pulse LED, apart from each other. */
  leds(): Candidate[] {
    const out: Candidate[] = [];
    for (const c of this.finder.candidates(LOCK_BLINKS)) {
      if (out.every((o) => Math.hypot(o.x - c.x, o.y - c.y) > Math.max(5, o.r * 3))) out.push(c);
    }
    return out;
  }

  /** Read this LED from now on. `confirmed`: the user chose it. */
  lock(c: { x: number; y: number; r: number; times?: number[] }, confirmed = true): void {
    this.roi = roiFor(c);
    this.state = 'locked';
    this.confirmed = confirmed;
    this.tapped = false;
    this.detector.reset();
    this.power.reset();
    this.blinks.length = 0;
    this.pending = null;
    this.lastDrop = null;
    // Blinks seen while searching already count: no need to wait for new ones.
    for (const t of c.times ?? []) {
      this.blinks.push(t);
      this.power.addPulse(t);
    }
    const last = c.times?.length ? c.times[c.times.length - 1] : -Infinity;
    this.finderT = last;
    this.counted = last;
  }

  /** The user tapped the LED (frame coordinates). Snap to a nearby flashing place when there is one. */
  lockAt(x: number, y: number): void {
    const near = this.nearest(x, y, 1);
    if (near) return this.lock(near);
    // No flash seen there yet: read around the tap, and snap to the light once it flashes.
    this.lock({ x, y, r: 2.4 });
    this.tapped = true;
    this.confirmed = false;
  }

  private nearest(x: number, y: number, minBlinks: number): Candidate | undefined {
    return this.finder
      .candidates(minBlinks)
      .filter((c) => Math.hypot(c.x - x, c.y - y) < 10)
      .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
  }

  /** Forget the LED and look again. */
  search(): void {
    this.lastT = -Infinity;
    this.roi = null;
    this.confirmed = false;
    this.tapped = false;
    this.state = 'searching';
    this.finder.reset();
    this.detector.reset();
    this.power.reset();
    this.blinks.length = 0;
    this.pending = null;
    this.lastDrop = null;
    this.finderT = -Infinity;
    this.counted = -Infinity;
  }
}
