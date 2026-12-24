'use strict';
const assert = require('node:assert/strict'); const test = require('node:test');
const { createBrain } = require('../src/brain.js'); const B = createBrain();
const club = { id: 1, name: 'Team Falcons' }, others = [{ id: 1, name: 'Team Falcons' }, { id: 2, name: 'Twisted Minds' }, { id: 3, name: 'Rural' }];
const people = [{ kind: 'player', id: 10, name: 'Mirav', handle: 'mirav', rel: 'teammate', club: 'Team Falcons', heat: 0 }, { kind: 'player', id: 11, name: 'Osk', handle: 'osk', rel: 'opponent', club: 'Rural', heat: -40 },
  { kind: 'player', id: 12, name: 'Bigname', handle: 'bigname', rel: 'other', club: 'Twisted Minds', heat: 0 }, { kind: 'coach', name: 'Gregan', handle: 'gregan', rel: 'coach' }, { kind: 'club', name: 'Team Falcons', handle: 'teamfalcons', rel: 'club' }];
const ctx = (followers = 1e6, over = {}) => ({ me: { name: 'NMI', handle: 'nmi', club: 'Team Falcons', clubId: 1, clubHandle: 'teamfalcons', followers, line: 'starter at Team Falcons' }, p: B.PRONOUNS.he, people, cast: B.newCast('c1', club, others, ['mirav', 'osk']),
  facts: ['last series: won 3-1 against Rural, NMI 5 goals, MVP'], tone: 'real', lang: 'same', teamName: id => (others.find(t => t.id === id) || {}).name, form: ['W', 'W', 'L'], ...over });

test('cast is stable, unique and mixed', () => {
  const a = B.newCast('c1', club, others, ['mirav']), b = B.newCast('c1', club, others, ['mirav']);
  assert.deepEqual(a, b); assert.equal(new Set(a.map(f => f.h)).size, a.length); assert.ok(a.length >= 20);
  assert.ok(a.some(f => f.c === 1) && a.some(f => f.c && f.c !== 1)); assert.ok(a.every(f => /^[a-z0-9_]{4,22}$/.test(f.h)), a.map(f => f.h).join());
  assert.notDeepEqual(a.map(f => f.h), B.newCast('c2', club, others, []).map(f => f.h));
});
test('reads posts without AI', () => {
  const g = t => B.guess(t, people);
  assert.equal(g('sorry everyone, that loss is on me').kind, 'apology'); assert.equal(g('Osk is washed').kind, 'trash_talk'); assert.equal(g('Osk is washed').name, 'Osk'); assert.equal(g('Osk is washed').target, 'rival');
  assert.equal(g('we are going to win worlds, screenshot this').promise, true); assert.equal(g('pizza or shawarma tonight?').kind, 'question'); assert.equal(g('thank you all for the support').kind, 'thanks');
  assert.equal(g('My grandmother passed away. Taking a few days off').kind, 'personal'); assert.equal(g('gregan benched me again, useless').target, 'coach'); assert.equal(g('Mirav is insane, love playing with him').praise, true);
  assert.ok(B.isCrisis('i want to die')); assert.ok(!B.isCrisis('that loss killed me'));
});
test('AI reading is corrected by the text', () => {
  const r = B.settleRead({ gist: 'x', kind: 'joke', target: 'nobody', name: 'osk', attack: true, praise: false, promise: false }, 'Osk lol get good', people);
  assert.equal(r.name, 'Osk'); assert.equal(r.target, 'rival'); assert.equal(r.attack, true);
  assert.equal(B.settleRead({ kind: 'joke', target: 'nobody', name: '', attack: false, praise: false, promise: false }, 'my grandma passed away', people).kind, 'personal');
  assert.equal(B.settleRead(null, 'hello', people).kind, 'random');
});
test('comment sections fit your fame, stay varied and unique', () => {
  for (const [f, n] of [[126, 2], [5000, 3], [30000, 4], [1e6, 8]]) for (let i = 0; i < 60; i++) {
    const c = ctx(f), slots = B.direct(B.guess('My flip resets are finally clean, best in the region', people), c, B.rng('s' + i + f));
    assert.equal(slots.length, n); assert.equal(new Set(slots.map(s => s.handle)).size, n); assert.ok(slots.every(s => s.task && s.who && !/[{}]/.test(s.task + s.who)), JSON.stringify(slots));
    if (n >= 4) assert.ok(slots.some(s => ['against', 'worry', 'hit'].includes(s.stance)), 'someone disagrees'); assert.ok(new Set(slots.map(s => s.task)).size >= n - 1);
  }
});
test('nobody mocks a sad post', () => {
  for (let i = 0; i < 80; i++) { const slots = B.direct({ ...B.guess('My grandmother passed away', people), sad: true }, ctx(), B.rng('sad' + i)); assert.ok(slots.every(s => ['kind'].includes(s.stance) || s.type === 'club'), slots.map(s => s.stance).join()); assert.ok(slots.every(s => !s.fan || s.fan.heat >= -15)); }
});
test('someone you call out usually answers', () => {
  let hit = 0; for (let i = 0; i < 200; i++) if (B.direct({ ...B.guess('Osk is washed', people) }, ctx(), B.rng('h' + i)).some(s => s.handle === 'osk')) hit++;
  assert.ok(hit > 150, String(hit));
});
test('filter blocks what must never appear', () => {
  const c = ctx(), s = { handle: 'x_y', name: 'x', voice: 'plain', type: 'fan' }, ok = (t, o = {}) => B.check(t, s, c, { known: 'won 3-1 against Rural, 5 goals', ...o });
  for (const t of ['kys', 'he is cheating', 'nice boobs', 'your girlfriend left', 'as an AI I cannot', 'visit https://x.y', 'what a fucking miss']) assert.equal(ok(t).ok, false, t);
  for (const t of ['spicy take but the corner play was free', 'that was a cocky finish and I loved it', 'won the ball in the corner, technique was clean', 'class act, the assist was better than the goal']) assert.equal(ok(t).ok, true, t + ' ' + ok(t).why);
  assert.equal(ok('we lost 0-4 again').why, 'invented score'); assert.equal(ok('3-1 and it was not close').ok, true); assert.equal(ok('9 goals this series').why, 'invented stat'); assert.equal(ok('so true!').why, 'generic'); assert.equal(ok('keep grinding king').why, 'cliche');
  assert.equal(ok('that reset in the corner was so clean', { seen: ['that reset in the corner was really clean'] }).why, 'repeat'); assert.equal(B.check('what a fucking miss', s, { ...c, tone: 'spicy' }, {}).ok, true); assert.equal(B.check('damn that was close', s, { ...c, tone: 'clean' }, {}).ok, false);
  assert.equal(B.check('\u0643\u0633\u0628\u0646\u0627 \u0627\u0644\u064a\u0648\u0645', s, c, {}).ok, true, 'Arabic "we won today"');
});
test('voices really change the text', () => {
  const c = ctx(); assert.equal(B.check('You are right, Bro.', { handle: 'a', name: 'a', voice: 'text', type: 'fan' }, c, {}).text, 'ur right, bro'); assert.equal(B.check('"@nmi That Was Clean."', { handle: 'a', name: 'a', voice: 'lower', type: 'fan' }, c, {}).text, 'that was clean');
  assert.equal(B.check('x_y: clean one 😂😂🔥', { handle: 'x_y', name: 'q', voice: 'plain', type: 'fan' }, c, {}).text, 'clean one 😂');
});
test('replies can be read while the AI is still writing', () => {
  assert.deepEqual(B.pairs('{"a_1":"hey \\"you\\"","b":"hal'), [['a_1', 'hey "you"']]); assert.deepEqual(B.pairs('{\n "a":"x","b":"y"\n}'), [['a', 'x'], ['b', 'y']]);
});
test('effects are sensible and capped', () => {
  const c = ctx(), e = (t, today = {}) => B.effects(B.guess(t, people), c, B.rng('e' + t), today);
  const mate = e('Mirav is useless'); assert.ok(mate.trust < 0 && mate.morale[0].by < 0 && mate.followers < 0); const love = e('love playing with Mirav, legend'); assert.ok(love.morale[0].by > 0 && love.trust > 0);
  assert.ok(e('Osk is washed').heat.some(h => h.key === 'p11' && h.by < 0)); assert.equal(e('Mirav is useless', { trust: -6 }).trust, 0); assert.ok(Math.abs(e('Mirav is useless', { followers: -1e9 }).followers) === 0); assert.ok(Math.abs(e('thanks everyone').followers) <= 6000);
});
test('prompts are complete and stay small', () => {
  const c = ctx(), read = { ...B.guess('My flip resets are finally clean', people), gist: 'proud of his flip resets' }, slots = B.direct(read, c, B.rng('p')), m = B.repliesPrompt(c, { text: 'My flip resets are finally clean' }, read, slots), sch = B.repliesSchema(slots);
  assert.deepEqual(sch.required, slots.map(s => s.handle)); assert.ok(m.every(x => x.content && !/undefined|\{\w+\}/.test(x.content.replace(/\{"[^}]*\}/g, ''))), 'no holes'); assert.ok(m.map(x => x.content).join('').length < 10500, String(m.map(x => x.content).join('').length));
  for (const k of ['won', 'lost', 'move', 'talk']) for (let i = 0; i < 40; i++) { const ev = B.directEvent(k, c, B.rng(k + i), 5, i % 2 ? { text: 'we win this one, screenshot it' } : null); assert.ok(ev.length === 5 && ev.every(s => s.task && !/[{}]/.test(s.task + s.who)), k); }
  const a = B.answerPrompt(c, slots[0], [{ mine: true, text: 'hi' }, { handle: slots[0].handle, text: 'yo' }], ['he said you were right']); assert.ok(/YOU: yo/.test(a[1].content));
  assert.equal(B.langOf('مرحبا يا شباب'), 'Arabic'); assert.equal(B.langOf('hello @nmi'), 'same');
});

test('names that are everyday words only count when they are meant', () => {
  const says = t => B.says(t);
  assert.equal(says('yeah we won easy')('yeah', 'yeah'), 1); assert.equal(says('yeah we won easy')('Easy', 'easy'), 1); assert.equal(says('gg @easy good games')('Easy', 'easy'), 2);
  assert.equal(says('zen is not human')('zen', 'zen'), 2); assert.equal(says("zen's flick was unreal")('zen', 'zen'), 2); assert.equal(says('frozen lobby')('zen', 'zen'), 0);
  assert.equal(says('monkey moon again')('M0nkey M00n', 'm0nkeym00n'), 2); assert.equal(says('d7oom carried')('d7oom-24', 'd7oom24'), 1); assert.equal(says('one last scrim before the match')('Last Hope slk', 'lasthopeslk'), 0); assert.equal(says('karmine are strong')(B.short('Karmine Corp'), 'karminecorp'), 2); assert.equal(says('falcons are back')(B.short('Team Falcons'), 'teamfalcons'), 2); assert.equal(says('my team is back')(B.short('Team Falcons'), 'teamfalcons'), 0);
  const people = [{ kind: 'player', name: 'yeah', handle: 'yeah', rel: 'opponent' }, { kind: 'player', name: 'Rise.', handle: 'rise', rel: 'teammate' }];
  assert.equal(B.settleRead({ kind: 'brag', target: 'nobody', name: '', gist: 'won', attack: false, praise: false, promise: false }, 'yeah we won', people).name, '');
  const r = B.settleRead({ kind: 'thanks', target: 'teammate', name: 'Rise.', gist: 'praise', attack: false, praise: true, promise: false }, 'rise carried us today, what a player', people); assert.equal(r.name, 'Rise.'); assert.equal(r.target, 'teammate'); assert.equal(r.praise, true);
  assert.equal(B.settleRead(null, 'we rise again tomorrow', people).name, '', 'without the AI an everyday word is not a mention');
});

test('titles and milestones bring the right people', () => {
  const c = ctx(1e6); for (const kind of ['title', 'fame', 'won', 'lost', 'move', 'talk']) for (let i = 0; i < 40; i++) {
    const s = B.directEvent(kind, c, B.rng(kind + i), 5, null); assert.ok(s.length <= 5 && s.length >= 2, kind + s.length); assert.equal(new Set(s.map(x => x.handle)).size, s.length); for (const x of s) assert.ok(!/\{|undefined/.test(x.task + x.who), x.task + ' ' + x.who);
    if (kind === 'title') assert.ok(s.some(x => x.type === 'club'), 'the club announces a title');
  }
});

test('repairs lists with forgotten or misspelled names', () => {
  const o = ['kai', 'tom', 'eva', 'sam']; assert.deepEqual(B.pairs('{"kai":"one two","@Tom":"three","FOUR words here now","sma":"five"}', o), [['kai', 'one two'], ['tom', 'three'], ['eva', 'FOUR words here now'], ['sam', 'five']]);
  assert.deepEqual(B.pairs('```json\n{ "kai": "he said \\"gg\\", twice", "tom": "still wri', o), [['kai', 'he said "gg", twice']], 'unfinished text waits');
  assert.equal(B.alike('what did the guys say after the overtime went to you', 'That one hurts. Overtime was right there and we let it go.'), 0); assert.ok(B.alike('breaking news nmi claims the bench is a server error', 'breaking news: nmi claims bench was a server error') > 0.8);
});

test('no parrots, and pros keep it clean', () => {
  const c = ctx(), fan = B.fanSlot({ h: 'kai', n: 'Kai', k: 'joker', v: 'lower', c: null, f: 100, heat: 0 }, 'fun', 'x', c), pro = B.proSlot({ kind: 'player', id: 5, name: 'Mirav', handle: 'mirav', rel: 'teammate', club: 'Team Falcons', heat: 0 }, 'mate', 'x', c), post = '6 hours of freeplay today and my flip resets are finally clean. Who wants a 1v1?', o = { post, known: post, seen: [] };
  assert.equal(B.check('6 hours of freeplay. you always do that instead of playing real games', fan, c, o).text, 'you always do that instead of playing real games'); assert.equal(B.check('finally clean. big deal for a substitute', fan, c, o).text, 'finally clean. big deal for a substitute');
  assert.equal(B.check('you always do that shit in practice man', pro, c, o).why, 'swearing'); assert.equal(B.check('you always do that shit in practice man', fan, c, o).ok, true); assert.equal(B.check('you always do that shit in practice man', pro, { ...c, tone: 'spicy' }, o).ok, true);
});
