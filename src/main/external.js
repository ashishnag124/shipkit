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
  'resend.com',
  // Registrars
  'godaddy.com',
  'squarespace.com',
  'namecheap.com',
  'porkbun.com',
];

// The person's own test page (finish step): https://shipkit-test-page.<their subdomain>.workers.dev
export const TEST_PAGE_NAME = 'shipkit-test-page';
export const isTestPageUrl = (u) => typeof u === 'string' && /^https:\/\/shipkit-test-page\.[a-z0-9-]{1,63}\.workers\.dev\/?$/i.test(u);

// testPageUrl: the URL saved in state after a real test page deploy. Only that exact page
// is allowed, never the rest of workers.dev.
export function isAllowedExternalUrl(raw, { testPageUrl } = {}) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  if (isTestPageUrl(testPageUrl) && url.href === new URL(testPageUrl).href) return true;
  return ALLOWED_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`));
}
