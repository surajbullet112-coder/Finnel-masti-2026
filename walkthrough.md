# Security Summary

**Reviewed Files**: 20
**Issues Resolved**: 17

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Unauthenticated Account & System Endpoints | `src/server/legacy/app.ts`, `src/server/legacy/routes/social.ts`, `src/server/legacy/routes/media.ts`, `src/server/legacy/routes/videos.ts` | 183, 220, 617, 1269 | Seven sensitive endpoints (`/api/download-updates`, `/api/updated-files`, `/api/v1/social/stats`, `/api/v1/social/followers/:userId`, `/api/v1/social/following/:userId`, `/api/v1/social/likes/user/:userId`, `/api/v1/media/user/by-email/:email`, `/api/videos/social/users/:userId/followers`, `/api/videos/social/users/:userId/following`, and `/api/v1/media/stats/overview`) allowed unauthenticated or unauthorized cross-user reads. | Critical | Fixed | Replaced `optionalAuth` and open handlers with `authenticate`, `requireAdmin`, and strict owner-or-admin checks (`401`/`403`) before querying account or system records. |
| Unauthorized Private Account Record Reads | `src/server/legacy/routes/social.ts`, `src/server/legacy/routes/videos.ts` | 177, 901 | Profile endpoints loaded full synced account objects and exposed private email, Firebase UID, API key, wallet/monetization, or saved/liked items when queried by other users. | Critical | Fixed | Split synced-profile routes behind admin/owner authorization (`403` otherwise) and routed cross-user profile views to a sanitized public creator summary (`db.getPublicCreatorSummary`). |
| Open Redirect & Untrusted Host Header Injection | `src/server/legacy/shims/express.ts`, `src/server/legacy/middleware/auth.ts`, `src/server/legacy/routes/media.ts`, `src/server/legacy/routes/hls.ts`, `src/server/legacy/routes/auth.ts`, `src/server/legacy/handler.ts` | 161, 97, 742, 115, 607, 235 | `res.redirect` accepted arbitrary URLs, `X-Forwarded-Host` controlled generated redirect/origin URLs, and `/api/v1/media/stream/:id` redirected directly to external remote URLs. | High | Fixed | Restricted `res.redirect` to validated app-relative paths, added `getTrustedBaseUrl(req)` ignoring `X-Forwarded-Host`, returned external stream metadata as JSON instead of redirecting offsite, and pinned cloud storage redirects to the configured storage origin. |
| Outbound Server URL Probe (SSRF Vector) | `src/server/legacy/routes/media.ts` | 274 | Admin remote video URL imports triggered a server-side outbound HTTP `HEAD` fetch from the backend server. | High | Fixed | Removed server-side `fetch(..., { method: 'HEAD' })` probes completely so URL imports rely strictly on offline URL syntax, scheme, and IP/host allowlist validation. |
| Persistent Old Links to Private Videos | `src/server/legacy/middleware/auth.ts`, `src/server/legacy/db.ts`, `src/server/legacy/routes/hls.ts`, `src/server/legacy/routes/media.ts`, `src/server/legacy/routes/videos.ts` | 115, 1959, 115, 107, 487 | Signed upload URLs (`?st=`) only verified expiry and storage key, so previously issued links remained valid even after visibility changes or link rotation. | Medium | Fixed | Bound every `?st=` HMAC token to immutable `mediaId` and an incrementing per-item `tokenVersion` (`${exp}.${ver}.${hmac}`), rotating `tokenVersion` automatically whenever visibility or media assets change. |
| Persistent Old Links & Files After Media Deletion (Uploads) | `src/server/legacy/handler.ts`, `src/server/legacy/db.ts` | 195, 510, 1959 | Deleting a media item left the `/uploads/*` file on disk/cloud storage (due to no-op shim unlink) and allowed stale `?st=` URLs to still download deleted files. | Medium | Fixed | Blocked `/uploads/*` from serving files not referenced by any active media or user record (`404`), and wired `deleteMediaFile` to immediately remove local files under `/tmp/mastibase-uploads` and enqueue keys (`consumeDeletedUploadKeys`) for cloud bucket deletion. |
| Uploaded File Execution & Storage Outside Designated Directory (Endpoint 1: `/api/v1/media/upload`) | `src/server/legacy/shims/multer.ts`, `src/server/legacy/services/uploadSafety.ts`, `src/server/legacy/routes/media.ts`, `src/server/legacy/handler.ts` | 64, 128, 34, 467 | Upload paths defaulted to `/uploads` at filesystem root and only checked filename extension/MIME headers, allowing disguised script or HTML payloads (`#!/bin/sh`, `<script>`) to be saved. | High | Fixed | Constrained storage to `/tmp/mastibase-uploads` via `resolveContainedPath`, sanitized keys, and enforced `validateUploadedFileBytes` (blocking executable/script headers and verifying format magic bytes) in both Multer and `_saveUpload`. |
| Uploaded File Execution & Storage Outside Designated Directory (Endpoint 2: `/api/videos/upload`) | `src/server/legacy/shims/multer.ts`, `src/server/legacy/services/uploadSafety.ts`, `src/server/legacy/routes/videos.ts`, `src/server/legacy/handler.ts` | 64, 128, 65, 467 | Video uploads used `/` root-relative upload path resolution and lacked file header byte verification against disguised scripts or HTML. | High | Fixed | Aligned video upload directory to `/tmp/mastibase-uploads` and enforced full magic-byte + dangerous-header inspection before persisting uploaded video or thumbnail files. |
| Private Profile State Loaded on Cross-User Calls | `src/server/legacy/db.ts`, `src/server/legacy/routes/social.ts`, `src/server/legacy/routes/videos.ts`, `src/server/legacy/routes/media.ts` | 4784, 201, 713, 910, 629 | Public/cross-user profile, follower, and email endpoints eagerly invoked `db.getUserSyncedProfile()`, hydrating private chat counts, notifications, wallets, and private uploads in server memory. | Medium | Fixed | Added lightweight `db.getPublicCreatorSummary(identifier)` for public profile cards and read follow graph counts directly via `db.computeUserFollowCounts()`, never calling `getUserSyncedProfile` for non-privileged callers. |
| Oversized Stream Segments (HLS Endpoint 1: `/api/v1/media/:id/hls/:quality`) | `src/server/legacy/routes/media.ts`, `src/server/legacy/services/uploadSafety.ts`, `src/server/legacy/services/videoQuality.ts` | 875, 5, 594 | The media HLS variant upload handler buffered `.m3u8` and segment files into memory without checking playlist size, per-segment size, segment count, or total upload size. | Medium | Fixed | Added `MAX_HLS_PLAYLIST_BYTES` (512 KB), `MAX_HLS_SEGMENT_BYTES` (16 MB), `MAX_HLS_SEGMENTS_COUNT` (600), and `MAX_HLS_TOTAL_BYTES` (100 MB) checks before buffering files and inside `saveHlsVariantAssets` (`413`/`400`). |
| Oversized Stream Segments & Unsupported Advertising Settings (HLS Endpoint 2 + AdMob Config) | `src/server/legacy/routes/videos.ts`, `src/server/legacy/db.ts` | 641, 5625, 5742 | `/api/videos/:id/hls/:quality` lacked HLS stream upload size bounds, and `db.updateAdMobConfig` allowed extra custom ad-unit properties, caller-supplied `updatedAt`, boolean/string-to-number coercion, mismatched frequencies, and weak `updateUrl` checks. | Medium | Fixed | Enforced identical pre-buffer and post-buffer HLS playlist/segment size limits (`413`) on `/api/videos/:id/hls/:quality`, tightened `ALLOWED_ADMOB_KEYS` and `ALLOWED_CUSTOM_UNIT_KEYS`, rejected boolean/string/empty numeric fields and mismatched frequencies, required non-empty `appId`, rejected duplicate custom unit IDs, and required `https:` on `updateUrl`. |
| Unauthenticated Search & Social Read Endpoints (8 Routes) | `src/server/legacy/routes/search.ts`, `src/server/legacy/routes/media.ts`, `src/server/legacy/routes/social.ts`, `src/server/legacy/routes/videos.ts` | 20, 670, 560, 1130 | Global search, media search, likes/comments/share read routes, social video comments, live status, and social search used `optionalAuth`, allowing anonymous reads and leaking unlisted metadata. | Critical | Fixed | Replaced `optionalAuth` with `authenticate` across all 8 read endpoints (`401` unauthenticated) and excluded `unlisted` items unless owner or admin. |
| Private Account Records Publicly Readable | `src/server/legacy/db.ts`, `src/server/legacy/routes/social.ts`, `src/server/legacy/routes/videos.ts`, `src/server/legacy/routes/search.ts` | 4767, 177, 901, 65 | Accounts with `privacySettings.isPrivate === true` could still be queried through creator profile, follow-state, creator directory, feed, and user search routes. | Critical | Fixed | Blocked cross-user reads on private account profiles/follow-state (`403`), excluded private accounts from user search and `getPublicCreators(false)`, redacted private profile `bio`/`socialLinks`/follower counts in feeds/summaries, and removed email-prefix username fallbacks. |
| Creator Withdrawal / Earnings Balance Inflation | `src/server/legacy/db.ts`, `src/server/legacy/routes/social.ts`, `src/server/legacy/routes/videos.ts` | 2830, 3945, 760 | 24-hour view earning claims existed only in volatile RAM (`viewEarningClaims`), `challenge_view_events` pushed anonymous/self/duplicate views, and payout amounts lacked `Number.isFinite` checks (`400`). | Warning | Fixed | Persisted `view_earning_claims` in database snapshots/reloads (`init`/`__hydrate`/`__snapshot`), logged challenge view events strictly for unique authenticated non-self views, guarded `perViewEarning` and balances with `Number.isFinite`, and enforced `Number.isFinite` with HTTP `400` in `requestPayout`. |
| Reassigned Private Files Accessible via Old Signed Links | `src/server/legacy/middleware/auth.ts`, `src/server/legacy/handler.ts`, `src/server/legacy/db.ts`, `src/server/legacy/routes/media.ts`, `src/server/legacy/routes/videos.ts`, `src/server/legacy/routes/hls.ts`, `src/server/legacy/routes/social.ts` | 115, 206, 1862, 107 | Signed `?st=` URLs were not bound to current file owner ID and ownership reassignments did not consistently rotate `tokenVersion`. | Warning | Fixed | Bound every `?st=` HMAC token (`${exp}.${ver}.${hmac}`) to `mediaId` + `ownerId`, and bumped `tokenVersion` on `userId`/`userEmail` changes in `updateMediaFile`, `resolveOrSyncActor`, and `updateUserIdentity`. |
| Unchecked HLS Video Segments | `src/server/legacy/services/videoQuality.ts` | 594 | HLS `.m3u8` playlists and segment files (`.ts`, `.m4s`, `.mp4`, `.aac`) lacked magic-byte checks and unreferenced/duplicate segment rejection inside `saveHlsVariantAssets`. | Warning | Fixed | Validated `.m3u8` and every uploaded segment via `validateUploadedFileBytes`, and rejected duplicate or playlist-unreferenced segment files (`400`). |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Signed Media Access & Headers | `src/server/legacy/handler.ts`, `src/server/legacy/storagePaths.ts` | Every `/uploads/*` response enforces `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox`, extension-locked MIME mapping, byte-range `206` streaming from configured local disk (`getLocalUploadsDir()`) or optional Supabase fallback, and strict `private, no-store` caching for private assets. |
| API Key & Password Isolation | `src/server/legacy/db.ts`, `src/server/legacy/middleware/auth.ts` | Static hardcoded admin keys were eliminated, revoked API keys fail immediately (`401`), and JWT signing uses configured secrets or persistent local disk secrets (`getLocalJwtSecretFile()`). |
| Path Confinement & SSRF Blocking | `src/server/legacy/services/uploadSafety.ts`, `src/server/legacy/services/urlSafety.ts` | All filesystem keys are verified via `resolveContainedPath`, and remote media/asset URLs reject private, loopback, link-local, obfuscated IP formats, and unsafe URI schemes (`javascript:`, `data:`). |

## PoC Verification

### 1. Unauthenticated Reads on Private & Admin Endpoints
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Authentication & Cross-User Access Control |
| Impact | Critical |
| Affected File | `src/server/legacy/app.ts:183`, `src/server/legacy/routes/social.ts:220,714`, `src/server/legacy/routes/media.ts:617`, `src/server/legacy/routes/videos.ts:1270` |
| Test Scenario | Unauthenticated `GET` and cross-user `GET` to `/api/download-updates`, `/api/v1/social/followers/:userId`, `/api/v1/social/user/:userId/synced-profile`, `/api/v1/media/user/by-email/:email`, `/api/v1/social/likes/user/:userId`, and `/api/videos/social/users/:userId/following` |

#### How It Was Fixed
Each sensitive route now executes `authenticate` middleware first, followed by role/ownership verification (`requireAdmin` or self-or-admin comparison against the target user's canonical ID and email) before reading any user or system data.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated request reaches `authenticate` (`src/server/legacy/middleware/auth.ts`) | Returns `401 Unauthorized` |
| 2 | Different non-admin user (`User B`) reaches route handler (e.g., `src/server/legacy/routes/media.ts:628`) | Fails `isPrivileged` ownership check |
| 3 | Response sent immediately without calling `db.getUserSyncedProfile` or media/follower queries | **Blocked (`403 Access denied`)** |

#### Conclusion
**Fix Verified** - Neither anonymous visitors nor other signed-in users can read another account's followers, likes, emails, synced profiles, or admin update archives.

---

### 2. Private Profile Data Exposure & Server-Side Private Loading
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unauthorized Private Data Loading & Exposure |
| Impact | Critical |
| Affected File | `src/server/legacy/db.ts:4784`, `src/server/legacy/routes/social.ts:201`, `src/server/legacy/routes/videos.ts:910` |
| Test Scenario | Authenticated `User B` calls `GET /api/v1/social/user/:userA` and `GET /api/videos/social/profile/:userA` while spying on `db.getUserSyncedProfile` |

#### How It Was Fixed
Non-privileged callers on creator profile routes no longer trigger `db.getUserSyncedProfile`; instead they hit `db.getPublicCreatorSummary(identifier)`, which projects only non-private creator card attributes and non-private uploads without reading chats, notifications, monetization, email, or API keys.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `User B` requests `GET /api/v1/social/user/usr_sec_hard_a` | Passes `authenticate`, fails `isPrivileged` (`isPrivileged === false`) |
| 2 | Handler invokes `db.getPublicCreatorSummary(identifier)` (`src/server/legacy/routes/social.ts:201`) | `db.getUserSyncedProfile` is skipped completely (`0` calls) |
| 3 | Response excludes `email`, `apiKey`, `monetization`, `chats`, and `med_priv_a` | **Handled Safely (`200` public summary only)** |

#### Conclusion
**Fix Verified** - Cross-user profile requests neither load nor leak private account state on the server.

---

### 3. Open Redirects, `X-Forwarded-Host` Poisoning & External Redirects
#### Summary
| Field | Value |
|---|---|
| Issue Type | Untrusted Header Injection & Unvalidated Redirects |
| Impact | High |
| Affected File | `src/server/legacy/shims/express.ts:161`, `src/server/legacy/middleware/auth.ts:97`, `src/server/legacy/routes/media.ts:755`, `src/server/legacy/routes/auth.ts:607` |
| Test Scenario | `GET /api/v1/media/stream/med_pub_a` with header `X-Forwarded-Host: evil.attacker`, `res.redirect('//evil.attacker/phish')`, and streaming external URL `https://cdn.example.com/reel.mp4` |

#### How It Was Fixed
`getTrustedBaseUrl(req)` ignores `X-Forwarded-Host` and validates the server's `Host` header strictly; `res.redirect` rejects non-relative, protocol-relative (`//`), `/\`, and CRLF targets (`400`); `/api/v1/media/stream/:id` emits relative `/uploads/...` redirects or JSON metadata (`{ external: true, streamUrl }`) for external URLs.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request arrives with `X-Forwarded-Host: evil.attacker` | Header ignored by `getTrustedBaseUrl(req)` and stream route |
| 2 | `GET /api/v1/media/stream/med_pub_a` issues signed `/uploads/...` path or JSON for external URLs | `Location` never contains `evil.attacker` or external hosts |
| 3 | Calling `res.redirect('//evil.attacker/phish')` enters `src/server/legacy/shims/express.ts:161` | **Blocked (`400 Blocked unsafe redirect target`)** |

#### Conclusion
**Fix Verified** - Attackers cannot hijack generated links or bounce visitors to arbitrary external domains.

---

### 4. Outbound HTTP Probe During Admin URL Import
#### Summary
| Field | Value |
|---|---|
| Issue Type | Server-Side Request Forgery (SSRF Probe) |
| Impact | High |
| Affected File | `src/server/legacy/routes/media.ts:274` |
| Test Scenario | Admin sends `POST /api/v1/media/upload` with JSON `{ "videoUrl": "https://cdn.example.com/admin-clip.mp4" }` while `globalThis.fetch` is spied |

#### How It Was Fixed
Removed the `if (req.user?.role === 'admin')` outbound `fetch(..., { method: 'HEAD' })` block so remote imports validate URL structure, HTTPS/HTTP protocol, and private/reserved IP exclusions completely offline.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Admin submits `videoUrl` to `POST /api/v1/media/upload` | `validateRemoteMediaUrl` checks scheme & IP rules offline |
| 2 | Handler sets `probedSize` and `probedMime` locally without network I/O (`src/server/legacy/routes/media.ts:274`) | `fetch` spy invocation count remains `0` |
| 3 | Media record created cleanly | **Handled Safely (`201` with zero outbound probes)** |

#### Conclusion
**Fix Verified** - Importing remote video links never initiates outbound network requests from the backend server.

---

### 5. Old Signed Links Valid After Visibility Rotation or Deletion
#### Summary
| Field | Value |
|---|---|
| Issue Type | Stale Authorization Tokens & Orphaned Uploaded Files |
| Impact | Medium |
| Affected File | `src/server/legacy/db.ts:1959`, `src/server/legacy/handler.ts:195,206,510`, `src/server/legacy/middleware/auth.ts` |
| Test Scenario | Capture signed `?st=` link for private video `med_priv_a`, toggle visibility (`private -> public -> private`), fetch old link, then `DELETE /api/v1/media/med_priv_a` and fetch new link |

#### How It Was Fixed
Signed URLs now encode `exp`, `tokenVersion`, and `mediaId` in HMAC signatures verified in `handler.ts:206`. Visibility/asset updates increment `tokenVersion`, and `deleteMediaFile` deletes local/cloud upload files and marks the keys unresolvable in `resolveMediaForStorageKey`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Owner rotates visibility via `PUT /api/videos/med_priv_a` | `db.updateMediaFile` increments `tokenVersion` (`1 -> 3`) |
| 2 | Attacker replays `signedUrlV1` against `GET /uploads/...` | `verifySignedUploadToken` rejects version mismatch (`403`) |
| 3 | Owner calls `DELETE /api/v1/media/med_priv_a`, then attacker replays `signedUrlV3` | Files deleted from `/tmp/mastibase-uploads` & `resolveMediaForStorageKey` returns `found: false` -> **`404 Media file not found or has been deleted`** |

#### Conclusion
**Fix Verified** - Changing privacy settings immediately invalidates prior `?st=` links, and deleted private media files are purged from storage and return `404`.

---

### 6. Disguised Script Uploads, Path Confinement & HLS Size Limits
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unrestricted File Upload & Missing HLS Payload Caps |
| Impact | High / Medium |
| Affected File | `src/server/legacy/services/uploadSafety.ts:5,128`, `src/server/legacy/shims/multer.ts:64`, `src/server/legacy/handler.ts:467`, `src/server/legacy/routes/media.ts:903`, `src/server/legacy/routes/videos.ts:680` |
| Test Scenario | Upload `#!/bin/sh` as `shell_disguised.mp4`, `<html><script>...` as `xss.jpg`, >512 KB `.m3u8` playlist to `/api/v1/media/:id/hls/360p`, and 17 MB `.ts` segment to `/api/videos/:id/hls/360p` |

#### How It Was Fixed
Both upload routes normalize filenames to `/tmp/mastibase-uploads` via `resolveContainedPath`, inspect bytes with `validateUploadedFileBytes` (blocking script/HTML signatures and enforcing container magic bytes), and reject oversized HLS playlists (>512 KB) or segments (>16 MB) with HTTP `413` before buffering.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `shell_disguised.mp4` (`#!/bin/sh`) enters Multer (`src/server/legacy/shims/multer.ts:69`) | `hasDangerousPayloadSignature` / `validateUploadedFileBytes` fails -> **`400` rejected before saving** |
| 2 | 17 MB `.ts` segment arrives at `/api/videos/:id/hls/360p` (`src/server/legacy/routes/videos.ts:680`) | `f.size > MAX_HLS_SEGMENT_BYTES` triggers pre-buffer reject |
| 3 | Oversized playlist/segment aborted immediately | **Blocked (`413 Payload Too Large`)** |

#### Conclusion
**Fix Verified** - Disguised scripts/markup files are blocked on both upload endpoints, files stay confined to `/tmp/mastibase-uploads`, and oversized HLS streams are rejected.

---

### 7. Unsupported Advertising Configuration Fields
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unvalidated Configuration Schema Injection |
| Impact | Medium |
| Affected File | `src/server/legacy/db.ts:5625,5742` |
| Test Scenario | Admin sends `POST /api/admob` with `{ customAdUnits: [{ id: 'cu_1', name: 'Banner', adType: 'banner', unitId: 'ca-app-pub-1/2', enabled: true, extraProp: 'evil' }] }`, `{ updatedAt: '1999-01-01T00:00:00Z' }`, `{ adFrequency: true }`, or `{ updateUrl: 'http://127.0.0.1/evil.apk' }` |

#### How It Was Fixed
Removed caller control over `updatedAt`, enforced `ALLOWED_CUSTOM_UNIT_KEYS` strictly per custom ad-unit object, rejected boolean/empty-string coercion on numeric fields, and restricted `updateUrl` to HTTPS URLs.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Payload enters `db.updateAdMobConfig` (`src/server/legacy/db.ts:5625`) | Top-level unknown key (`updatedAt`) or nested unknown key (`extraProp`) detected |
| 2 | Boolean `adFrequency` and `http://` `updateUrl` rejected by strict validation | **Blocked (`400 Bad Request`)** |

#### Conclusion
**Fix Verified** - Admins can only persist strictly validated, schema-compliant AdMob configuration fields.

---

### 8. Private Accounts, Persistent Earnings Guards, Reassigned Token Revocation & HLS Segment Byte Validation
#### Summary
| Field | Value |
|---|---|
| Issue Type | Auth Enforcement, Privacy Filtering, Balance Anti-Inflation, Token Binding & Segment Byte Inspection |
| Impact | Critical / Warning |
| Affected File | `src/server/legacy/db.ts`, `src/server/legacy/middleware/auth.ts`, `src/server/legacy/handler.ts`, `src/server/legacy/services/videoQuality.ts`, `src/server/legacy/routes/*.ts` |
| Test Scenario | Unauthenticated requests to the 8 search/social/live read routes, cross-user reads on `privacySettings.isPrivate` accounts, snapshot/hydrate reload of 24h `view_earning_claims`, invalid payout amounts, `?st=` link reuse after `userId` reassignment, disguised `#!/bin/sh` HLS segments, and string-coerced/mismatched AdMob settings |

#### How It Was Fixed
Enforced `authenticate` on all 8 read endpoints (`401`), blocked cross-user private account reads (`403`) and redacted private fields from feeds/search/creators, persisted `view_earning_claims` across restarts, bound `?st=` signatures to current `ownerId` + `tokenVersion`, validated every HLS segment via `validateUploadedFileBytes`, and hardened AdMob validation against string coercion and mismatched frequencies.

#### Conclusion
**Fix Verified** - All security regression tests and standalone local-disk/custom-URL byte-range tests pass (`16` test files, `87` tests).

