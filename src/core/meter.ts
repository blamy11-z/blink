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
    const blink = this.detector.push(t, v);
    if (blink !== null) {
      this.roi = recenter(gray, this.w, this.h, roi);
      this.blinks.push(blink);
      this.power.addPulse(blink);
    }
    return blink;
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
    // Blinks seen while searching already count: no need to wait for new ones.
    for (const t of c.times ?? []) {
      this.blinks.push(t);
      this.power.addPulse(t);
    }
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
  }
}
