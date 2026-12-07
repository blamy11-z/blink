/**
 * Where frames come from: the phone's camera, or the demo meter drawn on a canvas. Either way every frame is
 * shrunk to FRAME_W pixels wide and turned into red-weighted gray for the detector.
 */
import { toGray } from './core/roi';

export const FRAME_W = 160;

export interface Frame {
  gray: Uint8Array;
  w: number;
  h: number;
  /** Seconds, on the performance.now() clock. */
  t: number;
}

export interface Source {
  /** Element to show (video or canvas); fills its box with object-fit: cover. */
  readonly view: HTMLVideoElement | HTMLCanvasElement;
  /** Full-size picture dimensions. */
  size(): { w: number; h: number };
  start(onFrame: (f: Frame) => void): Promise<void>;
  stop(): void;
}

class Shrinker {
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
  private gray = new Uint8Array(0);

  frame(img: CanvasImageSource, w: number, h: number, t: number): Frame {
    const fw = FRAME_W;
    const fh = Math.max(1, Math.round((h / w) * fw));
    if (this.canvas.width !== fw || this.canvas.height !== fh) {
      this.canvas.width = fw;
      this.canvas.height = fh;
      this.gray = new Uint8Array(fw * fh);
    }
    this.ctx.imageSmoothingQuality = 'medium';
    this.ctx.drawImage(img, 0, 0, fw, fh);
    const data = this.ctx.getImageData(0, 0, fw, fh).data;
    return { gray: toGray(data, this.gray).slice(), w: fw, h: fh, t };
  }
}

export class CameraSource implements Source {
  readonly view = document.createElement('video');
  private stream: MediaStream | null = null;
  private running = false;
  private shrink = new Shrinker();

  constructor() {
    this.view.muted = true;
    this.view.playsInline = true;
    this.view.setAttribute('playsinline', '');
  }

  size() {
    return { w: this.view.videoWidth || 640, h: this.view.videoHeight || 480 };
  }

  async start(onFrame: (f: Frame) => void): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
    });
    this.view.srcObject = this.stream;
    await this.view.play();
    this.running = true;
    const v = this.view;
    const hasRvfc = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
    const tick = (now: number, meta?: VideoFrameCallbackMetadata) => {
      if (!this.running) return;
      const ms = meta?.captureTime ?? meta?.presentationTime ?? now;
      if (v.videoWidth) onFrame(this.shrink.frame(v, v.videoWidth, v.videoHeight, ms / 1000));
      if (hasRvfc) v.requestVideoFrameCallback(tick);
      else requestAnimationFrame((n) => tick(n));
    };
    if (hasRvfc) v.requestVideoFrameCallback(tick);
    else requestAnimationFrame((n) => tick(n));
  }

  /** Optical/digital zoom when the camera supports it. Returns the zoom range, or null. */
  zoomRange(): { min: number; max: number } | null {
    const track = this.stream?.getVideoTracks()[0];
    const caps = track?.getCapabilities?.() as (MediaTrackCapabilities & { zoom?: { min: number; max: number } }) | undefined;
    return caps?.zoom ? { min: caps.zoom.min, max: caps.zoom.max } : null;
  }

  async setZoom(z: number): Promise<void> {
    const track = this.stream?.getVideoTracks()[0];
    await track?.applyConstraints({ advanced: [{ zoom: z } as MediaTrackConstraintSet] }).catch(() => undefined);
  }

  stop(): void {
    this.running = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.view.srcObject = null;
  }
}

/** Anything that can draw a picture of a meter at a time (the demo house). */
export interface Painter {
  readonly w: number;
  readonly h: number;
  paint(ctx: CanvasRenderingContext2D, t: number): void;
}

export class CanvasSource implements Source {
  readonly view = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private timer = 0;
  private shrink = new Shrinker();

  constructor(private painter: Painter) {
    this.view.width = painter.w;
    this.view.height = painter.h;
    this.ctx = this.view.getContext('2d', { willReadFrequently: true })!;
  }

  size() {
    return { w: this.painter.w, h: this.painter.h };
  }

  async start(onFrame: (f: Frame) => void): Promise<void> {
    const fps = 30;
    const step = () => {
      const t = performance.now() / 1000;
      this.painter.paint(this.ctx, t);
      onFrame(this.shrink.frame(this.view, this.painter.w, this.painter.h, t));
    };
    this.timer = window.setInterval(step, 1000 / fps);
  }

  stop(): void {
    clearInterval(this.timer);
  }
}
