// Pure helpers shared by the client media store (tina/media-store.ts) and the
// backend media endpoint (backend/media.ts). No I/O so they stay unit-testable.

/** Types the media manager may store; everything else is rejected server-side. */
export const ALLOWED_MEDIA_MIME = /^(image\/(png|jpeg|gif|webp|avif|svg\+xml))$/;

/** Mirror of the backend size cap; also surfaced as store.maxSize. */
export const MAX_MEDIA_BYTES = 10 * 1024 * 1024;

// Central media root inside the repo: committed here, served as static assets
// by Cloudflare at /uploads/<name>.
export const MEDIA_ROOT = 'public/uploads';
/** Path segments inside MEDIA_ROOT the store may address; keeps it flat (YAGNI). */
const MEDIA_ROOT_DEPTH = 1;

/**
 * Validates a media directory/file path coming from the admin and returns the
 * repo-relative path under MEDIA_ROOT. Throws on traversal, absolute paths,
 * control characters, or paths escaping the media root.
 */
export function repoMediaPath(directory: string, filename?: string): string {
  const segments = joinAndSplitMediaSegments(directory, filename);
  if (segments.length === 0) {
    return MEDIA_ROOT;
  }
  if (segments.length > MEDIA_ROOT_DEPTH) {
    throw new Error(`Subdirectories are not supported: ${segments.join('/')}`);
  }
  return `${MEDIA_ROOT}/${segments.join('/')}`;
}

function joinAndSplitMediaSegments(directory: string, filename?: string): string[] {
  const combined = [directory, filename].filter(Boolean).join('/');
  // biome-ignore lint/suspicious/noControlCharactersInRegex: intentional sanitizer for control characters
  if (/[\0-\x1f\x7f]/.test(combined)) {
    throw new Error('Invalid characters in media path');
  }
  const segments = combined
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const segment of segments) {
    if (segment === '.' || segment === '..') {
      throw new Error('Path traversal is not allowed');
    }
  }
  return segments;
}

/**
 * Builds a collision-free filename: `photo.jpg` → `photo-<hash>.jpg`.
 * An empty suffix keeps the original name (`photo.jpg`); the suffix is short
 * and deterministic so client retries and tests agree.
 */
export function uniqueName(original: string, suffix: string): string {
  const safe = safeFilename(original);
  const dot = safe.lastIndexOf('.');
  const base = dot > 0 ? safe.slice(0, dot) : safe;
  const ext = dot > 0 ? safe.slice(dot) : '';
  const separator = suffix ? '-' : '';
  return `${base}${separator}${suffix}${ext}`;
}

/** Short content-derived suffix for collision renames (8 hex chars). */
export function shortHash(bytes: Uint8Array): string {
  // FNV-1a, hex encoded — cheap, deterministic, no crypto dependency needed
  // for a rename suffix (not a security primitive).
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** Strips characters unsafe for GitHub paths; throws if nothing reasonable left. */
export function safeFilename(filename: string): string {
  // Strip separators/unsafe chars, then any run of leading dots left by
  // mangled traversal attempts ("../../etc/passwd" → "etcpasswd").
  const cleaned = filename
    // biome-ignore lint/suspicious/noControlCharactersInRegex: intentional sanitizer for control characters
    .replace(/[\\/:*?"<>|\0-\x1f\x7f]/g, '')
    .replace(/^[.\s]+/, '')
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    throw new Error(`Invalid filename: ${filename}`);
  }
  return cleaned;
}

/** Decodes a data URL into bytes + mime; throws for non-data URLs. */
export function parseDataUrl(dataUrl: string): { mime: string; bytes: Uint8Array } {
  const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) {
    throw new Error('Expected a base64 data URL');
  }
  const bytes = Uint8Array.from(atob(match[2]), (c) => c.charCodeAt(0));
  return { mime: match[1], bytes };
}

/**
 * Decodes a data URL into bytes + mime; throws for non-data URLs.
 * Alias of parseDataUrl kept for call-site clarity in the backend.
 */
export const decodeDataUrl = parseDataUrl;

/** Base64 of bytes without Node/Buffer dependency (works in tests & browser). */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function atob(value: string): string {
  if (typeof globalThis.atob === 'function') {
    return globalThis.atob(value);
  }
  return Buffer.from(value, 'base64').toString('binary');
}

function btoa(value: string): string {
  if (typeof globalThis.btoa === 'function') {
    return globalThis.btoa(value);
  }
  return Buffer.from(value, 'binary').toString('base64');
}
