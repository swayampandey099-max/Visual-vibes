# Security Summary

During the Visual Vibes audit, we identified and fixed several security, integrity, and reliability issues while keeping the live app working cleanly:

- **Strict origin & anti-hotlink allowlisting (`server.ts`)**: Replaced the overly broad `.endsWith('.run.app')` origin and referer check with exact host matching plus an explicit `APP_URL` allowlist, preventing untrusted hosted apps from making cross-origin API calls or hotlinking protected media.
- **Unpublished media exposure blocked (`server.ts`)**: Tightened `/api/feed/:postId/stream-url` so non-admin callers can only request stream URLs for published gallery posts. Unauthenticated or regular-user requests can no longer pass an arbitrary `fileId` in the request body to view unpublished admin files.
- **Configurable upload limits & byte-count integrity checks (`server.ts`, `src/shared/mediaConfig.ts`)**: Replaced unlimited size constants (`Number.MAX_SAFE_INTEGER`) with configurable finite caps (default 500 MB for images/audio/PDFs and 10 GB for videos) and added an assembled byte-count check (`totalWritten === session.sizeBytes`) during upload finalization.
- **Validated share routes (`server.ts`)**: Added strict Zod input validation to `/api/shares/links/:token/update` and `/api/share/:token/verify`.
- **Database rule hardening (`firestore.rules`)**:
  - Removed the obsolete `canPost` flag so publishing access strictly reflects admin status.
  - Prevented users from modifying their own `storageUsedBytes` counter.
  - Validated all tag array items (up to 10 entries, each string ≤ 32 characters) instead of only the first entry.
  - Prevented direct-message participants from overwriting the other participant's display name, handle, or avatar snapshot, and ensured `lastMessageSenderId` matches the authenticated sender when message metadata changes.
- **Removed misleading/fake checkout UI (`src/components/ProfileView.tsx`, `src/components/AdminDashboardView.tsx`, `src/lib/apiClient.ts`)**: Removed the simulated ₹699 checkout modal and `mailto:` approval flow, removed the non-functional `canPost` admin toggle, and stopped fabricating offline server metrics when the storage server is unreachable.
- **Infrastructure readiness (`server/adapters/redisCache.ts`, `server/adapters/supabaseStorage.ts`, `supabase/migrations/0001_visual_vibes_schema.sql`)**: Added an Upstash Redis REST cache/rate-limit adapter with graceful in-memory fallback, a Supabase Storage configuration & TUS resumable upload validator (refuses to fabricate signed URLs when credentials are missing), and a full 17-table PostgreSQL schema plus private `visual-vibes-media` storage bucket policies with strict Row Level Security ready for cutover once external credentials are supplied.

## PoC Verification

- **Cross-origin wildcard rejection**: Reviewed `isAllowedOriginHost` in `server.ts`; requests with `Origin: https://attacker.run.app` against a different host no longer receive `Access-Control-Allow-Origin` unless explicitly configured via `APP_URL`.
- **Unpublished media request rejection**: Reviewed `/api/feed/:postId/stream-url`; when `post` is missing from `feedPosts` and the caller is not an admin, the route returns HTTP `404` regardless of any `fileId` supplied in the JSON body.
- **Oversized & tampered upload rejection**: Reviewed `initUploadSchema` and `/api/media/upload/init` (returns HTTP `413` above the configured category cap) and `/api/media/upload/complete/:uploadId` (removes the assembled file and returns HTTP `400` if `totalWritten !== session.sizeBytes`).
- **Firestore rules check**: Deployed hardened `firestore.rules` with zero syntax errors; verified no regular user can modify `storageUsedBytes`, write media documents, spoof another chat participant's profile fields, or bypass tag validation.
- **Build & type safety**: Verified via `compile_applet` (`vite build`) and `lint_applet` (`tsc --noEmit`).
