import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { ensureNodeShim } from './core/env.js';
import { installScripts } from './core/install.js';
import { isAllowedExternalUrl } from './external.js';
import { createApi } from './api.js';
import { registerIpc } from './ipc.js';
import { createLogger } from './log.js';
import { initUpdater } from './updater.js';

const here = import.meta.dirname;
const indexPath = path.join(here, '../renderer/index.html');
let win = null;
let api = null;
const log = createLogger();

const boundsFile = () => path.join(app.getPath('userData'), 'window.json');

function savedBounds() {
  try {
    const { width, height } = JSON.parse(fs.readFileSync(boundsFile(), 'utf8'));
    if (Number.isInteger(width) && Number.isInteger(height)) return { width, height };
  } catch {
    // first launch
  }
  return { width: 980, height: 760 };
}

// Scripts must be real files on disk (bash can't read inside app.asar), and Claude runs the
// copy in ~/.config/ai-builder/bin. Refreshed on every launch so updates reach it.
export const scriptsDir = app.isPackaged ? path.join(process.resourcesPath, 'scripts') : path.join(here, '../../resources/scripts');
export const shimDir = () => path.join(app.getPath('userData'), 'shim');

function installForClaude() {
  try {
    installScripts({ from: scriptsDir });
    ensureNodeShim(shimDir());
  } catch (err) {
    log.error('Could not install scripts:', err.message);
  }
}

// Native picker for the App Store Connect .p8; the file is read here and never sent to the page.
async function pickKeyFile() {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose your App Store Connect key (AuthKey_….p8)',
    defaultPath: app.getPath('downloads'),
    properties: ['openFile'],
    filters: [{ name: 'App Store Connect key', extensions: ['p8'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const file = r.filePaths[0];
  if (fs.statSync(file).size > 4096) return { filename: path.basename(file), content: '' };
  return { filename: path.basename(file), content: fs.readFileSync(file, 'utf8') };
}

function createAppApi() {
  return createApi({
    log,
    scriptsDir,
    shimDir: shimDir(),
    appVersion: app.getVersion(),
    pickKeyFile,
    openExternal: (url) => shell.openExternal(url),
    openPath: async (p) => {
      const err = await shell.openPath(p);
      if (err) throw new Error(err);
    },
  });
}

function createWindow() {
  win = new BrowserWindow({
    ...savedBounds(),
    minWidth: 640,
    minHeight: 520,
    title: 'ShipKit',
    webPreferences: {
      preload: path.join(here, '../preload/preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  // The window only ever shows our own page; web links go to the real browser, allowlist only.
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  win.on('close', () => {
    const { width, height } = win.getBounds();
    fs.writeFileSync(boundsFile(), JSON.stringify({ width, height }));
  });
  win.on('closed', () => {
    win = null;
  });

  win.loadFile(indexPath);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  app.whenReady().then(() => {
    if (process.platform !== 'darwin') {
      dialog.showErrorBox('ShipKit is for Mac only', 'ShipKit sets up a Mac for building apps. Please open it on a Mac.');
      app.quit();
      return;
    }
    installForClaude();
    api = createAppApi();
    registerIpc({ ipcMain, api, indexPath, log });
    createWindow();
    initUpdater({ app, dialog, log, isBusy: () => api.hasRunningJobs() });
    app.on('activate', () => {
      if (!win) createWindow();
    });
  });

  app.on('window-all-closed', () => app.quit());
  // Stop running installs and logins with the app.
  app.on('before-quit', () => api?.shutdown());
}
