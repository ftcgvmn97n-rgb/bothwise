// The screen. Text is only ever added as text (never as HTML), so nothing an assistant writes can run.
import { ASSISTANTS, IDS, other, newTurn, close, retrying, lost, turnTexts, toMarkdown, run, keyProblem, askService, listModels, blocks, inline } from './core.js';
import { chats as db, keys, loadSettings, saveSettings, onOtherTab } from './store.js';

const MAX = 20_000;
const $ = id => document.getElementById(id);
const DEFAULTS = { who: 'both', crossCheck: true, combine: true, writer: 'claude', remember: false, models: {} };
const settings = loadSettings(DEFAULTS);
const modelOf = id => settings.models[id] || ASSISTANTS[id].model;
const running = new Map();   // chat id -> AbortController
const opened = new Set();    // turns whose two answers are unfolded
const modelLists = {};
const canHover = matchMedia('(hover: hover)').matches;
let chats = [], selected = null, saving = true;

/** el('p', {class: 'x', onclick: f}, 'text', child…) */
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (typeof v === 'boolean') e.toggleAttribute(k, v);
    else if (v != null) e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(k => k != null && k !== false));
  return e;
}
/** Runs a redraw without losing keyboard focus: back to the same button, or else to the part of the page it was in. */
function keepFocus(draw) {
  const label = e => e.getAttribute('aria-label') ?? e.textContent;
  const was = document.activeElement, home = was?.closest('article, #chats li, #cards section'), name = was && label(was);
  draw();
  if (!home || was.isConnected) return;
  const now = $(home.id);
  const same = was !== home && [...now?.querySelectorAll('button, select, input, summary, [tabindex]') ?? []]
    .find(e => e.tagName === was.tagName && !e.disabled && label(e) === name);
  (same || now)?.focus({ preventScroll: true });
}
function menu(open) {
  if (open === document.body.classList.contains('menu')) return;
  document.body.classList.toggle('menu', open);
  $('main').inert = open;
  $(open ? 'close-menu' : 'open-menu').focus();
}
function notice(text) { $('notice').hidden = !text; $('notice').firstElementChild.textContent = text ?? ''; }

// ---------- Formatted answers ----------

// A button, not a real link, so no browser menu or preview can open the address without asking.
function openLink(url) {
  if (confirm(`Open this link?\n\n${url}`)) window.open(url, '_blank', 'noopener,noreferrer');
}
const spans = nodes => nodes.map(n => typeof n === 'string' ? n
  : n.type === 'a' ? el('button', { class: 'link', role: 'link', title: n.href, onclick: () => openLink(n.href) }, spans(n.kids))
  : el(n.type, {}, spans(n.kids)));

function formatted(text) {
  return el('div', { class: 'text' }, blocks(text).map(b => {
    switch (b.type) {
      case 'heading': return el('h' + Math.min(b.level + 3, 6), { class: 'h' + Math.min(b.level, 3) }, spans(inline(b.text)));
      case 'item': return el('div', { class: `item in${b.indent}` }, el('span', {}, b.marker), el('div', {}, spans(inline(b.text))));
      case 'quote': return el('blockquote', {}, spans(inline(b.text)));
      case 'code': return el('div', { class: 'code' },
        el('div', { class: 'row' }, el('span', {}, b.language || 'code'), copyButton('code', b.text)), el('pre', { tabindex: '0' }, b.text));
      case 'table': return el('div', { class: 'table', tabindex: '0' }, el('table', {}, b.rows.map((row, r) =>
        el('tr', {}, row.map(c => el(r ? 'td' : 'th', {}, spans(inline(c))))))));
      case 'rule': return el('hr');
      default: return el('p', {}, spans(inline(b.text)));
    }
  }));
}
function copyButton(what, text) {
  const b = el('button', { class: 'quiet', 'aria-label': `Copy ${what}`, onclick: async () => {
    try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch { b.textContent = 'Couldn’t copy'; }
    setTimeout(() => { b.textContent = 'Copy'; }, 1500);
  } }, 'Copy');
  return b;
}

// ---------- One question and its answers ----------

const STAGES = { discussing: 'They’re reading each other’s answers…', combining: 'Writing one combined answer…' };

function turnView(turn) {
  const busy = running.has(selected);
  const again = (label = 'Try again', who) => el('button', { class: 'quiet', disabled: busy, onclick: () => retry(turn.id, who) }, label);
  const reply = r => r.ok ? formatted(r.text) : el('p', { class: 'soft' }, r.text + ' ', again());
  const card = a => {
    const { name } = ASSISTANTS[a], answer = turn.answers[a], review = turn.reviews[a];
    return el('section', { class: `card ${a}` },
      el('div', { class: 'row' }, el('h3', {}, name),
        answer?.ok && el('span', {}, again('Ask again', a), copyButton(`${name}’s answer`, answer.text))),
      answer ? reply(answer) : el('p', { class: 'soft' }, 'Thinking…'),
      review && el('div', { class: 'review' }, el('h4', {}, 'After reading the other answer'), reply(review)));
  };
  const pair = el('div', { class: 'pair' }, turn.asked.map(card));
  const query = $('search').value.trim();
  const final = turn.final?.ok && [
    el('section', { class: 'card combined' },
      el('div', { class: 'row' }, el('h3', {}, 'Combined answer'), copyButton('combined answer', turn.final.text)),
      formatted(turn.final.text),
      turn.stale && turn.stage === 'done' && el('p', { class: 'soft' }, 'This was written before the latest comment below. ', again('Write it again'))),
    el('details', {
      open: opened.has(turn.id) || (!!query && matches(turn, query)),
      ontoggle: e => opened[e.currentTarget.open ? 'add' : 'delete'](turn.id),
    }, el('summary', {}, el('i', { class: 'dot openai' }), el('i', { class: 'dot claude' }), 'See what each one said'), pair),
  ];
  return el('article', { id: 't' + turn.id, tabindex: '-1' },
    el('div', { class: 'you' }, el('span', { class: 'unseen' }, 'You: '), turn.message),
    final || pair,
    turn.final && !turn.final.ok && el('p', { class: 'soft' }, `No combined answer: ${turn.final.text} `, again()),
    turn.stage === 'done' && turn.combine && !turn.final && el('p', { class: 'soft' }, 'A combined answer needs both replies. Use “Try again” on the one that’s missing.'),
    turn.stage !== 'done' && el('p', { class: 'soft busy' }, STAGES[turn.stage] ?? (turn.asked.length === 2 ? 'Both are answering…' : 'Answering…')));
}

function welcome() {
  const ideas = ['Help me choose between two laptops for university', 'Explain compound interest with a simple example', 'What are good questions to ask at a flat viewing?'];
  const step = (n, title, text) => el('li', {}, el('b', {}, title), el('span', {}, text));
  return el('div', { class: 'welcome' },
    el('img', { src: 'icon-192.png', width: '88', height: '88', alt: '' }),
    el('h2', {}, 'Ask once. Get two minds on it.'),
    el('p', { class: 'lead' }, 'Two AI assistants answer, read each other’s work, then give you one combined answer.'),
    connected().length
      ? el('div', { class: 'ideas' }, ideas.map(i => el('button', { onclick: () => { $('draft').value = i; drafted(); $('draft').focus(); } }, i)))
      : el('div', { class: 'card combined' }, el('ol', {},
          step(1, 'Get an API key', 'It’s a private code from OpenAI, Anthropic, or both. They bill you directly for what you use.'),
          step(2, 'Connect your accounts', 'Your key stays on this device and goes only to its own company.'),
          step(3, 'Ask anything', 'Your chats are saved on this device only.')),
        el('button', { class: 'primary', onclick: showConnect }, 'Connect your accounts')));
}

// ---------- Drawing ----------

const connected = () => IDS.filter(a => keys.get(a));
const asked = () => connected().filter(a => settings.who === 'both' || settings.who === a);
const current = () => chats.find(c => c.id === selected);
const matches = (turn, q) => turnTexts(turn).some(t => t.toLowerCase().includes(q.toLowerCase()));

function drawList() {
  const q = $('search').value.trim();
  const shown = chats.filter(c => !q || c.title.toLowerCase().includes(q.toLowerCase()) || c.turns.some(t => matches(t, q)))
    .sort((a, b) => b.updated - a.updated);
  keepFocus(() => $('chats').replaceChildren(...shown.map(c => el('li', { id: 'c' + c.id }, el('button', {
    'aria-current': c.id === selected ? 'true' : null, onclick: () => select(c.id),
  }, el('span', {}, c.title), el('small', {}, running.has(c.id) ? 'Working…' : ago(c.updated)))))));
  if (!shown.length) $('chats').append(el('li', { class: 'soft' }, q ? 'No chats match.' : 'Your chats will appear here.'));
}
function ago(time) {
  const f = new Intl.RelativeTimeFormat('en', { numeric: 'auto' }), min = Math.round((time - Date.now()) / 60000);
  return min > -1 ? 'just now' : min > -60 ? f.format(min, 'minute') : min > -1440 ? f.format(Math.round(min / 60), 'hour') : f.format(Math.round(min / 1440), 'day');
}
function drawChat() {
  const chat = current();
  $('title').textContent = chat?.title ?? '';
  $('chat-actions').hidden = !chat;
  keepFocus(() => $('content').replaceChildren(...(chat ? chat.turns.map(turnView) : [welcome()])));
  drawControls();
}
function drawTurn(turn) { keepFocus(() => $('t' + turn.id)?.replaceWith(turnView(turn))); }

function drawControls() {
  const on = connected(), who = asked(), busy = running.has(selected), length = $('draft').value.trim().length;
  $('accounts').textContent = on.length === 2 ? 'Accounts: both connected' : on.length ? `Accounts: ${ASSISTANTS[on[0]].name} connected` : 'Connect your accounts';
  $('options').hidden = !on.length;
  $('draft').placeholder = on.length ? 'Ask anything…' : 'Connect an account to start';
  const onStop = document.activeElement === $('stop');
  $('send').hidden = busy; $('stop').hidden = !busy;
  if (!busy && onStop) $(canHover ? 'draft' : 'scroll').focus();
  $('send').disabled = !saving || !who.length || !length || length > MAX;
  document.querySelector(`[name=who][value=${settings.who}]`).checked = true;
  for (const k of ['crossCheck', 'combine']) { $(k).checked = settings[k]; $(k).disabled = who.length < 2; }
  $('note').textContent = length > MAX ? `That’s too long: ${length.toLocaleString()} of ${MAX.toLocaleString()} characters.`
    : !on.length ? ''
    : !who.length ? `Connect ${ASSISTANTS[settings.who].company} under Accounts to ask it.`
    : settings.who === 'both' && who.length === 1 ? `Only ${ASSISTANTS[who[0]].name} will answer. Connect ${ASSISTANTS[other(who[0])].company} under Accounts to hear from both.`
    : `Your question and recent messages in this chat go to ${who.map(a => ASSISTANTS[a].company).join(' and ')}. AI can be wrong, so check what matters.`;
}
function drafted() {
  const d = $('draft');
  d.style.height = 'auto';
  d.style.height = d.scrollHeight + 'px';
  drawControls();
}
function select(id) {
  selected = id;
  drawList(); drawChat();
  menu(false);
  $('content').lastElementChild?.scrollIntoView({ block: id ? 'end' : 'start' });
}

// ---------- Asking ----------

async function send() {
  if ($('send').disabled || running.has(selected)) return;
  const message = $('draft').value.trim(), usedButton = document.activeElement === $('send');
  const turn = newTurn(message, asked(), settings.crossCheck, settings.combine);
  let chat = current();
  const history = chat ? [...chat.turns] : [];
  const control = new AbortController();
  const isNew = !chat;
  chat ??= { id: crypto.randomUUID(), title: [...message.split('\n')[0]].slice(0, 60).join(''), turns: [] };
  running.set(chat.id, control);   // before the first wait, so a double tap can't send twice
  $('send').disabled = true;
  try {   // nothing is sent if it can't be saved
    const updated = Date.now();
    if (isNew) await db.add({ ...chat, updated, turns: [turn] });
    else if (!await db.change(chat.id, c => { c.turns.push(turn); c.updated = updated; })) {
      await db.add({ ...chat, updated, turns: [...chat.turns, turn] });   // the browser's storage was cleared meanwhile
    }
    chat.updated = updated;
  } catch { running.delete(chat.id); drawControls(); return notice(CANT_SAVE); }
  chat.turns.push(turn);
  if (isNew) chats.push(chat);
  navigator.storage?.persist?.();   // asks the browser not to clear chats by itself
  $('draft').value = '';
  drafted();
  select(chat.id);
  $('t' + turn.id).scrollIntoView();
  if (usedButton) $('stop').focus({ preventScroll: true });
  start(chat, turn, history, control);
}

/** With no assistant named, runs only the steps that failed. */
function retry(turnId, assistant) {
  const chat = current(), i = chat?.turns.findIndex(t => t.id === turnId) ?? -1;
  if (i < 0 || running.has(chat.id)) return;
  const control = new AbortController();
  running.set(chat.id, control);
  start(chat, retrying(chat.turns[i], assistant), chat.turns.slice(0, i), control, chat.turns[i]);
}

async function start(chat, turn, history, control, old) {
  const { signal } = control, id = chat.id;
  const show = t => {
    const now = chats.find(c => c.id === id), i = now?.turns.findIndex(x => x.id === t.id) ?? -1;
    if (i < 0) return;
    now.turns[i] = t;
    if (selected === id) drawTurn(t);
  };
  const ask = (a, prompt) => {
    const key = keys.get(a);
    return key ? askService(a, key, modelOf(a), prompt, signal) : { ok: false, text: `Connect ${ASSISTANTS[a].company} under Accounts first.` };
  };
  drawList(); drawChat();
  $('status').textContent = 'Working on your answer.';
  let done = await run(turn, history, { ask, writer: settings.writer, signal, update: t => { show(t); if (!old) save(id, t); } });
  // While retrying, the old answers stay saved, and they win if the retry failed or was stopped.
  if (old && lost(old, done)) {
    const why = [...Object.values(done.answers), ...Object.values(done.reviews), done.final].find(r => r && !r.ok)?.text ?? '';
    if (!signal.aborted) notice(`That didn’t work, so your earlier answer was kept. ${why}`);
    done = old;
  }
  running.delete(id);
  show(done);
  const better = await save(id, done);
  if (better) show(done = better);
  drawList();
  if (selected === id) drawChat();
  $('status').textContent = signal.aborted ? 'Stopped.' : done.asked.some(a => done.answers[a]?.ok) ? 'Your answer is ready.' : 'No answer this time. You can try again.';
}

const CANT_SAVE = 'This chat couldn’t be saved. Your device may be full, or this browser may block saving.';
/** Never replaces a good answer that another tab saved meanwhile; returns that better version instead. */
async function save(chatId, turn) {
  const copy = structuredClone(turn);
  let better;
  try {
    await db.change(chatId, c => {
      const i = c.turns.findIndex(t => t.id === copy.id);
      if (i >= 0 && lost(c.turns[i], copy)) better = c.turns[i];
      else if (i >= 0) c.turns[i] = copy;
    });
  } catch { notice(CANT_SAVE); }
  return better;
}

// ---------- Connect your accounts ----------

function showConnect() {
  menu(false);
  readSettings();
  $('writer').replaceChildren(...IDS.map(a => el('option', { value: a, selected: settings.writer === a }, ASSISTANTS[a].name)));
  $('cards').replaceChildren(...IDS.map(accountCard));
  $('connect').showModal();
}
/** Another tab may have changed the choices. */
function readSettings() { Object.assign(settings, loadSettings(DEFAULTS)); drawRemember(); }
function drawRemember() {
  $('remember').checked = settings.remember;
  $('remember-note').textContent = settings.remember
    ? 'Keys are saved in this browser until you disconnect. They aren’t locked with a password, so don’t do this on a shared device.'
    : 'You’ll paste your keys again after closing this tab or app. On a shared device, press Disconnect when you finish.';
}
function accountCard(id) {
  const a = ASSISTANTS[id], on = !!keys.get(id);
  const message = el('p', { class: 'soft', role: 'status' });
  const redraw = () => { keepFocus(() => card.replaceWith(accountCard(id))); drawControls(); if (!selected) drawChat(); };
  let body;
  if (on) {
    const choice = el('select', { onchange: e => { settings.models[id] = e.target.value; saveSettings(settings); } });
    const fill = list => choice.replaceChildren(...[...new Set([modelOf(id), ...list])].map(m =>
      el('option', { value: m, selected: m === modelOf(id) }, m === a.model ? `${m} (recommended)` : m)));
    fill(modelLists[id] ?? []);
    if (!modelLists[id]) listModels(id, keys.get(id)).then(l => fill(modelLists[id] = l), e => { message.textContent = e.message; });
    body = [
      el('div', { class: 'row wrap' }, el('label', { class: 'field' }, 'Model ', choice),
        el('button', { onclick: () => { keys.remove(id); delete modelLists[id]; redraw(); } }, 'Disconnect')),
    ];
  } else {
    const input = el('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off', placeholder: 'Paste your key', 'aria-label': `${a.company} API key` });
    const button = el('button', { class: 'primary' }, 'Connect');
    const connect = async () => {
      const key = input.value.trim(), wrong = keyProblem(id, key);
      if (wrong) { message.textContent = wrong; return; }
      button.disabled = true; message.textContent = 'Checking…';
      try {
        modelLists[id] = await listModels(id, key);
        keys.set(id, key, settings.remember);
        redraw();
      } catch (e) { button.disabled = false; message.textContent = e.message; }
    };
    button.addEventListener('click', connect);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') connect(); });
    body = [
      el('div', { class: 'row' }, input, button),
      el('p', { class: 'small' }, el('a', { href: a.keyPage, target: '_blank', rel: 'noopener noreferrer' }, `Get a key from ${a.company}`), '. Checking it is free.'),
    ];
  }
  const card = el('section', { id: 'account-' + id, class: `card ${id}`, tabindex: '-1' },
    el('div', { class: 'row' }, el('h3', {}, a.company, el('small', {}, ` ${a.maker}`)),
      el('span', { class: on ? 'badge on' : 'badge' }, on ? 'Connected' : 'Not connected')),
    ...body, message);
  return card;
}

// ---------- Buttons ----------

$('send').onclick = send;
$('stop').onclick = () => running.get(selected)?.abort();
$('draft').oninput = drafted;
$('draft').onkeydown = e => {   // on phones, Return starts a new line
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229 && canHover) { e.preventDefault(); send(); }
};
$('new-chat').onclick = () => { $('search').value = ''; select(null); $('draft').focus(); };
$('search').oninput = () => { drawList(); if (selected) drawChat(); };
$('open-menu').onclick = () => menu(true);
$('close-menu').onclick = $('shade').onclick = () => menu(false);
$('sidebar').onkeydown = e => { if (e.key === 'Escape') menu(false); };
matchMedia('(max-width: 760px)').onchange = () => menu(false);
$('notice').querySelector('button').onclick = () => notice();
$('accounts').onclick = showConnect;
$('close-connect').onclick = $('done').onclick = () => $('connect').close();
$('connect').onclose = () => { if (document.activeElement === document.body) $(canHover ? 'draft' : 'scroll').focus(); };
$('options').onchange = e => {
  if (e.target.name === 'who') settings.who = e.target.value; else settings[e.target.id] = e.target.checked;
  saveSettings(settings); drawControls();
};
$('writer').onchange = e => { settings.writer = e.target.value; saveSettings(settings); };
$('remember').onchange = e => {
  settings.remember = e.target.checked;
  saveSettings(settings);
  for (const a of connected()) keys.set(a, keys.get(a), settings.remember);
  drawRemember();
};
$('rename').onclick = async () => {
  const chat = current(), title = prompt('Name this chat', chat.title)?.trim().slice(0, 100);
  if (!title) return;
  try { await db.change(chat.id, c => { c.title = title; }); } catch { return notice(CANT_SAVE); }
  chat.title = title;
  $('title').textContent = title; drawList();
};
$('delete').onclick = async () => {
  const chat = current();
  if (!confirm(`Delete “${chat.title}”? This can’t be undone.`)) return;
  running.get(chat.id)?.abort();
  try { await db.remove(chat.id); } catch { return notice('This chat couldn’t be deleted. Try again.'); }
  chats = chats.filter(c => c !== chat);
  select(null);
};
$('export').onclick = async () => {
  const chat = current(), name = chat.title.replace(/[\\/:*?"<>|\n]/g, '-') + '.md';
  const file = new File([toMarkdown(chat)], name, { type: 'text/markdown' });
  if (!canHover && navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch(() => {});
  const url = URL.createObjectURL(file);
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

// ---------- Start ----------

async function load() {
  const known = new Set(chats.map(c => c.id));
  const saved = await db.all(), kept = new Set(saved.map(c => c.id));
  for (const [id, control] of running) if (known.has(id) && !kept.has(id)) control.abort();   // deleted in another tab
  // A chat being answered in this tab is newer here than on disk.
  const fresh = chats.filter(c => !known.has(c.id) && !kept.has(c.id));
  chats = saved.map(c => running.has(c.id) ? chats.find(x => x.id === c.id) ?? c
    : { ...c, turns: c.turns.map(t => close(t, 'This was still being answered when the app closed, or it’s running in another tab.')) }).concat(fresh);
  if (selected && !current()) selected = null;
}

if (window.top !== window) {   // another site must not be able to wrap this page and trick people into pasting keys
  document.body.replaceChildren('Bothwise can’t run inside another website. Open it directly.');
} else {
  try { await load(); } catch { saving = false; notice('This browser won’t let Bothwise save chats, so it can’t be used here. Try a normal (not private) window.'); }
  select(connected().length ? [...chats].sort((a, b) => b.updated - a.updated)[0]?.id ?? null : null);
  drafted();
  onOtherTab(async () => { try { await load(); drawList(); if (!running.has(selected)) drawChat(); } catch { /* the next save reports it */ } });
  window.addEventListener('storage', () => { readSettings(); drawControls(); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
