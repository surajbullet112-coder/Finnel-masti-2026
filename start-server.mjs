import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function loadDotEnv(cwd) {
  const envFile = path.join(cwd, '.env');
  if (!fs.existsSync(envFile)) return;
  try {
    const raw = fs.readFileSync(envFile, 'utf-8');
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore malformed optional .env entries
  }
}

const cwd = process.cwd();
loadDotEnv(cwd);

const port = process.env['PORT'] || '3000';
const host = process.env['HOST'] || '0.0.0.0';
process.env['PORT'] = port;
process.env['HOST'] = host;

const dataDir = path.resolve(process.env['MASTIBASE_DATA_DIR'] || process.env['DATA_DIR'] || path.join(cwd, 'mastibase-data'));
const uploadsDir = path.resolve(process.env['MASTIBASE_UPLOADS_DIR'] || path.join(dataDir, 'uploads'));
const stateDir = path.join(dataDir, 'state');

fs.mkdirSync(uploadsDir, { recursive: true });
fs.mkdirSync(stateDir, { recursive: true });

const publicUrl = (
  process.env['MASTIBASE_PUBLIC_URL'] ||
  process.env['PUBLIC_URL'] ||
  (process.env['APP_URL'] && process.env['APP_URL'] !== 'MY_APP_URL' ? process.env['APP_URL'] : '') ||
  `http://localhost:${port}`
).replace(/\/+$/, '');

console.log('=======================================================');
console.log(' MastiBase Hybrid Media Server (Local Disk + Optional Supabase)');
console.log(` Storage Mode      : ${process.env['MASTIBASE_STORAGE_MODE'] || 'auto'}`);
console.log(` Disk Storage Root : ${dataDir}`);
console.log(` Media Uploads Dir : ${uploadsDir}`);
console.log(` Public Base URL   : ${publicUrl}`);
console.log(` Listening On      : http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
console.log('=======================================================');

const builtEntry = path.join(cwd, '.output', 'server', 'index.mjs');
if (fs.existsSync(builtEntry)) {
  await import(pathToFileURL(builtEntry).href);
} else {
  const { createServer } = await import('vite');
  const server = await createServer({
    server: {
      host,
      port: Number(port) || 3000,
    },
  });
  await server.listen();
  server.printUrls();
}
