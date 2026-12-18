/**
 * Cloudflare R2 presigned URLs (S3-compatible SigV4). Prepared, NOT enabled.
 * R2 must be enabled in the Cloudflare dashboard before any URL works.
 *
 * Bucket policy:
 * - Product images and store media: public bucket (served publicly).
 * - Payment proofs: PRIVATE bucket. Readable only through short-lived signed GET
 *   URLs issued after an authorization check (owner, assigned reviewer, or admin).
 *   Never public, never linked directly.
 *
 * Implemented with Web Crypto so it runs on the Workers runtime. Verified against
 * an independent SigV4 implementation (botocore) in src/worker/r2.test.ts.
 */

export interface R2Credentials {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export const R2_PUBLIC_BUCKET = 'bazarooo-media';
export const R2_PRIVATE_BUCKET = 'bazarooo-private';
export const MAX_PRESIGN_SECONDS = 7 * 24 * 60 * 60; // SigV4 maximum

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const encoder = new TextEncoder();

export function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function encodeObjectPath(key: string): string {
  return key.split('/').map(encodeRfc3986).join('/');
}

function hex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(text: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
}

async function hmac(key: ArrayBuffer | Uint8Array, data: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', k, encoder.encode(data));
}

function amzDate(d: Date): { full: string; day: string } {
  const iso = d.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return { full: iso, day: iso.slice(0, 8) };
}

/** Validates an object key: no traversal, no empty segments, no backslashes or control characters. */
export function assertSafeObjectKey(key: string): void {
  if (!key || key.length > 1024) throw new Error('object key length is invalid');
  if (key.startsWith('/') || key.endsWith('/')) throw new Error('object key must not start or end with /');
  for (const segment of key.split('/')) {
    if (segment === '' || segment === '.' || segment === '..') throw new Error('object key has an invalid segment');
  }
  if (/[\\\u0000-\u001f\u007f]/.test(key)) throw new Error('object key contains forbidden characters');
}

export interface PresignParams extends R2Credentials {
  method: 'GET' | 'PUT';
  bucket: string;
  key: string;
  expiresSeconds: number;
  now: Date;
}

export async function presignR2Url(p: PresignParams): Promise<string> {
  assertSafeObjectKey(p.key);
  if (!Number.isInteger(p.expiresSeconds) || p.expiresSeconds < 1 || p.expiresSeconds > MAX_PRESIGN_SECONDS) {
    throw new Error('expiry must be between 1 second and 7 days');
  }
  const host = `${p.accountId}.r2.cloudflarestorage.com`;
  const { full, day } = amzDate(p.now);
  const scope = `${day}/auto/s3/aws4_request`;
  const path = `/${encodeRfc3986(p.bucket)}/${encodeObjectPath(p.key)}`;

  const query: Array<[string, string]> = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${p.accessKeyId}/${scope}`],
    ['X-Amz-Date', full],
    ['X-Amz-Expires', String(p.expiresSeconds)],
    ['X-Amz-SignedHeaders', 'host'],
  ];
  const canonicalQuery = query
    .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');

  const canonicalRequest = [p.method, path, canonicalQuery, `host:${host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', full, scope, await sha256Hex(canonicalRequest)].join('\n');

  let kKey: ArrayBuffer = await hmac(encoder.encode(`AWS4${p.secretAccessKey}`), day);
  kKey = await hmac(kKey, 'auto');
  kKey = await hmac(kKey, 's3');
  kKey = await hmac(kKey, 'aws4_request');
  const signature = hex(await hmac(kKey, stringToSign));

  return `https://${host}${path}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

export type ObjectKind = 'product-image' | 'store-media' | 'payment-proof';

const KIND_RULES: Record<ObjectKind, { bucket: string; prefix: string; exts: readonly string[]; private: boolean }> = {
  'product-image': { bucket: R2_PUBLIC_BUCKET, prefix: 'product-images', exts: ['jpg', 'png', 'webp'], private: false },
  'store-media': { bucket: R2_PUBLIC_BUCKET, prefix: 'store-media', exts: ['jpg', 'png', 'webp', 'mp4'], private: false },
  'payment-proof': { bucket: R2_PRIVATE_BUCKET, prefix: 'payment-proofs', exts: ['pdf', 'jpg', 'png'], private: true },
};

/**
 * Builds the object key and bucket for an upload or read. Ownership is embedded in
 * the key, so the path itself records which store or seller the object belongs to.
 */
export function buildObjectLocation(kind: ObjectKind, ownerId: string, objectId: string, ext: string): { bucket: string; key: string; private: boolean } {
  const rule = KIND_RULES[kind];
  if (!rule) throw new Error('unknown object kind');
  if (!ID_RE.test(ownerId) || !ID_RE.test(objectId)) throw new Error('owner or object id is invalid');
  const extension = ext.toLowerCase();
  if (!rule.exts.includes(extension)) throw new Error(`extension .${extension} is not allowed for ${kind}`);
  const key = `${rule.prefix}/${ownerId}/${objectId}.${extension}`;
  assertSafeObjectKey(key);
  return { bucket: rule.bucket, key, private: rule.private };
}
