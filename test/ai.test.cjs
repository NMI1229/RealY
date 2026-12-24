'use strict';
const assert = require('node:assert/strict'); const test = require('node:test'); const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http'), crypto = require('node:crypto');
const { createAI } = require('../src/ai.js');
const RT = process.env.REALY_RT || 'none'; // folder with the engine and a tiny model, only for the two tests that need them
const make = (over = {}) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'realy-')); const logs = [], seen = []; const ai = createAI({ fs, path, os, cp: require('node:child_process'), crypto, zlib: require('node:zlib'), net: require('node:net'), fetch, platform: process.platform, dir, log: m => logs.push(m), onStatus: s => seen.push(s.phase), ...over }); return { ai, dir, logs, seen }; };

test('unpacks the official Windows engine', { skip: !fs.existsSync(RT + '/llama-b13331-bin-win-vulkan-x64.zip') }, () => {
  const { ai, dir } = make(); const n = ai._unzip(RT + '/llama-b13331-bin-win-vulkan-x64.zip', dir, f => /\.dll$/i.test(f) || /^llama-server\.exe$/i.test(f) || /^licen[sc]e/i.test(f));
  const files = fs.readdirSync(dir); for (const f of ['llama-server.exe', 'llama-server-impl.dll', 'llama.dll', 'ggml-vulkan.dll', 'ggml-base.dll', 'ggml-cpu-haswell.dll']) assert.ok(files.includes(f), f);
  assert.equal(fs.readFileSync(path.join(dir, 'llama-server.exe')).subarray(0, 2).toString(), 'MZ'); assert.ok(n >= 18, String(n));
});

test('downloads survive a cut connection and reject damaged files', async () => {
  const body = crypto.randomBytes(3_000_000), sha = crypto.createHash('sha256').update(body).digest('hex'); let hits = 0;
  const srv = http.createServer((q, r) => { hits++; const m = /bytes=(\d+)-/.exec(q.headers.range || ''); const at = m ? Number(m[1]) : 0;
    if (at >= body.length) { r.statusCode = 416; return r.end(); } r.writeHead(m ? 206 : 200, { 'content-length': body.length - at }); if (hits === 1) { r.write(body.subarray(0, 1_000_000)); setTimeout(() => r.destroy(), 60); } else r.end(body.subarray(at)); });
  await new Promise(r => srv.listen(0, r)); const url = `http://127.0.0.1:${srv.address().port}/f`; const { ai, dir, logs, seen } = make(); const f = path.join(dir, 'm', 'x.bin');
  await ai._fetchFile(url, f, sha, 'model', new AbortController().signal); assert.ok(fs.readFileSync(f).equals(body)); assert.ok(hits >= 2, 'resumed'); assert.ok(seen.includes('downloading') && seen.includes('checking')); assert.ok(!fs.existsSync(f + '.part'));
  const bad = path.join(dir, 'bad.bin'); const stop = new AbortController(); setTimeout(() => stop.abort(), 5200); await assert.rejects(ai._fetchFile(url, bad, 'f'.repeat(64), 'model', stop.signal), /damaged|cancelled/); assert.ok(!fs.existsSync(bad), 'a wrong file never gets its real name');
  srv.close(); srv.closeAllConnections();
});

test('runs a real model, streams JSON, pauses and comes back', { skip: !fs.existsSync(RT + '/linux/llama-b13331/llama-server') }, async () => {
  const { ai, seen } = make({ test: { server: RT + '/linux/llama-b13331/llama-server', model: RT + '/smol/llm_smollm2/SmolLM2-135M-Instruct.Q4_1.gguf' } });
  try {
    assert.equal(ai.pickInstalled('gemma'), 'gemma'); let steps = 0;
    const schema = { type: 'object', additionalProperties: false, required: ['b', 'a'], properties: { b: { type: 'string', minLength: 3, maxLength: 40 }, a: { type: 'string', minLength: 3, maxLength: 40 } } };
    const t = await ai.chat({ messages: [{ role: 'user', content: 'Say two things.' }], schema, strict: true, maxTokens: 400, onText: () => steps++ }); const o = JSON.parse(t); assert.deepEqual(Object.keys(o), ['b', 'a']); assert.ok(steps > 5);
    ai.hold(true); assert.equal(ai.ready(), false); await assert.rejects(ai.chat({ messages: [{ role: 'user', content: 'x' }] }), /paused/); ai.hold(false); assert.ok(ai.ready());
    const again = await ai.json({ messages: [{ role: 'user', content: 'Say two things.' }], schema, maxTokens: 400 }); assert.ok(again && again.a); assert.ok(seen.includes('starting') && seen.includes('ready'));
    const stop = new AbortController(); setTimeout(() => stop.abort(), 30); await assert.rejects(ai.chat({ messages: [{ role: 'user', content: 'Write a very long story.' }], maxTokens: 900, signal: stop.signal }));
  } finally { ai.close(); }
});
