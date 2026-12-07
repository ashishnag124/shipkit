import { app, BrowserWindow, dialog, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { ensureNodeShim } from './core/env.js';
import { installScripts } from './core/install.js';
import { isAllowedExternalUrl } from './external.js';

const here = import.meta.dirname;
let win = null;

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
    console.error('Could not install scripts:', err.message);
  }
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

  win.loadFile(path.join(here, '../renderer/index.html'));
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
    createWindow();
    app.on('activate', () => {
      if (!win) createWindow();
    });
  });

  app.on('window-all-closed', () => app.quit());
}
