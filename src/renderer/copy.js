// Shared wording: glossary terms, costs, and labels used by more than one screen.
// Plain words only. Anything marked VERIFY changes over time and must be re-checked
// against the live site before a release (HANDOFF §11) — note the date in docs/DECISIONS.md.

// ---------- glossary ----------
// The one source of definitions. term('DNS') (ui.js) looks the word up here, so the wording
// is the same on every screen; term(...GLOSSARY.dns) still works.
export const GLOSSARY = {
  terminal: ['Terminal', 'a Mac app where you type commands instead of clicking. You shouldn’t need it — ShipKit does that part'],
  claudeCode: ['Claude Code', 'the version of Claude that can build and change apps on your Mac'],
  github: ['GitHub', 'a website that stores your projects’ code safely, with every version kept'],
  repo: ['repo', 'one project’s folder of code on GitHub'],
  pr: ['pull request', 'a proposed change you can look at before it’s added'],
  cloudflare: ['Cloudflare', 'a company that puts websites on the internet; free for what you’ll need'],
  domain: ['domain', 'a web address you own, like lindaspottery.com'],
  registrar: ['registrar', 'the company where your domain’s name is held and renewed each year, like GoDaddy or Squarespace'],
  dns: ['DNS', 'the internet’s address book: it tells computers where your website and email live'],
  nameservers: ['nameservers', 'which company keeps your domain’s address book'],
  dnssec: ['DNSSEC', 'a lock on your domain’s address book; it must be off while the book moves'],
  token: ['token', 'a long password that lets one program act for you on a website'],
  apiKey: ['API key', 'a long password that lets one program act for you on a website'],
  homebrew: ['Homebrew', 'a free, widely used installer for developer tools on a Mac'],
  devTools: ['developer tools', 'free helper programs that let Claude talk to GitHub, Cloudflare and the others'],
  d1: ['D1', 'Cloudflare’s free, simple database for saving things like orders or sign-ups'],
  railway: ['Railway', 'a service that runs app servers and bigger databases'],
  expo: ['Expo', 'a service that builds iPhone apps online, so you don’t need Apple’s big Xcode app for most of it'],
  xcode: ['Xcode', 'Apple’s free app for making iPhone apps; a large download'],
  appStoreConnect: ['App Store Connect', 'Apple’s website for sending apps to testers and the App Store'],
  testflight: ['TestFlight', 'Apple’s way to try your app on real iPhones before it’s in the App Store'],
  duns: ['D-U-N-S number', 'a free ID number for a company, which Apple needs to list a company as the seller'],
  shellProfile: ['settings file', 'a small file that tells your Mac — and Claude — where the new tools are'],
};

// define('DNS') → the definition above, or '' if the word isn't in the glossary.
// Matches the shown word or the key, ignoring case.
export function define(word) {
  const w = String(word || '').trim().toLowerCase();
  if (!w) return '';
  for (const [k, [shown, def]] of Object.entries(GLOSSARY)) {
    if (k.toLowerCase() === w || shown.toLowerCase() === w) return def;
  }
  return '';
}
// The order the glossary is listed in on Welcome and in Help.
export const GLOSSARY_ORDER = ['claudeCode', 'terminal', 'github', 'repo', 'pr', 'cloudflare', 'domain', 'dns', 'nameservers', 'token', 'homebrew', 'devTools'];

// ---------- costs ----------
// VERIFY every figure below against the live pricing pages before release. Taken from the
// legacy setup window and references (round 2/3), not re-checked here:
//   Apple Developer Program $99/year      — developer.apple.com/programs           VERIFY
//   New .com domain at Cloudflare ~$10–15/year (at cost) — cloudflare.com/products/registrar  VERIFY
//   Railway: 30-day trial, then Free ($0, sleeps when idle) or Hobby ($5/month) — railway.com/pricing  VERIFY
//   GitHub, Cloudflare Workers/D1, Expo: free tiers are enough to start           VERIFY
export const COST = {
  // VERIFY: Claude Code needs a paid Claude plan (claude.ai/pricing). No price is stated here on purpose.
  claude: { what: 'Claude', price: 'Needs a paid Claude plan (you may already have one)' },
  github: { what: 'GitHub (stores your code)', price: 'Free' },
  cloudflare: { what: 'Cloudflare (puts websites online)', price: 'Free' },
  cloudflareData: { what: 'Cloudflare database (keeps simple things like orders or sign-ups)', price: 'Free' },
  domainBuy: { what: 'A new domain, bought through Cloudflare', price: 'About $10–15 a year', card: true }, // VERIFY
  domainOwned: { what: 'Your domain', price: 'No new cost — you keep paying whoever you pay now' },
  railway: { what: 'Railway (servers and databases)', price: 'Free for 30 days, then $0 (sleeps when idle) or $5 a month', note: true }, // VERIFY
  apple: { what: 'Apple Developer Program', price: '$99 a year', card: true }, // VERIFY
  appleCompany: { what: 'Apple Developer Program', price: '$99 a year, paid by the company' }, // VERIFY
  appleOwner: { what: 'Apple Developer Program', price: '$99 a year, paid by the business owner — not you' }, // VERIFY
  appleLater: { what: 'Apple Developer Program (only when you add iPhone apps)', price: '$99 a year, later' }, // VERIFY
  expo: { what: 'Expo (builds iPhone apps online)', price: 'Free' }, // VERIFY
  xcode: { what: 'Xcode (Apple’s app-making tool)', price: 'Free' },
  // Checked 2026-12-07 at resend.com/pricing: Free = 3,000 emails a month, 100 a day, no card;
  // next plan Pro $20 a month for 50,000. VERIFY before each release.
  email: { what: 'Resend (sends your apps’ emails)', price: 'Free for up to 3,000 emails a month (100 a day); $20 a month if you ever need more' },
};
export const MONEY_RULE = 'Only Apple ($99 a year, only for iPhone apps), buying a new domain (about $10–15 a year) and a paid Claude plan (if you don’t have one yet) ask for a card. If any other page asks for a card, stop — you don’t need it.'; // VERIFY figures
// VERIFY: Claude Code is included in paid Claude plans only (claude.ai/pricing). Don't state a price.
export const CLAUDE_PLAN = 'Claude Code needs a paid Claude plan — you may already have one.';

// ---------- choices ----------
export const REGISTRARS = ['GoDaddy', 'Squarespace', 'Namecheap', 'Porkbun', 'Cloudflare', 'Other'];

export const OWNER = {
  me: { label: 'Just me', hint: 'Apple lists your own name as the seller on the App Store.' },
  mine: { label: 'My own one-person business', hint: 'If it isn’t a registered company, you still sign up with your own name.' },
  company: { label: 'A registered company (LLC, Ltd, Inc…)', hint: 'Apple lists the company as the seller. Needs a free company ID called a D-U-N-S number, which can take 1–2 weeks.' }, // VERIFY wait time
  other: { label: 'Someone else’s business (like the place I work)', hint: 'The owner should sign up so the app is theirs, then add you to their team.' },
};

// When the app belongs to a company or someone else's business, the OWNER enrolls and adds
// the person to their team (state: apple.owner 'company'|'other', apple.invited once added).
// VERIFY: $99/year; D-U-N-S is free and can take 1–2 weeks (developer.apple.com/support/D-U-N-S).
export const OWNER_PATH = { fee: '$99 a year', dunsWait: '1–2 weeks' }; // VERIFY
export const isOwnerPath = (owner) => owner === 'company' || owner === 'other';

// The one message to send the owner (Start the long waits and the iPhone step both show it).
// ownerMessage(view) — reads state.name and state.apple.owner. Keep this signature stable.
// (The older ownerMessage(name, owner) form still works.)
export function ownerMessage(view, ownerArg) {
  let name, owner;
  if (view && typeof view === 'object') {
    const s = view.state || view;
    name = s.name; owner = (s.apple || {}).owner;
  } else { name = view; owner = ownerArg; }
  const who = name ? name : 'me';
  const biz = owner === 'company' ? 'the company' : 'the business';
  return [
    `Hi — I’m setting up our iPhone app. Apple needs ${biz} to sign up, not me, so the app is listed under ${biz}’s name. Could you:`,
    `1. Enroll ${biz} in the Apple Developer Program as an organization: developer.apple.com/programs/enroll (${OWNER_PATH.fee}). It asks for ${biz}’s D-U-N-S number — that’s free but can take ${OWNER_PATH.dunsWait} to get, so it’s worth starting now.`,
    `2. Once Apple approves it, add ${who} as an Admin in App Store Connect → Users and Access. I’ll send you the email address I use for my Apple Account.`,
    '3. If Apple asks you to approve API access (Users and Access → Integrations), please click Request Access.',
    'Thank you!',
  ].join('\n');
}

// Which step fixes which check (for "Fix this" on Save & finish).
export const SERVICE_STEP = {
  prereqs: 'mac', github: 'github', cloudflare: 'cloudflare', domain: 'domain', railway: 'railway',
  apple: 'iphone', expo: 'iphone', xcode: 'iphone', email: 'email', emaildomain: 'email', memory: 'finish',
};
export const SERVICE_NAME = {
  prereqs: 'Tools on your Mac', github: 'GitHub', cloudflare: 'Cloudflare', domain: 'Your domain', railway: 'Railway',
  apple: 'App Store Connect key', expo: 'Expo', xcode: 'Xcode', email: 'Email sending', emaildomain: 'Sending email from your domain', memory: 'Claude’s memory',
};

// The records ShipKit adds for sending email from a Cloudflare-run domain, listed on the
// confirmation screen before anything changes. Main enforces the same list
// (src/main/core/email.js EMAIL_RECORDS) and stops if Resend asks for anything else.
// From Resend's docs, 2026-12-07 (resend.com/docs/dashboard/domains/introduction). VERIFY.
export const EMAIL_RECORDS = [
  { name: 'resend._domainkey', type: 'TXT', what: () => 'A signature that shows the emails really come from you', tech: 'DKIM' },
  { name: 'send', type: 'MX', what: (d) => `Where delivery reports come back to, for send.${d} only`, tech: 'MX' },
  { name: 'send', type: 'TXT', what: (d) => `Says Resend may send email for send.${d}`, tech: 'SPF' },
];

// ---------- shell wording ----------
export const CONNECTION_LOST = 'ShipKit lost touch with its helper, so nothing can be saved right now. It’s trying to reconnect — your progress so far is safe.';
export const UNEXPECTED = 'Something unexpected went wrong. Your progress so far is saved.';
export const BROWSER_NOTE = 'This opens in your browser. When you’re done there, come back to ShipKit.';
export const COME_BACK_NOTE = 'When you’ve finished on the page in your browser, come back to this ShipKit window.';
export const JOB_FAILED = 'That didn’t work this time. It’s safe to try again.';
// Under every failure box (jobPanel), and from the second failure of the same job (with a Copy diagnostics button).
export const JOB_UNCHANGED = 'Nothing on your Mac, your website or your email was changed.';
export const JOB_STUCK = 'Still not working? Click Copy diagnostics just below, then paste it into a message to someone who helps you with computers.';
export const LATER_SAVED = 'Saved for later — it’s marked with an amber dot, and ShipKit will bring you back to it.';
export const HELPER_NOTE = 'If you’re stuck, click “Copy diagnostics” and paste it into a message to whoever is helping you. It contains no passwords or keys.';

// "about 1 hour 20 minutes", rounded to 5 minutes. Used everywhere a time is shown.
export function formatMinutes(min) {
  const m = Math.max(5, Math.round(min / 5) * 5);
  if (m < 60) return `about ${m} minutes`;
  const hrs = Math.floor(m / 60), rest = m % 60;
  return `about ${hrs} hour${hrs > 1 ? 's' : ''}${rest ? ` ${rest} minutes` : ''}`;
}
