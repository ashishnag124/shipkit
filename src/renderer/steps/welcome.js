// Step 1: name, how much to explain (changes how much the app explains), one time estimate, money.
import { h, para, textField, choice, callout, details } from '../ui.js';
import { GLOSSARY, GLOSSARY_ORDER, MONEY_RULE } from '../copy.js';

const st = (view) => (view && view.state) || {};
const NAME_MSG = 'Please type your first name here.';
const LEVEL_MSG = 'Please choose one of these two.';

export default {
  id: 'welcome',
  title: 'Welcome',
  applies() { return true; },
  service: null,
  minutes() { return 2; },
  showsTime: true,     // the estimate is in the body, so the shell doesn't repeat it
  inlineReason: true,  // the shell passes the gate message back as ctx.reason, shown by the field

  render(ctx) {
    const s = st(ctx.view);
    const est = ctx.estimate();
    const chosen = !!((s.plans || {}).data);
    const reason = ctx.reason;

    const errLine = (id, text) => para({ class: 'sk-err', id, role: 'alert' }, text);
    const nameField = textField({
      name: 'name', label: 'Your first name', value: s.name || '', placeholder: 'e.g. Linda',
      hint: 'Claude will use it to greet you.',
      onchange: async (v) => { if (v !== (s.name || '')) { await ctx.patch({ name: v }); if (reason === NAME_MSG && v) ctx.rerender(); } },
    });
    if (reason === NAME_MSG) {
      const input = nameField.querySelector('input');
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', 'name-err');
      nameField.append(errLine('name-err', NAME_MSG));
    }

    const levelChoice = choice({
      name: 'level', label: 'How much should ShipKit explain?', value: s.level,
      options: [
        { value: 'new', label: 'Walk me through everything', hint: 'Explains each new word the first time it comes up, and shows every click.' },
        { value: 'comfortable', label: 'Keep it short', hint: 'Fewer words on each screen. I’ll open the extra help if I need it.' },
      ],
      onchange: async (v) => { await ctx.patch({ level: v }); ctx.rerender(); },
    });
    if (reason === LEVEL_MSG) {
      const first = levelChoice.querySelector('input');
      if (first) first.setAttribute('aria-invalid', 'true');
      levelChoice.append(errLine('level-err', LEVEL_MSG));
    }

    const glossary = h('ul', { class: 'glossary' }, GLOSSARY_ORDER.map((k) => h('li', null, h('b', null, GLOSSARY[k][0]), h('span', { class: 'glossary-def' }, ` — ${GLOSSARY[k][1]}.`))));

    return h('div', null,
      para({ class: 'lede' },
        'ShipKit gets this Mac ready so Claude can build websites and apps for you and put them online. It installs a few free tools, helps you connect a few accounts, checks each one really works, and then tells Claude about it — so you never have to set this up again.'),

      nameField,
      levelChoice,

      callout('info', 'How long this takes',
        para(chosen
          ? `${cap(est.text)} of clicking for the choices you made. You can stop at any time — ShipKit remembers where you were.`
          : `${cap(est.text)} of clicking for a simple website setup. iPhone apps add more, partly waiting for Apple. The next screen shows the time for your own choices. You can stop at any time — ShipKit remembers where you were.`)),

      callout('money', 'About money', para('Most of this is free. ' + MONEY_RULE)),

      details('Words you’ll see', { open: false }, glossary),
    );
  },

  canContinue(view) {
    const s = st(view);
    if (!s.name || !String(s.name).trim()) return NAME_MSG;
    if (!s.level) return LEVEL_MSG;
    return true;
  },
};

function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
