// App Store Connect key and IDs. The key file is read and stored by the main
// process; its contents never reach the renderer. No Electron imports.
import { chmodSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HOME, patchState, readState, secretPresence, setSecret } from '../../../resources/scripts/lib.mjs';
import { PlainError } from './errors.js';

export const KEY_FILE_RE = /^AuthKey_([A-Z0-9]{8,12})\.p8$/;
const PEM_RE = /^-----BEGIN PRIVATE KEY-----\r?\n[A-Za-z0-9+/=\r\n]+-----END PRIVATE KEY-----$/;
export const MAX_KEY_BYTES = 2000;
const ISSUER_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TEAM_RE = /^[A-Z0-9]{10}$/;
export const TEAM_TYPES = ['INDIVIDUAL', 'COMPANY_OR_ORGANIZATION'];

// Throws a plain-words error unless filename and content look like an App Store Connect key.
export function validateKeyFile(filename, content) {
  const m = typeof filename === 'string' ? filename.match(KEY_FILE_RE) : null;
  if (!m) throw new PlainError('Choose the file named like AuthKey_ABC123XYZ9.p8 from your Downloads folder.');
  const pem = typeof content === 'string' ? content.trim() : '';
  if (!pem || Buffer.byteLength(pem) > MAX_KEY_BYTES || !PEM_RE.test(pem)) {
    throw new PlainError("That file doesn't look like an App Store Connect key. Download it again from App Store Connect.");
  }
  return { keyId: m[1], pem };
}

const expoToo = () => readState().plans?.iosPath !== 'native';

// Moves the key to ~/.appstoreconnect/private_keys (dirs 700, file 600) and saves the secrets.
export function storeKey(filename, content) {
  const { keyId, pem } = validateKeyFile(filename, content);
  const top = join(HOME, '.appstoreconnect');
  const dir = join(top, 'private_keys');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(top, 0o700);
  chmodSync(dir, 0o700);
  const path = join(dir, `AuthKey_${keyId}.p8`);
  const tmp = join(dir, `.AuthKey_${keyId}.${process.pid}.tmp`);
  writeFileSync(tmp, pem + '\n', { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, path);
  setSecret('ASC_KEY_ID', keyId);
  setSecret('ASC_KEY_PATH', path);
  if (expoToo()) {
    setSecret('EXPO_ASC_KEY_ID', keyId);
    setSecret('EXPO_ASC_API_KEY_PATH', path);
  }
  patchState({ apple: { keyId } });
  return { keyId, secrets: secretPresence() };
}

export function setIds({ issuerId, teamId, teamType }) {
  // Validate everything first, so a bad Team ID never leaves a new Issuer ID half-saved.
  if (teamType !== undefined && !TEAM_TYPES.includes(teamType)) throw new PlainError('Choose whether you enrolled as an individual or as an organization.');
  const issuer = issuerId !== undefined ? String(issuerId).trim() : undefined;
  if (issuer !== undefined && !ISSUER_RE.test(issuer)) throw new PlainError('The Issuer ID looks like 57246542-96fe-1a63-e053-0824d011072a (letters, numbers and dashes).');
  const team = teamId !== undefined ? String(teamId).trim().toUpperCase() : undefined;
  if (team !== undefined && !TEAM_RE.test(team)) throw new PlainError('The Team ID is 10 letters and numbers, like A1B2C3D4E5.');
  const out = {};
  const expo = expoToo();
  if (issuer !== undefined) {
    setSecret('ASC_ISSUER_ID', issuer);
    if (expo) setSecret('EXPO_ASC_ISSUER_ID', issuer);
    out.issuer = true;
  }
  if (team !== undefined) {
    // Keep a saved team type when none is sent; INDIVIDUAL only if nothing valid is saved.
    const saved = readState().apple?.teamType;
    const type = teamType ?? (TEAM_TYPES.includes(saved) ? saved : 'INDIVIDUAL');
    patchState({ apple: { teamId: team, teamType: type } });
    if (expo) {
      setSecret('EXPO_APPLE_TEAM_ID', team);
      setSecret('EXPO_APPLE_TEAM_TYPE', type);
    }
    out.team = true;
  } else if (teamType !== undefined) {
    patchState({ apple: { teamType } });
    if (expo && readState().apple?.teamId) setSecret('EXPO_APPLE_TEAM_TYPE', teamType);
  }
  return out;
}
