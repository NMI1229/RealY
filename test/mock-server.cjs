#!/usr/bin/env node
// Test stand-in for llama-server: same address, same streaming format, but the texts come from simple rules.
// Lines of real players are neutral placeholders on purpose. Only invented fans get "real" sentences.
'use strict';
const http = require('node:http'), arg = n => process.argv[process.argv.indexOf(n) + 1], key = process.env.LLAMA_API_KEY, port = Number(arg('--port'));
const speed = Number(process.env.MOCK_MS || 14); let count = 0;
const FAN = [
  w => `ok but the ${w} part is what gets me`, w => `${w}? I had to read that twice and I am still not sure you mean it`, w => `someone explain ${w} to me like I am plat 2`,
  w => `my little brother just asked what ${w} means and now we are watching replays`, w => `counterpoint: ${w} is exactly how last season went wrong`, w => `I said this about ${w} in january and nobody listened`,
  w => `if ${w} was a boost pad you would have missed it`, w => `the way you wrote ${w} like it is nothing`, w => `I will believe ${w} once I see it on a saturday`, w => `putting ${w} on the fridge`, w => `my dentist asked about ${w} today, true story`, w => `honestly ${w} deserves a longer explanation than this`, w => `three months ago nobody here talked about ${w}`,
  w => `okay ${w} but where is the replay file`, w => `somebody frame this and send ${w} to the museum`, w => `quietly the funniest thing about ${w} is the timing`, w => `our whole group chat stopped because of ${w}`, w => `give ${w} two weeks and people will copy it`
];
const ANSWER = [w => `fair, ${w} is a better argument than I expected`, w => `${w}? now you are just making my point for me`, w => `alright I will give you ${w}, but only today`, w => `see that is the thing about ${w}, it sounds easy until game five`, w => `honestly did not expect you to answer, ${w} makes sense though`];
const word = (t, i) => { const w = String(t).replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(x => x.length > 3); return (w[i % Math.max(1, w.length)] || 'that').toLowerCase(); };
function reply(body) {
  const user = body.messages.at(-1).content, sys = body.messages[0].content, n = count++;
  if (/^You sort posts/.test(sys)) {
    const post = JSON.parse(user.match(/POST: (".*")$/m)[1]);
    return { gist: post.slice(0, 60), kind: /\?/.test(post) ? 'question' : /win|worlds/i.test(post) ? 'prediction' : /free ?play|scrim|train/i.test(post) ? 'training' : 'random', target: 'nobody', name: (post.match(/@(\w+)/) || [])[1] || '', attack: /trash|washed/i.test(post), praise: /love|best/i.test(post), promise: /we win|will win/i.test(post), sad: false, details: post.split(/[.,?!]/).map(x => x.trim()).filter(Boolean).slice(0, 3) };
  }
  if (/^You are /.test(sys)) { const last = user.match(/THREAD:\n([\s\S]*?)\n\n/)[1].split('\n').at(-1), fan = !/teammate at|pro for|official account/.test(sys); return { reply: fan ? ANSWER[n % ANSWER.length](word(last.replace(/^[^:]*:/, ''), n)) : `[sample answer ${"abcdefghijklmnopqrstuvwxyz"[n % 26]}${n} about ${word(last.replace(/^[^:]*:/, ''), n)}]`, mood: 'warmer' }; }
  const post = (user.match(/POST by @\w+: (".*")/) || [, '""'])[1], about = JSON.parse(post) || (user.match(/WHAT HAPPENED: (.*)/) || [, ''])[1], out = {}; let i = 0;
  for (const m of user.matchAll(/^\d+\. @([\w]+) \((.*)$/gm)) { const pro = /teammate at|pro for|official account/.test(m[2]), w = word(about, n * 3 + i * 2); out[m[1]] = pro ? `[sample line ${"abcdefghijklmnopqrstuvwxyz"[(n * 5 + i) % 26]}${n} about ${w}, ${(i * 7 + n) % 13} words of placeholder text]` : FAN[(n * 3 + i) % FAN.length](w); i++; }
  return out;
}
http.createServer((q, r) => {
  if (q.url === '/health') return r.end('{"status":"ok"}');
  if (q.headers.authorization !== 'Bearer ' + key) { r.statusCode = 401; return r.end('no'); }
  let b = ''; q.on('data', d => b += d); q.on('end', async () => {
    if (q.url === '/tokenize') return r.end('{"tokens":[1,2,3]}');
    const body = JSON.parse(b); if (process.env.MOCK_LOG) require('node:fs').appendFileSync(process.env.MOCK_LOG, JSON.stringify(body.messages.at(-1).content) + '\n');
    if (process.env.MOCK_FAIL === '1') { r.statusCode = 500; return r.end('broken'); }
    const text = JSON.stringify(reply(body)); r.setHeader('Content-Type', 'text/event-stream');
    for (let i = 0; i < text.length; i += 6) { if (r.destroyed) return; r.write('data: ' + JSON.stringify({ choices: [{ delta: { content: text.slice(i, i + 6) } }] }) + '\n\n'); await new Promise(x => setTimeout(x, speed)); }
    r.end('data: [DONE]\n\n');
  });
}).listen(port, '127.0.0.1');
