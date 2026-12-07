// "Copy diagnostics": what Ashish needs to debug remotely, never a secret. No Electron imports.
import { release } from 'node:os';
import { readState, services } from '../../../resources/scripts/lib.mjs';
import { redact } from './secrets.js';

// checkText: check_setup.sh output (it never prints secret values); redacted again anyway.
export function diagnosticsText({ appVersion, macVersion, arch = process.arch, checkText = '', jobs = {} }) {
  const s = readState();
  const lines = [
    'ShipKit diagnostics',
    `App version: ${appVersion || 'unknown'}`,
    `macOS: ${macVersion || 'unknown'} (Darwin ${release()})`,
    `Chip: ${arch}`,
    `Chosen: ${services(s).join(', ')}`,
    `Checked: ${Object.entries(s.verified || {}).map(([k, v]) => `${k}=${v?.ok ? 'ok' : 'not yet'}`).join(', ') || 'nothing yet'}`,
    '',
    'Recent jobs:',
    ...Object.values(jobs).map((j) => `- ${j.key}: ${j.state}${j.tail ? `\n    ${j.tail.split('\n').slice(-3).join('\n    ')}` : ''}`),
    '',
    'Health check:',
    String(checkText).trim(),
  ];
  return redact(lines.join('\n') + '\n');
}
