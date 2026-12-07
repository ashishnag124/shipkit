// Step: Railway — honest trial explanation, account via GitHub, connect this Mac
// (railway login as a job), plan picker, calendar reminder for trial day 25.
import { h, para, term, callout, choice, textField, jobPanel, externalLink } from '../ui.js';
import { st, isVerified, counter, part, trouble, terminalLine, asyncButton, today } from './_shared.js';

let dateErr = '';

function connected(view) {
  const job = view.jobs && view.jobs['login-railway'];
  return isVerified(view, 'railway') || (job && job.state === 'done');
}

function addDays(iso, days) {
  const t = new Date(`${iso}T12:00:00`);
  if (isNaN(t)) return '';
  t.setDate(t.getDate() + days);
  return t.toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
}

export default {
  id: 'railway',
  title: 'Railway',
  applies(view) { return ((st(view).plans || {}).data) === 'railway'; },
  service: 'railway',
  minutes(view) { return isVerified(view, 'railway') ? 0 : 10; },

  render(ctx) {
    const { view } = ctx;
    const rw = st(view).railway || {};
    const isOn = connected(view);
    const n = counter();
    const body = [
      h('p', null, term('Railway', 'A service that runs the parts of an app that aren\'t just web pages.'),
        ' runs the behind-the-scenes part of your apps: a ', term('server', 'A computer that is always on, answering your app\'s requests.'),
        ' and a ', term('database', 'Where your app keeps its information, like orders or sign-ups.'), '.'),
      callout('money', h('b', null, 'Cost — please read. '),
        'New accounts get a 30-day free trial with a small credit, and no card. ',
        h('b', null, 'When the trial ends, your apps stop'), ' until you pick a plan: ',
        h('b', null, 'Free'), ' ($0 — apps sleep when nobody is using them) or ', h('b', null, 'Hobby'),
        ' ($5 a month — always on, includes $5 of use). Nothing is charged automatically. Current prices: ',
        externalLink('railway.com/pricing', 'https://railway.com/pricing'), '.'),
    ];

    body.push(part('Make your account', isOn, ...(isOn ? [para('Done.')] : [n.list([
      h('span', null, 'Go to ', externalLink('railway.com', 'https://railway.com'), ' → ', h('b', null, 'Sign in'), ' → ', h('b', null, 'Continue with GitHub'), ', and approve. Accept the terms.'),
      'If you see a **Limited Trial** banner, follow its link to verify your account.',
    ])])));

    body.push(part('Connect this Mac to Railway', isOn,
      ...(isOn ? [para(rw.email ? `Connected as ${rw.email}.` : 'Connected.')] : [n.list([
        'Click **Connect Railway** below. Your browser opens Railway.',
        'Click **Authorize**, then come back. This page notices by itself when you\'re done.',
      ])]),
      jobPanel({
        key: 'login-railway',
        start: (opts) => ctx.call('login.start', { service: 'railway', ...(opts || {}) }),
        labels: { start: 'Connect Railway', running: 'Waiting for you to approve in your browser…', done: 'Railway is connected', failed: 'Railway didn\'t connect', site: 'Railway', retry: 'Try again' },
        bigCode: true,
        onDone: async () => { await ctx.refresh(); ctx.rerender(); },
      }),
      isOn ? '' : trouble(ctx, 'Having trouble?',
        para('You can connect from Terminal instead (Terminal is the Mac\'s app for typing commands).'),
        terminalLine('railway login', 'Press Return to open your browser, click Authorize, then come back and press Continue.'),
        para('If the browser part never finishes, use this line instead — it shows a code and a link to type it at:'),
        terminalLine('railway login --browserless', null, { intro: false })),
    ));

    const plan = rw.plan || null;
    body.push(part('Which plan are you on?', !!plan,
      para('This only tells Claude which plan you have, so it can warn you before anything would cost money. You choose and change plans on Railway\'s website.'),
      choice({
        name: 'railway-plan', value: plan,
        options: [
          { value: 'Trial', label: 'Trial', hint: 'The first 30 days' },
          { value: 'Free', label: 'Free', hint: '$0 — apps sleep when idle' },
          { value: 'Hobby', label: 'Hobby', hint: '$5 a month — always on' },
        ],
        onchange: async (v) => {
          const patch = { plan: v };
          if (v === 'Trial' && !rw.trialStarted) patch.trialStarted = today();
          await ctx.patch({ railway: patch });
          ctx.rerender();
        },
      })));

    if (plan === 'Trial') {
      const started = rw.trialStarted || today();
      body.push(part('Don\'t get caught out on day 30', false,
        textField({
          label: 'The day your trial started', value: started, placeholder: 'YYYY-MM-DD',
          hint: 'Usually the day you made your Railway account.',
          onchange: async (v) => {
            const s = String(v || '').trim();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(new Date(s))) { dateErr = 'Use the form 2026-12-06 (year-month-day).'; ctx.rerender(); return; }
            dateErr = '';
            await ctx.patch({ railway: { trialStarted: s } });
            ctx.rerender();
          },
        }),
        dateErr ? callout('warning', dateErr) : '',
        para(`Your trial ends around ${addDays(started, 30)}. A reminder on ${addDays(started, 25)} gives you time to pick Free or Hobby.`),
        asyncButton('Add a reminder to my calendar', async (out) => {
          await ctx.call('calendar.railwayReminder');
          out.replaceChildren(callout('success', 'The reminder opened in your Calendar app. If Calendar asks, confirm it there to add it.'));
        }, { busyLabel: 'Making the reminder…' })));
    }
    return h('div', { class: 'sk-step' }, ...body);
  },
};
