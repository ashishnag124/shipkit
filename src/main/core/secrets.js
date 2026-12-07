// Secrets for the main process: save one, report presence (never values), and
// mask token-like strings in any output shown to the person. Logic lives in lib.mjs.
export { setSecret, secretPresence, redact, SECRET_NAMES } from '../../../resources/scripts/lib.mjs';
