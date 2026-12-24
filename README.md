# VISUAL VIBES

A full-stack multimedia-sharing platform for securely uploading, organizing, previewing, and sharing images, videos, audio, and PDF documents.

## Key Capabilities

- **Official Brand System**: Derived directly from the VISUAL VIBES logo with full light and dark mode support (`Outfit`, `Plus Jakarta Sans`, `JetBrains Mono`).
- **Authentication & Sessions**: Verified Google Sign-In via Firebase Auth, automatic profile provisioning, session tracking, and remote session revocation. To additionally enable standalone email/password registration, enable the **Email/Password** sign-in provider in Firebase Console under *Authentication → Sign-in method*.
- **Chunked Upload Pipeline (`server.ts`)**:
  - Resumable 5 MB chunked uploads with real progress, pause/resume, cancellation, and retry.
  - Explicit allowlist: JPG, JPEG, PNG, WEBP, GIF, MP4, WEBM, MOV, MP3, WAV, AAC, OGG, PDF.
  - Server-side binary magic-byte inspection, executable/HTML/SVG payload screening, EICAR test-string quarantine, and SHA-256 duplicate detection.
  - Private binary storage outside `public/` under randomized storage keys (`./storage/objects/`).
- **Dedicated Multimedia Viewer**: Full-screen image preview with zoom, seekable video/audio playback using HTTP `206 Partial Content` range requests, embedded PDF viewing, and next/previous navigation.
- **Public & Private Sharing**:
  - Cryptographically random public link tokens with optional `scrypt`-hashed passwords, expiration dates, download permission toggles, and instant revocation.
  - Private user-to-user sharing grants restricted to verified recipient emails.
  - All previews and downloads stream exclusively through short-lived HMAC-SHA256 signed URLs issued after server-side permission checks.
- **Role-Protected Admin Console**: Live user management (suspend/activate, storage quota updates), content report queue, immutable audit log viewer, server security event stream, and configurable global platform settings.

## Environment Variables (`.env.example`)

- `ADMIN_EMAIL` — Verified email granted administrator privileges.
- `MAX_IMAGE_UPLOAD_SIZE_MB` — Maximum image upload size (default `500`).
- `MAX_VIDEO_UPLOAD_SIZE_MB` — Maximum video upload size (default `5120`, i.e. 5 GB).
- `MAX_OTHER_UPLOAD_SIZE_MB` — Maximum audio/PDF upload size (default `100`).
- `DEFAULT_USER_QUOTA_MB` — Default storage quota per user (default `2048`).
- `MEDIA_SIGNING_SECRET` — Optional HMAC signing secret for short-lived media URLs (defaults to an in-memory random secret if unset).

## Scripts

- `npm run dev` — Runs the Express full-stack server (`tsx server.ts`) with Vite middleware on port 3000.
- `npm run build` — Builds the client bundle into `dist/`.
- `npm run lint` — Runs TypeScript type checking (`tsc --noEmit`).
- `npm run start` — Starts the production Express server (`node server.ts`).

## Database & Security Rules

- Schema blueprint: `firebase-blueprint.json`
- Security specification & threat cases: `security_spec.md`
- Deployed Firestore rules: `firestore.rules` (enforces ownership isolation, PII restriction, immutable audit logs, verified email checks, and RBAC for admin routes).
- Note: Please review and tailor `firestore.rules` and server storage backend (e.g. migrating `./storage/objects/` to S3/GCS with CDN signed URLs) before scaling horizontally toward 100,000+ registered users.

## Scaling & Load Testing Strategy

1. **Object Storage**: Replace local `./storage/objects/` with private S3-compatible / GCS buckets and direct-to-bucket presigned uploads behind a CDN.
2. **Metadata & Caching**: Introduce read caching (e.g. Redis) for hot share link metadata and rate-limiter counters when running multiple server instances.
3. **Background Workers**: Offload thumbnail generation, video transcoding, and full malware scanning (ClamAV) to an async queue worker.
4. **Load Testing**: Benchmark realistic traffic mixes (e.g., 70% authenticated/share reads, 20% range-request media streams, 10% chunked uploads) using k6 or Artillery before asserting specific concurrency guarantees. No load-test numbers are claimed here until measured against deployed infrastructure.
