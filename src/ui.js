// RealY in the Hub's page. Adds to the Y screens that are already there (base Hub and Overhaul use the same ones).
// Every game function it touches is wrapped: the original still runs, RealY adds its part.
function realyPage(boot) {
  'use strict';
  if (window.__realy) { window.__realy.push({ t: 'boot', boot }); return; }
  if (typeof postHtml !== 'function' || typeof xMidHtml !== 'function' || typeof render !== 'function') throw Error('the Y page looks different in this Hub version');

  const R = { ai: boot.ai, set: boot.settings, version: boot.version, view: null, root: null, from: 'home', at: null, draft: {}, typing: {}, fresh: new Set(), pill: 0, pick: 'gemma', scroll: 0, busy: false, said: 0 };
  const call = (op, o) => window.hub.setDayNote({ day: 'realy/v1', text: JSON.stringify({ op, ...o }) });
  const D = () => (S && S.career && S.career.realy) || null;
  const T = id => D()?.th?.[id] || null;
  const on = () => R.set.on && (R.ai.installed || []).length > 0;
  const t = (text, v) => { try { return tl(text, v); } catch { return text.replace(/\{(\w+)\}/g, (_, k) => v?.[k] ?? ''); } };
  const e = s => esc(String(s ?? ''));
  const ico = d => `<svg class="ry-i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const I = {
    talk: ico('<path d="M4 5h16v11H9l-5 4z"/>'), heart: ico('<path d="M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.4 4.2 4.2 0 0 1 19.500 10c0 5.400-7.500 10-7.500 10z"/>'),
    mark: '<svg class="xs-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4zM8.500 10.500h.01M12 10.500h.01M15.500 10.500h.01"/></svg>', back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H4m0 0 7-7m-7 7 7 7"/></svg>'
  };
  const n = v => { try { return fmtCount(v || 0); } catch { return String(v || 0); } };
  const face = (a, cls) => accountFaceHtml({ kind: a.kind === 'fan' ? 'fan' : a.kind, id: a.authorId, clubId: a.clubId, name: a.name, handle: a.handle }, cls || 'x-face');
  const meNow = () => { const m = S.social?.me; return m ? { kind: 'player', authorId: m.id, name: m.name, handle: m.handle } : { kind: 'fan', name: 'You', handle: 'you' }; };
  const label = () => `<span class="x-sim" title="${e(t('Not a real tweet. Written by the game - nobody has said this in real life.'))}">${e(t('Not a real tweet'))}</span>`;
  const names = list => { const l = list.filter(Boolean); return l.length < 2 ? e(l[0] || '') : l.length === 2 ? e(l[0]) + ' ' + e(t('and')) + ' ' + e(l[1]) : e(l[0]) + ', ' + e(l[1]) + ' ' + e(t('and {n} others', { n: l.length - 2 })); };

  /* ---------------------------------------------------------------- one reply */
  function replyHtml(x, root, sub) {
    const key = x.kind === 'player' && x.authorId >= 0 ? 'p' + x.authorId : x.kind === 'club' ? 'c' + x.clubId : null;
    const club = x.kind === 'fan' && x.fanOf != null ? teamById(x.fanOf) : null, open = R.at === x.id;
    return `<article class="x-post ry-reply${sub ? ' ry-sub' : ''}${x.me ? ' ry-me' : ''}${R.fresh.has(x.id) ? ' ry-new' : ''}">${face(x)}<div class="x-body"><div class="x-head">` +
      `<span class="x-name${key ? ' pname" data-action="x-profile" data-key="' + key : ''}">${e(x.name)}</span>${x.verified ? `<span class="x-verified" title="${e(t('Verified'))}">&#10004;</span>` : ''}` +
      (club ? `<span class="ry-club" title="${e(club.name)}">${crest(club, 'tiny')}</span>` : '') + `<span class="x-handle">@${e(x.handle)}</span><span class="x-dot">&middot;</span><span class="x-time">${e(fmtDateShort(x.date))}</span>${x.me ? '' : label()}</div>` +
      `<div class="x-text" dir="auto">${linkifyPost(x.text)}</div><div class="x-actions ry-actions">` +
      `<button type="button" class="ry-act" data-ry="at" data-id="${x.id}" aria-expanded="${open}">${I.talk}<span>${e(t('Reply'))}</span></button>` +
      `<button type="button" class="ry-act ry-like${x.liked ? ' on' : ''}" data-ry="like" data-id="${x.id}" aria-pressed="${Boolean(x.liked)}" title="${e(t('Like'))}"${x.me ? ' disabled' : ''}>${I.heart}<span>${n(x.likes)}</span></button>` +
      (x.by ? `<span class="ry-by">${e(t('{name} liked this', { name: x.by }))}</span>` : '') + `</div>${open ? boxHtml(root, x) : ''}</div></article>`;
  }
  function boxHtml(root, x) {
    const id = 'ry-text-' + (x ? x.id : 'root'), v = R.draft[x ? x.id : 'r' + root] || '';
    return `<div class="ry-write${x ? ' ry-inline' : ''}">${x ? '' : face(meNow())}<div class="ry-field"><textarea id="${id}" class="ry-text" rows="1" maxlength="280" dir="auto" data-to="${x ? x.id : root}" placeholder="${e(x ? t('Reply to @{who}', { who: x.handle }) : t('Post your reply'))}" aria-label="${e(t('Your reply'))}">${e(v)}</textarea></div>` +
      `<button type="button" class="xs-follow sm ry-send" data-ry="reply" data-to="${x ? x.id : root}"${v.trim() ? '' : ' disabled'}>${e(t('Reply'))}</button></div>`;
  }
  function listHtml(root) {
    const all = T(root)?.r || [], kids = new Map(), byId = new Map(all.map(x => [x.id, x]));
    const top = x => { let y = x, i = 0; while (y && y.to !== root && byId.has(y.to) && i++ < 40) y = byId.get(y.to); return y; };
    for (const x of all) { const h = top(x); if (h !== x) { if (!kids.has(h.id)) kids.set(h.id, []); kids.get(h.id).push(x); } }
    return all.filter(x => top(x) === x).map(x => replyHtml(x, root, false) + (kids.get(x.id) || []).map(k => replyHtml(k, root, true)).join('')).join('');
  }
  function typingHtml(root) {
    const y = R.typing[root]; if (!y) return '';
    if (y.failed) return `<div class="ry-typing"><span>${e(t('The AI could not finish this one.'))}</span> <button type="button" class="ry-link" data-ry="again" data-id="${root}">${e(t('Try again'))}</button></div>`;
    if (!y.who?.length) return '';
    const who = y.who.filter(Boolean).map(h => '@' + h);
    return `<div class="ry-typing"><i></i><i></i><i></i><span>${who.length ? names(who) + ' ' + e(who.length === 1 ? t('is typing') : t('are typing')) : e(t('People are reading your post'))}</span></div>`;
  }
  // Big posts have far more replies than anybody reads. This fetches the next few.
  function moreHtml(root) {
    const th = T(root), p = wall().find(x => x.id === root); if (!on() || !th?.read || R.typing[root]?.who?.length || R.ai.held) return '';
    const shown = th.r.filter(x => !x.me).length; return shown && shown < 40 && Math.max(p?.replies || 0, p?.target?.replies || 0) > shown + 3 ? `<button type="button" class="ry-pill" data-ry="more" data-id="${root}">${e(t('Show more replies'))}</button>` : '';
  }
  function fxHtml(root) {
    const fx = T(root)?.fx; if (!fx) return ''; const out = [], chip = (good, text) => out.push(`<span class="${good ? 'up' : 'down'}">${good ? '&#9650;' : '&#9660;'} ${e(text)}</span>`);
    if (fx.followers) chip(fx.followers > 0, t('{n} followers', { n: (fx.followers > 0 ? '+' : '-') + n(Math.abs(fx.followers)) }));
    for (const m of (fx.morale || []).slice(0, 3)) chip(m.by > 0, m.by > 0 ? t('{name} liked that', { name: m.name }) : t('{name} did not like that', { name: m.name }));
    if (fx.trust) chip(fx.trust > 0, t("Manager's trust") + ' ' + (fx.trust > 0 ? '+' : '') + fx.trust);
    return out.length ? `<div class="ry-fx">${out.join('')}</div>` : '';
  }

  /* ---------------------------------------------------------------- the thread screen */
  function threadHtml() {
    const root = R.root, th = T(root), live = (S.social?.wall || S.career.social.posts || []).find(p => p.id === root) || th?.root;
    if (!live) return xHeadHtml(e(t('Post')), '', true).replace('data-action="x-back"', 'data-ry="back"') + xEmptyHtml(t('That post is gone.'));
    return `<div class="xs-head"><button type="button" class="xs-back" data-ry="back" aria-label="${e(t('Back'))}">${I.back}</button><div class="xs-head-text"><div class="xs-head-title">${e(t('Post'))}</div></div></div>` +
      `<div class="xs-feed ry-thread"><div class="ry-root">${postHtml(live)}</div><div id="ry-fx">${fxHtml(root)}</div>` +
      (th?.care ? `<div class="ry-care">${e(t('Nobody replies to this one. If it is about you and not about your character, please talk to someone you trust or to a helpline where you live. You matter more than any career.'))}</div>` : boxHtml(root, null)) +
      `<div id="ry-list">${listHtml(root)}</div><div id="ry-typing" aria-live="polite">${typingHtml(root) || moreHtml(root)}</div>` +
      `<div id="ry-state">${stateHtml()}</div></div>`;
  }

  // Says why nobody answers, when nobody can.
  function stateHtml() {
    const box = (text, act, name) => `<div class="ry-hint">${e(text)}${act ? ` <button type="button" class="ry-link" data-ry="${act}" data-model="${e(R.ai.model || R.pick)}">${e(name)}</button>` : ''}</div>`;
    if (!R.set.on) return box(t('RealY is turned off.'), 'settings', t('Open settings'));
    if (working()) return box(t('Answers start as soon as the AI is ready.'));
    if (!(R.ai.installed || []).length) return box(t('Nobody answers yet, the AI is not set up.'), 'settings', t('Set it up'));
    if (R.ai.phase === 'error') return box(R.ai.error || t('The AI did not start.'), 'use', t('Try again'));
    return R.ai.phase === 'starting' ? box(t('The AI is waking up. This takes a few seconds.')) : '';
  }

  /* ---------------------------------------------------------------- home: composer and one-time setup */
  const whoText = () => on() ? (R.ai.phase === 'error' ? t('The AI did not start. Look in RealY on the left.') : t('Fans and pros read this and answer.')) : working() ? t('Answers start as soon as the AI is ready.') : t('Nobody answers yet. Set up the AI below.');
  function composerHtml() {
    const v = R.draft.new || '';
    return `<div class="ry-write ry-compose">${face(meNow())}<div class="ry-field"><textarea id="ry-new" class="ry-text" rows="1" maxlength="280" dir="auto" placeholder="${e(t('What’s happening?'))}" aria-label="${e(t('Write a post'))}">${e(v)}</textarea>` +
      `<div class="ry-row"><span class="ry-note" id="ry-who">${e(whoText())}</span><span class="ry-count" id="ry-count">${v.length ? 280 - v.length : ''}</span>` +
      `<button type="button" class="xs-follow sm ry-send" data-ry="post"${v.trim() ? '' : ' disabled'}>${e(t('Post'))}</button></div></div></div>`;
  }
  const gb = v => (v / 1e9).toFixed(v < 1e9 ? 2 : 1);
  function progressHtml() {
    const a = R.ai, share = a.total ? Math.min(100, a.done / a.total * 100) : 0, left = a.speed > 1e5 && a.total ? Math.ceil((a.total - a.done) / a.speed / 60) : 0;
    const text = a.phase === 'downloading' ? t('{a} of {b} GB', { a: gb(a.done), b: gb(a.total) }) + (a.speed ? ` · ${(a.speed / 1e6).toFixed(0)} MB/s` : '') + (left ? ' · ' + t('about {n} min left', { n: left }) : '') : a.phase === 'checking' ? t('Checking the download') : t('Starting the AI');
    return `<div class="ry-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(share)}"><i style="width:${a.phase === 'downloading' ? share.toFixed(1) : 100}%"${a.phase === 'downloading' ? '' : ' class="wait"'}></i></div>` +
      `<div class="ry-row"><span class="ry-note">${e(text)}</span>${a.phase === 'downloading' ? `<button type="button" class="ry-link" data-ry="cancel">${e(t('Cancel'))}</button>` : ''}</div>`;
  }
  const working = () => ['downloading', 'checking'].includes(R.ai.phase) || (R.ai.phase === 'starting' && !(R.ai.installed || []).length);
  function pickHtml() {
    return Object.entries(R.ai.models || {}).map(([k, m]) => `<button type="button" class="xs-pick${R.pick === k ? ' on' : ''}" data-ry="pick" data-model="${k}" aria-pressed="${R.pick === k}"><span class="xs-pick-text"><span class="xs-pick-name">${e(m.name)} · ${m.gb} GB</span><span class="xs-pick-note">${e(t(m.note))}</span></span></button>`).join('');
  }
  function setupInner() {
    if (working()) return `<h2>${e(t('Getting the AI ready'))}</h2><p>${e(t('You can keep playing. This continues in the background and only happens once.'))}</p>${progressHtml()}`;
    return `<h2>${e(t('Give Y real answers'))}</h2><p>${e(t('Fans and pros will read what you write and answer it. A small AI does this on your own PC: free, private, no account, and it works offline after one download.'))}</p>` +
      (R.ai.phase === 'error' ? `<p class="ry-bad">${e(R.ai.error)}</p>` : '') + pickHtml() + `<button type="button" class="xs-follow ry-go" data-ry="install">${e(R.ai.phase === 'error' ? t('Try again') : t('Download and turn on'))}</button>`;
  }
  const setupHtml = () => (R.ai.installed || []).length || !R.set.on ? '' : `<section class="ry-setup" id="ry-setup">${setupInner()}</section>`;
  const pillHtml = () => R.pill ? `<button type="button" class="ry-pill" data-ry="pill">${e(t(R.pill === 1 ? 'Show {n} new post' : 'Show {n} new posts', { n: R.pill }))}</button>` : '';

  /* ---------------------------------------------------------------- settings screen */
  function settingsHtml() {
    const a = R.ai, inst = a.installed || [], seg = (key, rows) => `<div class="ry-seg" role="group">${rows.map(([v, name]) => `<button type="button" data-ry="set" data-key="${key}" data-value="${v}" aria-pressed="${R.set[key] === v}">${e(t(name))}</button>`).join('')}</div>`;
    const flag = (key, name, note) => `<button type="button" class="ry-flag" data-ry="set" data-key="${key}" data-value="${!R.set[key]}" role="switch" aria-checked="${R.set[key]}"><span><b>${e(t(name))}</b><small>${e(t(note))}</small></span><i></i></button>`;
    const now = a.held ? t('Resting while you play, so Rocket League gets the whole graphics card.') : a.phase === 'ready' ? t('Ready') + (a.gpu ? ' · ' + a.gpu : '') : a.phase === 'starting' ? t('Starting') : a.phase === 'error' ? a.error : working() ? '' : inst.length ? t('Ready') : t('Not set up yet');
    return `<div class="xs-head"><button type="button" class="xs-back" data-ry="back" aria-label="${e(t('Back'))}">${I.back}</button><div class="xs-head-text"><div class="xs-head-title">RealY</div><div class="xs-head-sub">${e(R.version)}</div></div></div><div class="ry-panel">` +
      `<h2>${e(t('AI'))}</h2><p class="ry-note${a.phase === 'error' ? ' ry-bad' : ''}">${e(now)}</p>${working() ? progressHtml() : ''}` +
      Object.entries(a.models || {}).map(([k, m]) => `<div class="ry-model"><span><b>${e(m.name)}</b><small>${e(t(m.note))} ${m.gb} GB, ${e(m.by)}, ${e(m.license)}</small></span>` + (inst.includes(k) ? (a.model === k ? `<em>${e(t('In use'))}</em>` : `<button type="button" class="xs-follow ghost sm" data-ry="use" data-model="${k}">${e(t('Use'))}</button>`) + `<button type="button" class="ry-link" data-ry="remove" data-model="${k}">${e(t('Delete'))}</button>` : `<button type="button" class="xs-follow ghost sm" data-ry="install" data-model="${k}"${working() ? ' disabled' : ''}>${e(t('Download'))}</button>`) + '</div>').join('') +
      `<h2>${e(t('How people talk'))}</h2>${seg('tone', [['clean', 'Clean'], ['real', 'Realistic'], ['spicy', 'Spicy']])}<p class="ry-note">${e(t({ clean: 'No swearing. Trash talk stays friendly.', real: 'Trash talk with a mild swear word here and there.', spicy: 'Fans can swear at you. Slurs and threats are always blocked.' }[R.set.tone]))}</p>` +
      `<h2>${e(t('Your career'))}</h2>${flag('effects', 'Posts affect your career', "Followers, teammates' morale, your manager's trust and rivalries.")}${flag('talk', 'People talk about you on their own', 'Fans and pros post about you between matches, not only after them.')}${flag('on', 'RealY', 'Turn everything off without removing the file.')}` +
      `<h2>${e(t('Something wrong?'))}</h2><p class="ry-note">${e(t('Copy the log and send it with a short note on what happened. It contains your latest posts and settings, nothing else.'))}</p><button type="button" class="xs-follow ghost sm" data-ry="log">${e(t('Copy log'))}</button></div>`;
  }

  /* ---------------------------------------------------------------- side box and notifications */
  function trendsHtml() {
    const c = S.career, d = D(); if (!c || !on()) return '';
    const f = S.social?.me?.followers || 0, me = S.social?.me, club = teamById(c.userTeamId), rows = [], seed = s => { let h = 7; for (const ch of String(s) + c.currentDate) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
    const region = (c.regions || []).find(r => r.id === club?.region)?.name || '', talk = (c.social?.posts || []).filter(p => p.ry && p.date >= shift(c.currentDate, -3)).length + Object.values(d?.th || {}).filter(x => x.root?.date >= shift(c.currentDate, -2)).reduce((a, x) => a + x.r.length, 0);
    if (me && talk) rows.push([t('Trending in {region}', { region: region || 'RLCS' }), me.name, Math.round(talk * (14 + f / 900) + seed(me.name) % 90), 'p' + me.id]);
    if (club) rows.push([t('Rocket League · Trending'), club.name, Math.round((club.followers || 9000) / 140 + seed(club.name) % 700), 'c' + club.id]);
    const ev = (c.events || []).find(x => x.stage !== 'done'); if (ev) rows.push([t('Esports'), ev.name, 1800 + seed(ev.name) % 14000, null]);
    const star = (S.social?.top || []).filter(x => !x.isUser)[seed('star') % 8]; if (star) rows.push([t('Rocket League · Trending'), star.name, Math.round((star.followers || 5000) / 90 + seed(star.name) % 900), 'p' + star.id]);
    return rows.length ? `<section class="xs-box ry-trends"><h2 class="xs-box-h">${e(t('What’s happening'))}</h2>${rows.map(r => `<${r[3] ? `button type="button" data-action="x-profile" data-key="${r[3]}"` : 'div'} class="ry-trend"><small>${e(r[0])}</small><b>${e(r[1])}</b><small>${e(t('{n} posts', { n: n(Math.max(12, r[2])) }))}</small></${r[3] ? 'button' : 'div'}>`).join('')}</section>` : '';
  }
  const shift = (d, k) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + k); return x.toISOString().slice(0, 10); };
  function notesHtml() { // [new and recent, older]
    const d = D(); if (!d?.notes?.length) return ['', '']; const out = [], old = [], done = new Set(), since = shift(S.career.currentDate, -1);
    for (const k of d.notes) {
      const th = d.th?.[k.root], x = th?.r.find(y => y.id === k.id); if (!x || x.me) continue; const parent = th.r.find(y => y.id === k.to), key = parent?.me ? 'a' + k.id : k.root; if (done.has(key)) continue; done.add(key);
      const mine = th.root.mine, group = parent?.me ? [x] : th.r.filter(y => !y.me && y.to === k.root).reverse(), fresh = d.notes.some(q => q.u && (parent?.me ? q.id === k.id : q.root === k.root));
      (fresh || k.d >= since ? out : old).push(`<button type="button" class="xs-note ry-noti${fresh ? ' fresh' : ''}" data-ry="open" data-id="${k.root}"><span class="ry-faces">${group.slice(0, 3).map(y => face(y, 'xs-note-face')).join('')}</span><span class="ry-noti-text"><span class="xs-note-line"><b>${names(group.map(y => y.name))}</b> ${e(parent?.me ? t('answered you') : mine ? t('replied to your post') : t('replied in a conversation you joined'))}</span><span class="xs-note-sub" dir="auto">${e((parent?.me ? x.text : th.root.text || '').slice(0, 130))}</span></span></button>`);
      if (out.length + old.length >= 20) break;
    }
    return [out.join(''), old.join('')];
  }

  /* ---------------------------------------------------------------- wrapping the game's screens */
  const wraps = {
    postHtml: prev => function (p) {
      const html = prev.apply(this, arguments); if (!p || p.id == null || !R.set.on) return html;
      const box = document.createElement('template'); box.innerHTML = html; const a = box.content.querySelector('article.x-post'); if (!a) return html;
      const th = T(p.id), row = a.querySelector('.x-actions'), first = row && row.firstElementChild; a.removeAttribute('data-ux-open'); a.dataset.ryOpen = p.id; a.classList.add('ry-post'); a.querySelector('.x-text')?.setAttribute('dir', 'auto');
      a.querySelectorAll('.x-reply-btn,.x-reply-box').forEach(x => x.remove());
      if (first) { const b = document.createElement('button'); b.type = 'button'; b.className = 'ry-act'; b.dataset.ry = 'open'; b.dataset.id = p.id; b.title = t('Reply'); b.innerHTML = I.talk + '<span>' + n(Math.max(p.replies || 0, th ? th.r.length : 0)) + '</span>'; first.replaceWith(b); }
      const fresh = (D()?.notes || []).filter(k => k.u && k.root === p.id).length, y = R.typing[p.id];
      if (R.view !== 'thread' && (fresh || y?.who?.length)) { const m = document.createElement('button'); m.type = 'button'; m.className = 'ry-more'; m.dataset.ry = 'open'; m.dataset.id = p.id; m.textContent = fresh ? t(fresh === 1 ? '{n} new reply' : '{n} new replies', { n: fresh }) : t('People are typing'); a.querySelector('.x-body')?.append(m); }
      return box.innerHTML;
    },
    // replies live in the thread, not loose in the feed
    threadPosts: prev => function (list) { return prev.call(this, (list || []).filter(p => !(R.set.on && p.replyTo != null && p.ry))); },
    xHomeHtml: prev => function () {
      const html = prev.apply(this, arguments); if (!R.set.on) return html; const at = html.indexOf('<div class="xs-feed">'); if (at < 0) return html;
      return html.slice(0, at) + composerHtml() + setupHtml() + `<div id="ry-pill">${pillHtml()}</div>` + html.slice(at);
    },
    xMidHtml: prev => function () { return R.view === 'thread' ? threadHtml() : R.view === 'settings' ? settingsHtml() : prev.apply(this, arguments); },
    xRailHtml: prev => function () {
      let html = prev.apply(this, arguments); if (R.view === 'settings') html = html.replace(/xs-nav on"/g, 'xs-nav"');
      const at = html.indexOf('<button class="xs-post"'), b = `<button type="button" class="xs-nav${R.view === 'settings' ? ' on' : ''}" data-ry="settings">${I.mark}<span>RealY</span></button>`;
      return at < 0 ? html : html.slice(0, at) + b + html.slice(at);
    },
    xSideHtml: prev => function () { const html = prev.apply(this, arguments), at = html.indexOf('<section class="xs-box'); return !R.set.on || at < 0 ? html : html.slice(0, at) + trendsHtml() + html.slice(at); },
    xNotificationsHtml: prev => function () {
      const html = prev.apply(this, arguments), [rows, old] = R.set.on ? notesHtml() : ['', '']; if (!rows && !old) return html; const at = html.indexOf('<div class="xs-feed">') + 21;
      if (!R.said) { R.said = 1; setTimeout(() => { call('seen').then(() => { for (const k of D()?.notes || []) delete k.u; R.said = 0; }).catch(() => { R.said = 0; }); }, 1200); }
      const rest = html.slice(at).replace(/<\/div>\s*$/, ''); return html.slice(0, at) + rows + (/^\s*<div class="xs-empty"/.test(rest) ? '' : rest) + old + '</div>';
    },
    render: prev => function () { counts(); const k = keep(); const r = prev.apply(this, arguments); back(k); return r; },
    renderWindows: prev => function () { counts(); const k = keep(); const r = prev.apply(this, arguments); back(k); return r; }
  };
  const mine = {};
  function wrapAll() { // other mods may replace a screen later. Then RealY goes around the new one.
    for (const k of Object.keys(wraps)) {
      if (typeof window[k] !== 'function' || window[k].__realy) continue; const prev = window[k], w = wraps[k](prev);
      let inside = false; const f = function () { if (inside) return prev.apply(this, arguments); inside = true; try { return w.apply(this, arguments); } finally { inside = false; } };
      if (k === 'postHtml' || k === 'threadPosts') window[k] = Object.assign(function () { return w.apply(this, arguments); }, prev, { __realy: 1 }); else window[k] = Object.assign(f, prev, { __realy: 1 }); mine[k] = window[k];
    }
  }
  // unread answers count in the red badges too
  function counts() { if (!S?.social || S.social.__ry || !R.set.on) return; const u = (D()?.notes || []).filter(x => x.u).length; S.social.mentions = (S.social.mentions || 0) + Math.min(9, u); S.social.__ry = 1; }
  const keep = () => { const a = document.activeElement; return a && /^ry-/.test(a.id || '') ? { id: a.id, s: a.selectionStart, e: a.selectionEnd } : null; };
  function back(k) { if (!k) return; const a = document.getElementById(k.id); if (!a || a === document.activeElement) return; a.focus({ preventScroll: true }); try { a.setSelectionRange(k.s, k.e); } catch { /* not a text box */ } grow(a); }
  const grow = a => { if (!a || a.tagName !== 'TEXTAREA') return; a.style.height = 'auto'; a.style.height = Math.min(260, a.scrollHeight) + 'px'; };

  /* ---------------------------------------------------------------- live updates without redrawing the whole page */
  const mid = () => document.querySelector('.xs-mid'), openY = () => Boolean(document.querySelector('.xs'));
  function paint() {
    if (R.view === 'thread') { const l = document.getElementById('ry-list'), y = document.getElementById('ry-typing'), f = document.getElementById('ry-fx'), k = keep(); if (l) l.innerHTML = listHtml(R.root); if (y) y.innerHTML = typingHtml(R.root) || moreHtml(R.root); if (f) f.innerHTML = fxHtml(R.root); const o = document.querySelector('.ry-root'), p = wall().find(x => x.id === R.root); if (o && p) o.innerHTML = postHtml(p); back(k); document.querySelectorAll('#ry-list .ry-text').forEach(grow); }
    else if (openY() && xView === 'home' && !R.view) { for (const a of document.querySelectorAll('.xs-feed article[data-ry-open]')) { const id = Number(a.dataset.ryOpen); if (!(id in R.typing) && !R.touched?.has(id)) continue; const p = wall().find(x => x.id === id); if (p) { const b = document.createElement('template'); b.innerHTML = postHtml(p); a.replaceWith(b.content.firstElementChild); } } }
  }
  const wall = () => S.social?.wall || S.career?.social?.posts || [];
  function stats(id, v) { if (!v) return; for (const l of new Set([S.career.social?.posts, S.career.social?.mine, S.social?.wall, S.social?.posts])) if (Array.isArray(l)) { const p = l.find(x => x.id === id); if (p) Object.assign(p, v); } }
  function redraw() { if (!S?.career) return; render(); document.querySelectorAll('.ry-text').forEach(grow); }
  function paintSetup() { const st = document.getElementById('ry-state'); if (st) st.innerHTML = stateHtml(); const w = document.getElementById('ry-who'); if (w) w.textContent = whoText(); const b = document.getElementById('ry-setup'); if (b) b.innerHTML = setupInner(); else if (R.view === 'settings' && openY()) { const m = mid(); if (m) { const y = m.scrollTop; m.innerHTML = settingsHtml(); m.scrollTop = y; } } }

  function push(m) {
    if (m.t === 'boot') { R.ai = m.boot.ai; R.set = m.boot.settings; return redraw(); }
    if (m.t === 'ai') { const was = (R.ai.installed || []).length; R.ai = m.ai; if (!was && (R.ai.installed || []).length) { showToast(t('Y is live. Say something.')); return redraw(); } return paintSetup(); }
    if (!S?.career) return; const d = D(); (R.touched ??= new Set()).add(m.root);
    if (m.t === 'mine') { if (openY() && ['home', 'profile'].includes(xView) && !R.view && !R.draft.new) go(m.root); return; }
    if (m.t === 'typing' && m.more && T(m.root)) T(m.root).read ||= {};
    if (m.t === 'typing') { if (m.who?.length || m.failed) R.typing[m.root] = m; else delete R.typing[m.root]; return paint(); }
    stats(m.root, m.stats);
    if (m.t === 'reply' && d) {
      const th = d.th[m.root]; if (th && !th.r.some(x => x.id === m.item.id)) { th.r.push(m.item); R.fresh.add(m.item.id); setTimeout(() => R.fresh.delete(m.item.id), 900); }
      if (m.quiet) { if (m.who?.length) R.typing[m.root] = { who: m.who }; else delete R.typing[m.root]; return paint(); } // people talking under somebody else's post: no notification
      const seen = R.view === 'thread' && R.root === m.root && openY() && !document.hidden; d.notes.unshift({ root: m.root, id: m.item.id, d: m.item.date, to: m.item.to, ...(seen ? {} : { u: 1 }) }); if (!seen && S.social) { S.social.mentions = (S.social.mentions || 0) + 1; badge(); } else if (seen) unread(m.root);
      if (m.who?.length) R.typing[m.root] = { who: m.who }; else delete R.typing[m.root]; return paint();
    }
    if (m.t === 'edit' && d) { const th = d.th[m.root], i = th ? th.r.findIndex(x => x.id === m.item.id) : -1; if (i >= 0) th.r[i] = m.item; delete R.typing[m.root]; return paint(); }
    if (m.t === 'done' && d) { const th = d.th[m.root]; if (th) { th.fx = m.fx; th.read ||= {}; } delete R.typing[m.root]; if (S.social?.me) S.social.me.followers = m.followers; const me = (S.career.players || []).find(p => p.id === S.career.userPlayerId); if (me) me.followers = m.followers; return paint(); }
    if (m.t === 'thread' && d) { const th = d.th[m.root]; if (th && m.care) th.care = 1; delete R.typing[m.root]; return redraw(); }
    if (m.t === 'post') { for (const l of new Set([S.career.social?.posts, S.social?.wall, S.social?.posts])) if (Array.isArray(l) && !l.some(p => p.id === m.post.id)) l.unshift(m.post); if (S.social) S.social.mentions = (S.social.mentions || 0) + 1; R.pill++; R.batch = (R.batch || 0) + 1; badge(); const b = document.getElementById('ry-pill'); if (b) b.innerHTML = pillHtml(); return; }
    if (m.t === 'saved') { const k = R.batch || 0; R.batch = 0; if (k && !openY()) showToast(t(k === 1 ? 'Someone is posting about you on Y.' : '{n} new posts about you on Y.', { n: k })); }
  }
  // one answered thread: its notes are read
  let readTimer; function unread(root) { clearTimeout(readTimer); readTimer = setTimeout(() => call('open', { root }).catch(() => {}), 1500); }
  function badge() { const c = (S.social?.mentions || 0) + (S.social?.unseenFollows || 0), b = [...document.querySelectorAll('.xs-nav')].find(x => x.dataset.view === 'notifications'); if (!b || !c) return; let s = b.querySelector('.xs-badge'); if (!s) { s = document.createElement('span'); s.className = 'xs-badge'; b.append(s); } s.textContent = c > 9 ? '9+' : c; }

  /* ---------------------------------------------------------------- moving around and sending */
  async function go(root) {
    if (!openY()) { const p = document.querySelector('[data-action="see-all"][data-key="x"]'); if (p) p.click(); }
    if (R.view !== 'thread') { R.scroll = mid()?.scrollTop || 0; R.from = xView; } R.view = 'thread'; R.root = Number(root); R.at = null; xView = 'home';
    try { const r = await call('open', { root: R.root }); const d = D(); if (r.ok && d) { d.th[R.root] = r.thread; let k = 0; for (const x of d.notes) if (x.root === R.root && x.u) { delete x.u; k++; } if (S.social && k) S.social.mentions = Math.max(0, (S.social.mentions || 0) - k); } else if (!r.ok) showToast(t(r.why || 'That post is gone.'), 'error'); } catch { /* shows what the page already has */ }
    redraw(); const m = mid(); if (m) m.scrollTop = 0;
  }
  function leave() { const y = R.scroll; R.view = null; R.root = null; R.at = null; xView = R.from || 'home'; redraw(); const m = mid(); if (m) m.scrollTop = y; }
  async function send(op, o, key, box) {
    if (R.busy) return; R.busy = true; const b = box && box.closest('.ry-write')?.querySelector('.ry-send'); if (b) b.disabled = true;
    try {
      const r = await call(op, o); if (!r || !r.ok) { showToast(t(r?.why || 'That did not work.'), 'error'); if (b) b.disabled = false; return; }
      delete R.draft[key]; if (box) box.value = '';
      if (op === 'post') { if (r.view?.career) S = r.view; if (r.lost) showToast(t('Posting a lot costs followers: -{n}', { n: n(r.lost) })); await go(r.id); }
      else { const th = T(o.root); if (th && !th.r.some(x => x.id === r.item.id)) { th.r.push(r.item); R.fresh.add(r.item.id); } R.at = null; if (R.view === 'thread') paint(); const el = document.querySelector('.ry-reply.ry-new:last-of-type'); el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    } catch (x) { showToast(t('That did not work.'), 'error'); if (b) b.disabled = false; } finally { R.busy = false; }
  }
  const ACT = {
    open: b => go(b.dataset.id), back: () => leave(), pill: () => { R.pill = 0; redraw(); const m = mid(); if (m) m.scrollTop = 0; },
    at: b => { const id = Number(b.dataset.id); R.at = R.at === id ? null : id; paint(); const a = document.getElementById('ry-text-' + id); if (a) { a.focus({ preventScroll: true }); a.closest('article').scrollIntoView({ block: 'nearest' }); } },
    post: () => { const a = document.getElementById('ry-new'); if (a?.value.trim()) send('post', { text: a.value }, 'new', a); },
    reply: b => { const a = b.closest('.ry-write').querySelector('textarea'), to = Number(b.dataset.to); if (a?.value.trim()) send('reply', { root: R.root, to, text: a.value }, to === R.root ? 'r' + R.root : to, a); },
    like: async b => { const r = await call('like', { root: R.root, id: Number(b.dataset.id) }); const th = T(R.root), i = th ? th.r.findIndex(x => x.id === r.item?.id) : -1; if (i >= 0) { th.r[i] = r.item; paint(); } },
    more: async b => { const id = Number(b.dataset.id); R.typing[id] = { who: [''] }; paint(); const r = await call('more', { root: id }); if (!r.ok) { delete R.typing[id]; paint(); } },
    again: async b => { delete R.typing[b.dataset.id]; await call('again', { root: Number(b.dataset.id) }); paint(); },
    pick: b => { R.pick = b.dataset.model; paintSetup(); }, install: async b => { const r = await call('install', { model: b.dataset.model || R.pick }); if (r.ai) { R.ai = r.ai; paintSetup(); } }, cancel: () => call('cancel'), use: b => call('use', { model: b.dataset.model }),
    remove: async b => { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = t('Really delete?'); return; } const r = await call('remove', { model: b.dataset.model }); if (r.ai) R.ai = r.ai; redraw(); },
    settings: () => { R.from = R.view ? R.from : xView; R.view = 'settings'; redraw(); const m = mid(); if (m) m.scrollTop = 0; },
    set: async b => { const v = b.dataset.value, r = await call('settings', { [b.dataset.key]: v === 'true' ? true : v === 'false' ? false : v }); if (r.ok) { R.set = r.settings; const y = mid()?.scrollTop || 0; redraw(); const m = mid(); if (m) m.scrollTop = y; } },
    log: async () => { const r = await call('log'); try { await navigator.clipboard.writeText(r.text); } catch { const a = document.createElement('textarea'); a.value = r.text; document.body.append(a); a.select(); document.execCommand('copy'); a.remove(); } showToast(t('Log copied.')); }
  };
  document.addEventListener('click', ev => {
    const b = ev.target.closest?.('[data-ry]');
    if (b) { ev.preventDefault(); ev.stopPropagation(); if (!b.disabled) Promise.resolve(ACT[b.dataset.ry]?.(b)).catch(x => console.error('[RealY]', x)); return; }
    const other = ev.target.closest?.('[data-action]'); if (other?.dataset.action === 'x-tweet-open') warm(); if (other?.dataset.action === 'x-tweet-send') setTimeout(() => call('look').catch(() => {}), 350);
    if (other && other.dataset.action !== 'see-all') { if (R.view && ['x-go', 'x-profile', 'x-back', 'big-close', 'tab'].includes(other.dataset.action)) { R.view = null; R.root = null; R.at = null; } return; }
    if (ev.target.closest?.('button,a,input,textarea,select,label') || String(getSelection() || '')) return;
    const p = ev.target.closest?.('article[data-ry-open]'); if (p && !(R.view === 'thread' && Number(p.dataset.ryOpen) === R.root)) { ev.preventDefault(); ev.stopPropagation(); go(p.dataset.ryOpen); }
  }, true);
  document.addEventListener('input', ev => {
    const a = ev.target; if (!a.classList?.contains('ry-text')) return; grow(a); const key = a.id === 'ry-new' ? 'new' : Number(a.dataset.to) === R.root ? 'r' + R.root : Number(a.dataset.to); R.draft[key] = a.value;
    const b = a.closest('.ry-write').querySelector('.ry-send'); if (b) b.disabled = !a.value.trim(); if (a.id === 'ry-new') { const c = document.getElementById('ry-count'); if (c) c.textContent = a.value.length ? 280 - a.value.length : ''; }
  }, true);
  document.addEventListener('keydown', ev => {
    const a = ev.target; if (!a.classList?.contains('ry-text')) return; ev.stopPropagation(); // the Hub has its own keys
    if (ev.key === 'Enter' && !ev.isComposing && (a.id === 'ry-new' ? ev.ctrlKey || ev.metaKey : !ev.shiftKey)) { ev.preventDefault(); a.closest('.ry-write').querySelector('.ry-send')?.click(); }
    if (ev.key === 'Escape') { ev.preventDefault(); if (R.at != null) { R.at = null; paint(); } else a.blur(); }
  }, true);

  let warmed = 0; const warm = () => { if (on() && !R.ai.held && Date.now() - warmed > 240000) { warmed = Date.now(); call('warm').catch(() => {}); } };
  document.addEventListener('focusin', ev => { if (ev.target.classList?.contains('ry-text')) warm(); });
  window.__realy = { push, state: R };
  R.pick = boot.settings.model || 'gemma'; wrapAll(); setInterval(wrapAll, 2000); if (S) redraw();
}

if (typeof module !== 'undefined' && module.exports) module.exports = { realyPage };
