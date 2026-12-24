// Starts the game with RealY. Nothing on disk is changed: the mod is handed to the running Hub through Node's own
// inspector, which only this PC can reach. That is the same door the Overhaul and the Modifier launchers use.
(async () => {
  'use strict';
  const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), net = require('node:net'), http = require('node:http'), crypto = require('node:crypto');
  const HUB = 'RL Career Hub.exe', LAUNCHERS = ['RLCareer-Overhaul.exe'], MODIFIERS = ['RL Career Hub - Modifier.exe', 'RL.Career.Hub.-.Modifier.exe'];
  const folder = path.dirname(process.env.REALY_FILE), here = n => path.join(folder, n), sleep = ms => new Promise(r => setTimeout(r, ms));
  const print = t => { try { console.log(t); } catch { /* no console: the game still starts */ } }, say = t => print('  ' + t), WIN = process.platform === 'win32';
  const env = { ...process.env }; for (const k of ['ELECTRON_RUN_AS_NODE', 'REALY_FILE', 'NODE_OPTIONS']) delete env[k];

  // Every running copy of the Hub and of the launchers, with its command line.
  function running() {
    try {
      if (!WIN) return cp.execFileSync('ps', ['-eo', 'pid,args'], { encoding: 'utf8' }).split('\n').map(l => l.trim().match(/^(\d+)\s+(.*)$/)).filter(m => m && /^\S.*\.exe/.test(m[2])).map(m => ({ pid: Number(m[1]), name: path.basename(m[2].match(/^(.*?\.exe)/)[1]), line: m[2] }));
      const out = cp.execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | Where-Object { $_.Name -like 'RL*' } | ForEach-Object { '' + $_.ProcessId + '|' + $_.Name + '|' + $_.CommandLine }"], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
      return out.split(/\r?\n/).map(l => l.match(/^(\d+)\|([^|]*)\|(.*)$/)).filter(Boolean).map(m => ({ pid: Number(m[1]), name: m[2], line: m[3] }));
    } catch (e) { throw Error('Windows did not say which programs are open (PowerShell: ' + String(e.message).split('\n')[0] + ')'); }
  }
  const hubs = list => list.filter(p => p.name === HUB && p.pid !== process.pid && !/--type=/.test(p.line) && !/REALY_FILE/.test(p.line));
  const busyWith = (list, name) => list.some(p => p.name === name && !/--[\w-]*proxy\b/.test(p.line)); // the Overhaul leaves a small input helper with the same name running
  const portOf = p => Number(p.line.match(/--inspect(?:-brk)?=(?:127\.0\.0\.1:|localhost:)?(\d+)/)?.[1]) || 0;
  const freePort = () => new Promise((ok, no) => { const s = net.createServer(); s.once('error', no); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

  /* a very small inspector client */
  const getJson = (port, url) => new Promise((ok, no) => { http.get({ host: '127.0.0.1', port, path: url, timeout: 3000 }, r => { let b = ''; r.setEncoding('utf8'); r.on('data', d => b += d); r.on('end', () => { try { ok(JSON.parse(b)); } catch (e) { no(e); } }); }).on('error', no).on('timeout', function () { this.destroy(Error('timeout')); }); });
  async function evaluate(port, expression) {
    const target = (await getJson(port, '/json/list'))[0]; if (!target) throw Error('no target');
    return new Promise((ok, no) => {
      const req = http.get({ host: '127.0.0.1', port, path: new URL(target.webSocketDebuggerUrl).pathname, headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64') } });
      const timer = setTimeout(() => { req.destroy(); no(Error('the Hub did not answer')); }, 60000); req.on('error', e => { clearTimeout(timer); no(e); });
      req.on('upgrade', (res, sock, head) => {
        const body = Buffer.from(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })), mask = crypto.randomBytes(4), h = Buffer.alloc(14);
        h[0] = 0x81; h[1] = 0x80 | 127; h.writeBigUInt64BE(BigInt(body.length), 2); mask.copy(h, 10); for (let i = 0; i < body.length; i++) body[i] ^= mask[i & 3];
        sock.write(h); sock.write(body); let buf = head, parts = [];
        const read = () => {
          for (;;) {
            if (buf.length < 2) return; let n = buf[1] & 127, at = 2; if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); at = 4; } else if (n === 127) { if (buf.length < 10) return; n = Number(buf.readBigUInt64BE(2)); at = 10; }
            if (buf.length < at + n) return; const op = buf[0] & 15, end = buf[0] & 128; if (op < 3) parts.push(buf.subarray(at, at + n)); buf = buf.subarray(at + n); if (op >= 3 || !end) continue;
            const m = JSON.parse(Buffer.concat(parts).toString('utf8')); parts = []; if (m.id !== 1) continue;
            clearTimeout(timer); sock.destroy(); const bad = m.error || m.result.exceptionDetails; if (bad) no(Error(String(bad.exception?.description || bad.message || bad.text).slice(0, 600))); else ok(m.result.result.value); return;
          }
        };
        sock.on('data', d => { buf = Buffer.concat([buf, d]); read(); }); sock.on('error', e => { clearTimeout(timer); no(e); }); sock.on('close', () => { clearTimeout(timer); no(Error('the Hub was closed')); }); read();
      });
    });
  }

  const code = `(${function (V, createBrain, createAI, installRealY, realyPage, css, test) { return installRealY({ version: V, createBrain, createAI, ui: String(realyPage), css, test }); }})(${JSON.stringify(REALY_VERSION)},${createBrain},${createAI},${installRealY},${realyPage},${JSON.stringify(REALY_CSS)},${process.env.REALY_TEST || 'undefined'})`;

  async function put(port) {
    const until = Date.now() + 120000; let last = '';
    while (Date.now() < until) {
      try { const r = await evaluate(port, code); if (r?.ok) return r; last = r?.why || 'no answer'; if (r && !r.wait) throw Object.assign(Error(last), { final: true }); }
      catch (e) { if (e.final || /was closed/.test(e.message)) throw e; last = e.message; }
      await sleep(700);
    }
    throw Error(last || 'the Hub took too long to start');
  }

  print('\n  RealY ' + REALY_VERSION + '\n');
  try {
    let list = running(), hub = hubs(list)[0]; const other = MODIFIERS.find(n => list.some(p => p.name === n) || fs.existsSync(here(n)));
    // The Modifier has its own new Y page. Starting its careers without it could harm them, so RealY does not start anything then.
    if (other && !LAUNCHERS.some(n => fs.existsSync(here(n)) || list.some(p => p.name === n))) throw Error('it does not work together with the Modifier yet. Your careers are untouched. Start the Modifier as usual, or move ' + other + ' out of this folder to use RealY with the plain Hub');
    const reachable = hub && portOf(hub) && await getJson(portOf(hub), '/json/version').then(() => true, () => false);
    if (hub && !reachable && !LAUNCHERS.some(n => busyWith(list, n))) {
      say('The Hub is already open. Please close it, RealY will start it again by itself.');
      while (hubs(running()).length) await sleep(1500); hub = null; list = running();
    }
    let port = hub ? portOf(hub) : 0, helper = LAUNCHERS.find(n => busyWith(list, n));
    if (!hub && !helper) {
      const mod = LAUNCHERS.find(n => fs.existsSync(here(n)));
      if (mod) { say('Starting ' + mod + ' ...'); helper = mod; const c = cp.spawn(here(mod), [], { cwd: folder, env, detached: true, stdio: 'ignore' }); c.on('error', () => {}); c.unref(); await sleep(2500); }
      else {
        port = await freePort(); say('Starting the Hub ...'); const args = ['--inspect=127.0.0.1:' + port], own = path.join(folder, '..', 'rl-career-hub (AppData)');
        if (fs.existsSync(own)) args.push('--user-data-dir=' + own); // the Addon Manager's copy keeps its saves there
        if (process.env.REALY_ARGS) args.push(...process.env.REALY_ARGS.split(' '));
        const c = cp.spawn(here(HUB), args, { cwd: folder, env, detached: true, stdio: 'ignore' }); c.on('error', () => {}); c.unref();
      }
    }
    if (helper) { // another mod is starting the Hub: let it finish first, then join
      let calm = 0, told = 0; const began = Date.now();
      for (;;) {
        list = running(); hub = hubs(list).find(portOf); const busy = busyWith(list, helper);
        if (hub && (!busy || Date.now() - began > 90000)) { if (++calm >= 2) break; } else calm = 0;
        if (!busy && !hub && Date.now() - began > 12000) throw Error(hubs(list).length ? 'the Hub is open, but Windows does not show how it was started. If you run ' + helper + ' as administrator, run this file as administrator too' : helper + ' closed without opening the Hub');
        if (!told && Date.now() - began > 25000) { told = 1; say('Waiting for ' + helper + ' ...'); }
        await sleep(1200);
      }
      port = portOf(hub);
    }
    const r = await put(port);
    say(r.version === REALY_VERSION ? 'RealY is on. Open Y in the game and post something.' : 'RealY ' + r.version + ' is already running. Close the Hub and start this file again to get ' + REALY_VERSION + '.');
    await sleep(2500);
  } catch (e) {
    print('\n  RealY could not start: ' + e.message + '\n  The Hub itself is not affected.\n'); process.exitCode = 1;
  }
})();
