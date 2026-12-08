import { spawnSync } from 'node:child_process';
import path from 'node:path';

process.env['NITRO_PRESET'] = process.env['NITRO_PRESET'] || 'node-server';
const viteBin = path.resolve(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js');
const result = spawnSync(process.execPath, [viteBin, 'build'], {
  stdio: 'inherit',
  env: process.env,
});
process.exit(result.status ?? 1);
