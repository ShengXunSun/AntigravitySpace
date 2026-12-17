import { app, BrowserWindow, ipcMain, Notification, safeStorage, shell } from 'electron';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { startBridgeServer, type RunningBridge, type SecretBox } from '@antigravity-space/server';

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

async function shutdownAndExit(exitCode: number): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;

  const failsafe = setTimeout(() => {
    bridge?.forceStopSync();
    app.exit(exitCode);
  }, 2500);
  failsafe.unref();

  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.destroy();
    }
    mainWindow = null;

    const active = bridge;
    bridge = null;
    if (active) {
      await active.close();
    }
  } catch (err) {
    const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
    process.stderr.write(`Error during shutdown: ${message}\n`);
  } finally {
    clearTimeout(failsafe);
    app.exit(exitCode);
  }
}

async function createAppWindow(): Promise<void> {
  const appRoot = app.getAppPath();
  const webDistDir = join(appRoot, 'web', 'dist');
  const preloadPath = join(appRoot, 'electron', 'preload.cjs');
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
    onReminderNotify: ({ title, body }) => {
      if (Notification.isSupported()) {
        new Notification({ title, body }).show();
      }
    },
  });

  if (shuttingDown) {
    await bridge.close();
    return;
  }

  mainWindow = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 840,
    minHeight: 580,
    frame: false,
    backgroundColor: '#080a18',
    title: 'AntigravitySpace',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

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
if (!hasSingleInstanceLock) {
  app.exit(0);
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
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
