import fs from 'node:fs';
import path from 'node:path';

/**
 * Cross-platform (Windows 7+ / Linux / macOS) self-hosted local disk paths.
 * Zero third-party cloud storage or external database required.
 *
 * Configure via environment variables:
 *   - MASTIBASE_DATA_DIR (e.g. "D:\\MastiBaseData" or "C:\\MastiBase\\data")
 *   - MASTIBASE_UPLOADS_DIR (optional override for media files folder)
 */
export function getStorageRootDir(): string {
  const configured = (
    process.env['MASTIBASE_DATA_DIR'] ||
    process.env['DATA_DIR'] ||
    process.env['STORAGE_DIR'] ||
    ''
  ).trim();
  const root = configured ? path.resolve(configured) : path.resolve(process.cwd(), 'mastibase-data');
  try {
    fs.mkdirSync(root, { recursive: true });
  } catch {
    // Directory creation will be retried on write if needed
  }
  return root;
}

export function getLocalUploadsDir(): string {
  const configured = (process.env['MASTIBASE_UPLOADS_DIR'] || '').trim();
  const uploadsDir = configured ? path.resolve(configured) : path.join(getStorageRootDir(), 'uploads');
  try {
    fs.mkdirSync(uploadsDir, { recursive: true });
  } catch {
    // Ignore read-only probe failures
  }
  return uploadsDir;
}

export function getLocalStateDir(): string {
  const stateDir = path.join(getStorageRootDir(), 'state');
  try {
    fs.mkdirSync(stateDir, { recursive: true });
  } catch {
    // Ignore read-only probe failures
  }
  return stateDir;
}

export function getLocalStateFile(): string {
  return path.join(getLocalStateDir(), 'mastibase_state.json');
}

export function getLocalJwtSecretFile(): string {
  return path.join(getLocalStateDir(), 'jwt.secret');
}
