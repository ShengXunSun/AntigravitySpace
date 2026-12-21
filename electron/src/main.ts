import { app, BrowserWindow, ipcMain, Notification, powerMonitor, safeStorage, shell } from 'electron';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  startBridgeServer,
  type ReminderDismissTarget,
  type ReminderNotifyPayload,
  type RunningBridge,
  type SecretBox,
} from '@antigravity-space/server';
import {
  closeFallbackToastByOccurrence,
  destroyAllFallbackToasts,
  showFallbackToastWindow,
} from './toastWindow.js';

const APP_USER_MODEL_ID = 'com.shengxunsun.antigravityspace';
const PROTOCOL_SCHEME = 'antigravityspace';
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_USER_MODEL_ID);
}

function resolvePortableDataRoot(): string {
  const override = process.env.ANTIGRAVITY_SPACE_USER_DATA?.trim();
  if (override) return resolve(override);
  if (app.isPackaged) {
    return join(dirname(process.execPath), 'data');
  }
  const cwd = process.env.ANTIGRAVITY_SPACE_CWD?.trim() || process.cwd();
  return join(resolve(cwd), 'data');
}

const portableDataRoot = resolvePortableDataRoot();
const chromiumUserDataDir = join(portableDataRoot, 'chromium');
const logsDir = join(portableDataRoot, 'logs');
const tmpDir = join(portableDataRoot, 'tmp');
mkdirSync(chromiumUserDataDir, { recursive: true });
mkdirSync(logsDir, { recursive: true });
mkdirSync(tmpDir, { recursive: true });
app.setPath('userData', chromiumUserDataDir);
app.setPath('sessionData', chromiumUserDataDir);
app.setPath('temp', tmpDir);
app.setAppLogsPath(logsDir);
process.env.TMP = tmpDir;
process.env.TEMP = tmpDir;

function createElectronSecretBox(): SecretBox | undefined {
  if (!safeStorage.isEncryptionAvailable()) return undefined;
  return {
    kind: 'dpapi',
    encrypt(plaintext: string): string {
      return `dpapi:${safeStorage.encryptString(plaintext).toString('base64')}`;
    },
    decrypt(ciphertext: string): string {
      if (ciphertext.startsWith('dpapi:')) {
        const buf = Buffer.from(ciphertext.slice('dpapi:'.length), 'base64');
        return safeStorage.decryptString(buf);
      }
      if (ciphertext.startsWith('plain:')) {
        return Buffer.from(ciphertext.slice('plain:'.length), 'base64').toString('utf8');
      }
      return ciphertext;
    },
  };
}

let mainWindow: BrowserWindow | null = null;
let bridge: RunningBridge | null = null;
let shuttingDown = false;
let cachedIconDataUrl: string | null | undefined;

interface ReminderTokenEntry {
  readonly key: string;
  readonly occurrenceKey: string;
  readonly expiresAt: number;
}

interface ActiveNativeNotification {
  readonly key: string;
  readonly occurrenceKey: string;
  readonly notification: Notification;
}

const pendingReminderTokens = new Map<string, ReminderTokenEntry>();
const activeNotifications = new Map<string, ActiveNativeNotification>();

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function resolveIconPath(): string | null {
  const candidates = app.isPackaged
    ? [join(process.resourcesPath, 'icon.png')]
    : [join(app.getAppPath(), 'electron', 'assets', 'icon.png')];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function getIconDataUrl(): string | null {
  if (cachedIconDataUrl !== undefined) return cachedIconDataUrl;
  const iconPath = resolveIconPath();
  if (!iconPath) {
    cachedIconDataUrl = null;
    return null;
  }
  try {
    const raw = readFileSync(iconPath);
    cachedIconDataUrl = `data:image/png;base64,${raw.toString('base64')}`;
  } catch {
    cachedIconDataUrl = null;
  }
  return cachedIconDataUrl;
}

function parseProtocolAction(
  argv: readonly string[],
): { readonly action: 'mute' | 'open' | 'dismiss'; readonly token: string } | null {
  const prefix = `${PROTOCOL_SCHEME}://`;
  const raw = argv.find((arg) => typeof arg === 'string' && arg.toLowerCase().startsWith(prefix));
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.hostname.toLowerCase() !== 'reminder') return null;
    const action = parsed.searchParams.get('action')?.trim().toLowerCase() ?? '';
    const token = parsed.searchParams.get('token')?.trim() ?? '';
    if (action === 'mute' || action === 'open' || action === 'dismiss') {
      return { action, token };
    }
    return null;
  } catch {
    return null;
  }
}

function pruneExpiredTokens(): void {
  const now = Date.now();
  for (const [token, entry] of pendingReminderTokens.entries()) {
    if (entry.expiresAt <= now) {
      pendingReminderTokens.delete(token);
    }
  }
}

function focusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function closeActiveToast(occurrenceKey: string): void {
  const existing = activeNotifications.get(occurrenceKey);
  if (existing) {
    activeNotifications.delete(occurrenceKey);
    try {
      existing.notification.close();
    } catch {
      // Ignore notification already closed
    }
  }
  closeFallbackToastByOccurrence(occurrenceKey);
}

function closeReminderByTarget(target: ReminderDismissTarget): void {
  const occKeys = new Set<string>();
  if (target.occurrenceKey) {
    occKeys.add(target.occurrenceKey);
  }
  if (target.key) {
    for (const [occKey, entry] of activeNotifications.entries()) {
      if (entry.key === target.key) occKeys.add(occKey);
    }
    for (const entry of pendingReminderTokens.values()) {
      if (entry.key === target.key) occKeys.add(entry.occurrenceKey);
    }
  }
  for (const occKey of occKeys) {
    closeActiveToast(occKey);
  }
  for (const [token, entry] of pendingReminderTokens.entries()) {
    if (
      (target.key && entry.key === target.key) ||
      (target.occurrenceKey && entry.occurrenceKey === target.occurrenceKey)
    ) {
      pendingReminderTokens.delete(token);
    }
  }
}

function handleReminderAction(action: string, token: string): void {
  pruneExpiredTokens();
  const entry = token ? pendingReminderTokens.get(token) : undefined;
  if (action === 'mute') {
    if (!entry) return;
    pendingReminderTokens.delete(token);
    closeActiveToast(entry.occurrenceKey);
    // Broadcast mute dismiss before persisting mute state so the in-app toast switches to Undo and drops late speech.
    bridge?.dismissReminder({
      key: entry.key,
      occurrenceKey: entry.occurrenceKey,
      reason: 'mute',
    });
    void bridge?.setReminderMuted(entry.occurrenceKey, true).catch((err: unknown) => {
      process.stderr.write(`Failed to mute reminder: ${String(err)}\n`);
    });
    return;
  }
  if (action === 'dismiss') {
    if (!entry) return;
    pendingReminderTokens.delete(token);
    closeActiveToast(entry.occurrenceKey);
    bridge?.dismissReminder({
      key: entry.key,
      occurrenceKey: entry.occurrenceKey,
      reason: 'dismiss',
    });
    return;
  }
  if (action === 'open') {
    if (entry) {
      pendingReminderTokens.delete(token);
      closeActiveToast(entry.occurrenceKey);
      bridge?.dismissReminder({
        key: entry.key,
        occurrenceKey: entry.occurrenceKey,
        reason: 'open',
      });
    }
    focusMainWindow();
  }
}

function registerWindowsToastIntegration(): void {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  if (process.env.ANTIGRAVITY_SPACE_SKIP_OS_REGISTER === '1') return;
  try {
    const shortcutPath = join(
      app.getPath('appData'),
      'Microsoft',
      'Windows',
      'Start Menu',
      'Programs',
      'AntigravitySpace.lnk',
    );
    let needsWrite = !existsSync(shortcutPath);
    if (!needsWrite) {
      try {
        const current = shell.readShortcutLink(shortcutPath);
        if (
          current.target.toLowerCase() !== process.execPath.toLowerCase() ||
          current.appUserModelId !== APP_USER_MODEL_ID
        ) {
          needsWrite = true;
        }
      } catch {
        needsWrite = true;
      }
    }
    if (needsWrite) {
      mkdirSync(dirname(shortcutPath), { recursive: true });
      const created = shell.writeShortcutLink(shortcutPath, 'create', {
        target: process.execPath,
        cwd: dirname(process.execPath),
        description: 'AntigravitySpace',
        appUserModelId: APP_USER_MODEL_ID,
        icon: process.execPath,
        iconIndex: 0,
      });
      if (!created) {
        process.stderr.write(`shell.writeShortcutLink returned false for ${shortcutPath}\n`);
      }
    }
  } catch (err) {
    process.stderr.write(`Failed to write Start Menu shortcut: ${String(err)}\n`);
  }

  try {
    app.setAsDefaultProtocolClient(PROTOCOL_SCHEME);
  } catch (err) {
    process.stderr.write(`Failed to register protocol handler: ${String(err)}\n`);
  }
}

function buildWindowsToastXml(
  payload: ReminderNotifyPayload,
  token: string,
  iconPath: string | null,
): string {
  const openUrl = `${PROTOCOL_SCHEME}://reminder?action=open&token=${encodeURIComponent(token)}`;
  const dismissUrl = `${PROTOCOL_SCHEME}://reminder?action=dismiss&token=${encodeURIComponent(token)}`;
  const muteUrl = `${PROTOCOL_SCHEME}://reminder?action=mute&token=${encodeURIComponent(token)}`;
  const messageText = payload.subtitle.trim() || payload.body.trim();
  const hasMore = payload.remainingLeadMinutes.length > 0;
  const remainingText = hasMore
    ? `Next: ${payload.remainingLeadMinutes.map((m) => (m === 0 ? 'at start' : `${m}m`)).join(', ')}`
    : '';
  const attribution = [payload.characterName.trim() || 'AntigravitySpace', remainingText]
    .filter(Boolean)
    .join(' · ');
  const imageTag = iconPath
    ? `<image placement="appLogoOverride" hint-crop="circle" src="${escapeXml(pathToFileURL(iconPath).href)}" />`
    : '';
  const audioTag = payload.willSpeak ? '<audio silent="true" />' : '';
  const actionsTag = hasMore
    ? `<actions>
        <action content="Keep reminding" activationType="protocol" arguments="${escapeXml(dismissUrl)}" />
        <action content="Stop reminders" activationType="protocol" arguments="${escapeXml(muteUrl)}" />
      </actions>`
    : `<actions>
        <action content="Dismiss" activationType="protocol" arguments="${escapeXml(dismissUrl)}" />
      </actions>`;

  return [
    `<toast duration="long" launch="${escapeXml(openUrl)}" activationType="protocol">`,
    '<visual>',
    '<binding template="ToastGeneric">',
    `<text>${escapeXml(payload.title)}</text>`,
    `<text>${escapeXml(messageText)}</text>`,
    `<text placement="attribution">${escapeXml(attribution)}</text>`,
    imageTag,
    '</binding>',
    '</visual>',
    audioTag,
    actionsTag,
    '</toast>',
  ]
    .filter(Boolean)
    .join('');
}

function showReminderNotification(payload: ReminderNotifyPayload, toastPreloadPath: string): void {
  pruneExpiredTokens();
  closeActiveToast(payload.occurrenceKey);
  const token = randomBytes(12).toString('base64url');
  pendingReminderTokens.set(token, {
    key: payload.key,
    occurrenceKey: payload.occurrenceKey,
    expiresAt: Date.now() + TOKEN_TTL_MS,
  });

  const debugToastFile = process.env.ANTIGRAVITY_SPACE_DEBUG_TOAST_FILE?.trim();
  if (debugToastFile) {
    try {
      mkdirSync(dirname(debugToastFile), { recursive: true });
      writeFileSync(
        debugToastFile,
        JSON.stringify({
          key: payload.key,
          occurrenceKey: payload.occurrenceKey,
          token,
          openUrl: `${PROTOCOL_SCHEME}://reminder?action=open&token=${encodeURIComponent(token)}`,
          dismissUrl: `${PROTOCOL_SCHEME}://reminder?action=dismiss&token=${encodeURIComponent(token)}`,
          muteUrl: `${PROTOCOL_SCHEME}://reminder?action=mute&token=${encodeURIComponent(token)}`,
        }),
        'utf8',
      );
    } catch {
      // Ignore debug write failure
    }
  }

  const openFallback = (): void => {
    showFallbackToastWindow({
      occurrenceKey: payload.occurrenceKey,
      token,
      title: payload.title,
      body: payload.body,
      subtitle: payload.subtitle,
      characterName: payload.characterName,
      remainingLeadMinutes: payload.remainingLeadMinutes,
      iconDataUrl: getIconDataUrl(),
      preloadPath: toastPreloadPath,
    });
  };

  if (
    process.env.ANTIGRAVITY_SPACE_FORCE_FALLBACK_TOAST === '1' ||
    !Notification.isSupported()
  ) {
    openFallback();
    return;
  }

  try {
    const iconPath = resolveIconPath();
    const notification =
      process.platform === 'win32'
        ? new Notification({
            toastXml: buildWindowsToastXml(payload, token, iconPath),
          })
        : new Notification({
            title: payload.title,
            body: payload.subtitle.trim() || payload.body.trim(),
            silent: payload.willSpeak,
            ...(iconPath ? { icon: iconPath } : {}),
          });

    activeNotifications.set(payload.occurrenceKey, {
      key: payload.key,
      occurrenceKey: payload.occurrenceKey,
      notification,
    });
    notification.on('click', () => {
      pendingReminderTokens.delete(token);
      activeNotifications.delete(payload.occurrenceKey);
      bridge?.dismissReminder({
        key: payload.key,
        occurrenceKey: payload.occurrenceKey,
        reason: 'open',
      });
      focusMainWindow();
    });
    notification.on('close', () => {
      if (activeNotifications.get(payload.occurrenceKey)?.notification === notification) {
        activeNotifications.delete(payload.occurrenceKey);
      }
    });
    notification.on('failed', (_ev, err) => {
      process.stderr.write(`Native notification failed, using fallback popup: ${err}\n`);
      if (activeNotifications.get(payload.occurrenceKey)?.notification === notification) {
        activeNotifications.delete(payload.occurrenceKey);
      }
      openFallback();
    });
    notification.show();
  } catch (err) {
    process.stderr.write(`Native notification threw, using fallback popup: ${String(err)}\n`);
    openFallback();
  }
}

async function shutdownAndExit(exitCode: number): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;

  const active = bridge;
  const failsafe = setTimeout(() => {
    active?.forceStopSync();
    app.exit(exitCode);
  }, 2500);
  failsafe.unref();

  try {
    destroyAllFallbackToasts();
    for (const activeEntry of activeNotifications.values()) {
      try {
        activeEntry.notification.close();
      } catch {
        // Ignore already closed notification
      }
    }
    activeNotifications.clear();

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.destroy();
    }
    mainWindow = null;

    if (active) {
      await active.close();
    }
  } catch (err) {
    const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
    process.stderr.write(`Error during shutdown: ${message}\n`);
  } finally {
    bridge = null;
    clearTimeout(failsafe);
    app.exit(exitCode);
  }
}

async function createAppWindow(): Promise<void> {
  const appRoot = app.getAppPath();
  const webDistDir = join(appRoot, 'web', 'dist');
  const preloadPath = join(appRoot, 'electron', 'preload.cjs');
  const toastPreloadPath = join(appRoot, 'electron', 'toast-preload.cjs');
  const dataDir =
    process.env.ANTIGRAVITY_SPACE_DATA_DIR?.trim() ||
    join(portableDataRoot, 'antigravity-space');
  const cwd =
    process.env.ANTIGRAVITY_SPACE_CWD ??
    (app.isPackaged ? dirname(process.execPath) : process.cwd());

  const bundledSpeechDir = join(process.resourcesPath, 'speech-cpp');
  const siblingSpeechDir = join(dirname(process.execPath), 'speech-cpp');
  const defaultTtsServerDir = existsSync(join(bundledSpeechDir, 'speech.exe'))
    ? bundledSpeechDir
    : existsSync(join(siblingSpeechDir, 'speech.exe'))
      ? siblingSpeechDir
      : undefined;

  const gakumasExtraReadRoots = [
    join(dirname(process.execPath), 'gakumas-cache'),
    join(process.resourcesPath, 'gakumas-cache'),
    ...(process.env.PORTABLE_EXECUTABLE_DIR?.trim()
      ? [join(process.env.PORTABLE_EXECUTABLE_DIR.trim(), 'gakumas-cache')]
      : []),
  ];

  bridge = await startBridgeServer({
    port: 0,
    cwd,
    dataDir,
    webDistDir,
    gakumasExtraReadRoots,
    defaultTtsServerDir,
    secretBox: createElectronSecretBox(),
    onReminderNotify: (payload) => {
      showReminderNotification(payload, toastPreloadPath);
    },
    onReminderDismiss: (target) => {
      closeReminderByTarget(target);
    },
  });

  if (shuttingDown) {
    await bridge.close();
    return;
  }

  const windowIconPath = resolveIconPath();
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 840,
    minHeight: 580,
    frame: false,
    backgroundColor: '#080a18',
    title: 'AntigravitySpace',
    ...(windowIconPath ? { icon: windowIconPath } : {}),
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  const bridgeOrigin = new URL(bridge.url).origin;
  const isTrustedBridgeOrigin = (urlStr: string): boolean => {
    try {
      return new URL(urlStr).origin === bridgeOrigin;
    } catch {
      return false;
    }
  };
  mainWindow.webContents.session.setPermissionRequestHandler(
    (webContents, permission, callback, details) => {
      const requestingOrigin = details.requestingUrl || webContents.getURL();
      if (!isTrustedBridgeOrigin(requestingOrigin)) {
        callback(false);
        return;
      }
      if (permission === 'media') {
        const mediaTypes =
          'mediaTypes' in details && Array.isArray(details.mediaTypes) ? details.mediaTypes : null;
        const audioOnly = !mediaTypes || mediaTypes.every((type) => type === 'audio');
        callback(audioOnly);
        return;
      }
      callback(false);
    },
  );
  mainWindow.webContents.session.setPermissionCheckHandler(
    (_webContents, permission, requestingOrigin, details) => {
      if (!isTrustedBridgeOrigin(requestingOrigin)) return false;
      if (permission === 'media') {
        const mediaType =
          'mediaType' in details && typeof details.mediaType === 'string'
            ? details.mediaType
            : 'audio';
        return mediaType === 'audio';
      }
      return false;
    },
  );

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (bridge && !url.startsWith(bridge.url)) {
      event.preventDefault();
      if (url.startsWith('http://') || url.startsWith('https://')) {
        void shell.openExternal(url);
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    void shutdownAndExit(0);
  });

  await mainWindow.loadURL(bridge.url);
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
const coldProtocolAction = parseProtocolAction(process.argv);
if (!hasSingleInstanceLock || coldProtocolAction?.action === 'mute' || coldProtocolAction?.action === 'dismiss') {
  app.exit(0);
} else {
  app.on('second-instance', (_event, commandLine) => {
    const protocolAction = parseProtocolAction(commandLine);
    if (protocolAction) {
      handleReminderAction(protocolAction.action, protocolAction.token);
      return;
    }
    focusMainWindow();
  });

  ipcMain.on('antigravity-space:toast-action', (_event, raw: unknown) => {
    if (typeof raw !== 'object' || raw === null) return;
    const rec = raw as { token?: unknown; action?: unknown };
    if (typeof rec.token !== 'string' || typeof rec.action !== 'string') return;
    handleReminderAction(rec.action, rec.token);
  });

  ipcMain.on('antigravity-space:minimize', () => {
    mainWindow?.minimize();
  });

  ipcMain.on('antigravity-space:toggle-maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  });

  ipcMain.on('antigravity-space:close', () => {
    mainWindow?.close();
  });

  process.on('uncaughtException', (err) => {
    process.stderr.write(`Fatal main process error: ${err.stack ?? err.message}\n`);
    void shutdownAndExit(1);
  });

  process.on('unhandledRejection', (reason) => {
    process.stderr.write(`Unhandled rejection in main process: ${String(reason)}\n`);
  });

  process.on('exit', () => {
    bridge?.forceStopSync();
  });

  process.on('SIGINT', () => void shutdownAndExit(0));
  process.on('SIGTERM', () => void shutdownAndExit(0));

  app.whenReady().then(() => {
    registerWindowsToastIntegration();
    powerMonitor.on('resume', () => {
      if (!shuttingDown) {
        bridge?.handleSystemResume();
      }
    });
    createAppWindow().catch((err: unknown) => {
      const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
      process.stderr.write(`Failed to open companion window: ${message}\n`);
      void shutdownAndExit(1);
    });
  });

  app.on('window-all-closed', () => {
    void shutdownAndExit(0);
  });

  app.on('before-quit', (event) => {
    if (!shuttingDown) {
      event.preventDefault();
      void shutdownAndExit(0);
    }
  });
}
