/**
 * Start deploy-folder preview on port 3002 (spawns serve.mjs from ../rinx-deploy)
 */
import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const DEPLOY = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'deploy');
const serve = path.join(DEPLOY, 'serve.mjs');

const env = {
  ...process.env,
  PORT: process.env.PORT || '3002',
  TARGETING_API_URL: process.env.TARGETING_API_URL || 'http://127.0.0.1:8000',
  RINX_PREVIEW_BUILD: 'rinx-deploy-bundle'
};

console.log(`Deploy preview: http://localhost:${env.PORT}`);
console.log(`Root: ${DEPLOY}`);
console.log(`Targeting API: ${env.TARGETING_API_URL}`);

const child = spawn(process.execPath, [serve], { cwd: DEPLOY, env, stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 0));