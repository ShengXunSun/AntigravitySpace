import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useI18n } from '../../i18n/index.js';
import { XIcon } from '../space/Icons.js';

export interface ToolModalProps {
  readonly open: boolean;
  readonly title: string;
  readonly badge?: string;
  readonly headerExtra?: ReactNode;
  readonly tone?: 'adaptive' | 'dark';
  readonly size?: 'md' | 'lg' | 'xl' | 'drawer';
  readonly bareBody?: boolean;
  readonly hideInnerHeader?: boolean;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

export function ToolModal({
  open,
  title,
  badge,
  headerExtra,
  tone = 'adaptive',
  size = 'md',
  bareBody = false,
  hideInnerHeader = false,
  onClose,
  children,
}: ToolModalProps) {
  const { t, pick } = useI18n();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const frame = window.requestAnimationFrame(() => {
      if (dialogRef.current && !dialogRef.current.contains(document.activeElement)) {
        closeBtnRef.current?.focus();
      }
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      if (target && target.isConnected) {
        target.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className={`tool-modal-backdrop tool-modal-backdrop--${size}`}
      data-testid="tool-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className={`tool-modal tool-modal--${tone} tool-modal--${size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="tool-modal-header">
          <div className="tool-modal-title-group">
            <h2 id={titleId} className="tool-modal-title">
              {title}
            </h2>
            {badge && <span className="tool-modal-badge">{badge}</span>}
          </div>
          <div className="tool-modal-actions">
            {headerExtra}
            <button
              ref={closeBtnRef}
              type="button"
              className="tool-modal-close"
              aria-label={t('common.close')}
              title={pick('Close (Esc)', '关闭 (Esc)')}
              onClick={onClose}
            >
              <XIcon size={16} />
            </button>
          </div>
        </div>
        <div
          className={`tool-modal-body ${bareBody ? 'tool-modal-body--bare' : ''} ${hideInnerHeader ? 'tool-modal-body--hide-inner-header' : ''}`}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
