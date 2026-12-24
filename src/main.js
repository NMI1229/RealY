// RealY inside the Hub (main process). Reads the loaded career, decides when people talk, asks the AI, stores the result in the save.
// It never edits the Hub's files. It only answers one extra kind of message on a call the page already has ("set-day-note"),
// and borrows that same call to look at the career that is loaded right now.
function installRealY(env) {
  'use strict';
  const req = process.mainModule.require.bind(process.mainModule);
  const electron = req('electron'), fs = req('fs'), path = req('path'), os = req('os'), crypto = req('crypto');
  if (globalThis.__realy) return globalThis.__realy.hello();
  const cache = Object.values(process.getBuiltinModule('module')._cache);
  const engine = cache.find(m => /[\\/]app\.asar[\\/]engine[\\/]league\.js$/i.test(m.filename || ''))?.exports;
  const isHub = w => !w.isDestroyed() && /\/renderer\/index\.html(?:[?#]|$)/i.test(w.webContents.getURL());
  const win = electron.BrowserWindow.getAllWindows().find(isHub);
  const handlers = electron.ipcMain._invokeHandlers;
  if (!engine || !win) return { ok: false, wait: true, why: 'the Hub is still starting' };
  if (!(handlers instanceof Map) || !handlers.has('set-day-note') || typeof engine.setDayNote !== 'function' || typeof engine.postTweet !== 'function')
    return { ok: false, why: 'this Hub version is not supported yet' };

  const brain = env.createBrain(), dir = path.join(electron.app.getPath('userData'), 'realy');
  fs.mkdirSync(dir, { recursive: true });

  /* ---------------------------------------------------------------- log + settings */
  const lines = [], drafts = [];
  const log = m => { const l = new Date().toISOString().slice(11, 19) + ' ' + String(m).slice(0, 600); lines.push(l); if (lines.length > 300) lines.shift(); try { const f = path.join(dir, 'realy.log'); if (fs.existsSync(f) && fs.statSync(f).size > 800000) fs.rmSync(f); fs.appendFileSync(f, l + '\n'); } catch { /* not important */ } };
  const settingsFile = path.join(dir, 'settings.json');
  const DEFAULTS = { on: true, model: 'gemma', tone: 'real', effects: true, talk: true };
  let settings = { ...DEFAULTS };
  try { settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')) }; } catch { /* first start */ }
  const saveSettings = () => { try { fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2)); } catch (e) { log('settings: ' + e.message); } };

  /* ---------------------------------------------------------------- the page */
  const alive = () => !win.isDestroyed() && !win.webContents.isDestroyed();
  const push = msg => { if (alive()) win.webContents.executeJavaScript(`window.__realy&&window.__realy.push(${JSON.stringify(msg)});0`).catch(() => {}); };
  const boot = () => ({ version: env.version, settings, ai: ai.status() });
  async function dress() {
    if (!alive() || !isHub(win)) return;
    await win.webContents.insertCSS(env.css);
    await win.webContents.executeJavaScript(`(${env.ui})(${JSON.stringify(boot())});0`);
  }

  const ai = env.createAI({ fs, path, os, crypto, cp: req('child_process'), zlib: req('zlib'), net: req('net'), platform: process.platform, dir, log, test: env.test,
    fetch: (u, o) => electron.net.fetch(u, o), dlls: path.join(process.resourcesPath || '', 'python'), onStatus: s => push({ t: 'ai', ai: s }) });

  /* ---------------------------------------------------------------- the loaded career */
  const native = handlers.get('set-day-note'), outside = { sender: {}, senderFrame: null }; // "outside": this call does not come from the game window, so other mods do not report its result to you
  // Runs fn(career). With save=true the Hub writes the save file and returns a fresh view for the page.
  async function career(fn, save) {
    let ran = false, value, error; const keep = engine.setDayNote;
    engine.setDayNote = function (s, day) { if (day !== 'realy') return keep.apply(this, arguments); ran = true; try { value = fn(s); } catch (e) { error = e; } return { ok: Boolean(save) && !error && value !== false }; };
    let res; try { res = native.call(electron.ipcMain, outside, { day: 'realy', text: '' }); if (!ran && res?.then) res = await res; } finally { engine.setDayNote = keep; }
    if (error) throw error;
    return { ran, value, view: save && ran ? await res : null, locked: !ran && res?.locked === true };
  }

  const KEEP_THREADS = 70, KEEP_REPLIES = 60;
  function data(s) {
    let d = s.realy;
    if (!d || typeof d !== 'object' || d.v !== 1) d = s.realy = { v: 1, id: crypto.randomUUID().slice(0, 8), since: s.currentDate, th: {}, order: [], people: {}, cast: null, club: null, promises: [], notes: [], today: null, done: [], team: s.userTeamId, talk: null, said: [] };
    return d;
  }
  const user = s => engine.playerById(s, s.userPlayerId);
  const teamOf = (s, p) => p && p.teamId >= 0 ? engine.teamById(s, p.teamId) : null;
  const usable = s => Boolean(s && s.social && Array.isArray(s.social.posts) && user(s) && !s.kickoff && !s.sacked);
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  const today = (s, d) => { if (!d.today || d.today.date !== s.currentDate) d.today = { date: s.currentDate, trust: 0, followers: 0, morale: {}, posts: 0 }; return d.today; };
  const quiet = fn => { try { return fn(); } catch { return null; } };

  // The cast follows you to a new club: people keep their names and memories, your new club's fans move in.
  function castOf(s, d) {
    const u = user(s), club = teamOf(s, u) || s.teams[0];
    if (d.cast && d.club === club.id) return d.cast;
    const near = s.teams.filter(t => t.region === club.region && !t.national), handles = s.players.map(p => engine.handleFor(p.name));
    const fresh = brain.newCast(d.id + ':' + club.id, club, near, handles.concat((d.cast || []).map(f => f.h)));
    if (!d.cast) d.cast = fresh;
    else { // keep everybody you have history with, plus neutrals
      const old = d.cast.filter(f => f.used > 0 || d.people['f:' + f.h]).slice(0, 12).map(f => ({ ...f, k: f.k === 'ultra' && f.c !== club.id ? 'rival' : f.k, heat: f.c !== club.id && f.heat > 30 ? f.heat - 35 : f.heat }));
      d.cast = old.concat(fresh.slice(0, 26 - Math.min(old.length, 10)));
    }
    d.club = club.id; return d.cast;
  }

  function lastSeries(s, team = s.userTeamId) {
    let best = null;
    for (const f of s.fixtures) if (f.played && !f.rlcRanked && !f.spectating && (f.homeId === team || f.awayId === team) && (!best || f.date > best.date || (f.date === best.date && f.id > best.id))) best = f;
    return best;
  }
  function seriesView(s, f) {
    const home = f.homeId === s.userTeamId, us = home ? f.homeWins : f.awayWins, them = home ? f.awayWins : f.homeWins, foe = engine.teamById(s, home ? f.awayId : f.homeId);
    const mine = { g: 0, a: 0, s: 0, games: 0 }, side = new Map();
    for (const g of f.games || []) for (const l of (home ? g.homeLines : g.awayLines) || []) {
      if (l.id === s.userPlayerId) { mine.g += l.goals || 0; mine.a += l.assists || 0; mine.s += l.saves || 0; mine.games++; }
      const o = side.get(l.id) || { n: l.name, g: 0 }; o.g += l.goals || 0; side.set(l.id, o);
    }
    const goals = home ? [f.homeGoals, f.awayGoals] : [f.awayGoals, f.homeGoals], ev = (s.events || []).find(e => e.id === f.eventId);
    return { won: us > them, us, them, foe, mine, side, goals, mvp: f.mvpId === s.userPlayerId, event: ev?.name || '', stage: f.stage || '', ot: Boolean(f.overtime), date: f.date, id: f.id };
  }
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  function seriesLine(s, v, name) {
    const parts = []; if (v.mine.games) { if (v.mine.g) parts.push(plural(v.mine.g, 'goal')); if (v.mine.a) parts.push(plural(v.mine.a, 'assist')); if (v.mine.s) parts.push(plural(v.mine.s, 'save')); }
    return `${v.won ? 'won' : 'lost'} ${v.us}-${v.them} against ${v.foe?.name || 'the opponent'}${v.event ? ` in ${v.event}` : ''}` +
      (v.mine.games ? `, ${name} ${parts.join(', ') || 'no goals'}${v.mvp ? ', MVP' : ''}` : `, ${name} was on the bench`) + (v.ot ? ', went to overtime' : '');
  }

  // Personalities the Overhaul or the Modifier shows on Y (salty, wholesome ...). The base Hub has none, then RealY uses its own.
  let moods = new Map(), moodsAt = 0;
  async function loadMoods() {
    if (Date.now() - moodsAt < 240000 || !alive()) return; moodsAt = Date.now();
    const list = await win.webContents.executeJavaScript('(()=>{try{const f=window.__uxPersona&&window.__uxPersona.personaOf;return f&&S&&S.career?S.career.players.filter(p=>!p.retired).map(p=>[p.name,(f(p.name)||{}).id]):null}catch{return null}})()').catch(() => null);
    if (Array.isArray(list)) moods = new Map(list);
  }

  function people(s, d, text) {
    const u = user(s), club = teamOf(s, u), out = [], have = new Set([u.id]);
    const add = (p, rel) => { if (!p || p.retired || have.has(p.id)) return; have.add(p.id); const t = teamOf(s, p); out.push({ kind: 'player', id: p.id, name: p.name, handle: engine.handleFor(p.name), rel, club: t ? t.name : '', heat: d.people['p' + p.id]?.heat || 0, mood: moods.get(p.name), f: p.followers || 0 }); };
    for (const id of club?.playerIds || []) add(engine.playerById(s, id), 'teammate');
    const last = lastSeries(s), next = nextMatch(s);
    for (const f of [last, next?.f]) if (f) for (const id of (engine.teamById(s, f.homeId === s.userTeamId ? f.awayId : f.homeId)?.playerIds || []).slice(0, 3)) add(engine.playerById(s, id), 'opponent');
    const says = brain.says(text); // anybody else in the game you clearly named
    if (text) for (const p of s.players) { if (out.length > 24) break; if (!p.retired && !have.has(p.id) && says(p.name, engine.handleFor(p.name)) === 2) add(p, 'other'); }
    const stars = s.players.filter(p => !p.retired && p.teamId >= 0 && !have.has(p.id)).sort((a, b) => (b.followers || 0) - (a.followers || 0)).slice(0, 14), r = brain.rng('stars' + s.currentDate);
    for (const p of brain.shuffle(r, stars).slice(0, (u.followers || 0) < 15000 ? 0 : 4)) add(p, 'other'); // stars do not talk about somebody nobody knows
    for (const [k, v] of Object.entries(d.people)) if (k[0] === 'p' && Math.abs(v.heat || 0) > 30) add(engine.playerById(s, Number(k.slice(1))), 'other');
    const coach = club?.rlcMentalCoach?.name || club?.manager?.name; if (coach) out.push({ kind: 'coach', name: coach, handle: brain.slug(coach), rel: 'coach', heat: 0 });
    if (club) out.push({ kind: 'club', name: club.name, handle: engine.handleFor(club.name), rel: 'club', heat: 0 });
    if (text) for (const t of s.teams) if (t !== club && says(brain.short(t.name), engine.handleFor(t.name)) === 2) out.push({ kind: 'team', name: t.name, handle: engine.handleFor(t.name), rel: 'other club', heat: 0 });
    return out;
  }
  function nextMatch(s) {
    let best = null; for (const f of s.fixtures) if (!f.played && !f.rlcRanked && (f.homeId === s.userTeamId || f.awayId === s.userTeamId) && f.date >= s.currentDate && (!best || f.date < best.date)) best = f;
    if (best) return { f: best, foe: engine.teamById(s, best.homeId === s.userTeamId ? best.awayId : best.homeId), in: days(s.currentDate, best.date), event: (s.events || []).find(e => e.id === best.eventId)?.name || '' };
    const ev = quiet(() => engine.nextEvent(s)); return ev && ev.startDate >= s.currentDate ? { ev, in: days(s.currentDate, ev.startDate), event: ev.name } : null;
  }

  // The bigger you are, the more people you have never seen before show up next to the regulars.
  function strangers(s, d, seed) {
    const u = user(s), n = brain.clamp(Math.floor((u.followers || 0) / 45000), 0, 16); if (!n) return [];
    const club = teamOf(s, u) || s.teams[0], r = brain.rng('crowd' + d.id + seed), taken = d.cast.map(f => f.h).concat(s.players.map(p => engine.handleFor(p.name)));
    return brain.shuffle(r, brain.newCast(d.id + 'crowd' + seed, club, s.teams.filter(t => t.region === club.region && !t.national), taken)).slice(0, n).map(f => ({ ...f, s: 1 }));
  }

  function context(s, text, seed) {
    const d = data(s), u = user(s), club = teamOf(s, u), p = brain.PRONOUNS[s.pronoun] || brain.PRONOUNS.they, cast = castOf(s, d).concat(seed == null ? [] : strangers(s, d, seed)), region = (s.regions || []).find(r => r.id === club?.region)?.name;
    const starts = (quiet(() => engine.sideLineup(s)) || []).includes(u.id), fans = engine.fmtFollowers(u.followers || 0), facts = [], past = [];
    for (const f of s.fixtures) if (f.played && !f.rlcRanked && (f.homeId === s.userTeamId || f.awayId === s.userTeamId)) past.push(f);
    past.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id);
    const form = past.slice(-5).map(f => (f.homeId === s.userTeamId) === (f.homeWins > f.awayWins) ? 'W' : 'L'), last = past[past.length - 1];
    if (last && days(last.date, s.currentDate) < 60) facts.push('last series: ' + seriesLine(s, seriesView(s, last), u.name) + (days(last.date, s.currentDate) === 0 ? ' (today)' : ` (${plural(days(last.date, s.currentDate), 'day')} ago)`));
    if (form.length >= 3) facts.push(`${club?.name} won ${form.filter(x => x === 'W').length} of the last ${form.length} series`);
    const n = nextMatch(s); if (n) facts.push(`next: ${n.event || 'match'}${n.foe ? ` against ${n.foe.name}` : ''} ${n.in === 0 ? 'today' : n.in === 1 ? 'tomorrow' : `in ${n.in} days`}`);
    const st = u.season || {}; if ((st.games || 0) >= 3) facts.push(`${u.name} this season: ${plural(st.games, 'game')}, ${plural(st.goals || 0, 'goal')}, ${plural(st.assists || 0, 'assist')}, ${plural(st.saves || 0, 'save')}${st.mvps ? `, ${st.mvps} MVP` : ''}`);
    if (club && !starts) facts.push(`${u.name} is a substitute at ${club.name} right now`);
    if ((u.season?.games || 0) + (u.career?.games || 0) === 0) facts.push(`${u.name} has not played an official match yet`);
    const c = n && n.in > 6 ? quiet(() => engine.transferWindow(s)) : null; if (c?.open) facts.push('the transfer window is open');
    return { me: { name: u.name, handle: engine.handleFor(u.name), id: u.id, club: club ? club.name : 'no club', clubId: club ? club.id : -1, clubHandle: engine.handleFor(club ? club.name : 'club'), followers: u.followers || 0,
      line: `${starts ? 'starter' : 'substitute'} at ${club ? club.name : 'no club'}${region ? ` (${region})` : ''}, ${u.age} years old, ${fans} followers` }, p, people: people(s, d, text), cast, facts: facts.slice(0, 6), form, tone: settings.tone, lang: brain.langOf(text),
      teamName: id => id == null ? '' : engine.teamById(s, id)?.name || '', teams: null, id: d.id, date: s.currentDate };
  }
  // The same picture for a post somebody else wrote: now they are the main person.
  function contextOf(s, post, seed) {
    const base = context(s, post.text || '', seed), d = data(s), pl = post.kind === 'player' && post.authorId >= 0 ? engine.playerById(s, post.authorId) : null, club = pl ? teamOf(s, pl) : post.clubId != null ? engine.teamById(s, post.clubId) : null, facts = [];
    const what = pl ? `pro player${club ? ` at ${club.name}` : ', no club right now'}` : post.kind === 'club' ? 'official account of the club' : post.kind === 'creator' ? 'Rocket League content creator' : post.kind === 'coach' ? 'coach' : post.kind === 'voice' && post.role !== 'fan' ? 'account that covers Rocket League esports' : 'fan account';
    const f = club ? lastSeries(s, club.id) : null; if (f && days(f.date, s.currentDate) < 15) { const home = f.homeId === club.id, a = home ? f.homeWins : f.awayWins, b = home ? f.awayWins : f.homeWins; facts.push(`${club.name} ${a > b ? 'won' : 'lost'} ${a}-${b} against ${engine.teamById(s, home ? f.awayId : f.homeId)?.name || 'their opponent'} ${plural(days(f.date, s.currentDate), 'day')} ago`); }
    const me = { name: post.name, handle: post.handle, club: club ? club.name : 'Rocket League', clubId: club ? club.id : -1, clubHandle: post.handle, followers: post.followers || 0, line: `${what}, ${engine.fmtFollowers(post.followers || 0)} followers` };
    return { ...base, me, p: brain.PRONOUNS.they, people: [], facts, cast: base.cast.filter(x => x.k !== 'hater' && x.h !== post.handle && !(x.k === 'ultra' && club && x.c !== club.id)).map(x => ({ ...x, heat: 0, k: x.c === base.me.clubId && club && club.id !== x.c ? 'rival' : x.k })) };
  }

  // The context leaves the career behind (it is used while the AI writes), so anything that still points into the save is copied.
  function detach(s, c) { const names = new Map(s.teams.map(t => [t.id, t.name])); c.teamName = id => names.get(id) || ''; c.cast = c.cast.map(f => ({ ...f })); return c; }

  /* ---------------------------------------------------------------- threads */
  const findPost = (s, id) => s.social.posts.find(p => p.id === id) || (s.social.archive || []).find(p => p.id === id) || (s.social.mine || []).find(p => p.id === id) || null;
  const snap = p => ({ id: p.id, date: p.date, kind: p.kind, role: p.role, rlcCoachId: p.rlcCoachId, tone: p.tone, who: p.who, authorId: p.authorId, clubId: p.clubId, name: p.name, handle: p.handle, club: p.club, followers: p.followers, verified: p.verified, text: p.text || '', gif: p.gif, gifAlt: p.gifAlt, mine: p.mine, badge: p.badge });
  function thread(s, id, make) {
    const d = data(s); let t = d.th[id];
    if (!t && make) { const p = findPost(s, id); if (!p) return null; t = d.th[id] = { root: snap(p), r: [] }; d.order.push(id); p.amb = true; // tells the Modifier not to add its ready-made comments here
      while (d.order.length > KEEP_THREADS) { const i = d.order.findIndex(k => !d.th[k] || (!d.th[k].root.mine && !d.th[k].r.some(x => x.me))); delete d.th[d.order.splice(Math.max(0, i), 1)[0]]; } } // other people's threads go first
    return t || null;
  }
  function author(s, slot) {
    if (slot.type === 'player') { const p = engine.playerById(s, slot.id); if (!p) return null; const t = teamOf(s, p); return { kind: 'player', authorId: p.id, name: p.name, handle: engine.handleFor(p.name), club: t ? t.name : 'Free agent', followers: p.followers || 0, verified: (p.followers || 0) >= 50000 }; }
    if (slot.type === 'voice') return { ...slot.as };
    if (slot.type === 'club') { const t = engine.teamById(s, slot.clubId); return t ? { kind: 'club', authorId: -1, clubId: t.id, name: t.name, handle: engine.handleFor(t.name), club: t.name, followers: t.followers || 0, verified: true } : null; }
    return { kind: 'fan', authorId: -1, viewer: true, name: slot.name, handle: slot.handle, club: '', fanOf: slot.fan?.c ?? null, followers: slot.fan?.f || 200, verified: false, ...(slot.fan?.s ? { who: { k: slot.fan.k, v: slot.fan.v, heat: slot.fan.heat } } : {}) }; // who = a stranger's character, in case you answer them
  }
  // Likes on a reply: a share of the post's likes, more for famous people, never more than the post's reach allows.
  function likesFor(s, t, a, r) {
    const p = findPost(s, t.root.id), likes = p ? Math.max(p.likes || 0, p.target?.likes || 0) : 40, views = p ? Math.max(p.views || 0, p.target?.views || 0) : 900;
    return Math.round(Math.min(Math.max(3, likes) * (0.004 + Math.pow(r(), 2.2) * 0.22) + Math.pow(a.followers || 0, 0.55) * (0.05 + r() * 0.3), Math.max(3, views * (0.03 + r() * 0.05))));
  }

  function addReply(s, rootId, slot, text, to, r) {
    const d = data(s), t = thread(s, rootId, true), a = t && author(s, slot); if (!a) return null;
    const item = { id: s.nextId++, date: s.currentDate, ...a, text, to: to ?? rootId, likes: likesFor(s, t, a, r), n: 1 };
    t.r.push(item); if (t.r.length > KEEP_REPLIES) t.r.splice(0, t.r.length - KEEP_REPLIES);
    const p = findPost(s, rootId); if (p) p.replies = Math.max(p.replies || 0, t.r.length);
    remember(d, text); if (slot.fan) { const f = d.cast?.find(x => x.h === slot.handle); if (f) f.used++; }
    note(d, { root: rootId, id: item.id, d: s.currentDate, to: item.to });
    return item;
  }
  // The game shows 0 likes until the next day. Here they start to climb at once, always below what the game gives the post tomorrow (60%).
  function climb(s, id, share) {
    let out = null;
    for (const p of [s.social.posts.find(x => x.id === id), (s.social.mine || []).find(x => x.id === id)]) if (p?.target && p.date === s.currentDate) { for (const k of ['views', 'likes', 'reposts', 'replies']) p[k] = Math.max(p[k] || 0, Math.round(p.target[k] * share)); out = { views: p.views, likes: p.likes, reposts: p.reposts, replies: p.replies }; }
    return out;
  }
  const remember = (d, text) => { d.said.push(text.slice(0, 140)); if (d.said.length > 160) d.said.splice(0, d.said.length - 160); };
  function note(d, n) { d.notes.unshift({ ...n, u: 1 }); if (d.notes.length > 90) d.notes.length = 90; }

  function addPost(s, slot, text, r) {
    const d = data(s), a = author(s, slot), u = user(s); if (!a) return null;
    const views = Math.round((a.followers || 100) * (0.25 + r() * 0.9) + (u.followers || 0) * 0.004 * r()), likes = Math.round(views * (0.02 + r() * 0.05));
    const post = { id: s.nextId++, date: s.currentDate, likes, reposts: Math.round(likes * (0.06 + r() * 0.12)), replies: Math.round(likes * (0.04 + r() * 0.1)), views, ...a, text, targetId: u.id, targetKey: 'p' + u.id, mention: true, seen: false, ry: 1 };
    s.social.posts.unshift(post); const max = engine.TIMELINE_MAX || 220;
    if (s.social.posts.length > max) { s.social.archive = Array.isArray(s.social.archive) ? s.social.archive : []; s.social.archive.unshift(...s.social.posts.splice(max)); }
    remember(d, text); if (slot.fan) { const f = d.cast?.find(x => x.h === slot.handle); if (f) f.used++; }
    return post;
  }

  function person(d, key) { return d.people[key] ??= { heat: 0, mem: [] }; }
  const keyOf = a => a.kind === 'player' ? 'p' + a.authorId : a.kind === 'club' ? 'c' + a.clubId : 'f:' + a.handle;
  function heat(s, d, a, by) {
    if (a.kind === 'fan') { const f = d.cast?.find(x => x.h === a.handle); if (f) f.heat = brain.clamp(f.heat + by, -100, 100); return; }
    const p = person(d, keyOf(a)); p.heat = brain.clamp((p.heat || 0) + by, -100, 100);
  }

  // What a post did to your career. Small numbers, capped per day, and switched off with one setting.
  function applyEffects(s, fx) {
    const d = data(s), t = today(s, d), u = user(s), done = { followers: 0, trust: 0, morale: [] };
    if (!settings.effects) return done;
    if (fx.followers) { const was = u.followers || 0; u.followers = Math.max(50, was + fx.followers); done.followers = u.followers - was; t.followers += done.followers; }
    if (fx.trust && s.mode === 'player' && Number.isFinite(s.trust)) { const was = s.trust; s.trust = brain.clamp(Math.round(was + fx.trust), 0, 100); done.trust = s.trust - was; t.trust += done.trust; }
    for (const m of fx.morale) { const p = engine.playerById(s, m.id); if (!p || p.isUser) continue; quiet(() => engine.adjustMorale(p, m.by)); t.morale[m.id] = (t.morale[m.id] || 0) + m.by; done.morale.push({ name: p.name, by: m.by }); }
    for (const h of fx.heat) { const p = person(d, h.key); p.heat = brain.clamp((p.heat || 0) + h.by, -100, 100); }
    return done;
  }

  // The game takes followers away from your second post a day on. On a Y where people answer, four a day are free.
  const FREE_POSTS = 4;
  function refund(s) { const x = s.social.spam, u = user(s); if (!x || x.date !== s.currentDate || !(x.lost > 0) || (s.social.mine || []).filter(p => p.date === s.currentDate).length > FREE_POSTS) return 0; const n = x.lost; u.followers += n; x.lost = 0; return n; }

  /* ---------------------------------------------------------------- jobs, one at a time */
  const queue = []; let running = null;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  function add(job) {
    if (!settings.on || !ai.ready()) return false;
    if (job.kind === 'event' && queue.some(j => j.kind === 'event')) queue.splice(queue.findIndex(j => j.kind === 'event'), 1);
    queue.push(job); queue.sort((a, b) => a.rank - b.rank); while (queue.length > 12) queue.pop();
    if (running && running.rank > 0 && job.rank === 0) running.stop.abort(); // you come first
    pump(); return true;
  }
  async function pump() {
    if (running || !queue.length || !ai.ready()) return;
    const job = running = queue.shift(); job.stop = new AbortController();
    try { await loadMoods(); await JOBS[job.kind](job); } catch (e) {
      const paused = e.message === 'paused' || ai.status().held; if (paused) ai.hold(true); // a match started: this waits until it is over
      if (!job.stop.signal.aborted && !paused) { log(job.kind + ' failed: ' + (e.stack || e.message)); if (job.root != null) push({ t: 'typing', root: job.root, who: [], failed: true }); }
      else { if (job.root != null) push({ t: 'typing', root: job.root, who: [] }); if (job.kind !== 'event' && (paused || !job.again)) { if (!paused) job.again = true; queue.push(job); queue.sort((a, b) => a.rank - b.rank); } }
    } finally { running = null; if (queue.length && ai.ready()) setTimeout(pump, 50); }
  }
  // Same career still loaded? Otherwise the result is thrown away.
  const inCareer = async (job, fn, save) => { const r = await career(s => usable(s) && data(s).id === job.career ? fn(s, data(s)) : false, save); if (r.locked) throw Error('paused'); return r.ran && r.value !== false ? r : null; };
  const keepDraft = o => { drafts.push(o); if (drafts.length > 24) drafts.shift(); };

  // Writes for everyone. Whoever came back with something unusable gets one more try.
  async function write(job, ctx, slots, prompt, opt, deliver) {
    const got = new Set(), give = async (slot, line) => { const r = await deliver(slot, line); if (r !== false) { got.add(slot.handle); opt.seen.push(line); } return r; };
    let n = await round(job, ctx, slots, prompt(slots), opt, give); const left = slots.filter(x => !got.has(x.handle)).slice(0, 5);
    if (left.length && n < slots.length * 0.75 && !job.stop.signal.aborted) n += await round(job, ctx, left, prompt(left), { ...opt, warm: 0.1, strict: n === 0 }, give);
    return n;
  }
  // Lets the AI write several people at once, checks each line, and hands them out one by one.
  async function round(job, ctx, slots, messages, opt, deliver) {
    const known = ctx.facts.join(' ') + ' ' + (opt.post || '') + ' ' + (opt.known || ''), seen = opt.seen.slice(), done = new Set(), ready = [], raw = {}, order = slots.map(x => x.handle); let finished = false, wake = () => {}, failed = null;
    const take = text => { for (const [h, line] of brain.pairs(text, order)) { if (done.has(h)) continue; done.add(h); const slot = slots.find(x => x.handle === h); if (!slot) continue; const c = brain.check(line, slot, ctx, { known, seen, post: opt.post, event: opt.event }); raw[h] = { line, why: c.why }; if (c.ok) { seen.push(c.text); ready.push([slot, c.text]); wake(); } } };
    const work = ai.chat({ messages, schema: brain.repliesSchema(slots), strict: opt.strict, maxTokens: 70 * slots.length + 60, warm: opt.warm || 0, signal: job.stop.signal, onText: take }).then(t => take(t)).catch(e => { failed = e; }).finally(() => { finished = true; wake(); });
    let given = 0, last = 0;
    for (;;) {
      if (!ready.length) { if (finished) break; await new Promise(r => { wake = r; }); continue; }
      const [slot, text] = ready.shift(), gap = opt.pace[0] + Math.random() * (opt.pace[1] - opt.pace[0]); if (last) await wait(Math.max(0, last + gap - Date.now()));
      if (await deliver(slot, text) === false) { job.stop.abort(); break; } last = Date.now(); given++;
    }
    await work; keepDraft({ at: new Date().toISOString(), kind: job.kind, post: opt.post, out: raw });
    if (failed && !given) throw failed;
    return given;
  }

  const JOBS = {
    // people answer a post of yours
    async replies(job) {
      const got = await inCareer(job, (s, d) => {
        const p = findPost(s, job.root); if (!p) return false; const t = thread(s, job.root, true), ctx = detach(s, context(s, p.text || '', job.root + (job.more ? ':' + t.r.length : ''))), here = new Set(t.r.map(x => x.handle)); ctx.cast = ctx.cast.filter(f => !here.has(f.h));
        return { text: p.text || p.gifAlt || '', ctx, seen: d.said.slice(-90), today: { ...today(s, d) }, read: job.more ? t.read : null };
      });
      if (!got) return; const { text, ctx, seen, today: spent } = got.value, r = brain.rng(job.career + ':' + job.root);
      if (brain.isCrisis(text)) { await inCareer(job, (s, d) => { thread(s, job.root, true).care = 1; d.quiet = s.currentDate; }, true); push({ t: 'thread', root: job.root, care: 1 }); return; }
      push({ t: 'typing', root: job.root, who: [''] });
      const read = got.value.read || brain.settleRead(text.length > 3 ? await ai.json({ messages: brain.readPrompt(ctx, text), schema: brain.readSchema, maxTokens: 130, warm: -0.7, signal: job.stop.signal }).catch(e => { if (job.stop.signal.aborted) throw e; return null; }) : null, text, ctx.people);
      const slots = brain.direct(read, ctx, job.more ? brain.rng(job.career + ':m' + job.root + ':' + seen.length + Date.now()) : r, job.more ? 5 : 0);
      const names = slots.map(x => x.handle); push({ t: 'typing', root: job.root, who: names }); let k = 0;
      const give = async (slot, line) => { const a = await inCareer(job, s => { const item = addReply(s, job.root, slot, line, null, r); return item && { item, stats: climb(s, job.root, Math.min(0.34, 0.06 + 0.28 * ++k / slots.length)) }; }); if (!a) return false; names.splice(names.indexOf(slot.handle), 1); push({ t: 'reply', root: job.root, ...a.value, who: names.slice() }); };
      const n = await write(job, ctx, slots, x => brain.repliesPrompt(ctx, { text }, read, x), { post: text, seen, pace: [700, 2100] }, give);
      if (job.more) { await inCareer(job, () => true, true); push({ t: 'typing', root: job.root, who: [] }); return; }
      const end = await inCareer(job, (s, d) => {
        const fx = applyEffects(s, brain.effects(read, ctx, r, spent)), t = thread(s, job.root, true); t.fx = fx; t.read = read;
        if (read.promise) { d.promises.push({ id: job.root, d: s.currentDate, text: text.slice(0, 160) }); d.promises = d.promises.slice(-4); }
        return { fx, me: user(s).followers, stats: climb(s, job.root, 0.36) };
      }, true);
      if (end) push({ t: 'done', root: job.root, fx: end.value.fx, followers: end.value.me, stats: end.value.stats }); log(`post ${job.root}: ${read.kind}${read.target !== 'nobody' ? ' about ' + (read.name || read.target) : ''}, ${n} of ${slots.length} replies`);
    },

    // you opened somebody else's post: a few people talk under it, so there is something to join
    async crowd(job) {
      const got = await inCareer(job, (s, d) => {
        const p = findPost(s, job.root); if (!p || p.mine) return false; const t = thread(s, job.root, true), here = new Set(t.r.map(x => x.handle)); if (!job.more && t.r.some(x => !x.me)) return false;
        const ctx = detach(s, contextOf(s, p, job.root + ':' + t.r.length)); ctx.cast = ctx.cast.filter(f => !here.has(f.h)); return { ctx, text: p.text || p.gifAlt || '', seen: d.said.slice(-90) };
      });
      if (!got) return; const { ctx, text, seen } = got.value, r = brain.rng(job.career + ':c' + job.root + ':' + (job.more ? Date.now() : 0)), f = ctx.me.followers;
      if (brain.isCrisis(text)) return; const read = brain.guess(text, []); read.attack = read.promise = false; read.target = 'nobody'; read.name = '';
      const slots = brain.direct(read, ctx, r, job.more ? 4 : f < 5000 ? 2 : f < 100000 ? 3 : 4), names = slots.map(x => x.handle); push({ t: 'typing', root: job.root, who: names });
      const n = await write(job, ctx, slots, x => brain.repliesPrompt(ctx, { text }, read, x), { post: text, seen, pace: [500, 1500] }, async (slot, line) => { const a = await inCareer(job, s => { const item = addReply(s, job.root, slot, line, null, r); if (item) data(s).notes.shift(); return item; }); if (!a) return false; names.splice(names.indexOf(slot.handle), 1); push({ t: 'reply', root: job.root, item: a.value, who: names.slice(), quiet: 1 }); });
      await inCareer(job, s => { const t = thread(s, job.root); if (t && n) t.read = read; return true; }, true); push({ t: 'typing', root: job.root, who: [], more: n > 0 });
    },

    // one person answers what you wrote to them, now and then somebody else joins in
    async answer(job) {
      const got = await inCareer(job, (s, d) => {
        const t = thread(s, job.root, true); if (!t) return false; const mine = t.r.find(x => x.id === job.item); if (!mine) return false;
        const chain = [mine]; let at = mine; while (at && at.to !== job.root) { at = t.r.find(x => x.id === at.to); if (at) chain.unshift(at); }
        const all = [{ ...t.root, mine: t.root.mine }, ...chain], other = all.slice(0, -1).reverse().find(x => !x.me && !x.mine), ctx = detach(s, context(s, mine.text));
        const slot = other ? slotFor(s, d, ctx, other) : null, k = slot && (slot.type === 'player' ? 'p' + slot.id : slot.type === 'club' ? 'c' + slot.clubId : 'f:' + slot.handle);
        return { text: mine.text, ctx, slot, mem: k ? (d.people[k]?.mem || []).slice(-3) : [], seen: d.said.slice(-90), turns: chain.filter(x => x.me).length, chain: all.map(x => ({ mine: Boolean(x.me || x.mine), handle: x.handle, name: x.name, text: x.text || '(a picture)' })), followers: user(s).followers, spent: { ...today(s, d) } };
      });
      if (!got) return; const v = got.value, r = brain.rng(job.career + ':a' + job.item);
      if (brain.isCrisis(v.text)) { await inCareer(job, (s, d) => { thread(s, job.root, true).care = 1; d.quiet = s.currentDate; }, true); push({ t: 'thread', root: job.root, care: 1 }); return; }
      const known = v.ctx.facts.join(' ') + ' ' + v.chain.map(c => c.text).join(' ');
      if (v.slot && !(v.turns > 5 && r() < (v.turns - 5) * 0.22)) {
        push({ t: 'typing', root: job.root, to: job.item, who: [v.slot.handle] }); const began = Date.now(); let line = null, mood = 'same';
        for (let k = 0; k < 3 && !line; k++) {
          const o = await ai.json({ messages: brain.answerPrompt(v.ctx, v.slot, v.chain, v.mem), schema: brain.answerSchema, maxTokens: 120, warm: k * 0.15, signal: job.stop.signal });
          const c = o && brain.check(o.reply, v.slot, v.ctx, { known, seen: v.chain.filter(x => x.handle === v.slot.handle).map(x => x.text).concat(v.seen.slice(-40)), answer: true });
          keepDraft({ at: new Date().toISOString(), kind: 'answer', post: v.text, out: { [v.slot.handle]: { line: o?.reply, why: c?.why } } }); if (c?.ok) { line = c.text; mood = o.mood; }
        }
        await wait(Math.max(0, 1100 + Math.random() * 1200 - (Date.now() - began)));
        if (line) {
          const a = await inCareer(job, (s, d) => {
            const item = addReply(s, job.root, v.slot, line, job.item, r); if (!item) return false; heat(s, d, item, brain.answerHeat(mood)); const m = person(d, keyOf(item)); m.mem = (m.mem || []).concat(`${v.ctx.me.name} wrote "${v.text.slice(0, 90)}", you answered "${line.slice(0, 90)}"`).slice(-3);
            const g = brain.guess(v.text, v.ctx.people), fx = brain.effects({ ...g, kind: 'random', target: v.slot.type === 'player' && v.slot.pro?.rel === 'teammate' ? 'teammate' : g.target, name: v.slot.name, attack: /\b(trash|washed|clown|loser|shut up|bum|useless|pathetic)\b/i.test(v.text), promise: false }, v.ctx, r, v.spent);
            fx.followers = 0; fx.trust = Math.round(fx.trust / 2); fx.heat = []; applyEffects(s, fx); return item;
          }, true);
          if (a) push({ t: 'reply', root: job.root, item: a.value, who: [] });
        } else push({ t: 'typing', root: job.root, to: job.item, who: [] });
      } else if (v.slot) { // the talk is over: they just like it
        const a = await inCareer(job, s => { const x = thread(s, job.root)?.r.find(y => y.id === job.item); if (!x) return false; x.likes = (x.likes || 0) + 1; x.by = v.slot.name; return x; }, true); if (a) push({ t: 'edit', root: job.root, item: a.value });
      }
      if ((!v.slot || (v.followers > 3000 && r() < 0.38)) && !queue.some(j => j.rank === 0)) {
        const free = v.ctx.cast.filter(f => !v.chain.some(c => c.handle === f.h)), pickOne = () => free.splice(Math.floor(r() * free.length), 1)[0], n = v.slot ? 1 : 2, slots = [];
        for (let i = 0; i < n && free.length; i++) { const f = pickOne(); slots.push(brain.fanSlot(f, 'fun', r() < 0.5 ? 'jump into this conversation and take a side' : 'comment on what {me} just said to @' + (v.slot?.handle || 'everyone'), v.ctx)); }
        const talk = v.chain.slice(-4).map(c => `@${c.mine ? v.ctx.me.handle : c.handle}: ${c.text}`).join(' / ');
        push({ t: 'typing', root: job.root, to: job.item, who: slots.map(x => x.handle) });
        await write(job, v.ctx, slots, x => brain.repliesPrompt(v.ctx, { text: v.text }, { gist: 'part of this conversation: ' + talk.slice(0, 420) }, x), { post: v.text, known, seen: v.seen, pace: [900, 2200] }, async (slot, line) => { const a = await inCareer(job, s => addReply(s, job.root, slot, line, job.item, r)); if (!a) return false; push({ t: 'reply', root: job.root, item: a.value, who: [] }); });
        await inCareer(job, () => true, true); push({ t: 'typing', root: job.root, to: job.item, who: [] });
      }
    },

    // pros and fans post about you by themselves
    async event(job) {
      const got = await inCareer(job, (s, d) => ({ ctx: detach(s, context(s, '', job.key)), seen: d.said.slice(-90), lang: d.lang || 'same', promise: d.promises.find(p => days(p.d, s.currentDate) <= 45) || null }));
      if (!got) return; const v = got.value, r = brain.rng(job.career + ':e' + job.key); v.ctx.lang = v.lang;
      const big = v.ctx.me.followers, max = job.what === 'talk' ? (big > 200000 ? 2 : 1) : job.what === 'title' ? (big < 50000 ? 4 : 6) : job.what === 'fame' ? 2 : big < 2000 ? 2 : big < 50000 ? 3 : big < 400000 ? 4 : 5, promise = job.what === 'title' || (job.what === 'won' && r() < 0.5) || job.what === 'lost' ? v.promise : null;
      const slots = brain.directEvent(job.what, v.ctx, r, max, promise); let n = 0;
      n = await write(job, v.ctx, slots, x => brain.eventPrompt(v.ctx, job.title, x), { post: '', known: job.title + ' ' + (promise?.text || ''), seen: v.seen, event: true, pace: [900, 3000] }, async (slot, line) => { const a = await inCareer(job, s => addPost(s, slot, line, r)); if (!a) return false; push({ t: 'post', post: a.value }); });
      await inCareer(job, (s, d) => { if (promise && n) d.promises = d.promises.filter(p => p.id !== promise.id); return true; }, true); push({ t: 'saved' }); log(`event ${job.what}: ${n} of ${slots.length} posts`);
    }
  };

  // Turns whoever wrote a post into somebody the AI can play.
  function slotFor(s, d, ctx, a) {
    if (a.kind === 'player' && a.authorId >= 0) {
      const known = ctx.people.find(p => p.id === a.authorId), p = engine.playerById(s, a.authorId); if (!p) return null;
      const t = teamOf(s, p); return brain.proSlot(known || { kind: 'player', id: p.id, name: p.name, handle: engine.handleFor(p.name), rel: 'other', club: t ? t.name : '', heat: d.people['p' + p.id]?.heat || 0, mood: moods.get(p.name) }, 'pro', 'answer', ctx);
    }
    if (a.kind === 'club' && a.clubId != null) return { type: 'club', handle: a.handle, name: a.name, clubId: a.clubId, voice: 'plain', who: `official account of ${a.name}${a.clubId === ctx.me.clubId ? `, ${ctx.p.his} own club` : ''}, friendly and careful with words` };
    if (a.kind === 'coach' || (a.kind === 'voice' && a.role !== 'fan')) { // reporters, news accounts, leakers, casters and coaches of the Overhaul
      const who = a.kind === 'coach' ? `coach${a.club ? ` of ${a.club}` : ''} in the Rocket League scene, calm and experienced` : { journalist: 'reporter who covers Rocket League esports, polite, likes a follow-up question', media: 'small news account about Rocket League esports',
        leaker: 'account that posts transfer rumours, proud of it, never names a source', caster: 'caster and analyst of the broadcast, knows the game well' }[a.role] || 'well known account in the Rocket League scene';
      const as = {}; for (const k of ['kind', 'role', 'authorId', 'clubId', 'rlcCoachId', 'name', 'handle', 'club', 'followers', 'verified']) if (a[k] !== undefined) as[k] = a[k];
      return { type: 'voice', handle: a.handle, name: a.name, voice: 'plain', who, as };
    }
    if (a.kind === 'fan' || a.kind === 'voice') {
      let f = d.cast.find(x => x.h === a.handle);
      if (!f) { const r = brain.rng('new:' + a.handle), kinds = a.tone === 'callout' ? ['hater', 'joker', 'neutral'] : ['neutral', 'joker', 'casual', 'stats'], k = a.who?.k || brain.pick(r, kinds); f = { h: String(a.handle).toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24) || 'fan', n: a.name, k, v: a.who?.v || (k === 'stats' ? 'plain' : 'lower'), c: a.fanOf ?? null, f: a.followers || 200, heat: a.who?.heat ?? (a.tone === 'callout' ? -30 : 0), used: 1 }; d.cast.push(f); if (d.cast.length > 34) d.cast.splice(d.cast.findIndex(x => !x.used && !d.people['f:' + x.h]), 1); ctx.cast.push({ ...f }); }
      return brain.fanSlot(f, 'fun', 'answer', ctx);
    }
    return null; // real content creators keep their own words: nobody writes for them
  }

  /* ---------------------------------------------------------------- watching the career */
  const MILES = [1e4, 5e4, 1e5, 2.5e5, 5e5, 1e6, 2e6, 3e6, 5e6, 1e7];
  let known = null, settled = { date: '', at: 0 }, ticking = false;
  // 0 = no career open, 1 = career, 2 = you are in a match. Asked from the page, because the Hub refuses every other question during a match.
  const where = () => win.webContents.executeJavaScript('(()=>{try{return S&&S.career?(S.career.pendingMatch!=null?2:1):0}catch{return 0}})()').catch(() => 0);
  async function tick() {
    if (ticking || !alive()) return; ticking = true;
    try {
      const at = await where(); if (at !== 1) { ai.hold(at === 2); if (!at) known = null; return; }
      const got = await career(s => {
        if (!usable(s)) return { none: true };
        const d = data(s), last = lastSeries(s), out = { id: d.id, date: s.currentDate, jobs: [], mine: null, team: s.userTeamId };
        const ready = settings.on && ai.ready();
        if (ready) for (const p of s.social.posts.slice(0, 30)) if (p.mine && !p.realy && p.replyTo == null && p.repostOf == null && days(p.date, s.currentDate) <= 1 && !d.th[p.id]?.r.length && out.jobs.length < 2) { p.realy = 1; refund(s); out.jobs.push({ kind: 'replies', root: p.id, rank: 0 }); if (p.text) d.lang = brain.langOf(p.text) === 'same' ? d.lang : brain.langOf(p.text); }
        // ready-made comments of other mods under a post that has real answers: out
        if (d.order.length) for (let i = Math.min(s.social.posts.length, 60) - 1; i >= 0; i--) { const p = s.social.posts[i]; const t = p.replyTo != null && !p.mine && !p.ry ? d.th[p.replyTo] : null; if (!t || !t.r.length) continue; if (p.kind !== 'fan' && p.text) t.r.push({ ...snap(p), to: p.replyTo, likes: p.likes || 0 }); s.social.posts.splice(i, 1); }
        const titles = (s.events || []).filter(e => e.championId === s.userTeamId && (e.stage === 'done' || e.settled)).map(e => s.season + ':' + e.id), level = MILES.filter(n => (user(s).followers || 0) >= n).length;
        if (known !== d.id) { d.done = last ? [last.id] : []; d.team = s.userTeamId; d.titles = titles; d.level = Math.max(level, d.level || 0); out.fresh = true; return out; } // a career was just loaded: nothing old gets commented
        if (last && !d.done.includes(last.id) && days(last.date, s.currentDate) <= 4) { const v = seriesView(s, last); out.series = { id: last.id, won: v.won, title: `${user(s).name}'s team ${seriesLine(s, v, user(s).name)}` }; }
        if (d.team !== s.userTeamId) { const t = engine.teamById(s, s.userTeamId); out.move = t ? t.name : null; out.name = user(s).name; }
        const won = titles.find(k => !(d.titles || []).includes(k)); if (won) out.title = { key: won, name: (s.events || []).find(e => s.season + ':' + e.id === won)?.name || 'the event', me: user(s).name, club: teamOf(s, user(s))?.name };
        if (level > (d.level || 0)) out.fame = { level, title: `${user(s).name} just reached ${engine.fmtFollowers(MILES[level - 1])} followers on Y` };
        out.talkOk = settings.talk && !(d.quiet && days(d.quiet, s.currentDate) < 4) && d.talk !== s.currentDate && (!d.talk || days(d.talk, s.currentDate) >= 1); out.followers = user(s).followers || 0;
        return out;
      });
      const v = got.ran ? got.value : null;
      ai.hold(got.locked); if (got.locked) return; if (!v || v.none) { known = null; return; }
      if (v.fresh) { known = v.id; settled = { date: v.date, at: Date.now() }; }
      if (settled.date !== v.date) settled = { date: v.date, at: Date.now() };
      for (const j of v.jobs) { const known = running?.root === j.root || queue.some(q => q.root === j.root); if (!known && add({ ...j, career: v.id })) push({ t: 'mine', root: j.root }); }
      // wait until the calendar stops moving, so "simulate until" does not flood Y
      if (v.fresh || Date.now() - settled.at < 2600 || !ai.ready() || running || queue.length) return;
      if (v.move !== undefined) { await career(s => { data(s).team = s.userTeamId; }); if (v.move) add({ kind: 'event', what: 'move', key: 'm' + v.date, title: `${v.name} signed for ${v.move}`, rank: 2, career: v.id }); return; }
      if (v.title) { await career(s => { const d = data(s); d.titles = (d.titles || []).concat(v.title.key).slice(-60); if (v.series) d.done = d.done.concat(v.series.id).slice(-20); d.talk = s.currentDate; }); add({ kind: 'event', what: 'title', key: 'w' + v.title.key, title: `${v.title.club} won ${v.title.name} with ${v.title.me}`, rank: 2, career: v.id }); return; }
      if (v.series) { await career(s => { const d = data(s); d.done = d.done.concat(v.series.id).slice(-20); d.talk = s.currentDate; }); add({ kind: 'event', what: v.series.won ? 'won' : 'lost', key: 's' + v.series.id, title: v.series.title, rank: 2, career: v.id }); return; }
      if (v.fame) { await career(s => { const d = data(s); d.level = v.fame.level; d.talk = s.currentDate; }); add({ kind: 'event', what: 'fame', key: 'f' + v.fame.level, title: v.fame.title, rank: 3, career: v.id }); return; }
      if (v.talkOk) { const p = v.followers > 300000 ? 0.5 : v.followers > 30000 ? 0.32 : 0.18; const roll = brain.rng('talk' + v.id + v.date)(); await career(s => { data(s).talk = s.currentDate; }); if (roll < p) add({ kind: 'event', what: 'talk', key: 't' + v.date, title: 'nothing special today, people just talk', rank: 3, career: v.id }); }
    } catch (e) { log('watch: ' + (e.stack || e.message)); } finally { ticking = false; if (queue.length && !running) pump(); }
  }

  /* ---------------------------------------------------------------- what the page can ask for */
  const OPS = {
    hello: async () => ({ ok: true, ...boot() }),
    async post(o) {
      const text = String(o.text || '').slice(0, 280); let made = null;
      const r = await career(s => { if (!usable(s)) return false; made = engine.postTweet(s, text, o.gif || undefined); if (!made?.ok) return false; if (refund(s) || brain.isCrisis(text)) made.lost = 0; const p = findPost(s, made.id), d = data(s); if (p && settings.on && ai.ready()) p.realy = 1; if (brain.langOf(text) !== 'same') d.lang = brain.langOf(text); else if (/[a-z]{3}/i.test(text)) d.lang = 'same'; thread(s, made.id, true); return d.id; }, true);
      if (!made?.ok) return { ok: false, why: made?.error || 'That could not be posted.' };
      return { ok: true, id: made.id, lost: made.lost || 0, view: r.view, thinking: add({ kind: 'replies', root: made.id, rank: 0, career: r.value }) };
    },
    async reply(o) {
      const text = String(o.text || '').replace(/[ \t]+/g, ' ').trim().slice(0, 280); if (!text) return { ok: false, why: 'Say something first.' };
      const r = await career(s => {
        if (!usable(s)) return false; const t = thread(s, Number(o.root), true); if (!t) return false; const u = user(s), c = teamOf(s, u), d = data(s), to = Number(o.to) || Number(o.root); if (to !== Number(o.root) && !t.r.some(x => x.id === to)) return false;
        const item = { id: s.nextId++, date: s.currentDate, kind: 'player', authorId: u.id, name: u.name, handle: engine.handleFor(u.name), club: c ? c.name : 'Free agent', followers: u.followers || 0, verified: (u.followers || 0) >= 50000, text, to, me: 1, likes: Math.round(Math.pow(u.followers || 0, 0.5) * Math.random() * 1.5) };
        t.r.push(item); const p = findPost(s, Number(o.root)); if (p) { p.replies = Math.max(p.replies || 0, t.r.length); if (p.mention) { p.seen = true; p.answered = true; } } return { item, career: d.id };
      }, true);
      if (!r.value) return { ok: false, why: 'That post is too old to answer.' };
      return { ok: true, item: r.value.item, thinking: add({ kind: 'answer', root: Number(o.root), item: r.value.item.id, rank: 0, career: r.value.career }) };
    },
    async open(o) { let t = null; await career(s => { if (usable(s)) { t = thread(s, Number(o.root), true); const d = data(s); for (const n of d.notes) if (n.root === Number(o.root)) delete n.u; const p = findPost(s, Number(o.root)); if (p?.mention) p.seen = true; } return true; });
      if (t && !t.root.mine && !t.r.some(x => !x.me)) { let c = null; await career(s => { if (usable(s)) c = data(s).id; return true; }); if (c && !queue.some(j => j.kind === 'crowd' && j.root === Number(o.root)) && !(running?.kind === 'crowd' && running.root === Number(o.root))) { for (let i = queue.length - 1; i >= 0; i--) if (queue[i].kind === 'crowd') queue.splice(i, 1); add({ kind: 'crowd', root: Number(o.root), rank: 1, career: c }); } }
      return t ? { ok: true, thread: t, thinking: Boolean(running?.root === Number(o.root) || queue.some(j => j.root === Number(o.root))) } : { ok: false, why: 'That post is gone.' }; },
    async like(o) { const r = await career(s => { const x = data(s).th[o.root]?.r.find(y => y.id === Number(o.id)); if (!x || x.me) return false; x.liked = x.liked ? 0 : 1; x.likes = Math.max(0, (x.likes || 0) + (x.liked ? 1 : -1)); if (x.liked) heat(s, data(s), x, 4); return x; }, true); return r.value ? { ok: true, item: r.value } : { ok: false }; },
    async seen() { await career(s => { if (usable(s)) for (const n of data(s).notes) delete n.u; return true; }); return { ok: true }; },
    async more(o) { let c = null, mine = true; await career(s => { const p = usable(s) && data(s).th[o.root]?.read && findPost(s, Number(o.root)); if (p) { c = data(s).id; mine = Boolean(p.mine); } return true; }); return { ok: Boolean(c && add({ kind: mine ? 'replies' : 'crowd', more: true, root: Number(o.root), rank: 0, career: c })) }; },
    async again(o) { let c = null; await career(s => { if (usable(s) && findPost(s, Number(o.root))) c = data(s).id; return true; }); return { ok: Boolean(c && add({ kind: 'replies', root: Number(o.root), rank: 0, career: c })) }; },
    async settings(o) { for (const k of Object.keys(DEFAULTS)) if (k in o && typeof o[k] === typeof DEFAULTS[k]) settings[k] = o[k]; saveSettings(); return { ok: true, settings }; },
    async install(o) { settings.model = ai.MODELS[o.model] ? o.model : 'gemma'; saveSettings(); ai.install(settings.model).then(() => { if (ai.ready()) tick(); }).catch(e => log(e.message)); return { ok: true, ai: ai.status() }; },
    async look() { await tick(); return { ok: true }; }, // you posted from the game's own window
    async warm() { if (settings.on && ai.ready()) ai.start().catch(() => {}); return { ok: true }; }, // you started typing: load the AI already
    async cancel() { return { ok: true, ai: ai.cancel() }; },
    async use(o) { settings.model = o.model; saveSettings(); ai.use(o.model).catch(e => log(e.message)); return { ok: true, ai: ai.status() }; },
    async remove(o) { return { ok: true, ai: ai.remove(o.model) }; },
    async log() { return { ok: true, text: `RealY ${env.version}, Hub ${electron.app.getVersion()}, ${JSON.stringify(settings)}\nAI: ${JSON.stringify({ ...ai.status(), models: undefined })}\n\n${lines.slice(-60).join('\n')}\n\nLast texts:\n${drafts.slice(-10).map(d => JSON.stringify(d)).join('\n')}`.replace(/([a-z]:[\\/]+users[\\/]+)[^\\/\n"']+/gi, '$1(you)') }; } // people paste this in public: no Windows user name
  };
  handlers.set('set-day-note', function realyNote(event, payload, ...rest) {
    if (!payload || payload.day !== 'realy/v1') return native.call(this, event, payload, ...rest);
    if (event.sender !== win.webContents) return { ok: false };
    let o; try { o = JSON.parse(payload.text); } catch { return { ok: false, why: 'bad request' }; }
    const op = Object.prototype.hasOwnProperty.call(OPS, o.op) ? OPS[o.op] : null; if (!op) return { ok: false, why: 'unknown request' };
    return op(o).catch(e => { log(o.op + ': ' + (e.stack || e.message)); return { ok: false, why: 'RealY had a problem. Check its log.' }; });
  });

  ai.pickInstalled(settings.model);
  win.webContents.on('did-finish-load', () => dress().catch(e => log('page: ' + e.message)));
  const timer = setInterval(tick, 1500);
  const end = () => { clearInterval(timer); ai.close(); }; electron.app.once('before-quit', end); win.once('closed', end); process.once('exit', () => ai.close());
  const hello = () => ({ ok: true, version: env.version, page: dressed }); let dressed = 'starting';
  globalThis.__realy = { hello, version: env.version, _test: env.test ? { view: async text => { await loadMoods(); return (await career(s => ({ ctx: detach(s, context(s, text, 7)), teams: s.teams.map(t => [t.id, t.name]) }))).value; }, tick, queue, ai, career, brain, add, idle: () => !running && !queue.length } : undefined };
  return dress().then(() => { dressed = 'ready'; log(`RealY ${env.version} is on (Hub ${electron.app.getVersion()})`); tick(); return hello(); }, e => { dressed = 'failed: ' + e.message; log('page: ' + (e.stack || e.message)); return { ok: false, why: 'the page part failed: ' + e.message }; });
}

if (typeof module !== 'undefined' && module.exports) module.exports = { installRealY };
