// Bridges an incoming web Request to the MastiBase Express-style app.
// Supports both 100% local disk persistence (Windows 7+ / Linux / macOS) AND optional Supabase sync.
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import app from "./app";
import { db } from "./db";
import { resolveUserFromAuth, verifySignedUploadToken } from "./middleware/auth";
import { createRes } from "./shims/express";
import {
  getSafeServeMimeType,
  isSupportedServeKey,
  MAX_UPLOAD_FILE_BYTES,
  normalizeUploadedMime,
  resolveContainedPath,
  validateUploadedFileBytes,
} from "./services/uploadSafety";
import { normalizeStorageKey, parseByteRange } from "./services/videoQuality";
import {
  schedulePendingVideosSweep,
  scheduleServerAutoQuality,
  type ServerStorageBridge,
} from "./services/serverAutoQuality";
import { getLocalStateFile, getLocalUploadsDir } from "./storagePaths";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS, PATCH",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-api-key, x-user-id, x-user-name, X-Requested-With, Range, Accept, Cache-Control",
  "Access-Control-Expose-Headers": "Content-Range, Accept-Ranges, Content-Length, Content-Type",
};

const UPLOAD_SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "sandbox",
  "Content-Disposition": "inline",
};

let hydratedStateFilePath: string | null = null;
let supabaseHydrated = false;
let writeTail: Promise<void> = Promise.resolve();

function hasSupabaseAdminEnv(): boolean {
  if (String(process.env["MASTIBASE_STORAGE_MODE"] || "").trim().toLowerCase() === "local") {
    return false;
  }
  return Boolean(process.env["SUPABASE_URL"] && process.env["SUPABASE_SERVICE_ROLE_KEY"]);
}

async function getSupabaseAdminClient() {
  if (!hasSupabaseAdminEnv()) return null;
  try {
    const mod = await import("@/integrations/supabase/client.server");
    return mod.supabaseAdmin;
  } catch {
    return null;
  }
}

function runWithWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeTail.then(fn, fn);
  writeTail = next.then(() => undefined, () => undefined);
  return next;
}

function persistLocalStateFile() {
  const stateFile = getLocalStateFile();
  const backupFile = `${stateFile}.backup`;
  try {
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    const serialized = JSON.stringify(db.__snapshot());
    const tmpFile = `${stateFile}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmpFile, serialized, "utf-8");
    if (fs.existsSync(stateFile)) {
      try {
        fs.copyFileSync(stateFile, backupFile);
      } catch {
        // Ignore backup copy failure
      }
    }
    try {
      fs.renameSync(tmpFile, stateFile);
    } catch {
      fs.writeFileSync(stateFile, serialized, "utf-8");
      try { fs.unlinkSync(tmpFile); } catch {}
    }
  } catch (err) {
    console.error("[MastiBase] Failed to persist local disk state:", err);
  }
}

async function persistHybridState() {
  persistLocalStateFile();
  const supabaseAdmin = await getSupabaseAdminClient();
  if (supabaseAdmin) {
    try {
      await (supabaseAdmin as any)
        .from("app_state")
        .upsert(
          {
            id: "mastibase_main",
            payload: db.__snapshot(),
            updated_at: new Date().toISOString(),
          },
          { onConflict: "id" }
        );
    } catch (err) {
      console.warn("[MastiBase] Supabase state sync skipped:", (err as any)?.message || err);
    }
  }
}

function resolveMediaForStorageKey(safeKey: string): {
  found: boolean;
  isPrivate: boolean;
  ownerId?: string;
  mediaId: string;
  tokenVersion: number;
} {
  const encodedKey = safeKey.split("/").map(encodeURIComponent).join("/");
  const suffixPlain = `/uploads/${safeKey}`;
  const suffixEncoded = `/uploads/${encodedKey}`;

  const matchesUrl = (raw?: string) => {
    if (!raw || typeof raw !== "string") return false;
    const withoutQuery = (raw.split("?")[0] ?? "").split("#")[0] ?? "";
    return withoutQuery.endsWith(suffixPlain) || withoutQuery.endsWith(suffixEncoded);
  };

  for (const media of db.getAllMedia()) {
    let referencesKey =
      media.storedName === safeKey ||
      matchesUrl(media.fileUrl) ||
      matchesUrl(media.videoUrl) ||
      matchesUrl(media.posterUrl) ||
      matchesUrl(media.thumbnailUrl) ||
      matchesUrl(media.music?.url);

    if (!referencesKey && media.qualityFiles) {
      referencesKey = Object.values(media.qualityFiles).some((v) => v === safeKey);
    }

    if (!referencesKey && media.hlsFiles) {
      for (const entry of Object.values(media.hlsFiles)) {
        if (!entry) continue;
        if (
          entry.playlist === safeKey ||
          entry.initSegment === safeKey ||
          (Array.isArray(entry.segments) && entry.segments.includes(safeKey))
        ) {
          referencesKey = true;
          break;
        }
      }
    }

    if (referencesKey) {
      return {
        found: true,
        isPrivate: media.visibility === "private",
        ownerId: media.userId,
        mediaId: media.id,
        tokenVersion: Math.max(1, Math.floor(Number((media as any).tokenVersion) || 1)),
      };
    }
  }

  for (const user of db.getUsers()) {
    if (matchesUrl((user as any).avatarUrl)) {
      return {
        found: true,
        isPrivate: false,
        ownerId: user.id,
        mediaId: "",
        tokenVersion: 1,
      };
    }
  }

  return { found: false, isPrivate: true, mediaId: "", tokenVersion: 1 };
}

export async function handleLegacy(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

  const url = new URL(request.url);
  const localUploadsDir = getLocalUploadsDir();
  const localStateFile = getLocalStateFile();

  const loadDbState = async (): Promise<void> => {
    if (hydratedStateFilePath !== localStateFile) {
      hydratedStateFilePath = localStateFile;
      const candidates = [localStateFile, `${localStateFile}.backup`];
      let loadedLocal = false;
      for (const candidate of candidates) {
        if (!fs.existsSync(candidate)) continue;
        try {
          const parsed = JSON.parse(fs.readFileSync(candidate, "utf-8"));
          db.__hydrate(parsed);
          loadedLocal = true;
          break;
        } catch {
          // Try backup or optional Supabase
        }
      }

      if (!loadedLocal && !supabaseHydrated) {
        const supabaseAdmin = await getSupabaseAdminClient();
        if (supabaseAdmin) {
          try {
            const { data } = await (supabaseAdmin as any)
              .from("app_state")
              .select("payload")
              .eq("id", "mastibase_main")
              .maybeSingle();
            if (data?.payload) {
              db.__hydrate(data.payload);
              persistLocalStateFile();
            }
          } catch {
            // Keep initialized seed state
          }
          supabaseHydrated = true;
        }
      }
    } else if (!supabaseHydrated && hasSupabaseAdminEnv() && !fs.existsSync(localStateFile)) {
      const supabaseAdmin = await getSupabaseAdminClient();
      if (supabaseAdmin) {
        try {
          const { data } = await (supabaseAdmin as any)
            .from("app_state")
            .select("payload")
            .eq("id", "mastibase_main")
            .maybeSingle();
          if (data?.payload) {
            db.__hydrate(data.payload);
            persistLocalStateFile();
          }
        } catch {
          // Keep initialized seed state
        }
        supabaseHydrated = true;
      }
    }
    db.__dirty = false;
  };

  // Serve media from local disk with HTTP 206 Byte-Range streaming, or proxy from Supabase Storage if configured.
  if (url.pathname.startsWith("/uploads/")) {
    let rawName = "";
    try {
      rawName = decodeURIComponent(url.pathname.slice("/uploads/".length));
    } catch {
      return Response.json({ success: false, error: "Invalid media key" }, { status: 400, headers: CORS });
    }
    const safeKey = normalizeStorageKey(rawName);
    const mimeType = safeKey ? getSafeServeMimeType(safeKey) : null;
    if (!safeKey || !mimeType) {
      return Response.json({ success: false, error: "Unsupported or invalid media key" }, { status: 403, headers: CORS });
    }

    await loadDbState();
    const resolved = resolveMediaForStorageKey(safeKey);
    if (!resolved.found) {
      return Response.json(
        { success: false, error: "Media file not found or has been deleted" },
        { status: 404, headers: { ...CORS, ...UPLOAD_SECURITY_HEADERS, "Cache-Control": "private, no-store" } }
      );
    }

    const { isPrivate, ownerId, mediaId, tokenVersion } = resolved;
    if (isPrivate) {
      const signedToken = url.searchParams.get("st");
      let authorized = verifySignedUploadToken(safeKey, signedToken, tokenVersion, mediaId, ownerId || "");

      if (!authorized) {
        const apiKey = request.headers.get("x-api-key") || url.searchParams.get("apiKey") || url.searchParams.get("api_key");
        const authHeader = request.headers.get("authorization");
        const tokenOrKey = apiKey?.trim() || (authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "");
        if (tokenOrKey) {
          const user = await resolveUserFromAuth(tokenOrKey);
          if (user && (user.role === "admin" || (ownerId && user.id === ownerId))) {
            authorized = true;
          }
        }
      }

      if (!authorized) {
        return Response.json(
          { success: false, error: "Access denied: Private media file requires authorization" },
          { status: 403, headers: { ...CORS, ...UPLOAD_SECURITY_HEADERS, "Cache-Control": "private, no-store" } }
        );
      }
    }

    const cacheControl = isPrivate ? "private, no-store" : "public, max-age=86400";
    const localPath = resolveContainedPath(localUploadsDir, safeKey);
    if (localPath && fs.existsSync(localPath)) {
      const stat = fs.statSync(localPath);
      const totalSize = stat.size;
      const rangeHeader = request.headers.get("range");
      const parsed = parseByteRange(rangeHeader, totalSize);
      const commonHeaders: Record<string, string> = {
        ...CORS,
        ...UPLOAD_SECURITY_HEADERS,
        "Content-Type": mimeType,
        "Accept-Ranges": "bytes",
        "Cache-Control": cacheControl,
      };

      if (parsed.status === 416) {
        return new Response(null, {
          status: 416,
          headers: {
            ...commonHeaders,
            "Content-Range": `bytes */${totalSize}`,
          },
        });
      }

      const chunkLen = totalSize === 0 ? 0 : (parsed.end - parsed.start + 1);
      if (request.method === "HEAD") {
        return new Response(null, {
          status: parsed.status,
          headers: {
            ...commonHeaders,
            "Content-Length": String(chunkLen),
            ...(parsed.status === 206 ? { "Content-Range": `bytes ${parsed.start}-${parsed.end}/${totalSize}` } : {}),
          },
        });
      }

      const bodyStream = totalSize === 0
        ? new Uint8Array(0)
        : (Readable.toWeb(fs.createReadStream(localPath, { start: parsed.start, end: parsed.end })) as ReadableStream);

      return new Response(bodyStream, {
        status: parsed.status,
        headers: {
          ...commonHeaders,
          "Content-Length": String(chunkLen),
          ...(parsed.status === 206 ? { "Content-Range": `bytes ${parsed.start}-${parsed.end}/${totalSize}` } : {}),
        },
      });
    }

    // Optional Supabase Storage fallback when file isn't stored locally
    const supabaseAdmin = await getSupabaseAdminClient();
    if (supabaseAdmin) {
      try {
        const { data: blob, error } = await supabaseAdmin.storage.from("uploads").download(safeKey);
        if (!error && blob) {
          const ab = await blob.arrayBuffer();
          const buf = new Uint8Array(ab);
          const totalSize = buf.byteLength;
          const rangeHeader = request.headers.get("range");
          const parsed = parseByteRange(rangeHeader, totalSize);
          const commonHeaders: Record<string, string> = {
            ...CORS,
            ...UPLOAD_SECURITY_HEADERS,
            "Content-Type": mimeType,
            "Accept-Ranges": "bytes",
            "Cache-Control": cacheControl,
          };
          if (parsed.status === 416) {
            return new Response(null, {
              status: 416,
              headers: { ...commonHeaders, "Content-Range": `bytes */${totalSize}` },
            });
          }
          const slice = totalSize === 0 ? new Uint8Array(0) : buf.subarray(parsed.start, parsed.end + 1);
          return new Response(request.method === "HEAD" ? null : slice, {
            status: parsed.status,
            headers: {
              ...commonHeaders,
              "Content-Length": String(slice.byteLength),
              ...(parsed.status === 206 ? { "Content-Range": `bytes ${parsed.start}-${parsed.end}/${totalSize}` } : {}),
            },
          });
        }
      } catch {
        // Fall through to 404
      }
    }

    return Response.json({ success: false, error: "Media file not found" }, { status: 404, headers: CORS });
  }

  const readUploadBuffer = async (name: string): Promise<Uint8Array> => {
    const key = normalizeStorageKey(name);
    if (!key) throw new Error("Invalid media storage key");
    const localPath = resolveContainedPath(localUploadsDir, key);
    if (localPath && fs.existsSync(localPath)) {
      return new Uint8Array(fs.readFileSync(localPath));
    }
    const supabaseAdmin = await getSupabaseAdminClient();
    if (supabaseAdmin) {
      const { data: blob, error } = await supabaseAdmin.storage.from("uploads").download(key);
      if (!error && blob) {
        return new Uint8Array(await blob.arrayBuffer());
      }
    }
    throw new Error(`Media file not found: ${key}`);
  };

  const saveUploadBuffer = async (name: string, value: Uint8Array | Buffer | string, type: string): Promise<void> => {
    const key = normalizeStorageKey(name);
    if (!key || !isSupportedServeKey(key)) throw new Error("Invalid or unsupported media storage key");
    const bytes = typeof value === "string"
      ? new TextEncoder().encode(value)
      : new Uint8Array(value);
    if (bytes.byteLength > MAX_UPLOAD_FILE_BYTES) {
      throw new Error("Uploaded media payload exceeds size limit");
    }
    const sigCheck = validateUploadedFileBytes(key, bytes);
    if (!sigCheck.ok) {
      throw new Error(sigCheck.error);
    }
    const localPath = resolveContainedPath(localUploadsDir, key);
    if (!localPath) throw new Error("Upload path escaped storage root");
    fs.mkdirSync(path.dirname(localPath), { recursive: true });
    fs.writeFileSync(localPath, Buffer.from(bytes));

    const supabaseAdmin = await getSupabaseAdminClient();
    if (supabaseAdmin) {
      try {
        await supabaseAdmin.storage.from("uploads").upload(key, bytes, {
          contentType: type || getSafeServeMimeType(key) || "application/octet-stream",
          upsert: true,
        });
      } catch (err) {
        console.warn("[MastiBase] Supabase upload mirror skipped:", (err as any)?.message || err);
      }
    }
  };

  const storageBridge: ServerStorageBridge = {
    readUploadBuffer,
    saveUploadBuffer,
    patchMediaRecord: async (mediaId: string, patch: Record<string, any>) => {
      return runWithWriteLock(async () => {
        await loadDbState();
        const current = db.getMediaById(mediaId);
        if (!current) return null;

        const mergedPatch: Record<string, any> = { ...patch };
        if (patch["qualityFiles"]) {
          mergedPatch["qualityFiles"] = { ...(current.qualityFiles || {}), ...patch["qualityFiles"] };
        }
        if (patch["qualitySizes"]) {
          mergedPatch["qualitySizes"] = { ...(current.qualitySizes || {}), ...patch["qualitySizes"] };
        }
        if (patch["hlsFiles"]) {
          mergedPatch["hlsFiles"] = { ...(current.hlsFiles || {}), ...patch["hlsFiles"] };
        }

        const updated = db.updateMediaFile(mediaId, mergedPatch as any);
        if (db.__dirty) {
          await persistHybridState();
          db.__dirty = false;
        }
        return updated;
      });
    },
  };

  const headers: Record<string, string> = {};
  request.headers.forEach((v, k) => (headers[k.toLowerCase()] = v));
  headers["host"] = url.host;
  headers["x-forwarded-proto"] = url.protocol.replace(":", "");

  const query: Record<string, any> = {};
  url.searchParams.forEach((v, k) => {
    if (k in query) query[k] = ([] as any[]).concat(query[k], v);
    else query[k] = v;
  });

  let body: any = {};
  let formData: FormData | undefined;
  const ct = headers["content-type"] || "";
  if (!["GET", "HEAD"].includes(request.method)) {
    try {
      if (ct.includes("application/json")) body = await request.json();
      else if (ct.includes("multipart/form-data") || ct.includes("application/x-www-form-urlencoded")) {
        formData = await request.formData();
        formData.forEach((v, k) => {
          if (typeof v === "string") body[k] = k in body ? ([] as any[]).concat(body[k], v) : v;
        });
      } else {
        const t = await request.text();
        if (t) { try { body = JSON.parse(t); } catch { body = t; } }
      }
    } catch {
      body = {};
    }
  }

  const isReadOnly = request.method === "GET" || request.method === "HEAD";

  const executeWithDb = async (): Promise<Response> => {
    await loadDbState();

    const req: any = {
      method: request.method,
      url: url.pathname + url.search,
      originalUrl: url.pathname + url.search,
      path: url.pathname,
      baseUrl: "",
      query,
      params: {},
      body,
      headers,
      protocol: headers["x-forwarded-proto"],
      hostname: url.host || url.hostname,
      ip: headers["cf-connecting-ip"] || headers["x-forwarded-for"] || "",
      _formData: formData,
      get(n: string) { return headers[n.toLowerCase()]; },
      header(n: string) { return headers[n.toLowerCase()]; },
      _saveUpload: async (name: string, file: File, type: string) => {
        const key = normalizeStorageKey(name);
        const normalizedMime = normalizeUploadedMime(type);
        if (!key || !isSupportedServeKey(key) || !normalizedMime || normalizedMime === "application/octet-stream") {
          throw new Error("Unsupported or unsafe upload file type");
        }
        if (typeof file?.size === "number" && file.size > MAX_UPLOAD_FILE_BYTES) {
          throw new Error("Uploaded file exceeds size limit");
        }
        const ab = await file.arrayBuffer();
        const bytes = new Uint8Array(ab);
        if (bytes.byteLength > MAX_UPLOAD_FILE_BYTES) {
          throw new Error("Uploaded file exceeds size limit");
        }
        const sigCheck = validateUploadedFileBytes(key, bytes);
        if (!sigCheck.ok) {
          throw new Error(sigCheck.error);
        }
        await saveUploadBuffer(key, bytes, normalizedMime);
      },
      _saveUploadBuffer: saveUploadBuffer,
      _readUploadBuffer: readUploadBuffer,
      _readUploadText: async (name: string) => {
        const bytes = await readUploadBuffer(name);
        return new TextDecoder().decode(bytes);
      },
      _scheduleAutoQuality: (mediaId: string) => scheduleServerAutoQuality(mediaId, storageBridge),
      _sweepPendingAutoQuality: () => schedulePendingVideosSweep(storageBridge),
    };
    const res = createRes();

    const result: any = await (app as any).handle(req, res);
    if (!res.ended) {
      if (result?.err) {
        console.error("[MastiBase] Unhandled error:", result.err);
        const status = Number(result.err?.statusCode || result.err?.status) || 400;
        res.status(status >= 400 && status < 600 ? status : 500).json({
          success: false,
          error: result.err?.message || "Server error",
        });
      } else {
        res.status(404).json({ success: false, error: "Endpoint not found" });
      }
    }

    if (db.__dirty) {
      const deletedKeys = db.consumeDeletedUploadKeys();
      for (const k of deletedKeys) {
        const p = resolveContainedPath(localUploadsDir, k);
        if (p && fs.existsSync(p)) {
          try { fs.unlinkSync(p); } catch {}
        }
      }
      if (deletedKeys.length > 0) {
        const supabaseAdmin = await getSupabaseAdminClient();
        if (supabaseAdmin) {
          try {
            await supabaseAdmin.storage.from("uploads").remove(deletedKeys);
          } catch {}
        }
      }
      await persistHybridState();
      db.__dirty = false;
    }

    const out = new Headers(res.headers);
    Object.entries(CORS).forEach(([k, v]) => { if (!out.has(k)) out.set(k, v); });
    const isHlsOrStreamRoute =
      url.pathname.startsWith("/api/v1/hls/") ||
      url.pathname.startsWith("/api/hls/") ||
      url.pathname.startsWith("/api/v1/media/stream/") ||
      url.pathname.startsWith("/api/media/stream/");
    if (!url.pathname.startsWith("/uploads/") && !isHlsOrStreamRoute) {
      out.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
      out.set("Pragma", "no-cache");
      out.set("Expires", "0");
    }
    return new Response(request.method === "HEAD" ? null : res.body, { status: res.statusCode, headers: out });
  };

  if (isReadOnly) {
    // Ensure GET waits for any in-flight write commit so latest social/profile data is returned.
    await writeTail;
    return executeWithDb();
  }

  return runWithWriteLock(executeWithDb);
}
