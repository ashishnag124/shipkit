import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { initUpdater } from '../../src/main/updater.js';

const quietLog = { info() {}, warn() {}, error() {} };

function fakeUpdater({ checkFails = false } = {}) {
  const u = new EventEmitter();
  u.checks = 0;
  u.installs = 0;
  u.checkForUpdates = async () => {
    u.checks++;
    if (checkFails) throw new Error('offline');
    return null;
  };
  u.quitAndInstall = () => u.installs++;
  return u;
}

function fakeDialog(response) {
  const calls = [];
  return { calls, showMessageBox: async (opts) => (calls.push(opts), { response }) };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('does nothing in development builds', async () => {
  const u = fakeUpdater();
  const result = await initUpdater({ app: { isPackaged: false }, dialog: fakeDialog(0), log: quietLog, autoUpdater: u });
  assert.equal(result, null);
  assert.equal(u.checks, 0);
});

test('checks on launch, downloads automatically, installs on quit by default', async () => {
  const u = fakeUpdater();
  await initUpdater({ app: { isPackaged: true }, dialog: fakeDialog(1), log: quietLog, autoUpdater: u });
  assert.equal(u.checks, 1);
  assert.equal(u.autoDownload, true);
  assert.equal(u.autoInstallOnAppQuit, true);
});

test('asks once after download and restarts only on "Restart now"', async () => {
  const u = fakeUpdater();
  const dialog = fakeDialog(0);
  await initUpdater({ app: { isPackaged: true }, dialog, log: quietLog, autoUpdater: u });
  u.emit('update-downloaded', { version: '9.9.9' });
  u.emit('update-downloaded', { version: '9.9.9' });
  await flush();
  assert.equal(dialog.calls.length, 1);
  assert.deepEqual(dialog.calls[0].buttons, ['Restart now', 'Later']);
  assert.equal(u.installs, 1);
});

test('"Later" does not restart', async () => {
  const u = fakeUpdater();
  await initUpdater({ app: { isPackaged: true }, dialog: fakeDialog(1), log: quietLog, autoUpdater: u });
  u.emit('update-downloaded', { version: '9.9.9' });
  await flush();
  assert.equal(u.installs, 0);
});

test('errors are logged, never shown', async () => {
  const warnings = [];
  const log = { ...quietLog, warn: (m) => warnings.push(m) };
  const u = fakeUpdater({ checkFails: true });
  const dialog = fakeDialog(0);
  await initUpdater({ app: { isPackaged: true }, dialog, log, autoUpdater: u });
  u.emit('error', new Error('net::ERR_INTERNET_DISCONNECTED'));
  await flush();
  assert.equal(dialog.calls.length, 0);
  assert.ok(warnings.some((m) => m.includes('offline')));
  assert.ok(warnings.some((m) => m.includes('ERR_INTERNET_DISCONNECTED')));
});
