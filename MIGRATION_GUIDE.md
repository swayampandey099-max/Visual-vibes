# VISUAL VIBES — Firebase → Unified Supabase Migration Guide

> **Current Runtime Status**: This repository is a **Vite 8 + React 19 + Express (`server.ts`)** application (not Next.js). Because no Supabase or Upstash Redis credentials are provisioned in this workspace, **Firebase remains active** so the live app stays operational without fabricated credentials.

## 1. Prerequisites (External Services Required)
Set these secrets in your hosting environment (never commit secrets or expose `SUPABASE_SERVICE_ROLE_KEY` to `VITE_*`):
- **Supabase (Auth, PostgreSQL, Realtime, Storage & Smart CDN)**: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` (default: `visual-vibes-media`)
- **Upstash Redis (optional)**: `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (already wired in `server/adapters/redisCache.ts` with automatic in-memory fallback)
- **App Security**: `APP_URL`, `MEDIA_SIGNING_SECRET` (`openssl rand -hex 32`), `ADMIN_EMAILS`
- **Observability (optional)**: `SENTRY_DSN`, `LOG_LEVEL`

## 2. Database & Storage Setup (Supabase Only)
1. Apply `supabase/migrations/0001_visual_vibes_schema.sql` in the Supabase SQL Editor or via `supabase db push`.
   - Creates all **17 tables** with strict Row Level Security (RLS).
   - Creates the private `visual-vibes-media` **Supabase Storage** bucket with strict `storage.objects` RLS policies (admin-only writes, read strictly for published media or admins).
2. Promote your initial authorized admin account explicitly via SQL (never via public signup):
   ```sql
   insert into public.user_roles (user_id, role)
   select id, 'super_admin' from auth.users where email = 'you@example.com'
   on conflict do nothing;
   ```
3. Enable MFA (TOTP) in Supabase Auth for all `admin` and `super_admin` accounts.
4. Enable **Point-in-Time Recovery (PITR)** / scheduled daily backups in Supabase.

## 3. Large Media Uploads (Supabase Storage Resumable TUS)
1. Uploads use **Supabase Storage** directly from the browser via the TUS resumable protocol (`https://<project-ref>.supabase.co/storage/v1/upload/resumable`, recommended 6 MB chunks) so large files bypass application server memory.
2. **Plan limits note**: Supabase Free tier defaults to **50 MB** max file size per upload. Higher caps (up to 5 GB / 10 GB / 50 GB) require adjusting both the project-level limit and bucket `file_size_limit` on a supported Supabase plan.
3. Serve private/protected media using short-lived server-generated signed URLs (`createSignedUrl`) — Supabase automatically caches delivered objects via its built-in Smart CDN.
4. Schedule periodic cleanup of expired `public.upload_sessions` rows (e.g., via `pg_cron` or a backend job) to abort/remove stale incomplete uploads.
5. Install `@supabase/supabase-js` and wire `server/adapters/supabaseStorage.ts` into the admin-protected upload/stream routes.

## 4. Remaining Firebase Files to Remove During Cutover
Once Supabase Auth + PostgreSQL + Realtime + Storage are live and verified:
- Packages: `firebase`, `firebase-admin` in `package.json`
- Root config/rules: `firebase-applet-config.json`, `firebase-blueprint.json`, `firestore.rules`, `security_spec.md`
- Client files: `src/lib/firebase.ts`, `src/lib/firestoreService.ts`, `src/lib/cloudMediaSync.ts`, `src/services/database/index.ts`, `src/services/database/backupService.ts`
- Imports to swap: `server/authMiddleware.ts` (verify Supabase JWT via `supabase.auth.getUser(token)` + DB `user_roles` lookup), `src/types/models.ts` (replace `Timestamp` with ISO `string`), `src/components/AuthView.tsx`, `src/App.tsx`, `src/lib/apiClient.ts`, `src/lib/localObjectStore.ts`

## 5. Verification Checklist Before Cutover
- Regular user token calling `/api/media/upload/init` returns `403`.
- Direct RLS `insert` into `public.media` or `storage.objects` as a regular user is rejected.
- User cannot insert into `public.user_roles` or update own `status`/`storage_quota_bytes`.
- User cannot select/insert messages in a conversation they do not belong to.
- Unpublished `media.status = 'draft'` rows are invisible to regular users and return `404` on `/api/feed/:postId/stream-url`.
- Horizontal scaling: run 2+ stateless Express instances sharing `MEDIA_SIGNING_SECRET`, Supabase (Auth/Postgres/Realtime/Storage), and optional Upstash Redis.
