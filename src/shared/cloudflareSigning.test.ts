import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildR2ObjectKey,
  buildS3v4SignedHeaders,
  signS3v4PresignedUrl,
  validateR2UploadRequest,
} from './cloudflareSigning.ts';

test('validateR2UploadRequest accepts valid media and rejects oversized or invalid MIME', () => {
  const validImg = validateR2UploadRequest({
    kind: 'product_image',
    mimeType: 'image/webp',
    sizeBytes: 250_000,
  });
  assert.equal(validImg.valid, true);
  if (validImg.valid) {
    assert.equal(validImg.ext, '.webp');
    assert.equal(validImg.folder, 'products/images');
  }

  const badMime = validateR2UploadRequest({
    kind: 'product_image',
    mimeType: 'application/x-msdownload',
    sizeBytes: 1000,
  });
  assert.equal(badMime.valid, false);

  const oversized = validateR2UploadRequest({
    kind: 'story',
    mimeType: 'video/mp4',
    sizeBytes: 500 * 1024 * 1024,
  });
  assert.equal(oversized.valid, false);
});

test('signS3v4PresignedUrl produces valid AWS4-HMAC-SHA256 presigned URL', () => {
  const key = buildR2ObjectKey('products/images', '.jpg', 'abc-123');
  assert.ok(key.startsWith('products/images/'));
  assert.ok(key.endsWith('/abc-123.jpg'));

  const url = signS3v4PresignedUrl({
    method: 'PUT',
    endpoint: 'https://account123.r2.cloudflarestorage.com',
    bucket: 'bazarooo-media',
    key,
    accessKeyId: 'AKIAEXAMPLE',
    secretAccessKey: 'SECRETEXAMPLE',
    expiresInSeconds: 600,
    now: new Date('2026-11-28T12:00:00Z'),
  });

  const parsed = new URL(url);
  assert.equal(parsed.origin, 'https://account123.r2.cloudflarestorage.com');
  assert.ok(parsed.pathname.startsWith('/bazarooo-media/products/images/'));
  assert.equal(parsed.searchParams.get('X-Amz-Algorithm'), 'AWS4-HMAC-SHA256');
  assert.equal(parsed.searchParams.get('X-Amz-Expires'), '600');
  assert.equal(parsed.searchParams.get('X-Amz-Date'), '20261128T120000Z');
  assert.match(parsed.searchParams.get('X-Amz-Signature') || '', /^[a-f0-9]{64}$/);
});

test('buildS3v4SignedHeaders generates deterministic Authorization header', () => {
  const headers = buildS3v4SignedHeaders({
    method: 'HEAD',
    url: 'https://account123.r2.cloudflarestorage.com/bazarooo-media',
    accessKeyId: 'AKIAEXAMPLE',
    secretAccessKey: 'SECRETEXAMPLE',
    now: new Date('2026-11-28T12:00:00Z'),
  });
  assert.ok(headers.Authorization.startsWith('AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE/20261128/auto/s3/aws4_request'));
  assert.equal(headers['x-amz-date'], '20261128T120000Z');
});
