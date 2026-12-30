import {
  ALLOWED_CHAT_IMAGE_MIME_TYPES,
  MAX_CHAT_IMAGES_PER_MESSAGE,
  MAX_CHAT_IMAGE_BASE64_LEN,
  MAX_CHAT_THUMBNAIL_DATA_URL_LEN,
  type ChatImageAttachment,
  type ChatImageMimeType,
} from '@antigravity-space/shared';

export const MAX_RAW_IMAGE_BYTES = 16 * 1024 * 1024;
const PAYLOAD_MAX_EDGE = 2048;
const PAYLOAD_COMPRESS_THRESHOLD_BYTES = 3 * 1024 * 1024;
const THUMB_MAX_EDGE = 360;

const ALLOWED_SET = new Set<string>(ALLOWED_CHAT_IMAGE_MIME_TYPES);

export interface StagedChatImage extends ChatImageAttachment {
  readonly id: string;
  readonly previewUrl: string;
}

export function normalizeChatImageMimeType(raw: string): ChatImageMimeType | null {
  const clean = raw.split(';')[0]?.trim().toLowerCase() ?? '';
  if (clean === 'image/jpg') return 'image/jpeg';
  if (ALLOWED_SET.has(clean)) return clean as ChatImageMimeType;
  return null;
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to read image data'));
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

function extractBase64FromDataUrl(dataUrl: string): string {
  const comma = dataUrl.indexOf(',');
  return comma >= 0 ? dataUrl.slice(comma + 1) : '';
}

function canUseCanvas2d(): boolean {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return false;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return false;
  try {
    const canvas = document.createElement('canvas');
    return typeof canvas.getContext === 'function' && Boolean(canvas.getContext('2d'));
  } catch {
    return false;
  }
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const timer = globalThis.setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      reject(new Error('Image decode timed out'));
    }, 5000);
    img.onload = () => {
      globalThis.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      globalThis.clearTimeout(timer);
      reject(new Error('Could not decode image'));
    };
    img.src = src;
  });
}

function renderResizedDataUrl(
  img: HTMLImageElement,
  maxEdge: number,
  preferredMime: 'image/webp' | 'image/jpeg' | 'image/png',
  quality: number,
): string | null {
  try {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return null;
    const scale = Math.min(1, maxEdge / Math.max(w, h));
    const dstW = Math.max(1, Math.round(w * scale));
    const dstH = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext?.('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, dstW, dstH);
    const out = canvas.toDataURL(preferredMime, quality);
    if (!out || out === 'data:,') return null;
    return out;
  } catch {
    return null;
  }
}

function makeCompressedThumbnail(img: HTMLImageElement, fallbackDataUrl: string): string | undefined {
  for (const [mime, quality] of [
    ['image/webp', 0.72],
    ['image/jpeg', 0.72],
    ['image/jpeg', 0.52],
  ] as const) {
    const url = renderResizedDataUrl(img, THUMB_MAX_EDGE, mime, quality);
    if (url && url.length <= MAX_CHAT_THUMBNAIL_DATA_URL_LEN && /^data:image\/(webp|jpeg|png|gif);base64,/.test(url)) {
      return url;
    }
  }
  if (
    fallbackDataUrl.length <= MAX_CHAT_THUMBNAIL_DATA_URL_LEN &&
    /^data:image\/(webp|jpeg|png|gif);base64,/.test(fallbackDataUrl)
  ) {
    return fallbackDataUrl;
  }
  return undefined;
}

export async function prepareChatImageFile(file: File): Promise<StagedChatImage> {
  const mime = normalizeChatImageMimeType(file.type);
  if (!mime) {
    throw new Error('Unsupported image format. Use PNG, JPEG, WebP, or GIF.');
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error('Image is too large (max 16 MB).');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  let finalMime: ChatImageMimeType = mime;
  let finalData = extractBase64FromDataUrl(rawDataUrl);
  let width: number | undefined;
  let height: number | undefined;
  let thumbnailDataUrl: string | undefined;

  // Attempt browser canvas decode for dimensions, optional large-payload downscale, and compressed thumbnail.
  if (canUseCanvas2d()) {
    try {
      const img = await loadHtmlImage(rawDataUrl);
      width = img.naturalWidth || img.width || undefined;
      height = img.naturalHeight || img.height || undefined;

      if (
        mime !== 'image/gif' &&
        (file.size > PAYLOAD_COMPRESS_THRESHOLD_BYTES ||
          finalData.length > MAX_CHAT_IMAGE_BASE64_LEN ||
          Math.max(width ?? 0, height ?? 0) > PAYLOAD_MAX_EDGE)
      ) {
        const resized =
          renderResizedDataUrl(img, PAYLOAD_MAX_EDGE, 'image/webp', 0.88) ??
          renderResizedDataUrl(img, PAYLOAD_MAX_EDGE, 'image/jpeg', 0.88);
        if (resized) {
          const resizedMime = resized.startsWith('data:image/webp')
            ? 'image/webp'
            : resized.startsWith('data:image/jpeg')
              ? 'image/jpeg'
              : null;
          if (resizedMime) {
            finalMime = resizedMime;
            finalData = extractBase64FromDataUrl(resized);
          }
        }
      }

      thumbnailDataUrl = makeCompressedThumbnail(img, rawDataUrl);
    } catch {
      // Fallback for non-canvas environments (e.g. jsdom tests).
      if (
        rawDataUrl.length <= MAX_CHAT_THUMBNAIL_DATA_URL_LEN &&
        /^data:image\/(webp|jpeg|png|gif);base64,/.test(rawDataUrl)
      ) {
        thumbnailDataUrl = rawDataUrl;
      }
    }
  } else if (
    rawDataUrl.length <= MAX_CHAT_THUMBNAIL_DATA_URL_LEN &&
    /^data:image\/(webp|jpeg|png|gif);base64,/.test(rawDataUrl)
  ) {
    thumbnailDataUrl = rawDataUrl;
  }

  if (!finalData || finalData.length > MAX_CHAT_IMAGE_BASE64_LEN) {
    throw new Error('Image exceeds maximum upload size after compression.');
  }

  const ext = finalMime === 'image/jpeg' ? 'jpg' : finalMime.slice('image/'.length);
  const name = file.name?.trim() || `pasted-image.${ext}`;
  const id = `img-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  return {
    id,
    name: name.slice(0, 160),
    mimeType: finalMime,
    data: finalData,
    ...(thumbnailDataUrl ? { thumbnailDataUrl } : {}),
    ...(width ? { width } : {}),
    ...(height ? { height } : {}),
    previewUrl: thumbnailDataUrl ?? rawDataUrl,
  };
}

export function extractImageFilesFromClipboard(
  clipboardData: DataTransfer | null | undefined,
): File[] {
  if (!clipboardData) return [];
  const out: File[] = [];
  const seen = new Set<string>();

  const pushFile = (f: File | null | undefined) => {
    if (!f) return;
    if (!normalizeChatImageMimeType(f.type)) return;
    const key = `${f.name}:${f.size}:${f.type}:${f.lastModified}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(f);
  };

  if (clipboardData.items) {
    for (let i = 0; i < clipboardData.items.length; i += 1) {
      const item = clipboardData.items[i];
      if (item && item.kind === 'file' && item.type.startsWith('image/')) {
        pushFile(item.getAsFile());
      }
    }
  }
  if (clipboardData.files) {
    for (let i = 0; i < clipboardData.files.length; i += 1) {
      pushFile(clipboardData.files[i]);
    }
  }
  return out;
}

export function extractImageFilesFromDrop(
  dataTransfer: DataTransfer | null | undefined,
): File[] {
  if (!dataTransfer?.files) return [];
  const out: File[] = [];
  for (let i = 0; i < dataTransfer.files.length; i += 1) {
    const f = dataTransfer.files[i];
    if (f && normalizeChatImageMimeType(f.type)) {
      out.push(f);
    }
  }
  return out;
}

export function toWireChatImages(staged: readonly StagedChatImage[]): ChatImageAttachment[] {
  return staged.slice(0, MAX_CHAT_IMAGES_PER_MESSAGE).map((img) => ({
    id: img.id,
    name: img.name,
    mimeType: img.mimeType,
    data: img.data,
    ...(img.thumbnailDataUrl ? { thumbnailDataUrl: img.thumbnailDataUrl } : {}),
    ...(img.width ? { width: img.width } : {}),
    ...(img.height ? { height: img.height } : {}),
  }));
}
