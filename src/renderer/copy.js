// Shared wording: glossary terms, costs, and labels used by more than one screen.
// Plain words only. Anything marked VERIFY changes over time and must be re-checked
// against the live site before a release (HANDOFF §11) — note the date in docs/DECISIONS.md.

// ---------- glossary ----------
// Use with term(): term(...GLOSSARY.dns) → "DNS (the internet's address book for your domain)".
export const GLOSSARY = {
  terminal: ['Terminal', 'a Mac app where you type commands instead of clicking. You shouldn’t need it — ShipKit does that part'],
  claudeCode: ['Claude Code', 'the version of Claude that can build and change apps on your Mac'],
  github: ['GitHub', 'a website that stores your projects’ code safely, with every version kept'],
  repo: ['repo', 'one project’s folder of code on GitHub'],
  pr: ['pull request', 'a proposed change you can look at before it’s added'],
  cloudflare: ['Cloudflare', 'a company that puts websites on the internet; free for what you’ll need'],
  domain: ['domain', 'a web address you own, like lindaspottery.com'],
  registrar: ['registrar', 'the company you bought your domain from, like GoDaddy or Squarespace'],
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
  shellProfile: ['Terminal settings file', 'a small file that tells new Terminal windows where your tools are'],
};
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
  claude: { what: 'Your Claude plan', price: 'You already pay for this' },
  github: { what: 'GitHub (stores your code)', price: 'Free' },
  cloudflare: { what: 'Cloudflare (puts websites online)', price: 'Free' },
  cloudflareData: { what: 'Cloudflare D1 (saves simple data)', price: 'Free' },
  domainBuy: { what: 'A new domain, bought through Cloudflare', price: 'About $10–15 a year', card: true }, // VERIFY
  domainOwned: { what: 'Your domain', price: 'You already pay for this' },
  railway: { what: 'Railway (servers and databases)', price: 'Free for 30 days, then $0 (sleeps when idle) or $5 a month', note: true }, // VERIFY
  apple: { what: 'Apple Developer Program', price: '$99 a year', card: true }, // VERIFY
  appleLater: { what: 'Apple Developer Program (only when you add iPhone apps)', price: '$99 a year, later' }, // VERIFY
  expo: { what: 'Expo (builds iPhone apps online)', price: 'Free' }, // VERIFY
  xcode: { what: 'Xcode (Apple’s app-making tool)', price: 'Free' },
};
export const MONEY_RULE = 'Only Apple ($99 a year, only for iPhone apps) and buying a new domain (about $10–15 a year) ask for a card. If any other page asks for a card, stop — you don’t need it.'; // VERIFY figures

// ---------- choices ----------
export const REGISTRARS = ['GoDaddy', 'Squarespace', 'Namecheap', 'Porkbun', 'Cloudflare', 'Other'];

export const OWNER = {
  me: { label: 'Just me', hint: 'Apple lists your own name as the seller on the App Store.' },
  mine: { label: 'My own one-person business', hint: 'If it isn’t a registered company, you still sign up with your own name.' },
  company: { label: 'A registered company (LLC, Ltd, Inc…)', hint: 'Apple lists the company as the seller. Needs a free company ID called a D-U-N-S number, which can take several days.' }, // VERIFY wait time
  other: { label: 'Someone else’s business (like the place I work)', hint: 'The owner should sign up so the app is theirs, then add you to their team.' },
};

// Which step fixes which check (for "Fix this" on Save & finish).
export const SERVICE_STEP = {
  prereqs: 'mac', github: 'github', cloudflare: 'cloudflare', domain: 'domain', railway: 'railway',
  apple: 'iphone', expo: 'iphone', xcode: 'iphone', memory: 'finish',
};
export const SERVICE_NAME = {
  prereqs: 'Tools on your Mac', github: 'GitHub', cloudflare: 'Cloudflare', domain: 'Your domain', railway: 'Railway',
  apple: 'App Store Connect key', expo: 'Expo', xcode: 'Xcode', memory: 'Claude’s memory',
};

// ---------- shell wording ----------
export const CONNECTION_LOST = 'ShipKit lost touch with its helper, so nothing can be saved right now. It’s trying to reconnect — your progress so far is safe.';
export const UNEXPECTED = 'Something unexpected went wrong. Your progress so far is saved.';
export const HELPER_NOTE = 'If you’re stuck, click “Copy diagnostics” and paste it into a message to whoever is helping you. It contains no passwords or keys.';

// "about 1 hour 20 minutes", rounded to 5 minutes. Used everywhere a time is shown.
export function formatMinutes(min) {
  const m = Math.max(5, Math.round(min / 5) * 5);
  if (m < 60) return `about ${m} minutes`;
  const hrs = Math.floor(m / 60), rest = m % 60;
  return `about ${hrs} hour${hrs > 1 ? 's' : ''}${rest ? ` ${rest} minutes` : ''}`;
}
