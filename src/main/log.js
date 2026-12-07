// App log: electron-log to ~/Library/Logs/ShipKit/main.log, with secrets redacted
// before any transport sees a message. Core modules get the plain logger object
// returned here (they never import Electron).
import { app } from 'electron';
import log from 'electron-log/main';
import path from 'node:path';
import { redact } from './core/secrets.js';

// Every value becomes redacted text (objects are stringified first, so nothing slips past).
export function redactLogData(data) {
  return data.map((d) => {
    if (typeof d === 'string') return redact(d);
    if (d instanceof Error) return redact(d.stack || d.message);
    try { return redact(JSON.stringify(d)); } catch { return '[unloggable]'; }
  });
}

export function createLogger() {
  log.transports.file.resolvePathFn = () => path.join(app.getPath('logs'), 'main.log');
  log.transports.file.maxSize = 1024 * 1024;
  log.hooks.push((message) => ({ ...message, data: redactLogData(message.data) }));
  log.errorHandler.startCatching({ showDialog: false });
  return {
    info: (...a) => log.info(...a),
    warn: (...a) => log.warn(...a),
    error: (...a) => log.error(...a),
  };
}
