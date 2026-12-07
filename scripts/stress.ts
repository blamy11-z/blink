/**
 * Stress test: hand-held footage from scripts/real_life.py through the real pipeline.
 * npx tsx scripts/stress.ts [dir=.scratch/life]   (generate clips first: bash scripts/stress_gen.sh)
 * For each clip: time to lock, final watts and error, worst reading shown after lock, false locks.
 */
import { spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { Meter } from '../src/core/meter';
import { toGray } from '../src/core/roi';

const dir = process.argv[2] ?? '.scratch/life';
const W = 160;

function run(file: string, imp: number, truth: number) {
  return new Promise<string>((done) => {
    const H = 120;
    const meter = new Meter(W, H, imp);
    const ff = spawn('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=${W}:${H}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-']);
    const fb = W * H * 4;
    let buf = Buffer.alloc(0);
    let i = 0;
    let lockT: number | null = null;
    let choose = false;
    let worst = 0;
    let shown = 0;
    const gray = new Uint8Array(W * H);
    ff.stdout.on('data', (d: Buffer) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= fb) {
        const rgba = new Uint8Array(buf.subarray(0, fb));
        buf = buf.subarray(fb);
        const t = i++ / 30;
        meter.frame(toGray(rgba, gray).slice(), t);
        if (meter.state === 'choose') choose = true;
        if (meter.state === 'locked' && lockT === null) lockT = t;
        const w = meter.state === 'locked' ? meter.power.watts() : null;
        if (w !== null) {
          shown++;
          if (truth > 0) worst = Math.max(worst, Math.abs(w - truth) / truth);
        }
      }
    });
    ff.on('close', () => {
      const w = meter.power.watts();
      const name = file.split('/').pop()!.replace('.mp4', '');
      if (truth === 0) {
        done(`${name.padEnd(34)} ${lockT === null && !choose ? 'OK   no lock' : `FAIL locked at ${lockT?.toFixed(1)}s ${choose ? '(choose)' : ''}`}`);
        return;
      }
      const err = w ? ((w - truth) / truth) * 100 : NaN;
      const ok = w !== null && Math.abs(err) < 3 && worst < 0.08;
      done(
        `${name.padEnd(34)} ${ok ? 'OK  ' : 'FAIL'} lock ${lockT === null ? '  —  ' : (lockT.toFixed(1) + 's').padStart(5)}${choose ? ' choose' : '       '}` +
          ` final ${w ? w.toFixed(0).padStart(5) : '    —'} W (${isNaN(err) ? '—' : (err >= 0 ? '+' : '') + err.toFixed(1) + '%'})` +
          ` worst shown ${(worst * 100).toFixed(1)}%  readings ${shown}`,
      );
    });
  });
}

const metas = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .map((f) => ({ f, ...JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) }));
const lines = await Promise.all(metas.map((m) => run(`${dir}/${m.f.replace('.json', '.mp4')}`, m.imp, m.watts)));
console.log(lines.sort().join('\n'));
