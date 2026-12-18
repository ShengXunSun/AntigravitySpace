import { BrowserWindow, screen } from 'electron';

export interface FallbackToastOptions {
  readonly occurrenceKey: string;
  readonly token: string;
  readonly title: string;
  readonly body: string;
  readonly subtitle: string;
  readonly characterName: string;
  readonly remainingLeadMinutes: readonly number[];
  readonly iconDataUrl: string | null;
  readonly preloadPath: string;
  readonly durationMs?: number;
}

interface ActiveToast {
  readonly occurrenceKey: string;
  readonly win: BrowserWindow;
  readonly timer: NodeJS.Timeout;
}

const activeToasts: ActiveToast[] = [];
const TOAST_WIDTH = 368;
const TOAST_MARGIN = 16;
const TOAST_GAP = 10;
const DEFAULT_DURATION_MS = 25_000;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatRemainingText(remaining: readonly number[]): string {
  if (remaining.length === 0) return '';
  const labels = remaining.map((m) => (m === 0 ? 'at start' : `${m}m`));
  return `Next: ${labels.join(', ')}`;
}

function layoutToasts(): void {
  const workArea = screen.getPrimaryDisplay().workArea;
  let bottomY = workArea.y + workArea.height - TOAST_MARGIN;
  for (let i = activeToasts.length - 1; i >= 0; i -= 1) {
    const entry = activeToasts[i];
    if (!entry || entry.win.isDestroyed()) continue;
    const bounds = entry.win.getBounds();
    const x = workArea.x + workArea.width - TOAST_WIDTH - TOAST_MARGIN;
    const y = Math.max(workArea.y + TOAST_MARGIN, bottomY - bounds.height);
    entry.win.setPosition(x, y, false);
    bottomY = y - TOAST_GAP;
  }
}

export function closeFallbackToastByOccurrence(occurrenceKey: string): void {
  for (let i = activeToasts.length - 1; i >= 0; i -= 1) {
    const entry = activeToasts[i];
    if (!entry || entry.occurrenceKey !== occurrenceKey) continue;
    clearTimeout(entry.timer);
    activeToasts.splice(i, 1);
    if (!entry.win.isDestroyed()) {
      entry.win.destroy();
    }
  }
  layoutToasts();
}

export function destroyAllFallbackToasts(): void {
  while (activeToasts.length > 0) {
    const entry = activeToasts.pop();
    if (!entry) continue;
    clearTimeout(entry.timer);
    if (!entry.win.isDestroyed()) {
      entry.win.destroy();
    }
  }
}

function buildToastHtml(opts: FallbackToastOptions): string {
  const hasMore = opts.remainingLeadMinutes.length > 0;
  const remainingLine = formatRemainingText(opts.remainingLeadMinutes);
  const messageText = opts.subtitle.trim() || opts.body.trim();
  const safeToken = JSON.stringify(opts.token);
  const safeTitle = escapeHtml(opts.title);
  const safeMessage = escapeHtml(messageText);
  const safeMeta = escapeHtml(
    [opts.characterName.trim() || 'AntigravitySpace', remainingLine].filter(Boolean).join(' · '),
  );
  const avatarHtml = opts.iconDataUrl
    ? `<img class="avatar" src="${escapeHtml(opts.iconDataUrl)}" alt="" />`
    : `<div class="avatar avatar-fallback">A</div>`;
  const actionsHtml = hasMore
    ? `<div class="actions">
        <button type="button" class="btn btn-primary" data-act="dismiss">Keep reminding</button>
        <button type="button" class="btn btn-danger" data-act="mute">Stop reminders</button>
      </div>`
    : `<div class="actions">
        <button type="button" class="btn btn-primary" data-act="dismiss">Dismiss</button>
      </div>`;

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:;" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: transparent;
    font-family: 'Segoe UI Variable', 'Segoe UI', system-ui, sans-serif;
    user-select: none;
  }
  .card {
    width: 100%;
    min-height: 100%;
    padding: 13px 14px;
    border-radius: 14px;
    background: rgba(18, 22, 42, 0.95);
    border: 1px solid rgba(167, 139, 250, 0.42);
    color: #f1f5ff;
    display: flex;
    flex-direction: column;
    gap: 10px;
    box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
    cursor: pointer;
  }
  .top {
    display: flex;
    align-items: flex-start;
    gap: 11px;
  }
  .avatar {
    width: 42px;
    height: 42px;
    border-radius: 50%;
    object-fit: cover;
    flex-shrink: 0;
    border: 1px solid rgba(255, 255, 255, 0.22);
  }
  .avatar-fallback {
    display: grid;
    place-items: center;
    background: #3b2f7a;
    font-weight: 700;
    font-size: 16px;
  }
  .copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .title {
    font-size: 13.5px;
    font-weight: 600;
    line-height: 1.25;
    color: #ffffff;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .msg {
    font-size: 12.5px;
    line-height: 1.38;
    color: #d6dcfa;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .meta {
    font-size: 11px;
    color: #9aa7d8;
    margin-top: 1px;
  }
  .close {
    background: transparent;
    border: none;
    color: #9aa7d8;
    font-size: 15px;
    line-height: 1;
    padding: 2px 4px;
    border-radius: 6px;
    cursor: pointer;
  }
  .close:hover { background: rgba(255, 255, 255, 0.1); color: #fff; }
  .actions {
    display: flex;
    gap: 8px;
  }
  .btn {
    flex: 1;
    height: 30px;
    border-radius: 8px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    color: #eef2ff;
    background: rgba(255, 255, 255, 0.08);
  }
  .btn:hover { background: rgba(255, 255, 255, 0.16); }
  .btn-primary {
    background: rgba(139, 92, 246, 0.28);
    border-color: rgba(167, 139, 250, 0.5);
  }
  .btn-primary:hover { background: rgba(139, 92, 246, 0.42); }
  .btn-danger {
    background: rgba(244, 63, 94, 0.18);
    border-color: rgba(251, 113, 133, 0.42);
    color: #ffe4e6;
  }
  .btn-danger:hover { background: rgba(244, 63, 94, 0.34); }
</style>
</head>
<body>
  <div class="card" id="card">
    <div class="top">
      ${avatarHtml}
      <div class="copy">
        <div class="title">${safeTitle}</div>
        <div class="msg">${safeMessage}</div>
        <div class="meta">${safeMeta}</div>
      </div>
      <button type="button" class="close" data-act="dismiss" aria-label="Dismiss">&times;</button>
    </div>
    ${actionsHtml}
  </div>
  <script>
    const TOKEN = ${safeToken};
    const send = (action) => {
      if (window.antigravityToast && typeof window.antigravityToast.sendAction === 'function') {
        window.antigravityToast.sendAction(TOKEN, action);
      }
    };
    document.querySelectorAll('[data-act]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        send(btn.getAttribute('data-act') || 'dismiss');
      });
    });
    document.getElementById('card').addEventListener('click', () => send('open'));
  </script>
</body>
</html>`;
}

export function showFallbackToastWindow(opts: FallbackToastOptions): BrowserWindow {
  closeFallbackToastByOccurrence(opts.occurrenceKey);

  const height = opts.remainingLeadMinutes.length > 0 ? 136 : 132;
  const workArea = screen.getPrimaryDisplay().workArea;
  const win = new BrowserWindow({
    width: TOAST_WIDTH,
    height,
    x: workArea.x + workArea.width - TOAST_WIDTH - TOAST_MARGIN,
    y: workArea.y + workArea.height - height - TOAST_MARGIN,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: false,
    show: false,
    hasShadow: false,
    webPreferences: {
      preload: opts.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  const durationMs = Math.max(3_000, Math.min(60_000, opts.durationMs ?? DEFAULT_DURATION_MS));
  const timer = setTimeout(() => {
    closeFallbackToastByOccurrence(opts.occurrenceKey);
  }, durationMs);
  timer.unref?.();

  const entry: ActiveToast = { occurrenceKey: opts.occurrenceKey, win, timer };
  activeToasts.push(entry);
  layoutToasts();

  win.on('closed', () => {
    clearTimeout(timer);
    const idx = activeToasts.indexOf(entry);
    if (idx !== -1) {
      activeToasts.splice(idx, 1);
      layoutToasts();
    }
  });

  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) {
      win.showInactive();
      layoutToasts();
    }
  });

  const html = buildToastHtml(opts);
  void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  return win;
}
