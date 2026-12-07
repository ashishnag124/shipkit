import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { isOwnPage, registerIpc, CHANNEL } from '../../src/main/ipc.js';

const INDEX = '/Applications/ShipKit.app/Contents/Resources/app.asar/src/renderer/index.html';
const own = pathToFileURL(INDEX).href;

test('only the app\'s own top-level file:// page may call', () => {
  assert.equal(isOwnPage({ url: own, parent: null }, INDEX), true);
  assert.equal(isOwnPage({ url: own + '#step', parent: null }, INDEX), true);
  for (const frame of [
    null, {}, { url: 'https://evil.example/', parent: null }, { url: 'file:///tmp/index.html', parent: null },
    { url: own, parent: { url: own } }, { url: 'devtools://devtools/x', parent: null },
  ]) assert.equal(isOwnPage(frame, INDEX), false, JSON.stringify(frame));
});

test('registerIpc uses one channel and refuses other senders', async () => {
  let handler;
  const ipcMain = { handle: (ch, fn) => { assert.equal(ch, CHANNEL); handler = fn; }, removeHandler() {} };
  const api = { call: async (name, args) => ({ name, args }) };
  registerIpc({ ipcMain, api, indexPath: INDEX });
  assert.deepEqual(await handler({ senderFrame: { url: own, parent: null } }, 'view.get', {}), { name: 'view.get', args: {} });
  await assert.rejects(handler({ senderFrame: { url: 'https://evil.example/', parent: null } }, 'view.get', {}), /Not allowed/);
});
