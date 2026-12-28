// Opens the app with two pretend services, so it can be tried without keys or cost: node tests/try-it.mjs
// Connect with any made-up key (Anthropic's must start with sk-ant-). "badkey" in a key is refused.
// A question containing "fail" makes the Claude side fail.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const PORT = 8898, here = `http://127.0.0.1:${PORT}`;
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', webmanifest: 'application/manifest+json', json: 'application/json' };
const wait = ms => new Promise(r => setTimeout(r, ms));

createServer(async (req, res) => {
  const path = new URL(req.url, here).pathname;
  const json = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
  const [, company, rest] = path.match(/^\/pretend-(openai|claude)(\/.*)/) ?? [];
  if (company) {
    if (req.headers.authorization?.includes('badkey')) return json(401, { error: { message: 'bad key' } });
    if (rest === '/v1/models') return json(200, { data: ['gpt-6.2-sol', 'gpt-6-luna', 'claude-sonnet-5-6', 'claude-haiku-5-5'].map(id => ({ id })) });
    let body = '';
    for await (const part of req) body += part;
    const ask = JSON.parse(body), system = ask.instructions ?? ask.system, user = JSON.parse(ask.input ?? ask.messages[0].content);
    console.log(company, '|', system.split('\n').at(-1).slice(0, 34), '| earlier turns:', user.earlier_conversation.length);
    await wait(company === 'openai' ? 1000 : 1800);
    if (company === 'claude' && user.question.includes('fail')) return json(500, { error: { message: 'pretend failure' } });
    const text = `**Pretend ${company} reply** to: ${user.question}\n\n- [a link](https://example.com/)\n- ![a picture](https://example.com/x.png)\n- <b>not bold</b>`;
    return json(200, company === 'openai'
      ? { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text }] }] }
      : { stop_reason: 'end_turn', content: [{ type: 'text', text }] });
  }
  try {
    const name = path === '/' ? 'index.html' : path.slice(1);
    if (!/^[\w-]+\.\w+$/.test(name)) throw 0;
    let file = await readFile(new URL(name === 'sample-chats.json' ? name : `../docs/${name}`, import.meta.url));
    // Only here, never in the released files: point the app at the pretend services.
    if (/^(index\.html|core\.js)$/.test(name)) file = file.toString().replace('https://api.openai.com', `${here}/pretend-openai`).replace('https://api.anthropic.com', `${here}/pretend-claude`)
      .replace(/connect-src [^;]+/, `connect-src ${here}`);
    res.writeHead(200, { 'Content-Type': TYPES[name.split('.')[1]] ?? 'text/plain', 'Cache-Control': 'no-store' }).end(file);
  } catch { res.writeHead(404).end(); }
}).listen(PORT, '127.0.0.1', () => console.log(`Open ${here}`));
