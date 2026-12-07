// Step 1: name, comfort level (changes how much the app explains), one time estimate, money.
import { h, para, textField, choice, callout, details, term } from '../ui.js';
import { GLOSSARY, GLOSSARY_ORDER, MONEY_RULE } from '../copy.js';

const st = (view) => (view && view.state) || {};

export default {
  id: 'welcome',
  title: 'Welcome',
  applies() { return true; },
  service: null,
  minutes() { return 2; },

  render(ctx) {
    const s = st(ctx.view);
    const est = ctx.estimate();
    const glossary = h('ul', { class: 'glossary' }, GLOSSARY_ORDER.map((k) => h('li', null, h('b', null, GLOSSARY[k][0]), h('span', { class: 'glossary-def' }, ` — ${GLOSSARY[k][1]}.`))));

    return h('div', null,
      para({ class: 'lede' },
        'ShipKit gets this Mac ready so ', term(...GLOSSARY.claudeCode),
        ' can build websites and apps for you, put them online, and share them. It installs a few free tools, helps you open and connect a few accounts, checks each one really works, and then tells Claude about it — so you never have to set this up again.'),

      textField({
        name: 'name', label: 'Your first name', value: s.name || '', placeholder: 'e.g. Linda',
        hint: 'Claude will use it to greet you.',
        onchange: async (v) => { if (v !== (s.name || '')) await ctx.patch({ name: v }); },
      }),

      choice({
        name: 'level', label: 'How much should ShipKit explain?', value: s.level,
        options: [
          { value: 'new', label: 'Explain everything', hint: 'I’m new to this. Tell me what each word means and show every step.' },
          { value: 'comfortable', label: 'I’m comfortable', hint: 'I’ve used Terminal before. Keep it short; I’ll open the extra help when I need it.' },
        ],
        onchange: async (v) => { await ctx.patch({ level: v }); ctx.rerender(); },
      }),

      callout('info', 'How long this takes',
        para(`${cap(est.text)} of clicking for the choices you make on the next screen. This updates as you choose. You can stop at any time — ShipKit remembers where you were.`),
        para('Two things involve waiting for someone else (Apple’s approval for iPhone apps, and moving a domain), so ShipKit starts those early.')),

      callout('money', 'About money', para('Most of this is free. ' + MONEY_RULE)),

      ctx.level === 'new'
        ? h('div', null, h('h3', null, 'Words you’ll see'), glossary)
        : details('Words you’ll see', { open: false }, glossary),
    );
  },

  canContinue(view) {
    const s = st(view);
    if (!s.name || !String(s.name).trim()) return 'Please type your first name above.';
    if (!s.level) return 'Please choose how much ShipKit should explain.';
    return true;
  },
};

function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
