// The only web pages ShipKit will ever open, always in the person's own browser.
const ALLOWED_HOSTS = [
  'github.com',
  'dash.cloudflare.com',
  'railway.com',
  'expo.dev',
  'developer.apple.com',
  'appstoreconnect.apple.com',
  'account.apple.com',
  'apps.apple.com',
  'nodejs.org',
  'brew.sh',
  'claude.ai',
  // Registrars
  'godaddy.com',
  'squarespace.com',
  'namecheap.com',
  'porkbun.com',
];

export function isAllowedExternalUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  return ALLOWED_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`));
}
