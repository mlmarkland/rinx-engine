/**
 * P-3V — encode hero source into mobile/desktop MP4 + WebP poster.
 * Source: videos/hero.mp4 (dev only — not deployed)
 * Outputs: hero-mobile.mp4, hero-desktop.mp4, hero-poster.webp
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawnSync } from 'child_process';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'videos', 'hero.mp4');
const OUT_DIR = path.join(ROOT, 'videos');

const OUTPUTS = [
  { name: 'hero-mobile.mp4', label: 'mobile' },
  { name: 'hero-desktop.mp4', label: 'desktop' },
  { name: 'hero-poster.webp', label: 'poster' }
];

function resolveFfmpeg() {
  const winget = path.join(
    process.env.LOCALAPPDATA || '',
    'Microsoft',
    'WinGet',
    'Links',
    'ffmpeg.exe'
  );
  if (winget && fs.existsSync(winget)) return winget;

  const probe = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8', shell: true });
  if (probe.status === 0) return 'ffmpeg';
  return null;
}

function runFfmpeg(ffmpeg, args, label) {
  const result = spawnSync(ffmpeg, args, { encoding: 'utf8', shell: true });
  if (result.status !== 0) {
    const err = (result.stderr || result.stdout || '').trim();
    throw new Error(`ffmpeg ${label} failed (exit ${result.status}): ${err.slice(-800)}`);
  }
}

function kb(filePath) {
  return Math.round(fs.statSync(filePath).size / 1024);
}

export function encodeHeroVideo({ src = SRC, outDir = OUT_DIR, force = false } = {}) {
  if (!fs.existsSync(src)) {
    throw new Error(`Missing hero source: ${src}`);
  }

  fs.mkdirSync(outDir, { recursive: true });

  const mobileOut = path.join(outDir, 'hero-mobile.mp4');
  const desktopOut = path.join(outDir, 'hero-desktop.mp4');
  const posterOut = path.join(outDir, 'hero-poster.webp');

  const needsEncode = force || OUTPUTS.some(({ name }) => !fs.existsSync(path.join(outDir, name)));
  if (!needsEncode) {
    const sizes = OUTPUTS.map(({ name }) => `${name} ${kb(path.join(outDir, name))} KB`).join(', ');
    console.log(`HERO video outputs up to date (${sizes})`);
    return { skipped: true, outputs: OUTPUTS.map(({ name }) => path.join(outDir, name)) };
  }

  const ffmpeg = resolveFfmpeg();
  if (!ffmpeg) {
    throw new Error('ffmpeg not found — install via winget install Gyan.FFmpeg');
  }

  console.log(`ENCODE hero source: ${path.basename(src)} (${kb(src)} KB)`);

  runFfmpeg(ffmpeg, [
    '-y',
    '-i', src,
    '-vf', 'scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2',
    '-c:v', 'libx264',
    '-profile:v', 'baseline',
    '-level', '3.1',
    '-pix_fmt', 'yuv420p',
    '-preset', 'medium',
    '-crf', '30',
    '-an',
    '-movflags', '+faststart',
    mobileOut
  ], 'hero-mobile');

  runFfmpeg(ffmpeg, [
    '-y',
    '-i', src,
    '-c:v', 'libx264',
    '-preset', 'medium',
    '-crf', '28',
    '-an',
    '-movflags', '+faststart',
    desktopOut
  ], 'hero-desktop');

  runFfmpeg(ffmpeg, [
    '-y',
    '-ss', '1',
    '-i', src,
    '-vframes', '1',
    '-vf', 'scale=960:540:force_original_aspect_ratio=decrease',
    '-c:v', 'libwebp',
    '-quality', '82',
    posterOut
  ], 'hero-poster');

  const report = OUTPUTS.map(({ name }) => `${name} ${kb(path.join(outDir, name))} KB`).join(', ');
  console.log(`ENCODE hero outputs: ${report}`);
  return { skipped: false, outputs: OUTPUTS.map(({ name }) => path.join(outDir, name)) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const force = process.argv.includes('--force');
  encodeHeroVideo({ force });
}