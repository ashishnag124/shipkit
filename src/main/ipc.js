// One IPC channel, `shipkit:call`, into the api method table. Only our own page may call it.
import { pathToFileURL } from 'node:url';

export const CHANNEL = 'shipkit:call';

// True only for the app's own file:// page (not an iframe, not another URL).
export function isOwnPage(frame, indexPath) {
  if (!frame || typeof frame.url !== 'string') return false;
  if (frame.parent) return false;
  const expected = pathToFileURL(indexPath).href;
  return frame.url.split(/[?#]/)[0] === expected;
}

export function registerIpc({ ipcMain, api, indexPath, log }) {
  ipcMain.handle(CHANNEL, async (event, name, args) => {
    if (!isOwnPage(event.senderFrame, indexPath)) {
      log?.warn?.('Refused a call from an unexpected page.');
      throw new Error('Not allowed.');
    }
    return api.call(name, args);
  });
  return () => ipcMain.removeHandler(CHANNEL);
}
