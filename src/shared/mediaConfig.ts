export type MediaCategory = 'image' | 'video' | 'audio' | 'pdf';

export interface AllowedFormat {
  ext: string;
  mimeTypes: string[];
  category: MediaCategory;
  label: string;
}

export const ALLOWED_FORMATS: AllowedFormat[] = [
  { ext: '.jpg', mimeTypes: ['image/jpeg', 'image/jpg', 'image/pjpeg'], category: 'image', label: 'JPG' },
  { ext: '.jpeg', mimeTypes: ['image/jpeg', 'image/jpg', 'image/pjpeg'], category: 'image', label: 'JPEG' },
  { ext: '.png', mimeTypes: ['image/png', 'image/x-png'], category: 'image', label: 'PNG' },
  { ext: '.webp', mimeTypes: ['image/webp'], category: 'image', label: 'WEBP' },
  { ext: '.gif', mimeTypes: ['image/gif'], category: 'image', label: 'GIF' },
  { ext: '.avif', mimeTypes: ['image/avif'], category: 'image', label: 'AVIF' },
  { ext: '.bmp', mimeTypes: ['image/bmp', 'image/x-ms-bmp'], category: 'image', label: 'BMP' },
  { ext: '.mp4', mimeTypes: ['video/mp4', 'application/mp4'], category: 'video', label: 'MP4' },
  { ext: '.webm', mimeTypes: ['video/webm'], category: 'video', label: 'WEBM' },
  { ext: '.mov', mimeTypes: ['video/quicktime'], category: 'video', label: 'MOV' },
  { ext: '.m4v', mimeTypes: ['video/x-m4v', 'video/mp4'], category: 'video', label: 'M4V' },
  { ext: '.mkv', mimeTypes: ['video/x-matroska', 'video/webm'], category: 'video', label: 'MKV' },
  { ext: '.mp3', mimeTypes: ['audio/mpeg', 'audio/mp3'], category: 'audio', label: 'MP3' },
  { ext: '.wav', mimeTypes: ['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave'], category: 'audio', label: 'WAV' },
  { ext: '.aac', mimeTypes: ['audio/aac', 'audio/x-aac', 'audio/mp4', 'audio/x-m4a'], category: 'audio', label: 'AAC' },
  { ext: '.m4a', mimeTypes: ['audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac'], category: 'audio', label: 'M4A' },
  { ext: '.ogg', mimeTypes: ['audio/ogg', 'video/ogg', 'application/ogg'], category: 'audio', label: 'OGG' },
  { ext: '.flac', mimeTypes: ['audio/flac', 'audio/x-flac'], category: 'audio', label: 'FLAC' },
  { ext: '.pdf', mimeTypes: ['application/pdf', 'application/x-pdf'], category: 'pdf', label: 'PDF' },
  { ext: '.txt', mimeTypes: ['text/plain', 'text/plain; charset=utf-8'], category: 'pdf', label: 'TXT' },
];

export const ALLOWED_EXTENSIONS = ALLOWED_FORMATS.map((f) => f.ext);
export const ALLOWED_MIME_TYPES = Array.from(new Set(ALLOWED_FORMATS.flatMap((f) => f.mimeTypes)));
export const ACCEPT_ATTRIBUTE = [...ALLOWED_EXTENSIONS, ...ALLOWED_MIME_TYPES].join(',');

const DEFAULT_TEN_GB_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB configurable max

export const MAX_IMAGE_FILE_SIZE_BYTES = 500 * 1024 * 1024; // 500 MB
export const MAX_VIDEO_FILE_SIZE_BYTES = DEFAULT_TEN_GB_BYTES; // 10 GB (subject to provider limits)
export const MAX_OTHER_FILE_SIZE_BYTES = 500 * 1024 * 1024; // 500 MB (audio / PDF)
export const DEFAULT_MAX_FILE_SIZE_BYTES = DEFAULT_TEN_GB_BYTES;
export const DEFAULT_USER_QUOTA_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
export const UPLOAD_CHUNK_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB chunks (proxy-safe)

export function getMaxFileSizeBytes(category: MediaCategory): number {
  if (category === 'image') return MAX_IMAGE_FILE_SIZE_BYTES;
  if (category === 'video') return MAX_VIDEO_FILE_SIZE_BYTES;
  return MAX_OTHER_FILE_SIZE_BYTES;
}

export function getCategoryLimitLabel(category: MediaCategory): string {
  if (category === 'image') return 'Images (up to 500 MB)';
  if (category === 'video') return 'Videos (up to 10 GB)';
  if (category === 'audio') return 'Audio (up to 500 MB)';
  return 'Documents & E-Books (PDF, TXT up to 500 MB)';
}

export const UPLOAD_LIMITS_SUMMARY = 'Up to 10 GB video · 500 MB image, audio, PDF & TXT';

export const BOOTSTRAP_ADMIN_EMAILS = ['forgiveme0999@gmail.com', 'swayampandey099@gmail.com'];
export const BOOTSTRAP_ADMIN_EMAIL = BOOTSTRAP_ADMIN_EMAILS[0];

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const lower = email.toLowerCase().trim();
  return BOOTSTRAP_ADMIN_EMAILS.map((e) => e.toLowerCase()).includes(lower);
}

export function getFormatByExtension(fileName: string, mimeType?: string): AllowedFormat | undefined {
  const lower = fileName.toLowerCase().trim();
  const byExt = ALLOWED_FORMATS.find((fmt) => lower.endsWith(fmt.ext));
  if (byExt) return byExt;

  const cleanMime = (mimeType || '').toLowerCase().trim();
  if (cleanMime) {
    return ALLOWED_FORMATS.find((fmt) => fmt.mimeTypes.includes(cleanMime));
  }
  return undefined;
}

export function isMimeCompatibleWithCategory(mimeType: string, category: MediaCategory): boolean {
  const normalized = (mimeType || '').toLowerCase().trim();
  if (!normalized || normalized === 'application/octet-stream') return true;
  if (normalized === 'image/svg+xml' || normalized === 'text/html' || normalized.includes('javascript')) {
    return false;
  }
  if (category === 'image') return normalized.startsWith('image/');
  if (category === 'video') return normalized.startsWith('video/') || normalized === 'application/mp4';
  if (category === 'audio') {
    return (
      normalized.startsWith('audio/') ||
      normalized === 'video/mp4' ||
      normalized === 'video/ogg' ||
      normalized === 'application/ogg'
    );
  }
  if (category === 'pdf') {
    return (
      normalized === 'application/pdf' ||
      normalized === 'application/x-pdf' ||
      normalized === 'text/plain' ||
      normalized.startsWith('text/plain;')
    );
  }
  return false;
}

export function sanitizeDisplayFileName(raw: string): string {
  const base = raw.replace(/[/\\?%*:|"<>]/g, '_').replace(/\s+/g, ' ').trim();
  return (base || 'untitled').slice(0, 180);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}
