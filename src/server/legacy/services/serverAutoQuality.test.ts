import { describe, expect, it, vi } from 'vitest';
import {
  schedulePendingVideosSweep,
  scheduleServerAutoQuality,
  type ServerStorageBridge,
} from './serverAutoQuality';

describe('server automatic quality scheduling', () => {
  it('leaves transcoding to the browser instead of starting server-side work', () => {
    const storage: ServerStorageBridge = {
      readUploadBuffer: vi.fn(async () => new Uint8Array()),
      saveUploadBuffer: vi.fn(async () => undefined),
      patchMediaRecord: vi.fn(async () => null),
    };

    expect(scheduleServerAutoQuality('video-123', storage)).toBe(false);
    expect(storage.readUploadBuffer).not.toHaveBeenCalled();
    expect(storage.saveUploadBuffer).not.toHaveBeenCalled();
    expect(storage.patchMediaRecord).not.toHaveBeenCalled();
  });

  it('does not start a server-side sweep', () => {
    const storage: ServerStorageBridge = {
      readUploadBuffer: vi.fn(async () => new Uint8Array()),
      saveUploadBuffer: vi.fn(async () => undefined),
      patchMediaRecord: vi.fn(async () => null),
    };

    expect(schedulePendingVideosSweep(storage)).toBe(false);
    expect(storage.readUploadBuffer).not.toHaveBeenCalled();
    expect(storage.saveUploadBuffer).not.toHaveBeenCalled();
    expect(storage.patchMediaRecord).not.toHaveBeenCalled();
  });
});