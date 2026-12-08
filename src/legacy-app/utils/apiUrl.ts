// @ts-nocheck
/**
 * Centralized API and Server URL Manager
 * Supports:
 * 1. Runtime custom server URL via localStorage ('mb_custom_server_url')
 * 2. Build-time custom server URL via Vite env ('VITE_API_BASE_URL')
 * 3. Default fallback to current host / origin (relative paths)
 */

export const getPublicServerUrl = (): string => {
  const envPublic = ((import.meta as any).env?.VITE_PUBLIC_SERVER_URL as string)?.trim() ||
    ((import.meta as any).env?.VITE_API_BASE_URL as string)?.trim();
  if (envPublic) {
    return envPublic.replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined') {
    const custom = localStorage.getItem('mb_custom_server_url')?.trim();
    if (custom) {
      return custom.replace(/\/+$/, '');
    }
    return window.location.origin;
  }
  return 'http://localhost:3000';
};

export const PUBLIC_SERVER_URL = getPublicServerUrl();
export const DEFAULT_MASTI_CLOUD_URL = PUBLIC_SERVER_URL;
export const DEFAULT_MASTI_API_KEY = '';
export const MASTER_ADMIN_EMAIL = '';

const isStaleOrDeadHost = (url: string): boolean => {
  const lower = url.toLowerCase();
  return (
    lower.includes('://masti-base.lovable.app') ||
    lower.includes('.replit.app') ||
    lower.includes('rajkalifacts')
  );
};

export const getApiBaseUrl = (): string => {
  if (typeof window !== 'undefined') {
    const custom = localStorage.getItem('mb_custom_server_url')?.trim();
    if (custom) {
      const normalized = custom.replace(/\/+$/, '');
      if (isStaleOrDeadHost(normalized) || normalized === window.location.origin) {
        localStorage.removeItem('mb_custom_server_url');
      } else {
        return normalized;
      }
    }
  }

  const envUrl = ((import.meta as any).env?.VITE_API_BASE_URL as string)?.trim();
  if (envUrl) {
    const normalized = envUrl.replace(/\/+$/, '');
    if (!isStaleOrDeadHost(normalized)) {
      return normalized;
    }
  }

  return '';
};

export const getEffectiveApiBaseUrl = (): string => {
  const base = getApiBaseUrl();
  if (base) return base;
  if (typeof window !== 'undefined') {
    return window.location.origin;
  }
  return 'http://localhost:3000';
};

export const setCustomServerUrl = (url: string) => {
  const clean = url.trim().replace(/\/+$/, '');
  if (clean) {
    localStorage.setItem('mb_custom_server_url', clean);
  } else {
    localStorage.removeItem('mb_custom_server_url');
  }
};

export const apiUrl = (path: string): string => {
  const base = getApiBaseUrl();
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return base ? `${base}${cleanPath}` : cleanPath;
};

export const fetchWithOriginFallback = async (
  path: string,
  init?: RequestInit
): Promise<Response> => {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const target = apiUrl(cleanPath);
  try {
    return await fetch(target, init);
  } catch (err) {
    if (target !== cleanPath) {
      const fallbackRes = await fetch(cleanPath, init);
      if (typeof window !== 'undefined') {
        localStorage.removeItem('mb_custom_server_url');
      }
      return fallbackRes;
    }
    throw err;
  }
};

export const testServerConnection = async (testUrl?: string): Promise<{
  success: boolean;
  latencyMs?: number;
  serverInfo?: any;
  error?: string;
}> => {
  const baseUrl = (testUrl !== undefined ? testUrl.trim().replace(/\/+$/, '') : getApiBaseUrl()) || '';
  const target = baseUrl ? `${baseUrl}/api/v1/health` : `/api/v1/health`;
  const startTime = Date.now();

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);

    const res = await fetch(target, {
      signal: controller.signal,
      headers: {
        'Accept': 'application/json'
      }
    });
    clearTimeout(timeout);

    const latencyMs = Date.now() - startTime;
    if (res.ok || res.status === 302 || res.status === 301 || res.status < 500) {
      const data = await res.json().catch(() => ({ status: res.status, statusText: res.statusText }));
      return { success: true, latencyMs, serverInfo: data };
    } else {
      return {
        success: true,
        latencyMs,
        serverInfo: { status: res.status, statusText: res.statusText }
      };
    }
  } catch (err: any) {
    // If /api/v1/health fails, try testing root
    try {
      const pingTarget = baseUrl ? `${baseUrl}/` : `/`;
      const res2 = await fetch(pingTarget, { method: 'HEAD' });
      const latencyMs = Date.now() - startTime;
      if (res2.ok || res2.status < 500) {
        return { success: true, latencyMs };
      }
    } catch {
      // ignore
    }

    return {
      success: false,
      error: err?.name === 'AbortError' ? 'Connection timed out (6s)' : (err?.message || 'Failed to reach server')
    };
  }
};
