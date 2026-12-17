import React, { useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Film,
  Image as ImageIcon,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, getAuthToken, resolveApiUrl } from '../lib/api';
import { validateClientMediaFile } from '../shared/rules';

export type UploadMediaKind =
  | 'product_image'
  | 'product_video'
  | 'reel'
  | 'story'
  | 'store_avatar'
  | 'store_cover'
  | 'bank_logo'
  | 'listing_media';

export interface UploadedMediaResult {
  url: string;
  r2Key?: string | null;
  streamUid?: string | null;
  playbackUrl?: string | null;
  mediaType: 'image' | 'video';
  storage?: string;
}

interface Props {
  kind: UploadMediaKind;
  accept: string;
  label: string;
  hint?: string;
  multiple?: boolean;
  allowCamera?: boolean;
  maxSizeMb?: number;
  maxDurationSec?: number;
  previewUrl?: string | null;
  previewType?: 'image' | 'video';
  onUploaded: (result: UploadedMediaResult) => void;
  onClear?: () => void;
  className?: string;
  testId?: string;
}

export function MediaUploadControl({
  kind,
  accept,
  label,
  hint,
  multiple = false,
  allowCamera = false,
  maxSizeMb,
  maxDurationSec,
  previewUrl,
  previewType,
  onUploaded,
  onClear,
  className = '',
  testId,
}: Props) {
  const { lang, t, bootstrap, pushToast } = useApp();
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFile, setLastFile] = useState<File | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const isVideoKind =
    kind === 'product_video' ||
    kind === 'reel' ||
    previewType === 'video' ||
    (previewUrl ? /\.(mp4|webm|mov)(\?|$)/i.test(previewUrl) : false);

  const uploadSingleFile = (file: File): Promise<UploadedMediaResult> =>
    new Promise(async (resolve, reject) => {
      try {
        const mimeType = file.type || 'application/octet-stream';
        // Step 1: Ask backend whether Cloudflare R2 presigned URL is available
        let presignRes: {
          mode?: string;
          uploadUrl?: string;
          publicUrl?: string;
          key?: string;
        } | null = null;

        try {
          presignRes = await apiFetch('/api/media/presign', {
            method: 'POST',
            body: JSON.stringify({
              kind,
              mimeType,
              sizeBytes: file.size,
            }),
          });
        } catch {
          presignRes = null;
        }

        const xhr = new XMLHttpRequest();
        xhrRef.current = xhr;

        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            setProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
          }
        };

        xhr.onabort = () => {
          reject(new Error(lang === 'ar' ? 'تم إلغاء الرفع' : 'Upload cancelled'));
        };

        xhr.onerror = () => {
          reject(new Error(lang === 'ar' ? 'فشل الاتصال بالخادم أثناء الرفع' : 'Network error during upload'));
        };

        if (presignRes?.mode === 'r2_presigned' && presignRes.uploadUrl && presignRes.publicUrl) {
          xhr.open('PUT', presignRes.uploadUrl, true);
          xhr.setRequestHeader('Content-Type', mimeType);
          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              setProgress(100);
              resolve({
                url: presignRes!.publicUrl!,
                r2Key: presignRes!.key || null,
                mediaType: mimeType.startsWith('video/') ? 'video' : 'image',
                storage: 'r2',
              });
            } else {
              reject(new Error(`R2 upload failed (${xhr.status})`));
            }
          };
          xhr.send(file);
        } else {
          const endpoint = resolveApiUrl(`/api/media/upload?kind=${encodeURIComponent(kind)}`);
          xhr.open('POST', endpoint, true);
          xhr.withCredentials = true;
          xhr.setRequestHeader('X-Requested-With', 'BAZAROOO');
          const token = getAuthToken();
          if (token) {
            xhr.setRequestHeader('Authorization', `Bearer ${token}`);
          }
          xhr.onload = () => {
            let parsed: any = {};
            try {
              parsed = xhr.responseText ? JSON.parse(xhr.responseText) : {};
            } catch {
              parsed = {};
            }
            if (xhr.status >= 200 && xhr.status < 300 && parsed.url) {
              setProgress(100);
              resolve({
                url: parsed.url,
                r2Key: parsed.r2_key || parsed.r2Key || null,
                streamUid: parsed.streamUid || null,
                playbackUrl: parsed.playbackUrl || null,
                mediaType: parsed.mediaType || (mimeType.startsWith('video/') ? 'video' : 'image'),
                storage: parsed.storage || 'local',
              });
            } else {
              reject(new Error(parsed?.error || `Upload failed (${xhr.status})`));
            }
          };
          const fd = new FormData();
          fd.append('file', file);
          xhr.send(fd);
        }
      } catch (err: any) {
        reject(err);
      }
    });

  const getVideoDurationSec = (file: File): Promise<number | null> =>
    new Promise((resolve) => {
      try {
        const videoEl = document.createElement('video');
        videoEl.preload = 'metadata';
        const objectUrl = URL.createObjectURL(file);
        let settled = false;
        const cleanup = (val: number | null) => {
          if (settled) return;
          settled = true;
          try {
            URL.revokeObjectURL(objectUrl);
          } catch {
            // ignore
          }
          resolve(val);
        };
        videoEl.onloadedmetadata = () => cleanup(Number.isFinite(videoEl.duration) ? videoEl.duration : null);
        videoEl.onerror = () => cleanup(null);
        setTimeout(() => cleanup(null), 2500);
        videoEl.src = objectUrl;
      } catch {
        resolve(null);
      }
    });

  const validateBeforeUpload = async (file: File): Promise<string | null> => {
    const effectiveMaxMb =
      maxSizeMb ??
      (kind === 'story'
        ? bootstrap?.settings?.story_max_file_mb || 15
        : kind === 'product_video' || kind === 'reel'
          ? 100
          : 15);
    const acceptMode: 'image' | 'video' | 'both' =
      accept.includes('video') && accept.includes('image')
        ? 'both'
        : accept.includes('video')
          ? 'video'
          : accept.includes('image')
            ? 'image'
            : kind === 'product_video' || kind === 'reel'
              ? 'video'
              : kind === 'story' || kind === 'listing_media'
                ? 'both'
                : 'image';

    const check = validateClientMediaFile(file, { accept: acceptMode, maxSizeMb: effectiveMaxMb });
    if (!check.valid) {
      if (check.errorCode === 'INVALID_TYPE') {
        return t.stories.invalidFileType;
      }
      if (check.errorCode === 'FILE_TOO_LARGE') {
        return `${t.stories.fileTooLarge} (${effectiveMaxMb} MB max)`;
      }
      return t.stories.invalidFileType;
    }

    const effectiveMaxDur =
      maxDurationSec ??
      (kind === 'story' ? bootstrap?.settings?.story_max_video_seconds || 30 : 0);
    if (effectiveMaxDur > 0 && String(file.type || '').startsWith('video/')) {
      const duration = await getVideoDurationSec(file);
      if (duration && duration > effectiveMaxDur) {
        return `${t.stories.videoTooLong} (${Math.round(duration)}s / ${effectiveMaxDur}s)`;
      }
    }
    return null;
  };

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    setErrorMsg(null);
    setUploading(true);
    setProgress(5);
    try {
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const validationErr = await validateBeforeUpload(f);
        if (validationErr) {
          throw new Error(validationErr);
        }
        setLastFile(f);
        const result = await uploadSingleFile(f);
        onUploaded(result);
      }
      pushToast(
        lang === 'ar'
          ? files.length > 1
            ? `تم رفع ${files.length} ملفات بنجاح`
            : 'تم رفع الملف بنجاح'
          : files.length > 1
            ? `${files.length} files uploaded`
            : 'File uploaded successfully',
        'success'
      );
    } catch (err: any) {
      const msg = err?.message || (lang === 'ar' ? 'فشل رفع الملف' : 'Upload failed');
      setErrorMsg(msg);
      pushToast(msg, 'error');
    } finally {
      xhrRef.current = null;
      setUploading(false);
    }
  };

  const handleCancel = () => {
    if (xhrRef.current) {
      xhrRef.current.abort();
      xhrRef.current = null;
    }
    setUploading(false);
    setProgress(0);
  };

  const handleRetry = async () => {
    if (!lastFile) return;
    setErrorMsg(null);
    setUploading(true);
    setProgress(5);
    try {
      const result = await uploadSingleFile(lastFile);
      onUploaded(result);
      pushToast(lang === 'ar' ? 'تم رفع الملف بنجاح' : 'File uploaded successfully', 'success');
    } catch (err: any) {
      const msg = err?.message || 'Upload failed';
      setErrorMsg(msg);
      pushToast(msg, 'error');
    } finally {
      xhrRef.current = null;
      setUploading(false);
    }
  };

  return (
    <div className={`space-y-2.5 ${className}`}>
      <div className="rounded-xl border-2 border-dashed border-neutral-300 hover:border-[#FF5A1F] bg-neutral-50 p-3.5 transition-colors">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-lg bg-white border border-neutral-200 flex items-center justify-center shrink-0 text-[#FF5A1F]">
              {isVideoKind ? <Film className="w-4 h-4" /> : <ImageIcon className="w-4 h-4" />}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#111111] truncate">{label}</p>
              {hint && <p className="text-[11px] text-neutral-500 truncate">{hint}</p>}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              data-testid={testId}
              className="px-3 py-1.5 rounded-lg bg-[#111111] hover:bg-[#FF5A1F] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>
                {uploading
                  ? `${progress}%`
                  : lang === 'ar'
                    ? 'اختر ملفاً'
                    : lang === 'fr'
                      ? 'Choisir'
                      : 'Choose File'}
              </span>
            </button>

            {allowCamera && (
              <button
                type="button"
                disabled={uploading}
                onClick={() => cameraInputRef.current?.click()}
                className="px-2.5 py-1.5 rounded-lg border border-neutral-300 bg-white hover:border-[#FF5A1F] text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-[#FF5A1F]" />
                <span className="hidden sm:inline">
                  {lang === 'ar' ? 'الكاميرا' : 'Camera'}
                </span>
              </button>
            )}
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple={multiple}
          accept={accept}
          className="sr-only"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
        {allowCamera && (
          <input
            ref={cameraInputRef}
            type="file"
            accept={accept}
            capture="environment"
            className="sr-only"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
        )}

        {uploading && (
          <div className="mt-3 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-mono-num text-neutral-600">
              <span>{lang === 'ar' ? 'جاري الرفع...' : 'Uploading...'}</span>
              <div className="flex items-center gap-2">
                <span>{progress}%</span>
                <button
                  type="button"
                  onClick={handleCancel}
                  className="text-red-600 hover:underline font-bold cursor-pointer"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
              </div>
            </div>
            <div className="w-full h-2 rounded-full bg-neutral-200 overflow-hidden">
              <div
                className="h-full bg-[#FF5A1F] transition-all duration-150"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        {errorMsg && !uploading && (
          <div className="mt-2.5 p-2 rounded-lg bg-red-50 border border-red-200 flex items-center justify-between gap-2 text-xs text-red-700">
            <span className="truncate">{errorMsg}</span>
            {lastFile && (
              <button
                type="button"
                onClick={handleRetry}
                className="px-2 py-1 rounded bg-red-600 text-white text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>{lang === 'ar' ? 'إعادة' : 'Retry'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {previewUrl && (
        <div className="p-2.5 rounded-xl bg-white border border-neutral-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {isVideoKind ? (
              <video
                src={previewUrl}
                controls
                playsInline
                className="w-28 h-20 rounded-lg bg-black object-cover shrink-0"
              />
            ) : (
              <img
                src={previewUrl}
                alt="Preview"
                className="w-16 h-16 rounded-lg object-cover bg-neutral-100 shrink-0"
              />
            )}
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-emerald-700 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'جاهز للنشر' : 'Ready'}</span>
              </p>
              <p dir="ltr" className="text-[11px] font-code text-neutral-500 truncate max-w-[200px]">
                {previewUrl}
              </p>
            </div>
          </div>
          {onClear && (
            <button
              type="button"
              onClick={onClear}
              aria-label="Remove media"
              className="p-1.5 rounded-lg text-neutral-500 hover:text-red-600 hover:bg-red-50 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
