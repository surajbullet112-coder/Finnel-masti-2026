/**
 * Video variants are encoded in the browser, where Mediabunny or the hosted
 * FFmpeg WASM worker is available. The Worker server only stores and serves
 * those files; it must not attempt native video encoding.
 */
export interface ServerStorageBridge {
  readUploadBuffer: (key: string) => Promise<Uint8Array>;
  saveUploadBuffer: (key: string, value: Uint8Array | string, contentType: string) => Promise<void>;
  patchMediaRecord: (mediaId: string, patch: Record<string, unknown>) => Promise<unknown>;
}

export function scheduleServerAutoQuality(_mediaId: string, _storage: ServerStorageBridge): boolean {
  return false;
}

export function schedulePendingVideosSweep(_storage: ServerStorageBridge): boolean {
  return false;
}