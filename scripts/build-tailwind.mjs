/**
 * Compile Tailwind CSS (replaces cdn.tailwindcss.com JIT).
 * Run: npm run build:css  or automatically from build-deploy.mjs
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'css', 'tailwind.css');

export function buildTailwind() {
  const nm = path.join(ROOT, 'node_modules', 'tailwindcss');
  if (!fs.existsSync(nm)) {
    console.log('Installing Tailwind devDependencies…');
    execSync('npm install --no-audit --no-fund', { cwd: ROOT, stdio: 'inherit' });
  }
  console.log('Building tailwind.css…');
  execSync('npm run build:css', { cwd: ROOT, stdio: 'inherit' });
  const kb = (fs.statSync(OUT).size / 1024).toFixed(1);
  console.log(`tailwind.css: ${kb} KB`);
}