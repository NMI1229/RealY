// RealY AI: downloads a small model once, runs it on this PC, answers requests. Nothing you write leaves the computer.
// Runs in the Hub's main process. The engine is llama.cpp (MIT), started as a separate program that only this PC can reach.
function createAI(env) {
  'use strict';
  const { fs, path, os, cp, crypto, zlib, net, dir, log } = env;
  const get = env.fetch;               // Electron's own fetch, so it follows the system's proxy settings
  const win = env.platform === 'win32';

  const RUNTIME = {
    tag: 'b13331',
    win32: { file: 'llama-b13331-bin-win-vulkan-x64.zip', size: 30545125, sha: 'b57f05cb6a60f286764aeb308232b0afa639eac00a1d446a2bc3c8c9b5af49d7' }
  };
  const HF = 'https://huggingface.co/';
  const MODELS = {
    gemma: { // Google's own compressed versions, trained to stay sharp at this size
      name: 'Gemma 4 E4B', note: 'Best writing. Made for 8 GB graphics cards.', license: 'Apache 2.0', by: 'Google',
      repo: 'google/gemma-4-E4B-it-qat-q4_0-gguf', rev: '4b4a2c1d584be7264f87aac328a1bc739ce81b6c', file: 'gemma-4-E4B_q4_0-it.gguf', gb: 5.2,
      sha: '676c35070db6dbe52f93e9c864ee0fba4eddea94b9c875d9cb10daff453fbaee', sampling: { temperature: 1.0, top_p: 0.95, top_k: 64, min_p: 0.02 }
    },
    small: {
      name: 'Gemma 4 E2B', note: 'Lighter and about twice as fast, simpler jokes. For 4 to 6 GB cards or slower PCs.', license: 'Apache 2.0', by: 'Google',
      repo: 'google/gemma-4-E2B-it-qat-q4_0-gguf', rev: '675cff42a74c774d6cb76f76d8eacb49b48c9b93', file: 'gemma-4-E2B_q4_0-it.gguf', gb: 3.3,
      sha: 'fa401b55b07ee70a54c6dae3903c783a6e65064312529ea57175cb5f8dec6634', sampling: { temperature: 1.0, top_p: 0.95, top_k: 64, min_p: 0.02 }
    }
  };

  const state = { phase: 'off', model: null, what: '', done: 0, total: 0, error: '', speed: 0, gpu: '' };
  let server = null, starting = null, download = null, closed = false, held = false;
  const changed = () => { try { env.onStatus(status()); } catch { /* the page may be gone */ } };
  const set = o => { Object.assign(state, o); changed(); };

  const binDir = () => path.join(dir, 'engine-' + RUNTIME.tag);
  const exe = () => env.test?.server || path.join(binDir(), win ? 'llama-server.exe' : 'llama-server');
  const modelFile = id => env.test?.model || path.join(dir, 'models', MODELS[id].file);
  const has = f => { try { return fs.statSync(f).isFile(); } catch { return false; } };
  const installed = id => Boolean(env.test) || (has(exe()) && has(modelFile(id)));
  const anyInstalled = () => env.test ? ['gemma'] : Object.keys(MODELS).filter(installed);

  function status() {
    return { ...state, installed: anyInstalled(), held, models: Object.fromEntries(Object.entries(MODELS).map(([k, m]) => [k, { name: m.name, note: m.note, gb: m.gb, by: m.by, license: m.license }])) };
  }

  /* ---------------------------------------------------------------- downloads */
  function sha256(file, onPart) {
    return new Promise((resolve, reject) => {
      const h = crypto.createHash('sha256'), s = fs.createReadStream(file, { highWaterMark: 1 << 22 });
      s.on('data', b => { h.update(b); if (onPart) onPart(b.length); }); s.on('error', reject); s.on('end', () => resolve(h.digest('hex')));
    });
  }
  async function free(folder) { try { const s = await fs.promises.statfs(folder); return s.bavail * s.bsize; } catch { return Infinity; } }

  // Downloads to "file.part" and can continue after an interruption. The finished file only gets its real name once its checksum is right.
  async function fetchFile(url, file, sha, label, signal) {
    const part = file + '.part';
    fs.mkdirSync(path.dirname(file), { recursive: true });
    for (let attempt = 0; ; attempt++) {
      let at = has(part) ? fs.statSync(part).size : 0;
      try {
        const res = await get(url, { signal, headers: at ? { Range: `bytes=${at}-` } : {}, redirect: 'follow' });
        if (res.status === 416) { /* already complete */ } else {
          if (!res.ok || !res.body) throw Error('The download server answered ' + res.status + '.');
          if (at && res.status !== 206) { fs.rmSync(part, { force: true }); at = 0; }
          const total = at + Number(res.headers.get('content-length') || 0);
          if (total && await free(path.dirname(file)) < total - at + 600e6) throw Object.assign(Error('Not enough free space on this drive. It needs about ' + Math.ceil((total - at) / 1e9 + 0.6) + ' GB.'), { final: true });
          set({ phase: 'downloading', what: label, done: at, total });
          const out = await fs.promises.open(part, at ? 'a' : 'w');
          let shown = Date.now(), mark = at, markAt = Date.now();
          try {
            const reader = res.body.getReader();
            let quiet;
            for (;;) {
              const step = await Promise.race([reader.read(), new Promise((_, no) => { quiet = setTimeout(() => no(Error('The download stalled.')), 45000); })]).finally(() => clearTimeout(quiet));
              if (step.done) break;
              await out.write(step.value); at += step.value.length;
              if (Date.now() - shown > 400) { const dt = (Date.now() - markAt) / 1000; if (dt > 2) { state.speed = Math.round((at - mark) / dt); mark = at; markAt = Date.now(); } shown = Date.now(); set({ done: at, total }); }
            }
          } finally { await out.close(); }
          if (total && at < total) throw Error('The connection was cut.');
        }
        set({ phase: 'checking', what: label, done: 0, total: fs.statSync(part).size });
        if (await sha256(part) !== sha) { fs.rmSync(part, { force: true }); throw Error('The downloaded file was damaged.'); }
        fs.renameSync(part, file); return;
      } catch (e) {
        if (signal.aborted) throw Error('cancelled');
        if (e.final || attempt >= 4) throw e;
        log('download attempt ' + (attempt + 1) + ' failed: ' + e.message);
        await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
      }
    }
  }

  // A small zip reader, enough for the official llama.cpp archive.
  function unzip(file, to, want) {
    const b = fs.readFileSync(file); let end = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 66000); i--) if (b.readUInt32LE(i) === 0x06054b50) { end = i; break; }
    if (end < 0) throw Error('not a zip file');
    let p = b.readUInt32LE(end + 16); const n = b.readUInt16LE(end + 10); let made = 0;
    for (let k = 0; k < n; k++) {
      if (b.readUInt32LE(p) !== 0x02014b50) throw Error('broken zip file');
      const method = b.readUInt16LE(p + 10), size = b.readUInt32LE(p + 20), full = b.readUInt32LE(p + 24), nl = b.readUInt16LE(p + 28), xl = b.readUInt16LE(p + 30), cl = b.readUInt16LE(p + 32), at = b.readUInt32LE(p + 42);
      const name = path.basename(b.toString('utf8', p + 46, p + 46 + nl).replace(/\\/g, '/')); p += 46 + nl + xl + cl;
      if (!name || !want(name)) continue;
      const start = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28), raw = b.subarray(start, start + size);
      const data = method === 8 ? zlib.inflateRawSync(raw) : method === 0 ? raw : null;
      if (!data || data.length !== full) throw Error('broken zip file');
      fs.writeFileSync(path.join(to, name), data); made++;
    }
    return made;
  }

  async function install(id) {
    if (download) return status();
    const m = MODELS[id]; if (!m) throw Error('unknown model');
    const stopper = new AbortController(); download = stopper; state.error = '';
    try {
      const rt = RUNTIME[env.platform];
      if (!rt) throw Error('RealY needs Windows.');
      if (!has(exe())) {
        const zip = path.join(dir, rt.file);
        await fetchFile(`https://github.com/ggml-org/llama.cpp/releases/download/${RUNTIME.tag}/${rt.file}`, zip, rt.sha, 'engine', stopper.signal);
        const tmp = binDir() + '.new'; fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
        unzip(zip, tmp, n => /\.dll$/i.test(n) || /^llama-server\.exe$/i.test(n) || /^licen[sc]e/i.test(n));
        fs.rmSync(binDir(), { recursive: true, force: true }); fs.renameSync(tmp, binDir()); fs.rmSync(zip, { force: true });
      }
      if (!has(modelFile(id))) await fetchFile(`${HF}${m.repo}/resolve/${m.rev}/${m.file}`, modelFile(id), m.sha, 'model', stopper.signal);
      download = null; await use(id); return status();
    } catch (e) {
      if (e.message === 'cancelled') set({ phase: installed(state.model) ? 'ready' : 'off', what: '', error: '' });
      else { log('install failed: ' + e.message); set({ phase: 'error', error: e.message }); }
      return status();
    } finally { if (download === stopper) download = null; }
  }
  function cancel() { download?.abort(); return status(); }

  /* ---------------------------------------------------------------- running it */
  const freePort = () => new Promise((resolve, reject) => { const s = net.createServer(); s.once('error', reject); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

  async function launch(id, cpuOnly) {
    const key = crypto.randomUUID(), port = await freePort();
    const args = ['-m', modelFile(id), '--host', '127.0.0.1', '--port', String(port), '-c', '8192', '-np', '1', '--no-webui', '--offline', '--sleep-idle-seconds', '420', '--reasoning', 'off', '--cache-ram', '256',
      '-t', String(Math.max(2, Math.min(8, Math.floor(os.cpus().length / 2))))];
    if (cpuOnly) args.push('-ngl', '0', '--device', 'none', '--prio', '-1'); else args.push('--fit-target', '1200'); // leaves room on the card for Rocket League
    // The Hub brings Microsoft's C++ runtime along for its Python. Offering that folder saves people a separate install.
    const PATH = [path.dirname(exe()), process.env.PATH || process.env.Path || '', env.dlls || ''].filter(Boolean).join(path.delimiter);
    const child = cp.spawn(exe(), args, { cwd: path.dirname(exe()), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, PATH, Path: PATH, LLAMA_API_KEY: key } }); // the key keeps other programs and web pages out
    const s = { child, port, key, id, cpuOnly, tail: '', gone: false };
    child.stderr.on('data', d => { s.tail = (s.tail + d).slice(-6000); const g = s.tail.match(/(?:Vulkan\d+|CUDA\d+)\s*[:(]\s*([^\n()|]{4,60})/); if (g && !state.gpu) state.gpu = g[1].trim(); });
    child.once('error', e => { s.gone = true; s.tail += '\n' + e.message; }); child.once('exit', () => { s.gone = true; if (server === s) { server = null; if (!closed && !held && state.phase === 'ready') log('the AI engine stopped by itself'); } });
    const until = Date.now() + 180000;
    while (Date.now() < until) {
      if (s.gone || closed) break;
      try { const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2500) }); if (r.ok) { s.ban = await noThinking(s); return s; } } catch { /* not up yet */ }
      await new Promise(r => setTimeout(r, 300));
    }
    kill(s); throw Object.assign(Error('The AI engine did not start.'), { tail: s.tail });
  }
  // The models can "think" silently before they write. That costs time and can use up the whole answer, so its start sign is forbidden.
  async function noThinking(s) {
    const out = [];
    for (const word of ['<|channel>']) try {
      const r = await fetch(`http://127.0.0.1:${s.port}/tokenize`, { method: 'POST', signal: AbortSignal.timeout(4000), headers: { Authorization: 'Bearer ' + s.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ content: word, parse_special: true, add_special: false }) });
      const t = (await r.json()).tokens; if (t?.length === 1) out.push([t[0], false]);
    } catch { /* it still works without this */ }
    return out;
  }
  function kill(s) { if (s && !s.gone) { s.gone = true; try { s.child.kill(); } catch { /* already gone */ } } }

  async function start() {
    if (server && !server.gone) return server;
    if (held) throw Error('paused');
    if (starting) return starting;
    const id = state.model; if (!id || !installed(id)) throw Error('not installed');
    starting = (async () => {
      set({ phase: 'starting', error: '' });
      try { server = await launch(id, false); } catch (e) {
        log('graphics card start failed, trying the processor. ' + String(e.tail || e.message).replace(/\u001b\[\d*m/g, '').split('\n').slice(-6).join(' | '));
        if (closed || held) throw e;
        server = await launch(id, true);
      }
      if (held || closed) { kill(server); server = null; throw Error('paused'); }
      log('AI ready: ' + MODELS[id].name + (server.cpuOnly ? ' (processor)' : state.gpu ? ' (' + state.gpu + ')' : '')); set({ phase: 'ready', error: '' });
      return server;
    })().catch(e => { if (e.message !== 'paused') set({ phase: 'error', error: e.message }); throw e; }).finally(() => { starting = null; });
    return starting;
  }
  // Frees the graphics card while you play. Comes back by itself afterwards.
  function hold(on) { if (held === on) return; held = on; if (on) { kill(server); server = null; } changed(); }
  async function use(id) { if (!installed(id)) throw Error('not installed'); if (server && server.id !== id) { kill(server); server = null; } state.model = id; await start(); return status(); }
  function pickInstalled(prefer) { const all = anyInstalled(); state.model = all.includes(prefer) ? prefer : all[0] || null; if (state.model && ['off', 'error'].includes(state.phase)) set({ phase: 'ready' }); return state.model; }

  // One request. onText gets everything written so far, again and again, while the AI is still typing.
  // The format is explained in the messages. "strict" also forces it, which writes a little worse, so it is only used when the first try was unreadable.
  async function chat({ messages, schema, strict = false, maxTokens = 400, warm = 0, onText, signal }) {
    const s = await start(), m = MODELS[s.id], stop = new AbortController();
    const off = () => stop.abort(); signal?.addEventListener('abort', off, { once: true });
    let quiet; const alive = ms => { clearTimeout(quiet); quiet = setTimeout(() => stop.abort(), ms); };
    try {
      alive(150000);
      const res = await fetch(`http://127.0.0.1:${s.port}/v1/chat/completions`, { method: 'POST', signal: stop.signal, headers: { Authorization: 'Bearer ' + s.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages, stream: true, max_tokens: maxTokens, cache_prompt: true, ...m.sampling, temperature: m.sampling.temperature + warm, chat_template_kwargs: { enable_thinking: false }, ...(s.ban?.length ? { logit_bias: s.ban } : {}),
          ...(strict && schema ? { response_format: { type: 'json_schema', json_schema: { name: 'y', strict: true, schema } } } : {}) }) });
      if (!res.ok) throw Error('The AI engine answered ' + res.status + ': ' + (await res.text()).slice(0, 200));
      let text = '', rest = ''; const dec = new TextDecoder(), reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read(); if (done) break; alive(60000);
        rest += dec.decode(value, { stream: true }); const lines = rest.split('\n'); rest = lines.pop();
        for (const l of lines) {
          if (!l.startsWith('data:') || l.includes('[DONE]')) continue;
          let d; try { d = JSON.parse(l.slice(5)); } catch { continue; }
          if (d.error) throw Error(String(d.error.message || 'AI error').slice(0, 200));
          const add = d.choices?.[0]?.delta?.content; if (add) { text += add; if (onText) onText(text); }
        }
      }
      return text;
    } finally { clearTimeout(quiet); signal?.removeEventListener('abort', off); }
  }
  async function json(req) {
    for (const strict of [false, true]) { const t = await chat({ ...req, strict }).catch(e => { if (strict && !req.signal?.aborted) { log('strict: ' + e.message); return ''; } throw e; }); try { const o = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); if ((req.schema?.required || []).every(k => k in o)) return o; } catch { /* unreadable: once more, strictly */ } }
    return null;
  }

  function remove(id) {
    if (server?.id === id) { kill(server); server = null; }
    try { fs.rmSync(modelFile(id), { force: true }); fs.rmSync(modelFile(id) + '.part', { force: true }); } catch (e) { log('remove: ' + e.message); }
    state.model = null; pickInstalled(); if (!state.model) set({ phase: 'off' }); return status();
  }
  function close() { closed = true; download?.abort(); kill(server); server = null; }

  return { status, install, cancel, use, start, hold, chat, json, remove, close, pickInstalled, ready: () => Boolean(state.model) && !held && state.phase !== 'error', _unzip: unzip, _fetchFile: fetchFile, MODELS };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { createAI };
