/**
 * Supabase Storage Configuration & 4-Bucket Contract (Supabase-Only).
 *
 * Strictly NO Cloudflare R2, NO AWS S3, NO Firebase Storage.
 * Buckets provisioned by supabase/migrations/0002_marketplace_and_services.sql:
 *   - public-media          (public CDN delivery for approved public assets)
 *   - media-thumbnails      (public thumbnails & locked preview stills)
 *   - premium-media         (private; short-lived signed URLs after entitlement check)
 *   - private-client-files  (private; owner, assigned team, or admin only)
 *
 * NOTE: Free-tier Supabase Storage limits apply (50 MB per-file default upload cap
 * and 1 GB project storage on Free). Never claim storage capacity is unlimited.
 */

export type SupabaseBucketRole =
  | 'public-media'
  | 'media-thumbnails'
  | 'premium-media'
  | 'private-client-files';

export interface SupabaseBucketConfig {
  id: SupabaseBucketRole;
  name: string;
  isPublic: boolean;
  recommendedMaxBytes: number;
}

export interface SupabaseStorageConfig {
  supabaseUrl: string;
  serviceRoleKey: string;
  bucketName: string;
  buckets: Record<SupabaseBucketRole, SupabaseBucketConfig>;
  resumableEndpoint: string;
  maxFileSizeBytes: number;
  chunkSizeBytes: number;
  signedUrlTtlSeconds: number;
}

export interface SupabaseStorageStatus {
  configured: boolean;
  missingVars: string[];
  bucketName: string;
  buckets: Record<SupabaseBucketRole, SupabaseBucketConfig>;
  resumableEndpoint: string | null;
  chunkSizeBytes: number;
  maxFileSizeBytes: number;
  signedUrlTtlSeconds: number;
}

const DEFAULT_BUCKET_NAME = 'public-media';
const DEFAULT_TUS_CHUNK_SIZE_BYTES = 6 * 1024 * 1024; // 6 MB recommended for Supabase TUS
const DEFAULT_MAX_BYTES = 10 * 1024 * 1024 * 1024; // Configurable ceiling (subject to Supabase plan)
const DEFAULT_SIGNED_TTL_SECONDS = 300; // 5 minutes short-lived URLs for private/premium assets

export function resolveSupabaseBuckets(): Record<SupabaseBucketRole, SupabaseBucketConfig> {
  return {
    'public-media': {
      id: 'public-media',
      name: (process.env.SUPABASE_BUCKET_PUBLIC_MEDIA || process.env.SUPABASE_STORAGE_BUCKET || 'public-media').trim() || 'public-media',
      isPublic: true,
      recommendedMaxBytes: 50 * 1024 * 1024, // 50 MB Free-tier friendly default
    },
    'media-thumbnails': {
      id: 'media-thumbnails',
      name: (process.env.SUPABASE_BUCKET_THUMBNAILS || 'media-thumbnails').trim() || 'media-thumbnails',
      isPublic: true,
      recommendedMaxBytes: 10 * 1024 * 1024,
    },
    'premium-media': {
      id: 'premium-media',
      name: (process.env.SUPABASE_BUCKET_PREMIUM_MEDIA || 'premium-media').trim() || 'premium-media',
      isPublic: false,
      recommendedMaxBytes: 500 * 1024 * 1024,
    },
    'private-client-files': {
      id: 'private-client-files',
      name: (process.env.SUPABASE_BUCKET_PRIVATE_CLIENT_FILES || 'private-client-files').trim() || 'private-client-files',
      isPublic: false,
      recommendedMaxBytes: 100 * 1024 * 1024,
    },
  };
}

export function inspectSupabaseStorageConfiguration(): SupabaseStorageStatus {
  const required: [string, string | undefined][] = [
    ['SUPABASE_URL', process.env.SUPABASE_URL],
    ['SUPABASE_SERVICE_ROLE_KEY', process.env.SUPABASE_SERVICE_ROLE_KEY],
  ];

  const missingVars = required
    .filter(([, value]) => !value || !value.trim())
    .map(([name]) => name);

  const rawUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const buckets = resolveSupabaseBuckets();
  const bucketName = buckets['public-media'].name || DEFAULT_BUCKET_NAME;
  const maxBytesEnv = Number(process.env.MAX_FILE_SIZE_BYTES || DEFAULT_MAX_BYTES);

  let resumableEndpoint: string | null = null;
  if (rawUrl && /^https:\/\//i.test(rawUrl)) {
    try {
      const parsed = new URL(rawUrl);
      resumableEndpoint = `${parsed.origin}/storage/v1/upload/resumable`;
    } catch {
      resumableEndpoint = null;
    }
  }

  return {
    configured: missingVars.length === 0 && Boolean(resumableEndpoint),
    missingVars,
    bucketName,
    buckets,
    resumableEndpoint,
    chunkSizeBytes: DEFAULT_TUS_CHUNK_SIZE_BYTES,
    maxFileSizeBytes:
      Number.isFinite(maxBytesEnv) && maxBytesEnv > 0 ? Math.min(maxBytesEnv, 50 * 1024 ** 3) : DEFAULT_MAX_BYTES,
    signedUrlTtlSeconds: DEFAULT_SIGNED_TTL_SECONDS,
  };
}

export function getSupabaseStorageConfigOrThrow(): SupabaseStorageConfig {
  const status = inspectSupabaseStorageConfiguration();
  if (!status.configured || !status.resumableEndpoint) {
    throw new Error(
      `Supabase Storage is not configured. Missing environment variables: ${status.missingVars.join(', ') || 'SUPABASE_URL'}.`
    );
  }
  return {
    supabaseUrl: process.env.SUPABASE_URL!.trim().replace(/\/+$/, ''),
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
    bucketName: status.bucketName,
    buckets: status.buckets,
    resumableEndpoint: status.resumableEndpoint,
    maxFileSizeBytes: status.maxFileSizeBytes,
    chunkSizeBytes: status.chunkSizeBytes,
    signedUrlTtlSeconds: status.signedUrlTtlSeconds,
  };
}

/**
 * Validates a Supabase Storage object path against directory traversal.
 */
export function normalizeSupabaseObjectPath(storageKey: string): string {
  const cleaned = storageKey.trim().replace(/^\/+/, '');
  if (!/^[a-zA-Z0-9_/-]+(?:\.[a-zA-Z0-9]+)?$/.test(cleaned) || cleaned.includes('..')) {
    throw new Error('Invalid storage object path.');
  }
  return cleaned;
}
