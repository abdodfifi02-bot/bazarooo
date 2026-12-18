import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Router } from 'express';
import multer from 'multer';
import {
  buildR2ObjectKey,
  type MediaAssetKind,
  validateR2UploadRequest,
} from '../shared/cloudflareSigning.ts';
import {
  OFFICIAL_STORE_ID,
  canAccessEmployeeWorkspace,
  hasEmployeePermission,
  isAdminUser,
  isMerchantUser,
  normalizeHashtags,
} from '../shared/rbac.ts';
import { isStoryActive, isValidUploadFile, sanitizeSafeUrl } from '../shared/rules.ts';
import {
  type AuthedRequest,
  recordActorAudit,
  requireAuth,
  requirePermission,
  requireRole,
} from './auth.ts';
import {
  completeR2MultipartUpload,
  createR2MultipartPartPresign,
  createR2PresignedPutUrl,
  createStreamDirectUpload,
  deleteR2Object,
  deleteStreamVideo,
  getR2Config,
  getStreamConfig,
  getStreamVideoStatus,
  initiateR2MultipartUpload,
  probeR2Connection,
  probeStreamConnection,
  uploadBufferToR2,
} from './cloudflare.ts';
import { getGoogleAuthConfigStatus, normalizeSupabaseUrl } from './googleAuth.ts';
import { getPayPalConfigStatus } from './paypal.ts';
import {
  getDb,
  LISTING_MEDIA_DIR,
  PRODUCT_IMAGES_DIR,
  PRODUCT_VIDEOS_DIR,
  saveDb,
  STORE_ASSETS_DIR,
  STORE_COVER_IMAGES_DIR,
  STORE_PROFILE_IMAGES_DIR,
  STORE_STORIES_DIR,
} from './store.ts';

const mediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 80 * 1024 * 1024 },
});

function resolveLocalUploadDir(kind: MediaAssetKind): string {
  switch (kind) {
    case 'product_image':
      return PRODUCT_IMAGES_DIR;
    case 'product_video':
    case 'reel':
      return PRODUCT_VIDEOS_DIR;
    case 'story':
      return STORE_STORIES_DIR;
    case 'store_avatar':
      return STORE_PROFILE_IMAGES_DIR;
    case 'store_cover':
      return STORE_COVER_IMAGES_DIR;
    case 'listing_media':
      return LISTING_MEDIA_DIR;
    default:
      return STORE_ASSETS_DIR;
  }
}

const MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'application/pdf': '.pdf',
};

async function probeSupabaseConnection(): Promise<{
  configured: boolean;
  connected: boolean;
  url: string | null;
  detail: string;
}> {
  const url = normalizeSupabaseUrl(process.env.SUPABASE_URL);
  const anonKey = process.env.SUPABASE_ANON_KEY?.trim() || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  if (!url || (!anonKey && !serviceKey)) {
    return {
      configured: false,
      connected: false,
      url: url || null,
      detail: 'SUPABASE_URL and SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are not configured.',
    };
  }
  try {
    const key = serviceKey || anonKey;
    const res = await fetch(`${url}/rest/v1/`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
    });
    return {
      configured: true,
      connected: res.ok || res.status === 404,
      url,
      detail: res.ok ? 'Supabase REST endpoint reachable' : `Supabase HTTP ${res.status}`,
    };
  } catch (err: any) {
    return {
      configured: true,
      connected: false,
      url,
      detail: err?.message || 'Supabase connection failed',
    };
  }
}

function canUploadStoreMediaKind(req: AuthedRequest, kind: MediaAssetKind): boolean {
  if (!req.authUser) return false;
  if (isAdminUser(req.authUser) || isMerchantUser(req.authUser)) return true;
  if (!canAccessEmployeeWorkspace(req.authUser, req.employeeProfile)) return false;
  if (kind === 'product_image') {
    return hasEmployeePermission(req.authUser, req.employeeProfile, ['manage_products', 'manage_official_store']);
  }
  if (kind === 'product_video' || kind === 'reel') {
    return hasEmployeePermission(req.authUser, req.employeeProfile, [
      'publish_reels',
      'manage_reels',
      'manage_official_store',
    ]);
  }
  if (kind === 'story') {
    return hasEmployeePermission(req.authUser, req.employeeProfile, ['publish_stories', 'manage_official_store']);
  }
  if (kind === 'store_avatar' || kind === 'store_cover') {
    return hasEmployeePermission(req.authUser, req.employeeProfile, ['manage_store_info', 'manage_official_store']);
  }
  return false;
}

const STORE_ONLY_MEDIA_KINDS: MediaAssetKind[] = [
  'product_image',
  'product_video',
  'story',
  'store_avatar',
  'store_cover',
];

const R2_KEY_FOLDER_TO_KIND: Record<string, MediaAssetKind> = {
  'products/images': 'product_image',
  'products/videos': 'product_video',
  reels: 'reel',
  stories: 'story',
  'stores/avatars': 'store_avatar',
  'stores/covers': 'store_cover',
  banks: 'bank_logo',
  'listings/media': 'listing_media',
};

function isAuthorizedUploadKind(
  req: AuthedRequest,
  kind: MediaAssetKind
): { ok: true } | { ok: false; error: string } {
  if (!req.authUser || req.authUser.is_suspended) {
    return { ok: false, error: 'Account unavailable' };
  }
  if (kind === 'bank_logo') {
    return isAdminUser(req.authUser)
      ? { ok: true }
      : { ok: false, error: 'Only platform administrators can upload bank logos' };
  }
  if (STORE_ONLY_MEDIA_KINDS.includes(kind)) {
    return canUploadStoreMediaKind(req, kind)
      ? { ok: true }
      : { ok: false, error: 'Only authorized store owners, employees, or admins can upload store media' };
  }
  return { ok: true };
}

function isAuthorizedR2Key(req: AuthedRequest, rawKey: unknown): { ok: true; key: string } | { ok: false; status: number; error: string } {
  if (typeof rawKey !== 'string') {
    return { ok: false, status: 400, error: 'Valid R2 object key is required' };
  }
  const key = rawKey.trim();
  if (!key || key.includes('..') || key.includes('\\') || /[\u0000-\u001f\u007f]/.test(key)) {
    return { ok: false, status: 400, error: 'Invalid R2 object key' };
  }
  const match = key.match(
    /^(products\/images|products\/videos|reels|stories|stores\/avatars|stores\/covers|banks|listings\/media)\/\d{4}\/\d{2}\/[a-zA-Z0-9_-]+\.[a-z0-9]+$/
  );
  if (!match) {
    return { ok: false, status: 400, error: 'Unsupported R2 object key prefix or format' };
  }
  const kind = R2_KEY_FOLDER_TO_KIND[match[1]];
  if (!kind) {
    return { ok: false, status: 400, error: 'Unsupported R2 object folder' };
  }
  const authCheck = isAuthorizedUploadKind(req, kind);
  if (!authCheck.ok) {
    return { ok: false, status: 403, error: authCheck.error };
  }
  return { ok: true, key };
}

export function registerMediaAndIntegrationRoutes(router: Router) {
  // ---------------- LIVE INTEGRATION STATUS PROBE (ADMIN ONLY) ----------------
  router.get(
    '/admin/integrations/status',
    requirePermission('view_reports', 'view_payments', 'manage_products'),
    async (req: AuthedRequest, res) => {
      const [r2, stream, supabase] = await Promise.all([
        probeR2Connection(),
        probeStreamConnection(),
        probeSupabaseConnection(),
      ]);
      const paypal = getPayPalConfigStatus();
      const google = getGoogleAuthConfigStatus(req);

      res.json({
        checkedAt: new Date().toISOString(),
        r2,
        stream,
        supabase,
        paypal: {
          configured: paypal.configured,
          mode: paypal.mode,
          webhookConfigured: paypal.webhookConfigured,
          detail: paypal.configured
            ? `PayPal ${paypal.mode} configured${paypal.webhookConfigured ? ' (webhook verified)' : ' (webhook ID missing)'}`
            : 'PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET are not configured.',
        },
        google,
      });
    }
  );

  // ---------------- PRESIGNED / DIRECT CLOUDFLARE R2 + LOCAL UPLOAD ----------------
  router.post('/media/presign', requireAuth, (req: AuthedRequest, res) => {
    const { kind, mimeType, sizeBytes } = req.body || {};
    const check = validateR2UploadRequest({ kind, mimeType, sizeBytes });
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }

    const kindAuth = isAuthorizedUploadKind(req, check.kind);
    if (!kindAuth.ok) {
      res.status(403).json({ error: kindAuth.error });
      return;
    }

    const r2 = getR2Config();
    const key = buildR2ObjectKey(check.folder, check.ext, crypto.randomUUID());

    if (r2.configured) {
      try {
        const presigned = createR2PresignedPutUrl({ key, expiresInSeconds: 900 });
        res.json({
          mode: 'r2_presigned',
          key: presigned.key,
          uploadUrl: presigned.uploadUrl,
          publicUrl: presigned.publicUrl,
          expiresInSeconds: presigned.expiresInSeconds,
        });
        return;
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Failed to presign R2 upload' });
        return;
      }
    }

    res.json({
      mode: 'server_upload',
      uploadUrl: `/api/media/upload?kind=${encodeURIComponent(check.kind)}`,
      key,
      publicUrl: null,
    });
  });

  // Multipart R2 initiation, part presigning, and completion for large videos
  router.post('/media/multipart/init', requireAuth, async (req: AuthedRequest, res) => {
    const { kind, mimeType, sizeBytes } = req.body || {};
    const check = validateR2UploadRequest({ kind, mimeType, sizeBytes });
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }
    const kindAuth = isAuthorizedUploadKind(req, check.kind);
    if (!kindAuth.ok) {
      res.status(403).json({ error: kindAuth.error });
      return;
    }
    const r2 = getR2Config();
    if (!r2.configured) {
      res.status(503).json({
        error: 'Cloudflare R2 is not configured for multipart uploads',
        code: 'R2_NOT_CONFIGURED',
      });
      return;
    }
    try {
      const key = buildR2ObjectKey(check.folder, check.ext, crypto.randomUUID());
      const init = await initiateR2MultipartUpload({ key, contentType: String(mimeType) });
      res.json(init);
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Multipart init failed' });
    }
  });

  router.post('/media/multipart/part-url', requireAuth, (req: AuthedRequest, res) => {
    const { key, uploadId, partNumber } = req.body || {};
    if (!key || !uploadId || !Number.isFinite(Number(partNumber))) {
      res.status(400).json({ error: 'key, uploadId, and partNumber are required' });
      return;
    }
    const keyCheck = isAuthorizedR2Key(req, key);
    if (!keyCheck.ok) {
      res.status(keyCheck.status).json({ error: keyCheck.error });
      return;
    }
    try {
      const url = createR2MultipartPartPresign({
        key: keyCheck.key,
        uploadId: String(uploadId),
        partNumber: Math.max(1, Math.floor(Number(partNumber))),
      });
      res.json({ url });
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Part presign failed' });
    }
  });

  router.post('/media/multipart/complete', requireAuth, async (req: AuthedRequest, res) => {
    const { key, uploadId, parts } = req.body || {};
    if (!key || !uploadId || !Array.isArray(parts) || parts.length === 0) {
      res.status(400).json({ error: 'key, uploadId, and parts are required' });
      return;
    }
    const keyCheck = isAuthorizedR2Key(req, key);
    if (!keyCheck.ok) {
      res.status(keyCheck.status).json({ error: keyCheck.error });
      return;
    }
    try {
      const done = await completeR2MultipartUpload({
        key: keyCheck.key,
        uploadId: String(uploadId),
        parts,
      });
      res.json(done);
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Multipart complete failed' });
    }
  });

  // Unified multipart server upload (stores to R2 when configured + local static fallback)
  router.post(
    '/media/upload',
    requireAuth,
    mediaUpload.single('file'),
    async (req: AuthedRequest, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'File is required' });
        return;
      }
      const kind = String(req.query.kind || req.body?.kind || 'product_image') as MediaAssetKind;
      const check = validateR2UploadRequest({
        kind,
        mimeType: req.file.mimetype,
        sizeBytes: req.file.size,
      });
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }

      const kindAuth = isAuthorizedUploadKind(req, check.kind);
      if (!kindAuth.ok) {
        res.status(403).json({ error: kindAuth.error });
        return;
      }

      if (check.kind === 'story') {
        const db = getDb();
        const maxStoryMb = Math.max(1, db.platform_settings.story_max_file_mb || 15);
        if (req.file.size > maxStoryMb * 1024 * 1024) {
          res.status(400).json({ error: `Story file exceeds maximum allowed size (${maxStoryMb} MB)` });
          return;
        }
      }

      const r2 = getR2Config();
      const key = buildR2ObjectKey(check.folder, check.ext, crypto.randomUUID());

      if (r2.configured) {
        try {
          const uploaded = await uploadBufferToR2({
            key,
            buffer: req.file.buffer,
            contentType: req.file.mimetype,
          });
          if (uploaded.publicUrl) {
            res.json({
              url: uploaded.publicUrl,
              r2_key: uploaded.key,
              storage: 'r2',
              mediaType: req.file.mimetype.startsWith('video/') ? 'video' : 'image',
              mimeType: req.file.mimetype,
              sizeBytes: req.file.size,
            });
            return;
          }
        } catch {
          // Fall back cleanly to local disk storage if R2 network fails in dev
        }
      }

      const targetDir = resolveLocalUploadDir(check.kind);
      const ext = MIME_EXT[req.file.mimetype] || check.ext || '.bin';
      const filename = `${crypto.randomUUID()}${ext}`;
      const resolved = path.resolve(targetDir, filename);
      if (!resolved.startsWith(path.resolve(targetDir) + path.sep)) {
        res.status(400).json({ error: 'Invalid upload destination' });
        return;
      }
      fs.writeFileSync(resolved, req.file.buffer);
      const folderName = path.basename(targetDir);
      res.json({
        url: `/uploads/${folderName}/${filename}`,
        r2_key: null,
        storage: 'local',
        mediaType: req.file.mimetype.startsWith('video/') ? 'video' : 'image',
        mimeType: req.file.mimetype,
        sizeBytes: req.file.size,
      });
    }
  );

  // ---------------- CLOUDFLARE STREAM DIRECT UPLOAD & STATUS ----------------
  router.post(
    '/media/stream/direct-upload',
    requireAuth,
    async (req: AuthedRequest, res) => {
      if (
        !isAdminUser(req.authUser!) &&
        !isMerchantUser(req.authUser!) &&
        !canUploadStoreMediaKind(req, 'reel')
      ) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const cfg = getStreamConfig();
      if (!cfg.configured) {
        res.status(503).json({
          configured: false,
          code: 'CLOUDFLARE_STREAM_NOT_CONFIGURED',
          error:
            'Cloudflare Stream is not configured. Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_STREAM_API_TOKEN to enable Stream video processing.',
        });
        return;
      }
      try {
        const result = await createStreamDirectUpload({
          maxDurationSeconds: Number(req.body?.maxDurationSeconds) || 180,
          meta: {
            sellerId: req.authUser!.id,
            title: String(req.body?.title || '').slice(0, 120),
          },
        });
        res.json({ configured: true, ...result });
      } catch (err: any) {
        res.status(502).json({ error: err?.message || 'Failed to create Stream direct upload URL' });
      }
    }
  );

  router.get('/media/stream/:uid/status', requireAuth, async (req, res) => {
    const cfg = getStreamConfig();
    if (!cfg.configured) {
      res.status(503).json({ configured: false, error: 'Cloudflare Stream is not configured' });
      return;
    }
    try {
      const status = await getStreamVideoStatus(req.params.uid);
      res.json(status);
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Failed to fetch Stream status' });
    }
  });

  // ---------------- USER & SELLER VIDEO / REEL EDIT & DELETE ----------------
  const handleUpdateVideoOrReel = (req: AuthedRequest, res: any) => {
    const db = getDb();
    const video = db.product_videos.find((v) => v.id === req.params.id);
    if (!video) {
      res.status(404).json({ error: 'Video not found' });
      return;
    }
    const store = video.store_id ? db.stores.find((s) => s.id === video.store_id) : null;
    const isOwner =
      video.seller_id === req.authUser!.id ||
      (store && store.owner_id === req.authUser!.id);
    const isOfficialEmp =
      video.store_id === OFFICIAL_STORE_ID &&
      hasEmployeePermission(req.authUser, req.employeeProfile, ['manage_reels', 'publish_reels', 'manage_official_store']);
    if (!isAdminUser(req.authUser!) && !isOwner && !isOfficialEmp) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const body = req.body || {};
    if (typeof body.title_ar === 'string' && body.title_ar.trim()) {
      video.title_ar = body.title_ar.trim();
      video.title_fr = typeof body.title_fr === 'string' && body.title_fr.trim() ? body.title_fr.trim() : body.title_ar.trim();
      video.title_en = typeof body.title_en === 'string' && body.title_en.trim() ? body.title_en.trim() : body.title_ar.trim();
    }
    if (typeof body.description_ar === 'string') video.description_ar = body.description_ar.trim();
    if (typeof body.description_fr === 'string') video.description_fr = body.description_fr.trim();
    if (typeof body.description_en === 'string') video.description_en = body.description_en.trim();
    if (body.hashtags !== undefined) video.hashtags = normalizeHashtags(body.hashtags);
    if (body.media_kind === 'reel' || body.media_kind === 'video') video.media_kind = body.media_kind;
    if (body.video_url !== undefined) video.video_url = sanitizeSafeUrl(body.video_url);
    if (typeof body.poster_url === 'string' && body.poster_url.trim()) {
      const cleanPoster = sanitizeSafeUrl(body.poster_url);
      if (cleanPoster) video.poster_url = cleanPoster;
    }
    if (body.cover_url !== undefined) video.cover_url = sanitizeSafeUrl(body.cover_url);
    if (body.r2_key !== undefined) video.r2_key = body.r2_key || null;
    if (body.stream_uid !== undefined) video.stream_uid = body.stream_uid || null;
    if (body.stream_status !== undefined) video.stream_status = body.stream_status || null;
    if (body.playback_url !== undefined) video.playback_url = sanitizeSafeUrl(body.playback_url);
    if (body.autoplay_default !== undefined) video.autoplay_default = Boolean(body.autoplay_default);
    if (body.sound_default !== undefined) video.sound_default = Boolean(body.sound_default);
    if (body.is_active !== undefined) video.is_active = Boolean(body.is_active);
    if (body.product_id === null || body.product_id === '') {
      // Only remove the product association; NEVER delete the product or Reel video
      video.product_id = null;
    } else if (typeof body.product_id === 'string' && body.product_id.trim()) {
      const targetStore =
        store || db.stores.find((s) => s.owner_id === req.authUser!.id) || null;
      const prod = db.products.find(
        (p) =>
          p.id === body.product_id.trim() &&
          !p.is_archived &&
          (isAdminUser(req.authUser!) || (targetStore && p.store_id === targetStore.id))
      );
      if (!prod) {
        res.status(404).json({ error: 'Selected product was not found in this store' });
        return;
      }
      video.product_id = prod.id;
      if (!video.store_id && targetStore) video.store_id = targetStore.id;
    }
    if (isOfficialEmp && req.employeeProfile) {
      video.updated_by_employee_id = req.employeeProfile.id;
      recordActorAudit(db, req, 'UPDATE_OFFICIAL_REEL', 'reel', video.id, {
        product_id: video.product_id,
      });
    }
    video.updated_at = new Date().toISOString();
    saveDb(db);
    res.json({ video });
  };

  const handleDeleteVideoOrReel = async (req: AuthedRequest, res: any) => {
    const db = getDb();
    const idx = db.product_videos.findIndex((v) => v.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Video not found' });
      return;
    }
    const video = db.product_videos[idx];
    const store = video.store_id ? db.stores.find((s) => s.id === video.store_id) : null;
    const isOwner =
      video.seller_id === req.authUser!.id ||
      (store && store.owner_id === req.authUser!.id);
    const isOfficialEmp =
      video.store_id === OFFICIAL_STORE_ID &&
      hasEmployeePermission(req.authUser, req.employeeProfile, ['manage_reels', 'manage_official_store']);
    if (!isAdminUser(req.authUser!) && !isOwner && !isOfficialEmp) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    if (video.r2_key) await deleteR2Object(video.r2_key).catch(() => false);
    if (video.stream_uid) await deleteStreamVideo(video.stream_uid).catch(() => false);
    db.product_videos.splice(idx, 1);
    db.video_comments = db.video_comments.filter((c) => c.video_id !== video.id);
    db.video_likes = db.video_likes.filter((l) => l.video_id !== video.id);
    db.video_saves = db.video_saves.filter((s) => s.video_id !== video.id);
    if (isOfficialEmp) {
      recordActorAudit(db, req, 'DELETE_OFFICIAL_REEL', 'reel', video.id);
    }
    saveDb(db);
    res.json({ ok: true });
  };

  router.put('/seller/videos/:id', requireAuth, handleUpdateVideoOrReel);
  router.put('/reels/:id', requireAuth, handleUpdateVideoOrReel);
  router.delete('/seller/videos/:id', requireAuth, handleDeleteVideoOrReel);
  router.delete('/reels/:id', requireAuth, handleDeleteVideoOrReel);

  // Admin Media Inventory Overview
  router.get('/admin/media', requirePermission('manage_products', 'view_products'), (_req, res) => {
    const db = getDb();
    const nowMs = Date.now();
    const videos = db.product_videos.map((v) => ({
      ...v,
      store: db.stores.find((s) => s.id === v.store_id) || null,
      product: v.product_id ? db.products.find((p) => p.id === v.product_id) || null : null,
    }));
    const stories = (db.stories || []).map((st) => ({
      ...st,
      is_expired: !isStoryActive(st, nowMs),
      store: db.stores.find((s) => s.id === st.store_id) || null,
      product: st.product_id ? db.products.find((p) => p.id === st.product_id) || null : null,
    }));
    res.json({
      videos,
      stories,
      summary: {
        totalVideos: videos.filter((v) => (v.media_kind || 'video') === 'video').length,
        totalReels: videos.filter((v) => v.media_kind === 'reel').length,
        activeStories: stories.filter((s) => !s.is_expired && s.is_active).length,
        r2BackedCount:
          videos.filter((v) => Boolean(v.r2_key)).length +
          stories.filter((s) => Boolean(s.r2_key)).length,
        streamBackedCount:
          videos.filter((v) => Boolean(v.stream_uid)).length +
          stories.filter((s) => Boolean(s.stream_uid)).length,
      },
    });
  });

  router.delete('/admin/media/:kind/:id', requirePermission('manage_products'), async (req: AuthedRequest, res) => {
    const db = getDb();
    const { kind, id } = req.params;
    if (kind === 'video' || kind === 'reel') {
      const idx = db.product_videos.findIndex((v) => v.id === id);
      if (idx < 0) {
        res.status(404).json({ error: 'Media item not found' });
        return;
      }
      const [removed] = db.product_videos.splice(idx, 1);
      if (removed.r2_key) await deleteR2Object(removed.r2_key).catch(() => false);
      if (removed.stream_uid) await deleteStreamVideo(removed.stream_uid).catch(() => false);
      recordActorAudit(db, req, 'DELETE_MEDIA', kind, id);
      saveDb(db);
      res.json({ ok: true });
      return;
    }
    if (kind === 'story') {
      const idx = db.stories.findIndex((s) => s.id === id);
      if (idx < 0) {
        res.status(404).json({ error: 'Story not found' });
        return;
      }
      const [removed] = db.stories.splice(idx, 1);
      if (removed.r2_key) await deleteR2Object(removed.r2_key).catch(() => false);
      if (removed.stream_uid) await deleteStreamVideo(removed.stream_uid).catch(() => false);
      recordActorAudit(db, req, 'DELETE_MEDIA', 'story', id);
      saveDb(db);
      res.json({ ok: true });
      return;
    }
    res.status(400).json({ error: 'Invalid media kind' });
  });

  // Allow any authenticated user or merchant to upload reel videos
  router.post(
    '/upload/reel-video',
    requireAuth,
    mediaUpload.single('file'),
    async (req: AuthedRequest, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'Reel video file is required' });
        return;
      }
      const check = isValidUploadFile(
        req.file.mimetype,
        req.file.size,
        ['video/mp4', 'video/webm', 'video/quicktime'],
        80 * 1024 * 1024
      );
      if (!check.valid) {
        res.status(400).json({ error: check.reason || 'Invalid video file' });
        return;
      }
      const ext = MIME_EXT[req.file.mimetype] || '.mp4';
      const filename = `${crypto.randomUUID()}${ext}`;
      const r2 = getR2Config();
      if (r2.configured) {
        try {
          const key = buildR2ObjectKey('reels', ext, crypto.randomUUID());
          const uploaded = await uploadBufferToR2({
            key,
            buffer: req.file.buffer,
            contentType: req.file.mimetype,
          });
          if (uploaded.publicUrl) {
            res.json({ url: uploaded.publicUrl, r2_key: uploaded.key, storage: 'r2' });
            return;
          }
        } catch {
          // fallback to local
        }
      }
      fs.writeFileSync(path.join(PRODUCT_VIDEOS_DIR, filename), req.file.buffer);
      res.json({ url: `/uploads/product-videos/${filename}`, r2_key: null, storage: 'local' });
    }
  );
}
