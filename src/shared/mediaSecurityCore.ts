import type { MediaCategory } from './mediaConfig.ts';

const EICAR_TEST_SIGNATURE =
  'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

export interface MediaSignatureCheckResult {
  valid: boolean;
  quarantined: boolean;
  detectedCategory?: MediaCategory;
  detectedMime?: string;
  reason?: string;
}

function asciiAt(bytes: Uint8Array, start: number, end: number): string {
  if (bytes.length < end) return '';
  let out = '';
  for (let i = start; i < end; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function bytesEqual(bytes: Uint8Array, offset: number, sig: number[]): boolean {
  if (bytes.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i += 1) {
    if (bytes[offset + i] !== sig[i]) return false;
  }
  return true;
}

function detectImageSignature(header: Uint8Array): { mime: string } | null {
  if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return { mime: 'image/jpeg' };
  }
  if (bytesEqual(header, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { mime: 'image/png' };
  }
  if (asciiAt(header, 0, 4) === 'GIF8') {
    return { mime: 'image/gif' };
  }
  if (asciiAt(header, 0, 4) === 'RIFF' && asciiAt(header, 8, 12) === 'WEBP') {
    return { mime: 'image/webp' };
  }
  if (header.length >= 2 && header[0] === 0x42 && header[1] === 0x4d) {
    return { mime: 'image/bmp' };
  }
  if (asciiAt(header, 4, 8) === 'ftyp') {
    const brand = asciiAt(header, 8, 12).toLowerCase();
    if (brand === 'avif' || brand === 'avis') {
      return { mime: 'image/avif' };
    }
    if (brand === 'heic' || brand === 'heix' || brand === 'mif1' || brand === 'msf1') {
      return { mime: 'image/heic' };
    }
  }
  return null;
}

function detectVideoSignature(header: Uint8Array, ext: string): { mime: string } | null {
  const lowerExt = ext.toLowerCase();
  const box = asciiAt(header, 4, 8);
  if (['ftyp', 'moov', 'mdat', 'free', 'wide', 'skip', 'pnot'].includes(box)) {
    if (lowerExt === '.mov') return { mime: 'video/quicktime' };
    if (lowerExt === '.m4v') return { mime: 'video/x-m4v' };
    return { mime: 'video/mp4' };
  }
  if (bytesEqual(header, 0, [0x1a, 0x45, 0xdf, 0xa3])) {
    return { mime: lowerExt === '.mkv' ? 'video/x-matroska' : 'video/webm' };
  }
  if (asciiAt(header, 0, 4) === 'RIFF' && asciiAt(header, 8, 12) === 'AVI ') {
    return { mime: 'video/x-msvideo' };
  }
  if (asciiAt(header, 0, 4) === 'OggS') {
    return { mime: 'video/ogg' };
  }
  return null;
}

function detectAudioSignature(header: Uint8Array, ext: string): { mime: string } | null {
  const lowerExt = ext.toLowerCase();
  if (asciiAt(header, 0, 3) === 'ID3' || (header.length >= 2 && header[0] === 0xff && (header[1] & 0xe0) === 0xe0)) {
    if (lowerExt === '.aac' && (header[1] & 0xf6) === 0xf0) {
      return { mime: 'audio/aac' };
    }
    return { mime: 'audio/mpeg' };
  }
  if (asciiAt(header, 0, 4) === 'RIFF' && asciiAt(header, 8, 12) === 'WAVE') {
    return { mime: 'audio/wav' };
  }
  if (asciiAt(header, 4, 8) === 'ftyp') {
    return { mime: lowerExt === '.aac' ? 'audio/aac' : 'audio/mp4' };
  }
  if (asciiAt(header, 0, 4) === 'OggS') {
    return { mime: 'audio/ogg' };
  }
  if (asciiAt(header, 0, 4) === 'fLaC') {
    return { mime: 'audio/flac' };
  }
  return null;
}

/**
 * Shared byte-level media inspection for both Express backend and browser-local storage.
 * Screens out executables, EICAR malware signatures, and active HTML/SVG/script files
 * without falsely flagging EXIF/XMP metadata inside real binary images or videos.
 */
export function inspectMediaSignature(
  header: Uint8Array,
  expectedCategory: MediaCategory,
  ext: string
): MediaSignatureCheckResult {
  if (header.length === 0) {
    return { valid: false, quarantined: false, reason: 'Empty file uploaded.' };
  }

  const headSlice = header.subarray(0, Math.min(header.length, 4096));
  const headText = new TextDecoder('utf-8', { fatal: false }).decode(headSlice);

  if (headText.includes(EICAR_TEST_SIGNATURE)) {
    return {
      valid: false,
      quarantined: true,
      reason: 'File quarantined: malware test signature detected.',
    };
  }

  // Executable binary signatures (PE/MZ, ELF, shebang script)
  if (
    (header.length >= 2 && header[0] === 0x4d && header[1] === 0x5a) ||
    (header.length >= 4 &&
      header[0] === 0x7f &&
      header[1] === 0x45 &&
      header[2] === 0x4c &&
      header[3] === 0x46) ||
    asciiAt(header, 0, 2) === '#!'
  ) {
    return {
      valid: false,
      quarantined: true,
      reason: 'File quarantined: executable binary signature is not permitted.',
    };
  }

  // Active markup / script document check ONLY on leading document markup (never EXIF/XMP chunks inside binary files)
  const loweredStart = headText.replace(/^\uFEFF/, '').trimStart().toLowerCase();
  if (
    loweredStart.startsWith('<!doctype html') ||
    loweredStart.startsWith('<html') ||
    loweredStart.startsWith('<script') ||
    loweredStart.startsWith('<svg') ||
    (loweredStart.startsWith('<?xml') && loweredStart.includes('<svg'))
  ) {
    return {
      valid: false,
      quarantined: true,
      reason: 'File quarantined: active markup/script payload detected.',
    };
  }

  if (expectedCategory === 'image') {
    const detected = detectImageSignature(header);
    if (detected) {
      return {
        valid: true,
        quarantined: false,
        detectedCategory: 'image',
        detectedMime: detected.mime,
      };
    }
    return {
      valid: false,
      quarantined: false,
      reason: 'File does not contain a recognized image header (JPG, PNG, WEBP, GIF, AVIF, BMP).',
    };
  }

  if (expectedCategory === 'video') {
    const detected = detectVideoSignature(header, ext);
    if (detected) {
      return {
        valid: true,
        quarantined: false,
        detectedCategory: 'video',
        detectedMime: detected.mime,
      };
    }
    return {
      valid: false,
      quarantined: false,
      reason: 'File does not contain a recognized video container header (MP4, MOV, M4V, WEBM, MKV).',
    };
  }

  if (expectedCategory === 'audio') {
    const detected = detectAudioSignature(header, ext);
    if (detected) {
      return {
        valid: true,
        quarantined: false,
        detectedCategory: 'audio',
        detectedMime: detected.mime,
      };
    }
    return {
      valid: false,
      quarantined: false,
      reason: 'File does not contain a recognized audio header (MP3, WAV, AAC, M4A, OGG, FLAC).',
    };
  }

  if (expectedCategory === 'pdf') {
    if (ext.toLowerCase() === '.txt') {
      const sampleLen = Math.min(header.length, 4096);
      let nullCount = 0;
      for (let i = 0; i < sampleLen; i += 1) {
        if (header[i] === 0) nullCount += 1;
      }
      if (nullCount > 2) {
        return {
          valid: false,
          quarantined: false,
          reason: 'Text file appears to contain binary data.',
        };
      }
      return {
        valid: true,
        quarantined: false,
        detectedCategory: 'pdf',
        detectedMime: 'text/plain; charset=utf-8',
      };
    }
    const pdfPrefixText = headText.slice(0, 1024);
    if (pdfPrefixText.includes('%PDF-')) {
      return {
        valid: true,
        quarantined: false,
        detectedCategory: 'pdf',
        detectedMime: 'application/pdf',
      };
    }
    return { valid: false, quarantined: false, reason: 'File contents do not match PDF signature.' };
  }

  return { valid: false, quarantined: false, reason: 'Unsupported file format.' };
}
