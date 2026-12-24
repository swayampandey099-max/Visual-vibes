const STABLE_ID_REGEX = /^[a-zA-Z0-9_-]{4,128}$/;

export function isValidStableId(value: unknown): value is string {
  return typeof value === 'string' && STABLE_ID_REGEX.test(value);
}

function generateCompactUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Generates an immutable, prefixed stable ID for database records (e.g. fil_..., fld_..., post_...).
 */
export function createStableId(prefix = 'id'): string {
  const safePrefix = prefix.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'id';
  return `${safePrefix}_${generateCompactUuid()}`.slice(0, 64);
}

/**
 * Generates an opaque, immutable object-storage key separate from display filenames and DB IDs.
 */
export function createObjectStorageKey(): string {
  return `obj_${generateCompactUuid()}`.slice(0, 64);
}
