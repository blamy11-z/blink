/**
 * Run the real pipeline on a video file: npx tsx scripts/eval_video.ts <video> [imp=1000] [from=0] [seconds=60]
 * Prints where the LED was found, every blink, and the watts estimate.
 */
import { spawn } from 'node:child_process';
import { Meter } from '../src/core/meter';
import { toGray } from '../src/core/roi';

const [file, impArg, fromArg, secArg] = process.argv.slice(2);
const imp = Number(impArg ?? 1000);
const W = 160;

function probe(): Promise<{ w: number; h: number; fps: number }> {
  return new Promise((res) => {
    const p = spawn('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height,r_frame_rate', '-of', 'csv=p=0', file]);
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('close', () => {
      const [w, h, r] = out.trim().split(',');
      const [a, b] = r.split('/').map(Number);
      res({ w: +w, h: +h, fps: a / (b || 1) });
    });
  });
}

const { w, h, fps } = await probe();
const H = Math.round((h / w) * W);
const meter = new Meter(W, H, imp);
const ff = spawn('ffmpeg', ['-v', 'error', '-ss', fromArg ?? '0', '-t', secArg ?? '60', '-i', file, '-vf', `scale=${W}:${H}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-']);
const frameBytes = W * H * 4;
let buf = Buffer.alloc(0);
let i = 0;
let lastState = '';
const gray = new Uint8Array(W * H);
ff.stdout.on('data', (d: Buffer) => {
  buf = Buffer.concat([buf, d]);
  while (buf.length >= frameBytes) {
    const rgba = new Uint8Array(buf.subarray(0, frameBytes));
    buf = buf.subarray(frameBytes);
    const t = i++ / fps;
    const blink = meter.frame(toGray(rgba, gray).slice(), t);
    if (meter.state !== lastState) {
      lastState = meter.state;
      const where = meter.roi ? `at (${meter.roi.x.toFixed(0)},${meter.roi.y.toFixed(0)}) r=${meter.roi.r.toFixed(1)}` : '';
      console.log(`${t.toFixed(2)}s ${meter.state} ${where} leds=${JSON.stringify(meter.leds().map((c) => [Math.round(c.x), Math.round(c.y), c.blinks]))}`);
    }
    if (blink !== null) {
      const wv = meter.power.watts();
      console.log(`  blink ${blink.toFixed(2)}s  ${wv ? wv.toFixed(0) + ' W' : ''}`);
    }
  }
});
ff.on('close', () => {
  const b = meter.blinks;
  const iv = b.slice(1).map((t, k) => +(t - b[k]).toFixed(2));
  const all = meter.finder.candidates(2).slice(0, 8);
  console.log('CANDS ' + JSON.stringify(all.map((c) => [+c.x.toFixed(1), +c.y.toFixed(1), c.blinks])));
  console.log('TIMES ' + JSON.stringify(all.map((c) => c.times.map((x) => +x.toFixed(2)))));
  console.log(`frames=${i} fps=${fps.toFixed(2)} blinks=${b.length} watts=${meter.power.watts()?.toFixed(0)} intervals=${iv.join(' ')}`);
});
