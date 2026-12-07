// The renderer's only way to reach the app: call(name, args) → Promise<result>.
// Electron: window.shipkit.call (preload, IPC). Browser dev mode: POST /api/call on the devserver.
// A rejected call carries a plain-words message. If the transport itself breaks (devserver
// stopped, token refused), the connection is reported as lost via onConnection().

const listeners = new Set();
let online = true;

export function onConnection(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function isOnline() { return online; }
function setOnline(v) {
  if (online === v) return;
  online = v;
  for (const fn of listeners) { try { fn(v); } catch { /* ignore */ } }
}

export class ConnectionError extends Error {
  constructor(message = 'ShipKit lost touch with its helper.') { super(message); this.name = 'ConnectionError'; this.connection = true; }
}

// Electron wraps handler errors as "Error invoking remote method 'x': Error: msg".
function cleanIpcMessage(msg) {
  return String(msg || '').replace(/^Error invoking remote method '[^']*':\s*/, '').replace(/^(?:[A-Z][A-Za-z]*Error|Error):\s*/, '');
}

// Devserver token: from <meta name="shipkit-token"> (the devserver adds it), else the URL
// (?t=, kept for this tab only).
function devToken() {
  const meta = document.querySelector('meta[name="shipkit-token"]');
  const q = new URLSearchParams(location.search);
  const t = q.get('token') || q.get('t');
  if (t) {
    sessionStorage.setItem('shipkitToken', t);
    q.delete('token'); q.delete('t');
    const rest = q.toString();
    history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : '') + location.hash);
  }
  return (meta && meta.getAttribute('content')) || sessionStorage.getItem('shipkitToken') || '';
}
const TOKEN = typeof window !== 'undefined' && !(window.shipkit && window.shipkit.call) ? devToken() : '';

export async function call(name, args) {
  const bridge = typeof window !== 'undefined' && window.shipkit && window.shipkit.call;
  if (bridge) {
    try {
      const r = await window.shipkit.call(name, args === undefined ? {} : args);
      setOnline(true);
      return r;
    } catch (err) {
      throw new Error(cleanIpcMessage(err && err.message) || 'Something went wrong.', { cause: err });
    }
  }

  let res;
  try {
    res = await fetch('/api/call', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(TOKEN ? { 'X-ShipKit-Token': TOKEN } : {}) },
      body: JSON.stringify({ name, args: args === undefined ? {} : args }),
    });
  } catch {
    setOnline(false);
    throw new ConnectionError();
  }
  let data;
  try { data = await res.json(); } catch { data = null; }
  if (res.status === 401 || res.status === 403 || res.status >= 500 || (!data && !res.ok)) {
    setOnline(false);
    throw new ConnectionError(res.status === 401 || res.status === 403
      ? 'This window isn’t connected to ShipKit any more. Reopen it from the link ShipKit printed.'
      : undefined);
  }
  setOnline(true);
  if (!res.ok || (data && data.error && data.ok === false)) {
    throw new Error((data && data.error) || 'Something went wrong.');
  }
  // Accept either the bare result or { ok: true, result }.
  return data && Object.prototype.hasOwnProperty.call(data, 'result') && Object.keys(data).every((k) => k === 'result' || k === 'ok') ? data.result : data;
}
