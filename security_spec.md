# VISUAL VIBES Security Specification

## Data Invariants
1. Every document in `mediaFiles`, `folders`, `collections`, `sharedLinks`, `uploadJobs`, `notifications`, and `userSessions` must have an immutable `ownerId` strictly matching `request.auth.uid` on creation.
2. Users cannot read another user's private `users/{userId}` document (PII isolation: email, quota, security settings).
3. Non-admin users cannot self-assign `role: 'admin'`, alter their `storageQuotaBytes`, or modify `platformSettings`.
4. Only the bootstrapped verified admin (`forgiveme0999@gmail.com` with `email_verified == true`) can suspend accounts, review/resolve reports, inspect global audit logs, or edit `platformSettings`.
5. `auditLogs` are append-only: no client update or delete is permitted.
6. Private binary media files are never placed in `public/`. All streaming/download routes require either a valid short-lived HMAC signed URL issued after verifying a Firebase ID token or a validated public share token.
7. All uploads undergo strict extension, MIME type, magic-byte file signature inspection, size limit enforcement, and malware/executable payload scanning before becoming `ready`.
8. `sharedLinks` tokens are cryptographically random (24+ bytes base64url), never sequential IDs. Passwords for protected links are hashed with `scrypt` and compared using `crypto.timingSafeEqual`.
9. Unauthenticated Firestore list queries are completely denied across all collections.

## Dirty Dozen Malicious Payloads (All Must Fail)
1. **Role Escalation**: User creates `/users/uid1` with `role: "admin"`.
2. **Quota Bypass**: User updates `/users/uid1` with `storageQuotaBytes: 999999999999`.
3. **Cross-User PII Read**: Authenticated User B attempts `get /users/uidA`.
4. **Email Spoof Admin**: User with unverified email `forgiveme0999@gmail.com` (`email_verified: false`) reads `/reports`.
5. **Shadow Field Injection**: User creates `/folders/f1` with extra key `isSystemAdmin: true`.
6. **ID Poisoning**: User creates `/mediaFiles/` with a 500-character ID containing invalid characters.
7. **Audit Log Tampering**: User attempts `update` or `delete` on `/auditLogs/log1`.
8. **Blanket List Scraping**: User calls `list /mediaFiles` without scoping `ownerId == request.auth.uid`.
9. **Immutable Ownership Hijack**: User updates `/mediaFiles/m1` changing `ownerId` to another user.
10. **Platform Setting Manipulation**: Non-admin user updates `/platformSettings/global`.
11. **Report Status Override**: Non-admin reporter updates `/reports/r1` to `status: "resolved"`.
12. **Fake Timestamp Forgery**: User creates `/notifications/n1` with backdated `createdAt`.
