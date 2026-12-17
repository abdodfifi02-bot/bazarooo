import crypto from 'node:crypto';

export type MediaAssetKind =
  | 'product_image'
  | 'product_video'
  | 'reel'
  | 'story'
  | 'store_avatar'
  | 'store_cover'
  | 'bank_logo'
  | 'listing_media';

const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
const VIDEO_MIMES = ['video/mp4', 'video/webm', 'video/quicktime'];

export const MEDIA_KIND_POLICIES: Record<
  MediaAssetKind,
  { folder: string; allowedMimes: string[]; maxBytes: number }
> = {
  product_image: { folder: 'products/images', allowedMimes: IMAGE_MIMES, maxBytes: 12 * 1024 * 1024 },
  product_video: { folder: 'products/videos', allowedMimes: VIDEO_MIMES, maxBytes: 120 * 1024 * 1024 },
  reel: { folder: 'reels', allowedMimes: VIDEO_MIMES, maxBytes: 150 * 1024 * 1024 },
  story: { folder: 'stories', allowedMimes: [...IMAGE_MIMES, ...VIDEO_MIMES], maxBytes: 50 * 1024 * 1024 },
  store_avatar: { folder: 'stores/avatars', allowedMimes: IMAGE_MIMES, maxBytes: 10 * 1024 * 1024 },
  store_cover: { folder: 'stores/covers', allowedMimes: IMAGE_MIMES, maxBytes: 15 * 1024 * 1024 },
  bank_logo: { folder: 'banks', allowedMimes: [...IMAGE_MIMES, 'image/svg+xml'], maxBytes: 5 * 1024 * 1024 },
  listing_media: { folder: 'listings/media', allowedMimes: IMAGE_MIMES, maxBytes: 15 * 1024 * 1024 },
};

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'application/pdf': '.pdf',
};

export function validateR2UploadRequest(params: {
  kind: unknown;
  mimeType: unknown;
  sizeBytes: unknown;
}): { valid: true; kind: MediaAssetKind; ext: string; folder: string } | { valid: false; error: string } {
  const kind = String(params.kind || '').trim() as MediaAssetKind;
  const policy = MEDIA_KIND_POLICIES[kind];
  if (!policy) {
    return { valid: false, error: 'Unsupported media kind' };
  }
  const mime = String(params.mimeType || '').trim().toLowerCase();
  if (!policy.allowedMimes.includes(mime)) {
    return { valid: false, error: `Unsupported file type: ${mime || 'unknown'}` };
  }
  const size = Number(params.sizeBytes);
  if (!Number.isFinite(size) || size <= 0 || size > policy.maxBytes) {
    return {
      valid: false,
      error: `File size must be between 1 byte and ${Math.round(policy.maxBytes / (1024 * 1024))} MB`,
    };
  }
  return {
    valid: true,
    kind,
    ext: EXT_BY_MIME[mime] || '.bin',
    folder: policy.folder,
  };
}

export function buildR2ObjectKey(folder: string, ext: string, uniqueId: string): string {
  const safeFolder = folder.replace(/[^a-zA-Z0-9/_-]/g, '').replace(/^\/+|\/+$/g, '');
  const safeExt = ext.startsWith('.') ? ext : `.${ext}`;
  const now = new Date();
  const ym = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  return `${safeFolder}/${ym}/${uniqueId}${safeExt}`;
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

export function encodeS3Path(objectPath: string): string {
  return objectPath
    .split('/')
    .map((seg) =>
      encodeURIComponent(seg).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    )
    .join('/');
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

export function signS3v4PresignedUrl(params: {
  method: 'GET' | 'PUT' | 'DELETE' | 'HEAD';
  endpoint: string;
  bucket: string;
  key: string;
  accessKeyId: string;
  secretAccessKey: string;
  region?: string;
  expiresInSeconds?: number;
  queryParams?: Record<string, string>;
  now?: Date;
}): string {
  const endpointUrl = new URL(params.endpoint.replace(/\/+$/, ''));
  const host = endpointUrl.host;
  const region = params.region || 'auto';
  const service = 's3';
  const expires = Math.max(60, Math.min(3600, Math.floor(params.expiresInSeconds || 900)));
  const { amzDate, dateStamp } = formatAmzDate(params.now || new Date());
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const cleanKey = params.key.replace(/^\/+/, '');
  const canonicalUri = `/${encodeS3Path(params.bucket)}${cleanKey ? `/${encodeS3Path(cleanKey)}` : ''}`;

  const q: Record<string, string> = {
    ...(params.queryParams || {}),
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${params.accessKeyId}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expires),
    'X-Amz-SignedHeaders': 'host',
  };

  const canonicalQuerystring = Object.keys(q)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(q[k])}`)
    .join('&');

  const canonicalHeaders = `host:${host}\n`;
  const canonicalRequest = [
    params.method,
    canonicalUri,
    canonicalQuerystring,
    canonicalHeaders,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = hmacSha256(kSigning, stringToSign).toString('hex');

  return `${endpointUrl.origin}${canonicalUri}?${canonicalQuerystring}&X-Amz-Signature=${signature}`;
}

export function buildS3v4SignedHeaders(params: {
  method: 'GET' | 'PUT' | 'POST' | 'DELETE' | 'HEAD';
  url: string;
  accessKeyId: string;
  secretAccessKey: string;
  region?: string;
  body?: Buffer | string;
  extraHeaders?: Record<string, string>;
  now?: Date;
}): Record<string, string> {
  const parsed = new URL(params.url);
  const region = params.region || 'auto';
  const service = 's3';
  const { amzDate, dateStamp } = formatAmzDate(params.now || new Date());
  const payloadHash = sha256Hex(params.body ?? '');

  const lowerHeaders: Record<string, string> = {
    host: parsed.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  for (const [k, v] of Object.entries(params.extraHeaders || {})) {
    lowerHeaders[k.toLowerCase()] = v.trim();
  }

  const sortedHeaderKeys = Object.keys(lowerHeaders).sort();
  const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${lowerHeaders[k]}\n`).join('');
  const signedHeaders = sortedHeaderKeys.join(';');

  const queryPairs: Array<[string, string]> = [];
  parsed.searchParams.forEach((v, k) => queryPairs.push([k, v]));
  queryPairs.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  const canonicalQuerystring = queryPairs
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');

  const canonicalRequest = [
    params.method,
    parsed.pathname || '/',
    canonicalQuerystring,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = hmacSha256(kSigning, stringToSign).toString('hex');

  const out: Record<string, string> = {
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization: `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
  for (const [k, v] of Object.entries(params.extraHeaders || {})) {
    out[k] = v;
  }
  return out;
}
