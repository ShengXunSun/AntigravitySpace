import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import {
  MAX_CHAT_IMAGES_PER_MESSAGE,
  type StoredImageThumbnail,
} from '@antigravity-space/shared';
import { useI18n } from '../../i18n/index.js';
import {
  extractImageFilesFromClipboard,
  extractImageFilesFromDrop,
  prepareChatImageFile,
  type StagedChatImage,
} from '../../utils/chatImages.js';
import { XIcon } from './Icons.js';

export interface StagedChatImagesController {
  readonly stagedImages: readonly StagedChatImage[];
  readonly error: string | null;
  readonly dragOver: boolean;
  readonly addFiles: (files: readonly File[]) => Promise<void>;
  readonly removeImage: (id: string) => void;
  readonly clearImages: () => void;
  readonly dismissError: () => void;
  readonly handlePaste: (e: ClipboardEvent) => void;
  readonly handleDragOver: (e: DragEvent) => void;
  readonly handleDragLeave: (e: DragEvent) => void;
  readonly handleDrop: (e: DragEvent) => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function useStagedChatImages({
  globalPasteEnabled = false,
  focusRef,
}: {
  readonly globalPasteEnabled?: boolean;
  readonly focusRef?: RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
} = {}): StagedChatImagesController {
  const { pick } = useI18n();
  const [stagedImages, setStagedImages] = useState<StagedChatImage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const stagedCountRef = useRef(0);
  stagedCountRef.current = stagedImages.length;

  const addFiles = useCallback(
    async (files: readonly File[]) => {
      if (files.length === 0) return;
      const remaining = MAX_CHAT_IMAGES_PER_MESSAGE - stagedCountRef.current;
      if (remaining <= 0) {
        setError(
          pick(
            `Up to ${MAX_CHAT_IMAGES_PER_MESSAGE} images per message.`,
            `每条消息最多添加 ${MAX_CHAT_IMAGES_PER_MESSAGE} 张图片。`,
          ),
        );
        return;
      }

      const toProcess = files.slice(0, remaining);
      const overflow = files.length > remaining;
      const prepared: StagedChatImage[] = [];
      let firstErr: string | null = null;

      for (const file of toProcess) {
        try {
          prepared.push(await prepareChatImageFile(file));
        } catch (err) {
          if (!firstErr) {
            firstErr =
              err instanceof Error
                ? err.message
                : pick('Could not attach image.', '无法添加图片。');
          }
        }
      }

      if (prepared.length > 0) {
        setStagedImages((prev) => [...prev, ...prepared].slice(0, MAX_CHAT_IMAGES_PER_MESSAGE));
      }

      if (firstErr) {
        setError(firstErr);
      } else if (overflow) {
        setError(
          pick(
            `Only the first ${MAX_CHAT_IMAGES_PER_MESSAGE} images were attached.`,
            `仅添加了前 ${MAX_CHAT_IMAGES_PER_MESSAGE} 张图片。`,
          ),
        );
      } else {
        setError(null);
      }
    },
    [pick],
  );

  const removeImage = useCallback((id: string) => {
    setStagedImages((prev) => prev.filter((img) => img.id !== id));
    setError(null);
  }, []);

  const clearImages = useCallback(() => {
    setStagedImages([]);
    setError(null);
  }, []);

  const dismissError = useCallback(() => {
    setError(null);
  }, []);

  const handlePaste = useCallback(
    (e: ClipboardEvent) => {
      const files = extractImageFilesFromClipboard(e.clipboardData);
      if (files.length === 0) return;
      if (!e.clipboardData?.getData('text/plain')) {
        e.preventDefault();
      }
      void addFiles(files);
    },
    [addFiles],
  );

  const handleDragOver = useCallback((e: DragEvent) => {
    e.preventDefault();
    const types = Array.from(e.dataTransfer?.types ?? []);
    if (types.includes('Files')) {
      setDragOver(true);
    }
  }, []);

  const handleDragLeave = useCallback((e: DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setDragOver(false);
    }
  }, []);

  const handleDrop = useCallback(
    (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDragOver(false);
      const files = extractImageFilesFromDrop(e.dataTransfer);
      if (files.length > 0) {
        void addFiles(files);
      } else if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        setError(
          pick(
            'Unsupported image format. Use PNG, JPEG, WebP, or GIF.',
            '不支持的图片格式，请使用 PNG、JPEG、WebP 或 GIF。',
          ),
        );
      }
    },
    [addFiles, pick],
  );

  useEffect(() => {
    if (!globalPasteEnabled) return;
    const onWindowPaste = (e: globalThis.ClipboardEvent) => {
      if (e.defaultPrevented) return;
      if (isEditableElement(e.target) || isEditableElement(document.activeElement)) return;
      const files = extractImageFilesFromClipboard(e.clipboardData);
      if (files.length === 0) return;
      e.preventDefault();
      void addFiles(files);
      focusRef?.current?.focus();
    };
    window.addEventListener('paste', onWindowPaste);
    return () => window.removeEventListener('paste', onWindowPaste);
  }, [globalPasteEnabled, addFiles, focusRef]);

  return {
    stagedImages,
    error,
    dragOver,
    addFiles,
    removeImage,
    clearImages,
    dismissError,
    handlePaste,
    handleDragOver,
    handleDragLeave,
    handleDrop,
  };
}

function ImageIcon({ size = 16 }: { readonly size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <circle cx="9" cy="10" r="1.5" />
      <path d="m21 15-4.5-4.5a1.5 1.5 0 0 0-2.1 0L7 18" />
    </svg>
  );
}

export function AttachImageButton({
  variant,
  disabled,
  count,
  onFilesSelected,
}: {
  readonly variant: 'composer' | 'companion';
  readonly disabled?: boolean;
  readonly count: number;
  readonly onFilesSelected: (files: readonly File[]) => void;
}) {
  const { pick } = useI18n();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const full = count >= MAX_CHAT_IMAGES_PER_MESSAGE;

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        className="chat-img-file-input"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = '';
          if (files.length > 0) onFilesSelected(files);
        }}
      />
      <button
        type="button"
        className={`chat-img-attach-btn chat-img-attach-btn--${variant}`}
        disabled={disabled || full}
        aria-label={pick('Attach image (or paste with Ctrl+V)', '添加图片（或按 Ctrl+V 粘贴）')}
        title={
          full
            ? pick(
                `Up to ${MAX_CHAT_IMAGES_PER_MESSAGE} images per message`,
                `每条消息最多添加 ${MAX_CHAT_IMAGES_PER_MESSAGE} 张图片`,
              )
            : pick('Attach image (or paste with Ctrl+V)', '添加图片（或按 Ctrl+V 粘贴）')
        }
        onClick={() => inputRef.current?.click()}
      >
        <ImageIcon size={variant === 'companion' ? 15 : 16} />
      </button>
    </>
  );
}

export function StagedImageStrip({
  images,
  variant,
  error,
  onRemove,
  onDismissError,
}: {
  readonly images: readonly StagedChatImage[];
  readonly variant: 'composer' | 'companion';
  readonly error: string | null;
  readonly onRemove: (id: string) => void;
  readonly onDismissError: () => void;
}) {
  const { pick } = useI18n();
  if (images.length === 0 && !error) return null;

  return (
    <div className={`chat-img-staged-wrap chat-img-staged-wrap--${variant}`}>
      {error && (
        <div className="chat-img-error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="chat-img-error-close"
            aria-label={pick('Dismiss image error', '关闭图片错误提示')}
            onClick={onDismissError}
          >
            <XIcon size={12} />
          </button>
        </div>
      )}
      {images.length > 0 && (
        <div
          className={`chat-img-staged-strip chat-img-staged-strip--${variant}`}
          aria-label={pick('Attached images', '已添加的图片')}
        >
          {images.map((img) => (
            <div key={img.id} className="chat-img-staged-card" title={img.name}>
              <img src={img.previewUrl} alt={img.name} className="chat-img-staged-thumb" />
              <button
                type="button"
                className="chat-img-staged-remove"
                aria-label={pick(`Remove ${img.name}`, `移除 ${img.name}`)}
                onClick={() => onRemove(img.id)}
              >
                <XIcon size={11} />
              </button>
            </div>
          ))}
          <span className="chat-img-staged-count ds-tabular">
            {images.length}/{MAX_CHAT_IMAGES_PER_MESSAGE}
          </span>
        </div>
      )}
    </div>
  );
}

export function ChatImageThumbnails({
  images,
  compact = false,
}: {
  readonly images: readonly StoredImageThumbnail[];
  readonly compact?: boolean;
}) {
  const { pick } = useI18n();
  const [zoomed, setZoomed] = useState<StoredImageThumbnail | null>(null);

  useEffect(() => {
    if (!zoomed) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setZoomed(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [zoomed]);

  if (images.length === 0) return null;

  return (
    <>
      <div
        className={compact ? 'chat-img-thumbs is-compact' : 'chat-img-thumbs'}
        aria-label={pick('Attached image previews', '附件图片预览')}
      >
        {images.map((img, idx) => (
          <button
            key={`${img.name}-${idx}`}
            type="button"
            className="chat-img-thumb-btn"
            title={pick(`Preview ${img.name}`, `预览 ${img.name}`)}
            aria-label={pick(`Preview ${img.name}`, `预览 ${img.name}`)}
            onClick={() => setZoomed(img)}
          >
            <img src={img.thumbnailDataUrl} alt={img.name} className="chat-img-thumb-img" />
          </button>
        ))}
      </div>

      {zoomed &&
        createPortal(
          <div
            className="chat-img-lightbox"
            role="dialog"
            aria-modal="true"
            aria-label={zoomed.name}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setZoomed(null);
            }}
          >
            <div className="chat-img-lightbox-card">
              <div className="chat-img-lightbox-head">
                <span className="chat-img-lightbox-name">{zoomed.name}</span>
                <button
                  type="button"
                  className="chat-img-lightbox-close"
                  aria-label={pick('Close preview', '关闭预览')}
                  onClick={() => setZoomed(null)}
                >
                  <XIcon size={15} />
                </button>
              </div>
              <img src={zoomed.thumbnailDataUrl} alt={zoomed.name} className="chat-img-lightbox-img" />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
