/**
 * Analyze FIND reference videos via ffmpeg frame extraction deltas.
 * Run: node scripts/analyze-find-refs.mjs
 */
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FF = 'C:/dev/tools/ffmpeg/ffmpeg-master-latest-win64-gpl/bin/ffmpeg.exe';
const REFS = path.join(ROOT, 'docs/refs');
const OUT = path.join(REFS, 'analysis');

function thumbHash(file) {
  const buf = execFileSync(
    FF,
    ['-hide_banner', '-i', file, '-vf', 'scale=16:16,format=gray', '-f', 'rawvideo', '-'],
    { stdio: ['ignore', 'pipe', 'ignore'] }
  );
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum = (sum + buf[i]) | 0;
  return { sum, len: buf.length };
}

function hamming(a, b) {
  let d = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) d++;
  return d;
}

function analyzeFrames(name) {
  const dir = path.join(OUT, `${name}-frames`);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).sort();
  const rows = [];
  let prev = null;
  for (const f of files) {
    const p = path.join(dir, f);
    const raw = execFileSync(
      FF,
      ['-hide_banner', '-i', p, '-vf', 'scale=16:16,format=gray', '-f', 'rawvideo', '-'],
      { stdio: ['ignore', 'pipe', 'ignore'] }
    );
    const idx = parseInt(f.match(/(\d+)/)?.[1] || '0', 10);
    const t = (idx - 1) * 0.5;
    const change = prev ? hamming(prev, raw) : 0;
    const pct = prev ? ((change / raw.length) * 100).toFixed(1) : '0.0';
    rows.push({ t: t.toFixed(1), file: f, changePct: pct, size: fs.statSync(p).size });
    prev = raw;
  }
  return rows;
}

function probeVideo(file) {
  const json = execFileSync(
    'C:/dev/tools/ffmpeg/ffmpeg-master-latest-win64-gpl/bin/ffprobe.exe',
    ['-v', 'error', '-show_format', '-show_streams', '-select_streams', 'v:0', '-print_format', 'json', file],
    { encoding: 'utf8' }
  );
  return JSON.parse(json);
}

const videos = [
  { key: 'find-ref-dashboard', file: 'find-ref-dashboard.mov', label: 'SMART-WAR dashboard (Video 1)' },
  { key: 'find-ref-hud-radar', file: 'find-ref-hud-radar.mov', label: 'PACOM HUD/radar (Video_1)' },
];

const report = { generatedAt: new Date().toISOString(), videos: [] };

for (const v of videos) {
  const full = path.join(REFS, v.file);
  const meta = probeVideo(full);
  const stream = meta.streams?.[0] || {};
  const fmt = meta.format || {};
  const frames = analyzeFrames(v.key);
  const peaks = frames.filter((r) => parseFloat(r.changePct) > 8);
  report.videos.push({
    label: v.label,
    file: v.file,
    durationSec: Number(fmt.duration || stream.duration || 0).toFixed(2),
    fps: stream.r_frame_rate || '24/1',
    resolution: `${stream.width}x${stream.height}`,
    frameDeltas: frames,
    motionPeaks: peaks,
    beatMap: inferBeats(frames),
  });
}

function inferBeats(rows) {
  const beats = [];
  let phase = 'idle';
  for (const r of rows) {
    const c = parseFloat(r.changePct);
    if (c > 12 && phase !== 'build') {
      beats.push({ atSec: r.t, event: 'layout_build', changePct: r.changePct });
      phase = 'build';
    } else if (c < 3 && phase === 'build') {
      beats.push({ atSec: r.t, event: 'settle', changePct: r.changePct });
      phase = 'hold';
    } else if (c > 6 && phase === 'hold') {
      beats.push({ atSec: r.t, event: 'pulse_update', changePct: r.changePct });
    }
  }
  if (rows.length) {
    beats.push({ atSec: rows[0].t, event: 'intro', changePct: rows[0].changePct });
    beats.push({ atSec: rows[rows.length - 1].t, event: 'end_state', changePct: rows[rows.length - 1].changePct });
  }
  return beats;
}

const outFile = path.join(OUT, 'find-refs-report.json');
fs.writeFileSync(outFile, JSON.stringify(report, null, 2));

for (const v of report.videos) {
  console.log(`\n${v.label}`);
  console.log(`  ${v.resolution} · ${v.durationSec}s · ${v.fps}`);
  console.log('  Motion peaks (>8% pixel delta @2fps):');
  for (const p of v.motionPeaks) console.log(`    t=${p.t}s  Δ${p.changePct}%  (${p.file})`);
  console.log('  Inferred beat map:');
  for (const b of v.beatMap) console.log(`    t=${b.atSec}s  ${b.event}  Δ${b.changePct}%`);
}
console.log(`\nWrote ${outFile}`);