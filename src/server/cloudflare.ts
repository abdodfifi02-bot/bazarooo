import {
  buildS3v4SignedHeaders,
  signS3v4PresignedUrl,
} from '../shared/cloudflareSigning.ts';

export interface R2Config {
  configured: boolean;
  accountId: string;
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicUrl: string;
}

export interface StreamConfig {
  configured: boolean;
  accountId: string;
  apiToken: string;
  customerSubdomain: string;
}

export function getR2Config(): R2Config {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || '';
  const bucket = process.env.R2_BUCKET?.trim() || '';
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim() || '';
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim() || '';
  const endpoint =
    process.env.R2_ENDPOINT?.trim().replace(/\/+$/, '') ||
    (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '');
  const publicUrl = process.env.R2_PUBLIC_URL?.trim().replace(/\/+$/, '') || '';
  return {
    configured: Boolean(endpoint && bucket && accessKeyId && secretAccessKey),
    accountId,
    endpoint,
    bucket,
    accessKeyId,
    secretAccessKey,
    publicUrl,
  };
}

export function getStreamConfig(): StreamConfig {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || '';
  const apiToken = process.env.CLOUDFLARE_STREAM_API_TOKEN?.trim() || '';
  const customerSubdomain = process.env.CLOUDFLARE_STREAM_CUSTOMER_SUBDOMAIN?.trim() || '';
  return {
    configured: Boolean(accountId && apiToken),
    accountId,
    apiToken,
    customerSubdomain,
  };
}

export function getR2PublicObjectUrl(key: string): string | null {
  const cfg = getR2Config();
  if (!cfg.configured) return null;
  const cleanKey = key.replace(/^\/+/, '');
  if (cfg.publicUrl) {
    return `${cfg.publicUrl}/${cleanKey}`;
  }
  return null;
}

export function createR2PresignedPutUrl(params: {
  key: string;
  expiresInSeconds?: number;
}): { uploadUrl: string; publicUrl: string | null; key: string; expiresInSeconds: number } {
  const cfg = getR2Config();
  if (!cfg.configured) {
    throw new Error('CLOUDFLARE_R2_NOT_CONFIGURED');
  }
  const expiresInSeconds = params.expiresInSeconds || 900;
  const uploadUrl = signS3v4PresignedUrl({
    method: 'PUT',
    endpoint: cfg.endpoint,
    bucket: cfg.bucket,
    key: params.key,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    expiresInSeconds,
  });
  return {
    uploadUrl,
    publicUrl: getR2PublicObjectUrl(params.key),
    key: params.key,
    expiresInSeconds,
  };
}

export async function uploadBufferToR2(params: {
  key: string;
  buffer: Buffer;
  contentType: string;
}): Promise<{ key: string; publicUrl: string | null }> {
  const cfg = getR2Config();
  if (!cfg.configured) {
    throw new Error('CLOUDFLARE_R2_NOT_CONFIGURED');
  }
  const url = `${cfg.endpoint}/${encodeURIComponent(cfg.bucket)}/${params.key
    .split('/')
    .map((s) => encodeURIComponent(s))
    .join('/')}`;
  const headers = buildS3v4SignedHeaders({
    method: 'PUT',
    url,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    body: params.buffer,
    extraHeaders: {
      'Content-Type': params.contentType,
      'Content-Length': String(params.buffer.byteLength),
    },
  });
  const res = await fetch(url, {
    method: 'PUT',
    headers,
    body: new Uint8Array(params.buffer),
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => '');
    throw new Error(`R2_PUT_FAILED:${res.status}:${msg.slice(0, 200)}`);
  }
  return {
    key: params.key,
    publicUrl: getR2PublicObjectUrl(params.key),
  };
}

export async function deleteR2Object(key: string): Promise<boolean> {
  const cfg = getR2Config();
  if (!cfg.configured || !key) return false;
  const url = `${cfg.endpoint}/${encodeURIComponent(cfg.bucket)}/${key
    .replace(/^\/+/, '')
    .split('/')
    .map((s) => encodeURIComponent(s))
    .join('/')}`;
  const headers = buildS3v4SignedHeaders({
    method: 'DELETE',
    url,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
  });
  const res = await fetch(url, { method: 'DELETE', headers });
  return res.ok || res.status === 404;
}

export async function initiateR2MultipartUpload(params: {
  key: string;
  contentType: string;
}): Promise<{ uploadId: string; key: string }> {
  const cfg = getR2Config();
  if (!cfg.configured) throw new Error('CLOUDFLARE_R2_NOT_CONFIGURED');
  const url = `${cfg.endpoint}/${encodeURIComponent(cfg.bucket)}/${params.key
    .split('/')
    .map((s) => encodeURIComponent(s))
    .join('/')}?uploads=`;
  const headers = buildS3v4SignedHeaders({
    method: 'POST',
    url,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    extraHeaders: { 'Content-Type': params.contentType },
  });
  const res = await fetch(url, { method: 'POST', headers });
  const xml = await res.text();
  if (!res.ok) throw new Error(`R2_MULTIPART_INIT_FAILED:${res.status}:${xml.slice(0, 200)}`);
  const match = xml.match(/<UploadId>([^<]+)<\/UploadId>/);
  if (!match?.[1]) throw new Error('R2_MULTIPART_MISSING_UPLOAD_ID');
  return { uploadId: match[1], key: params.key };
}

export function createR2MultipartPartPresign(params: {
  key: string;
  uploadId: string;
  partNumber: number;
}): string {
  const cfg = getR2Config();
  if (!cfg.configured) throw new Error('CLOUDFLARE_R2_NOT_CONFIGURED');
  return signS3v4PresignedUrl({
    method: 'PUT',
    endpoint: cfg.endpoint,
    bucket: cfg.bucket,
    key: params.key,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    expiresInSeconds: 1800,
    queryParams: {
      partNumber: String(params.partNumber),
      uploadId: params.uploadId,
    },
  });
}

export async function completeR2MultipartUpload(params: {
  key: string;
  uploadId: string;
  parts: Array<{ partNumber: number; etag: string }>;
}): Promise<{ key: string; publicUrl: string | null }> {
  const cfg = getR2Config();
  if (!cfg.configured) throw new Error('CLOUDFLARE_R2_NOT_CONFIGURED');
  const partsXml = params.parts
    .slice()
    .sort((a, b) => a.partNumber - b.partNumber)
    .map(
      (p) =>
        `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${p.etag.replace(/[<>&]/g, '')}</ETag></Part>`
    )
    .join('');
  const body = `<CompleteMultipartUpload>${partsXml}</CompleteMultipartUpload>`;
  const url = `${cfg.endpoint}/${encodeURIComponent(cfg.bucket)}/${params.key
    .split('/')
    .map((s) => encodeURIComponent(s))
    .join('/')}?uploadId=${encodeURIComponent(params.uploadId)}`;
  const headers = buildS3v4SignedHeaders({
    method: 'POST',
    url,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    body,
    extraHeaders: { 'Content-Type': 'application/xml' },
  });
  const res = await fetch(url, { method: 'POST', headers, body });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`R2_MULTIPART_COMPLETE_FAILED:${res.status}:${txt.slice(0, 200)}`);
  }
  return { key: params.key, publicUrl: getR2PublicObjectUrl(params.key) };
}

export async function createStreamDirectUpload(params: {
  maxDurationSeconds?: number;
  meta?: Record<string, string>;
}): Promise<{ uploadURL: string; uid: string }> {
  const cfg = getStreamConfig();
  if (!cfg.configured) {
    throw new Error('CLOUDFLARE_STREAM_NOT_CONFIGURED');
  }
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfg.accountId)}/stream/direct_upload`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        maxDurationSeconds: Math.min(600, Math.max(15, params.maxDurationSeconds || 180)),
        meta: params.meta || {},
      }),
    }
  );
  const data = (await res.json()) as {
    success?: boolean;
    errors?: Array<{ message?: string }>;
    result?: { uploadURL: string; uid: string };
  };
  if (!res.ok || !data.success || !data.result) {
    throw new Error(
      data.errors?.[0]?.message || `CLOUDFLARE_STREAM_ERROR:${res.status}`
    );
  }
  return data.result;
}

export async function getStreamVideoStatus(uid: string): Promise<{
  uid: string;
  readyToStream: boolean;
  state: string;
  playbackUrl: string | null;
  thumbnailUrl: string | null;
  duration: number | null;
}> {
  const cfg = getStreamConfig();
  if (!cfg.configured) {
    throw new Error('CLOUDFLARE_STREAM_NOT_CONFIGURED');
  }
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfg.accountId)}/stream/${encodeURIComponent(uid)}`,
    {
      headers: { Authorization: `Bearer ${cfg.apiToken}` },
    }
  );
  const data = (await res.json()) as {
    success?: boolean;
    result?: {
      uid: string;
      readyToStream?: boolean;
      status?: { state?: string };
      playback?: { hls?: string; dash?: string };
      thumbnail?: string;
      duration?: number;
    };
  };
  if (!res.ok || !data.success || !data.result) {
    throw new Error(`CLOUDFLARE_STREAM_STATUS_FAILED:${res.status}`);
  }
  const r = data.result;
  const fallbackHls = cfg.customerSubdomain
    ? `https://${cfg.customerSubdomain}.cloudflarestream.com/${r.uid}/manifest/video.m3u8`
    : null;
  return {
    uid: r.uid,
    readyToStream: Boolean(r.readyToStream),
    state: r.status?.state || (r.readyToStream ? 'ready' : 'queued'),
    playbackUrl: r.playback?.hls || fallbackHls,
    thumbnailUrl: r.thumbnail || null,
    duration: typeof r.duration === 'number' ? r.duration : null,
  };
}

export async function deleteStreamVideo(uid: string): Promise<boolean> {
  const cfg = getStreamConfig();
  if (!cfg.configured || !uid) return false;
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfg.accountId)}/stream/${encodeURIComponent(uid)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${cfg.apiToken}` },
    }
  );
  return res.ok || res.status === 404;
}

export async function probeR2Connection(): Promise<{
  configured: boolean;
  connected: boolean;
  bucket: string | null;
  publicUrl: string | null;
  detail: string;
}> {
  const cfg = getR2Config();
  if (!cfg.configured) {
    return {
      configured: false,
      connected: false,
      bucket: cfg.bucket || null,
      publicUrl: cfg.publicUrl || null,
      detail: 'R2 credentials (R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_ENDPOINT/CLOUDFLARE_ACCOUNT_ID) are not set.',
    };
  }
  try {
    const url = `${cfg.endpoint}/${encodeURIComponent(cfg.bucket)}`;
    const headers = buildS3v4SignedHeaders({
      method: 'HEAD',
      url,
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    });
    const res = await fetch(url, { method: 'HEAD', headers });
    return {
      configured: true,
      connected: res.ok,
      bucket: cfg.bucket,
      publicUrl: cfg.publicUrl || null,
      detail: res.ok ? `Connected to R2 bucket "${cfg.bucket}"` : `R2 responded HTTP ${res.status}`,
    };
  } catch (err: any) {
    return {
      configured: true,
      connected: false,
      bucket: cfg.bucket,
      publicUrl: cfg.publicUrl || null,
      detail: err?.message || 'R2 connection check failed',
    };
  }
}

export async function probeStreamConnection(): Promise<{
  configured: boolean;
  connected: boolean;
  customerSubdomain: string | null;
  detail: string;
}> {
  const cfg = getStreamConfig();
  if (!cfg.configured) {
    return {
      configured: false,
      connected: false,
      customerSubdomain: cfg.customerSubdomain || null,
      detail: 'Cloudflare Stream credentials (CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_STREAM_API_TOKEN) are not set.',
    };
  }
  try {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfg.accountId)}/stream?limit=1`,
      { headers: { Authorization: `Bearer ${cfg.apiToken}` } }
    );
    return {
      configured: true,
      connected: res.ok,
      customerSubdomain: cfg.customerSubdomain || null,
      detail: res.ok ? 'Cloudflare Stream API reachable and authenticated' : `Cloudflare Stream HTTP ${res.status}`,
    };
  } catch (err: any) {
    return {
      configured: true,
      connected: false,
      customerSubdomain: cfg.customerSubdomain || null,
      detail: err?.message || 'Cloudflare Stream connection check failed',
    };
  }
}
