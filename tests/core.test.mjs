// Run with: node --test tests/core.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newTurn, close, retrying, lost, run, keyProblem, askService, listModels, blocks, inline, toMarkdown } from '../docs/core.js';

const good = text => ({ ok: true, text }), bad = text => ({ ok: false, text });
const both = ['openai', 'claude'];
const go = (turn, ask, { history = [], control = new AbortController(), update = () => {} } = {}) =>
  run(turn, history, { ask, writer: 'claude', signal: control.signal, update });

test('both answer, discuss and combine in five requests', async () => {
  const calls = [];
  const t = await go(newTurn('Q?', both, true, true), async (a, p) => { calls.push([a, p]); return good(`${a} ${calls.length}`); });
  assert.equal(calls.length, 5);
  assert.equal(calls[4][0], 'claude');
  assert.ok(t.final.ok && t.reviews.openai.ok && t.stage === 'done');
  const data = JSON.parse(calls[4][1].user);
  assert.deepEqual(Object.keys(data.first_answers), ['OpenAI', 'Claude']);
  assert.ok(data.comments_after_reading_each_other.OpenAI);
});

test('one failed answer stops the later steps, and a retry runs only what is missing', async () => {
  let t = await go(newTurn('Q?', both, true, true), async a => a === 'claude' ? bad('down') : good('A'));
  assert.equal(t.final, null);
  const calls = [];
  t = await go(retrying(t), async (a, p) => { calls.push(a); return good('B'); });
  assert.equal(calls.length, 4);
  assert.equal(t.answers.openai.text, 'A');
  assert.ok(t.final.ok);
});

test('asking just one sends one request', async () => {
  let n = 0;
  await go(newTurn('Q?', ['openai'], true, true), async () => { n++; return good('x'); });
  assert.equal(n, 1);
});

test('stop keeps finished answers and marks the rest', async () => {
  const control = new AbortController();
  const t = await go(newTurn('Q?', both, true, true), a => a === 'openai' ? good('A')
    : new Promise(r => setTimeout(() => { control.abort(); r(bad('Stopped.')); }, 5)), { control });
  assert.ok(t.answers.openai.ok);
  assert.equal(t.answers.claude.text, 'Stopped.');
  assert.equal(t.stage, 'done');
});

test('a retry that loses an answer, a comment or the combined answer is noticed', async () => {
  const old = await go(newTurn('Q?', both, true, true), async () => good('old'));
  const before = structuredClone(old);
  const onlyAnswers = await go(retrying(old, 'claude'), async (a, p) => p.system.includes('Answer the question') ? good('new') : bad('down'));
  assert.ok(lost(old, onlyAnswers));
  assert.deepEqual(old, before);   // the original is never touched
  assert.ok(!lost(old, await go(retrying(old, 'claude'), async () => good('new'))));
});

test('a late comment rewrites the combined answer, and a failed rewrite is flagged', async () => {
  const first = await go(newTurn('Q?', both, true, true), async (a, p) =>
    a === 'claude' && p.system.includes('Both assistants have answered') ? bad('down') : good('old'));
  assert.ok(first.final.ok);
  const fixed = await go(retrying(first), async () => good('new'));
  assert.equal(fixed.final.text, 'new');
  assert.ok(!fixed.stale);
  const stuck = await go(retrying(first), async (a, p) => p.system.includes('single best answer') ? bad('down') : good('new'));
  assert.equal(stuck.final.text, 'old');
  assert.ok(stuck.stale);
});

test('an unfinished turn is closed when the app opens again', () => {
  const t = close(newTurn('Q?', both, true, true), 'closed');
  assert.equal(t.answers.claude.text, 'closed');
  assert.equal(t.stage, 'done');
});

test('a key in the wrong box is caught', () => {
  assert.match(keyProblem('openai', 'sk-ant-abc'), /Anthropic/);
  assert.match(keyProblem('claude', 'sk-proj-abc'), /sk-ant-/);
  assert.ok(keyProblem('openai', 'sk abc') && keyProblem('claude', ''));
  assert.equal(keyProblem('openai', 'sk-proj-abc'), null);
  assert.equal(keyProblem('claude', 'sk-ant-abc'), null);
});

async function withFetch(fake, work) {
  const real = globalThis.fetch;
  globalThis.fetch = fake;
  try { return await work(); } finally { globalThis.fetch = real; }
}
const answer = (status, body) => async () => new Response(JSON.stringify(body), { status });

test('each key goes only to its own company, and redirects are refused', async () => {
  const seen = [];
  const fake = async (url, o) => { seen.push([url, o]); return new Response('{}'); };
  await withFetch(fake, async () => {
    await askService('openai', 'KEY-O', 'm', { system: 's', user: 'u' });
    await askService('claude', 'KEY-C', 'm', { system: 's', user: 'u' });
  });
  assert.deepEqual(seen.map(([u, o]) => [u, o.headers.Authorization]),
    [['https://api.openai.com/v1/responses', 'Bearer KEY-O'], ['https://api.anthropic.com/v1/messages', 'Bearer KEY-C']]);
  assert.ok(seen.every(([, o]) => o.redirect === 'error' && o.credentials === 'omit'));
  assert.equal(JSON.parse(seen[0][1].body).store, false);
});

test('answers, refusals and cut-off answers are read', async () => {
  const ask = (id, body) => withFetch(answer(200, body), () => askService(id, 'k', 'm', { system: '', user: '' }));
  const text = t => ({ status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: t }] }] });
  assert.equal((await ask('openai', text('hi'))).text, 'hi');
  assert.match((await ask('openai', { ...text('hi'), status: 'incomplete' })).text, /cut off/);
  assert.equal((await ask('claude', { stop_reason: 'end_turn', content: [{ type: 'thinking' }, { type: 'text', text: 'yo' }] })).text, 'yo');
  assert.equal((await ask('claude', { stop_reason: 'refusal', content: [] })).ok, false);
});

test('errors are plain and never repeat the key', async () => {
  const fail = (status, message) => withFetch(answer(status, { error: { message } }), () => askService('openai', 'sk-secret', 'm', {}));
  const r = await fail(401, 'Incorrect API key provided: sk-secret');
  assert.ok(!r.ok && !r.text.includes('sk-secret'));
  assert.match((await fail(429, 'You exceeded your current quota')).text, /out of credit/);
  assert.match((await fail(429, 'slow down')).text, /Wait a minute/);
  await assert.rejects(withFetch(async () => { throw new TypeError('x'); }, () => listModels('claude', 'k')), /Couldn’t reach Anthropic/);
});

test('only chat models are offered', async () => {
  const data = ['gpt-6.2-sol', 'gpt-image-2', 'gpt-realtime', 'whisper-1'].map(id => ({ id }));
  assert.deepEqual(await withFetch(answer(200, { data }), () => listModels('openai', 'k')), ['gpt-6.2-sol']);
});

test('Markdown is read, and HTML stays text', () => {
  const b = blocks('# Hi\n\nOne\ntwo\n\n- a\n  - b\n1. c\n\n> q\n> r\n\n```py\nx = 1\n\n# no\n```\n\n| A | B |\n|---|:-:|\n| 1 | a\\|b |\n\n---\n<img src=x onerror=alert(1)>');
  assert.deepEqual(b.map(x => x.type), ['heading', 'paragraph', 'item', 'item', 'item', 'quote', 'code', 'table', 'rule', 'paragraph']);
  assert.equal(b[3].indent, 1);
  assert.equal(b[6].text, 'x = 1\n\n# no');
  assert.deepEqual(b[7].rows, [['A', 'B'], ['1', 'a|b']]);
  assert.deepEqual(inline(b[9].text), ['<img src=x onerror=alert(1)>']);
  assert.deepEqual(blocks('```\nunfinished').map(x => x.text), ['unfinished']);
});

test('inline text: links are web only, images become words', () => {
  assert.deepEqual(inline('a **b *c*** `**d**` 2*3*4 snake_case_x'),
    ['a ', { type: 'strong', kids: ['b ', { type: 'em', kids: ['c'] }] }, ' ', { type: 'code', kids: ['**d**'] }, ' 2*3*4 snake_case_x']);
  assert.deepEqual(inline('![pic](https://x.test/a.png)'), ['pic']);
  assert.deepEqual(inline('[x](javascript:alert(1))'), ['x']);
  assert.deepEqual(inline('[x](https://a.test/b_(c))'), [{ type: 'a', href: 'https://a.test/b_(c)', kids: ['x'] }]);
  assert.deepEqual(inline('\\*no\\*').join(''), '*no*');
});

test('strange long answers do not freeze the page', () => {
  const start = Date.now();
  for (const s of ['**a ', '[', '`', '*a', '_a ', '[a](', '\\', '| ', '> ', '#']) { const long = s.repeat(20000); blocks(long).forEach(b => b.text && inline(b.text)); }
  assert.ok(Date.now() - start < 3000, `${Date.now() - start} ms`);
});

test('a huge table stays text instead of freezing the page', () => {
  const wide = '|a'.repeat(2500), divider = '|-'.repeat(2500);
  assert.ok(blocks([wide, divider, ...Array(2500).fill('|')].join('\n')).every(b => b.type !== 'table'));
  const long = ['|a'.repeat(50), '|-'.repeat(50), ...Array(9000).fill('|')].join('\n');
  const cells = blocks([long, long, long].join('\n\n')).filter(b => b.type === 'table').flatMap(b => b.rows).length * 50;
  assert.ok(cells < 12_000, `${cells} cells`);
});

test('export contains every part', async () => {
  const t = await go(newTurn('Q?', both, true, true), async a => good(`from ${a}`));
  const md = toMarkdown({ title: 'T', turns: [t] });
  for (const s of ['# T', '## You\n\nQ?', '### Claude, after reading', '### Combined answer']) assert.ok(md.includes(s));
});

test('the page never inserts text as HTML, and may contact only the two services', () => {
  const read = f => readFileSync(new URL(`../docs/${f}`, import.meta.url), 'utf8');
  assert.doesNotMatch(read('app.js'), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/);
  assert.match(read('index.html'), /default-src 'none'.*connect-src https:\/\/api\.openai\.com https:\/\/api\.anthropic\.com;/);
});
