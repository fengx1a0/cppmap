'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {webcrypto} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const catalog = ids => ({index: Object.fromEntries(ids.map(id => [id, {id}]))});
const demo = catalog([
  'DemoA01', 'DemoA02', 'DemoA03', 'DemoB01', 'DemoC01', 'DemoD01',
  'DemoEntry', 'DemoHall', 'DemoWC'
]);
const script = new vm.Script(source('store.js'), {filename: 'store.js'});
const LEGACY = 'necc.cp33.toy.fav';
const PREFIX = 'cpmap.cp33.v4.';
const DEVICE = PREFIX + 'device';
const OWNER = PREFIX + 'owner';
const JOURNAL = PREFIX + 'journal';
const BATCH = PREFIX + 'batch.';
const A = 'DemoA02', B = 'DemoB01', C = 'DemoWC', X = 'cpp:CP32|X';
const cpp = {event: 'CP32', code: 'X', products: [{title: '朋友专辑', club: '旧社团', heat: '2', extra: '保留'}]};
const plain = value => JSON.parse(JSON.stringify(value));
const add = (id, note) => ({type: 'add', id, note});
const change = (id, type, value) => ({type, id, value});
const ok = data => ({ok: true, json: async () => data});

class Storage extends Map {
  get length() { return this.size; }
  key(i) { return Array.from(this.keys())[i] ?? null; }
  getItem(k) {
    if (this.noRead) throw Error('denied');
    return this.get(k) ?? null;
  }
  setItem(k, v) {
    if (this.noWrite) throw Error('quota');
    this.set(k, v);
  }
  removeItem(k) { this.delete(k); }
  batches() { return [...this.keys()].filter(k => k.startsWith(BATCH)); }
}

function browser(storage = new Storage(), options = {}, M = demo) {
  const messages = [], changes = [], requests = [], events = {}, timers = new Map(), s = {};
  let serial = 0;
  const env = {
    crypto: webcrypto, AbortController, location: new URL('https://map.example/cpmap/'),
    localStorage: storage, navigator: {onLine: true}, isSecureContext: true,
    addEventListener: (name, callback) => { events[name] = callback; },
    setTimeout(fn, ms) { timers.set(++serial, {fn, ms}); return serial; },
    clearTimeout(id) { timers.delete(id); },
    async fetch(url, args) {
      requests.push({url, args});
      return ok(JSON.parse(args.body));
    },
    ...options
  };
  env.window = env;
  env.document = {addEventListener: env.addEventListener, hidden: false};
  script.runInNewContext(env);
  const store = env.CPRecords.create(M, s, {
    notify: msg => messages.push(msg),
    onChange: value => changes.push(plain(value))
  });
  const fire = (event, value = {}) => events[event](value);
  const run = () => {
    const first = [...timers.entries()].sort((a,b) => a[1].ms - b[1].ms)[0];
    assert.ok(first, 'expected a queued task');
    timers.delete(first[0]);
    return first[1].fn();
  };
  return {s, store, messages, changes, requests, timers, run, fire, env, storage};
}

test('demo IDs match the example server allowlist', () => {
  assert.deepEqual(Object.keys(demo.index).sort(), source('server/points.txt').trim().split(/\r?\n/));
});

test('both demo IDs and a large synthetic catalog survive one batch without opting in', () => {
  const large = catalog(Array.from({length: 12_000}, (_, i) => '测试点' + i));
  for (const M of [demo, large]) {
    const ids = Object.keys(M.index);
    const a = browser(undefined, {}, M);
    assert.equal(a.store.apply(ids.map(id => add(id))), ids.length);
    assert.deepEqual([...browser(a.storage, {}, M).s.fav], ids);
    assert.equal(a.storage.batches().length, 1);
    assert.equal(a.requests.length, 0);
    assert.equal(a.storage.has(DEVICE), false);
  }
});

test('legacy arrays, version 3, CPP metadata and other events migrate without touching their source', () => {
  for (const legacy of [
    [A, A, 'me', null, '__proto__', 'constructor', 'missing', B],
    {v: 3, ids: [A, 'me', B, X, 'cpp:unknown', A], done: {[A]: true, [B]: 'true', [X]: true},
      notes: {[B]: '备注', [X]: '外场'}, cpp: {[X]: cpp, [A]: {...cpp, event:'CP33'}}}
  ]) {
    const raw = JSON.stringify(legacy);
    const disk = new Storage([[LEGACY, raw]]);
    const {s, store} = browser(disk);
    assert.equal(disk.get(LEGACY), raw);
    assert.equal(store.status().local, true);
    for (const dict of [s.notes, s.cpp, s.done]) assert.equal(Object.getPrototypeOf(dict), null);
    assert.deepEqual([...s.fav], Array.isArray(legacy) ? [A, B] : [A, B, X]);
    if (!Array.isArray(legacy)) {
      assert.deepEqual(plain(s.cpp), legacy.cpp);
      assert.deepEqual(plain(s.notes), legacy.notes);
      assert.deepEqual(plain(s.done), {[A]: true, [X]: true});
      disk.delete(LEGACY);
      assert.deepEqual(plain(browser(disk).s.cpp), legacy.cpp);
      store.apply([change(X, 'remove'), change(A, 'remove')]);
      assert.deepEqual(plain(browser(disk).s.cpp), {});
    }
  }
});

test('quarantine invalid/future data, retain usable entries and original values', () => {
  for (const raw of ['{bad', '{"v":99,"ids":["DemoA02"]}', '{"ids":"bad"}']) {
    const disk = new Storage([[LEGACY, raw], [BATCH + 'broken', 'null'], [DEVICE, 'broken']]);
    const a = browser(disk);
    assert.ok(a.messages.length);
    assert.equal(a.store.status().cloud, 'unavailable');
    assert.equal(a.store.status().damaged, true);
    assert.equal(a.store.status().badDevice, true);
    assert.equal(a.store.apply([add('me'), add('unknown'), add('__proto__'), add(X), add(A)]), 1);
    assert.equal(a.store.setCloud(true), false);
    assert.deepEqual([...browser(disk).s.fav], [A]);
    assert.equal(disk.get(LEGACY), raw);
    assert.equal(disk.get(DEVICE), 'broken');
    assert.equal(disk.get(BATCH + 'broken'), 'null');
  }
});

test('damaged legacy and partial batches stay recoverable through edits, compaction and retry', () => {
  const key = BATCH + 'partial';
  const rows = {[A]:['0'.repeat(28),0,false,'仍然可读','',''], [B]:null};
  const original = JSON.stringify({rows,cpp:{}});
  const disk = new Storage([[LEGACY, '{bad'],[key,original]]);
  const a = browser(disk);
  assert.equal(a.store.status().damaged, true);
  assert.equal(a.store.status().skipped, 1);
  assert.equal(a.store.status().local, true);
  assert.equal(a.s.notes[A], '仍然可读');
  for (let i = 1; i <= 26; i++) a.store.apply([change(A, 'note', '本页' + i)]);
  a.store.retry();
  assert.equal(a.store.status().damaged, true);
  assert.equal(disk.get(LEGACY), '{bad');
  assert.equal(disk.get(key), original);
  disk.set(LEGACY, JSON.stringify({v:3, ids:[A,C], notes:{[A]:'旧值',[C]:'已找回'}}));
  a.store.retry();
  assert.equal(a.store.status().damaged, true);
  assert.equal(a.s.notes[A], '本页26');
  assert.equal(a.s.notes[C], '已找回');
  rows[B] = ['0'.repeat(28),1,true,'批次已找回','',''];
  disk.set(key, JSON.stringify({rows,cpp:{}}));
  a.store.retry();
  assert.equal(a.store.status().damaged, false);
  assert.equal(a.s.done[B], true);
  assert.deepEqual(plain(browser(disk).s.notes), {[A]:'本页26',[B]:'批次已找回',[C]:'已找回'});
});

test('storage events signal damage and recovery even without changes to valid rows', () => {
  const a = browser();
  a.storage.set(LEGACY, '{bad');
  a.fire('storage', {key:LEGACY});
  assert.equal(a.store.status().damaged, true);
  assert.deepEqual(a.changes, [{data:false}]);
  a.storage.set(LEGACY, '[]');
  a.fire('storage', {key:LEGACY});
  assert.equal(a.store.status().damaged, false);
  assert.deepEqual(a.changes, [{data:false},{data:false}]);
});

test('store trims complete Unicode characters, preserves batch order and ignores duplicate imports', () => {
  const {store, s, storage} = browser();
  store.apply([{...add(C, '  先逛  '), done: true}]);
  assert.equal(store.apply([add(A, '💙'.repeat(61)), add(B, '备忘'), add(C, '覆盖'), add(A)]), 2);
  assert.deepEqual([...s.fav], [A, B, C]);
  assert.equal(s.notes[A], '💙'.repeat(60));
  assert.equal(s.notes[C], '先逛');
  assert.equal(s.done[C], true);
  assert.equal(store.apply([change(C, 'done', 1), change(B, 'note', null)]), 0);
  store.apply([change(C, 'done', false), change(C, 'note', '')]);
  assert.equal(s.notes[C], undefined);
  assert.equal(s.done[C], undefined);
  store.apply([change(A, 'remove'), add(A), change(A, 'done', true), change(A, 'note', '新的')]);
  assert.deepEqual(plain(browser(storage).s), plain(s));
});

test('two stale tabs, field edits, deletion, compaction and re-add do not overwrite other IDs', () => {
  const a = browser(), b = browser(a.storage);
  a.store.apply([add(A), change(A, 'done', true)]);
  b.store.apply([add(B)]);
  assert.deepEqual([...b.s.fav], [B, A]);
  a.store.apply([change(A, 'note', '集章')]);
  b.store.apply([change(A, 'done', false)]);
  assert.equal(b.s.notes[A], '集章');
  b.store.apply([change(A, 'remove')]);
  assert.equal(a.store.apply([change(A, 'note', '过期的编辑')]), 0);
  assert.deepEqual([...a.s.fav], [B]);
  b.store.apply([add(A, '重加')]);
  assert.equal(a.store.apply([change(A, 'remove')]), 0);
  for (let i = 0; i < 80; i++) {
    const page = i % 2 ? a : b;
    page.store.apply([change(B, 'note', String(i))]);
  }
  a.fire('storage', {key:a.storage.batches().at(-1)});
  b.fire('storage', {key:a.storage.batches().at(-1)});
  assert.deepEqual(plain(a.s), plain(b.s));
  assert.deepEqual(plain(a.s), plain(browser(a.storage).s));
  assert.equal(a.s.notes[A], '重加');
  assert.equal(a.s.notes[B], '79');
  assert.ok(a.storage.batches().length <= 24);
  assert.deepEqual(b.changes.at(-1), {data:true});
});

test('simultaneous writes made before storage events still converge on independent fields', () => {
  const source = browser();
  source.store.apply([add(A)]);
  const a = browser(new Storage(source.storage)), b = browser(new Storage(source.storage));
  a.store.apply([add(B), change(A, 'done', true)]);
  b.store.apply([add(C), change(A, 'note', '买贴纸')]);
  const left = browser(new Storage([...a.storage, ...b.storage]));
  const right = browser(new Storage([...b.storage, ...a.storage]));
  assert.deepEqual(plain(left.s), plain(right.s));
  assert.equal(left.s.done[A], true);
  assert.equal(left.s.notes[A], '买贴纸');
  assert.equal(left.s.fav.length, 3);
});

test('editor expectations survive storage delivery and reject stale saves and confirmations', () => {
  for (const delivered of [true,false]) {
    for (const [ops, reason] of [
      [[change(A,'remove')], 'removed'],
      [[change(A,'remove'),add(A,'新加入')], 'replaced'],
      [[change(A,'note','别人修改')], 'note'],
      [[change(A,'done',true)], 'done']
    ]) {
      const a = browser();
      a.store.apply([add(A, '初始值')]);
      const b = browser(a.storage);
      const expected = b.store.version(A);
      a.store.apply(ops);
      if (delivered) b.fire('storage', {key:a.storage.batches().at(-1)});
      const errors = [];
      const submit = op => b.store.apply([{...op,expected}], reason => errors.push(reason));
      const before = a.storage.batches().length;
      assert.equal(submit(change(A,'remove')), 0);
      assert.deepEqual(errors, [reason]);
      if (reason === 'done') {
        assert.equal(submit(change(A,'note','并行备注')), 1);
        const restored = browser(a.storage);
        assert.equal(restored.s.done[A], true);
        assert.equal(restored.s.notes[A], '并行备注');
      } else {
        assert.equal(submit(change(A,'note','旧页')), 0);
        assert.deepEqual(errors, [reason,reason]);
        assert.equal(a.storage.batches().length, before);
        assert.deepEqual(plain(b.s), plain(a.s));
        assert.deepEqual(plain(browser(a.storage).s), plain(a.s));
      }
    }
  }
});

test('a newer cloud note invalidates only the stale field while a concurrent visit still merges', async () => {
  const a = browser();
  a.store.apply([add(A,'初始备注')]);
  const expected = a.store.version(A);
  a.store.setCloud(true);
  a.env.fetch = async (_,args) => {
    const value = JSON.parse(args.body);
    value.records[A][3] = '别处更新';
    value.records[A][5] = '000000000010' + 'a'.repeat(16);
    return ok(value);
  };
  await a.run();
  assert.equal(a.s.notes[A], '别处更新');
  const errors = [];
  assert.equal(a.store.apply([{...change(A,'note','旧草稿'),expected}], r => errors.push(r)), 0);
  assert.deepEqual(errors, ['note']);
  assert.equal(a.store.apply([{...change(A,'done',true),expected}]), 1);
  assert.equal(a.s.notes[A], '别处更新');
  assert.equal(a.s.done[A], true);
});

test('blocked reads or quota failures keep an in-memory list and can retry', () => {
  for (const failure of ['noRead','noWrite']) {
    const disk = new Storage([[LEGACY, JSON.stringify([B])]]);
    disk[failure] = true;
    const a = browser(disk);
    assert.equal(a.store.status().local, false);
    assert.equal(a.store.setCloud(true), false);
    assert.equal(a.store.apply([add(A, '本页')]), 1);
    assert.equal(a.s.notes[A], '本页');
    assert.ok(a.messages.some(text => text.includes('当前页面')));
    disk[failure] = false;
    a.store.retry();
    assert.equal(a.store.status().local, true);
    assert.deepEqual([...browser(disk).s.fav], [A, B]);
  }
});

test('plaintext HTTP and missing APIs cannot create credentials or upload', () => {
  for (const options of [{location:new URL('http://map.example/')}, {crypto:null}, {isSecureContext:false}]) {
    const a = browser(undefined,options);
    assert.equal(a.store.status().cloud, 'unavailable');
    assert.equal(a.store.setCloud(true), false);
    a.store.apply([add(A)]);
    a.fire('online');
    assert.equal(a.timers.size, 0);
    assert.equal(a.storage.has(DEVICE), false);
  }
  const local = browser(undefined, {location:new URL('http://localhost:123/'), isSecureContext:false});
  assert.equal(local.store.setCloud(true), true);
});

test('explicit consent, private payload, pause, reload and durable offline changes', async () => {
  const offline = {navigator:{onLine:false}};
  const a = browser(undefined, offline);
  a.store.apply([add(C), change(C,'remove'), {...add(A,'本场'),data:cpp}, {...add(X,'外场'),data:cpp}]);
  assert.equal(a.store.status().cloud, 'off');
  assert.equal(a.store.setCloud(true), true);
  a.store.apply([add(B), change(A,'note','改过'), change(A,'done',true), change(X,'note','外场修改'), change(X,'done',true)]);
  a.store.apply([change(B,'remove')]);
  assert.equal(a.store.status().cloud, 'pending');
  assert.equal(a.timers.size, 0);
  const b = browser(a.storage, offline);
  b.env.navigator.onLine = true;
  b.fire('online');
  await b.run();
  assert.equal(b.store.status().cloud, 'saved');
  const {url,args} = b.requests[0], rows = JSON.parse(args.body).records;
  assert.equal(url, '/cpmap/api/sync');
  assert.equal(args.method, 'POST');
  assert.equal(args.redirect, 'error');
  assert.equal(args.referrerPolicy, 'same-origin');
  assert.equal(args.referrer, '/');
  assert.equal(args.credentials, 'omit');
  assert.equal(args.mode, 'same-origin');
  assert.equal(args.cache, 'no-store');
  assert.match(args.headers.Authorization, /^Bearer [a-f\d]{32}\.[a-f\d]{64}$/);
  assert.deepEqual(Object.keys(rows).sort(), [A,B].sort());
  assert.equal(rows[B].length, 1);
  assert.equal(rows[A][2], true);
  assert.equal(rows[A][3], '改过');
  assert.doesNotMatch(args.body, /CP32|外场|朋友专辑|products|Bearer|token/);
  assert.deepEqual(plain(b.s.cpp[X]), cpp);
  assert.equal(b.s.notes[X], '外场修改');
  assert.equal(b.s.done[X], true);
  assert.equal(b.store.setCloud(false), true);
  const paused = browser(a.storage);
  paused.store.apply([change(A,'done',false)]);
  assert.equal(paused.timers.size, 0);
  assert.equal(paused.store.status().cloud, 'off');
  paused.store.setCloud(true);
  await paused.run();
  assert.equal(paused.requests[0].args.headers.Authorization, args.headers.Authorization);
});

test('local-only lists, including empty and cleared lists, never inherit a substituted UID', async () => {
  const other = browser();
  other.store.setCloud(true);
  const credential = other.storage.get(DEVICE);
  for (const initial of ['empty', 'removed', 'current', 'legacy', 'legacy-empty']) {
    const disk = new Storage();
    if (initial.startsWith('legacy')) {
      disk.set(LEGACY, JSON.stringify(initial === 'legacy' ? [A] : []));
    } else {
      const local = browser(disk);
      if (initial === 'current') local.store.apply([{...add(A,'本机'),done:true}]);
      if (initial === 'removed') local.store.apply([add(A),change(A,'remove')]);
      assert.equal(disk.has(DEVICE), false);
    }
    disk.set(DEVICE, credential);
    const a = browser(disk);
    const expected = ['current','legacy'].includes(initial) ? [A] : [];
    a.fire('online');
    a.fire('pageshow', {persisted:true});
    a.fire('visibilitychange');
    a.store.retry();
    assert.equal(a.store.status().backupIssue, 'changed');
    assert.equal(a.store.status().cloud, 'off');
    assert.deepEqual([...a.s.fav], expected);
    assert.equal(a.timers.size, 0);
    assert.equal(a.requests.length, 0);
    assert.equal(disk.get(DEVICE), credential);
    assert.equal(a.store.setCloud(true), true);
    const fresh = JSON.parse(disk.get(DEVICE));
    assert.notEqual(fresh.id, JSON.parse(credential).id);
    assert.notEqual(fresh.token, JSON.parse(credential).token);
    assert.equal(disk.get(OWNER).includes(fresh.token), false);
    await a.run();
    const rows = JSON.parse(a.requests[0].args.body).records;
    assert.deepEqual(Object.keys(rows), expected);
    if (initial === 'current') assert.deepEqual(rows[A].slice(2,4), [true,'本机']);
  }
});

test('a lost or replaced identity blocks pending work and preserves offline edits on reload', async () => {
  for (const field of ['missing','id','token','since','broken']) {
    const a = browser();
    a.store.apply([add(A,'原有')]);
    a.store.setCloud(true);
    const original = a.storage.get(DEVICE);
    const d = JSON.parse(original);
    if (field === 'missing') a.storage.delete(DEVICE);
    else if (field === 'broken') a.storage.set(DEVICE, '{bad');
    else a.storage.set(DEVICE, JSON.stringify({...d,[field]:'1'.repeat(d[field].length)}));
    await a.run(); // the queued sync runs before its storage event
    assert.equal(a.requests.length, 0);
    assert.equal(a.store.status().backupIssue, 'changed');
    a.env.navigator.onLine = false;
    a.store.apply([change(A,'note','离线编辑'),change(A,'done',true),add(B)]);
    a.storage.set(DEVICE, original);
    const b = browser(a.storage);
    b.fire('online');
    assert.equal(b.timers.size, 0);
    assert.equal(b.store.status().backupIssue, 'changed');
    assert.deepEqual([...b.s.fav], [B,A]);
    assert.equal(b.s.notes[A], '离线编辑');
    assert.equal(b.s.done[A], true);
    b.store.setCloud(true);
    await b.run();
    assert.notEqual(JSON.parse(b.storage.get(DEVICE)).id, d.id);
    assert.deepEqual(JSON.parse(b.requests[0].args.body).records[A].slice(2,4), [true,'离线编辑']);
  }
});

test('copying both credential and owner cannot rebind another journal, even on reload', async () => {
  const other = browser();
  other.store.apply([add(B, '另一份')]);
  other.store.setCloud(true);
  for (const reload of [false,true]) {
    for (const backedUp of [false,true]) {
      const a = browser();
      a.store.apply([add(A, '本机')]);
      if (backedUp) a.store.setCloud(true);
      for (const key of [DEVICE, OWNER]) a.storage.set(key, other.storage.get(key));
      const tab = reload ? browser(a.storage) : a;
      tab.store.retry();
      assert.equal(tab.store.status().backupIssue, 'changed');
      assert.equal(tab.timers.size, 0);
      assert.equal(tab.s.notes[A], '本机');
      assert.equal(tab.store.setCloud(true), true);
      assert.notEqual(a.storage.get(DEVICE), other.storage.get(DEVICE));
      await tab.run();
      assert.deepEqual(Object.keys(JSON.parse(tab.requests[0].args.body).records), [A]);
    }
  }
});

test('an existing v4 owner upgrades in place, but a local journal cannot use a standalone credential', async () => {
  const a = browser(), disk = a.storage;
  a.store.apply([add(A,'原记录')]);
  a.store.setCloud(true);
  const d = JSON.parse(disk.get(DEVICE));
  disk.delete(JOURNAL);
  disk.set(OWNER, d.id + '.' + d.since);
  const upgraded = browser(disk);
  await upgraded.run();
  assert.equal(upgraded.s.notes[A], '原记录');
  assert.equal(upgraded.requests[0].args.headers.Authorization, 'Bearer ' + d.id + '.' + d.token);
  assert.ok(disk.get(OWNER).endsWith('.' + disk.get(JOURNAL)));
  assert.ok(!upgraded.requests[0].args.body.includes(disk.get(JOURNAL)));
  disk.delete(OWNER);
  for (const key of disk.batches()) disk.delete(key);
  const empty = browser(disk);
  assert.equal(empty.store.status().backupIssue, 'changed');
  assert.equal(empty.timers.size, 0);
});

test('a second tab initialising the journal during the first read keeps its list and consent', () => {
  const disk = new Storage();
  let b;
  disk.getItem = function(key) {
    const value = Storage.prototype.getItem.call(this,key);
    if (key === JOURNAL) {
      delete this.getItem;
      b = browser(disk);
      b.store.apply([add(B)]);
      b.store.setCloud(true);
    }
    return value;
  };
  const a = browser(disk);
  a.store.apply([add(A)]);
  b.store.retry();
  assert.deepEqual([...b.s.fav], [A,B]);
  assert.equal(b.store.status().cloud, 'pending');
  assert.equal(a.store.status().cloud, 'pending');
});

test('losing a credential stops an in-flight reply even if the pause cannot be written or delivery is late', async () => {
  for (const delayed of [false,true]) {
    const a = browser(), disk = a.storage;
    a.store.apply([add(A,'本机')]);
    a.store.setCloud(true);
    let resolve;
    a.env.fetch = () => new Promise(done => { resolve = done; });
    const pending = a.run();
    const raw = disk.get(DEVICE);
    disk.delete(DEVICE);
    if (delayed) disk.set(DEVICE,raw);
    else disk.noWrite = true;
    a.fire('storage', {key:DEVICE,oldValue:raw,newValue:null});
    assert.equal(a.store.status().backupIssue, 'changed');
    disk.noWrite = false;
    disk.set(DEVICE,raw);
    const row = ['000000001000' + '1'.repeat(16),0,true,'旧副本','',''];
    resolve(ok({v:1,records:{[A]:row}}));
    await pending;
    a.store.retry();
    assert.equal(a.timers.size, 0);
    assert.equal(a.s.notes[A], '本机');
    const restored = browser(disk);
    assert.equal(restored.store.status().backupIssue, 'changed');
    assert.equal(restored.s.notes[A], '本机');
  }
});

test('an auth failure while storage is unreadable still disables only the rejected credential', async () => {
  const a = browser(), disk = a.storage;
  a.store.apply([add(A,'本机')]);
  a.store.setCloud(true);
  let resolve;
  a.env.fetch = () => new Promise(done => { resolve = done; });
  const pending = a.run();
  disk.noRead = true;
  resolve({ok:false,status:403});
  await pending;
  disk.noRead = false;
  a.store.retry();
  assert.equal(a.timers.size, 0);
  assert.equal(a.store.status().backupIssue, 'rejected');
  const b = browser(disk);
  assert.equal(b.store.status().backupIssue, 'rejected');
  const oldValue = disk.get(DEVICE);
  assert.equal(b.store.setCloud(true), true);
  a.store.retry();
  a.fire('storage', {key:DEVICE,oldValue,newValue:null});
  assert.equal(a.store.status().backupIssue, '');
  assert.equal(a.timers.size, 1);
});

test('a rejected credential stays paused across retries, tabs and reloads until a fresh opt-in', async () => {
  for (const status of [401,403]) {
    const a = browser();
    a.store.apply([add(A,'原备注')]);
    a.store.setCloud(true);
    const config = a.storage.get(DEVICE);
    const b = browser(a.storage);
    a.env.fetch = async () => ({ok:false, status});
    await a.run();
    b.fire('storage',{key:OWNER});
    assert.equal(a.storage.get(DEVICE), config);
    for (const tab of [a,b,browser(a.storage)]) {
      tab.store.retry();
      tab.fire('online');
      assert.equal(tab.store.status().backupIssue, 'rejected');
      assert.equal(tab.timers.size, 0);
      assert.equal(tab.s.notes[A], '原备注');
    }
    b.store.apply([change(A,'note','保留新备注')]);
    b.store.setCloud(true);
    await b.run();
    assert.notEqual(JSON.parse(a.storage.get(DEVICE)).id, JSON.parse(config).id);
    assert.equal(JSON.parse(b.requests[0].args.body).records[A][3], '保留新备注');
  }
});

test('a late success or auth failure cannot merge or disable a replacement backup in another tab', async () => {
  for (const deliverEvent of [false,true]) {
    for (const reject of [false,true]) {
      const a = browser();
      a.store.apply([add(A,'旧身份')]);
      a.store.setCloud(true);
      let resolve;
      a.env.fetch = () => new Promise(done => { resolve = done; });
      const pending = a.run();
      a.storage.removeItem(DEVICE);
      const b = browser(a.storage);
      b.store.apply([change(A,'remove'), add(B,'只保留本机')]);
      b.store.setCloud(true);
      const next = a.storage.get(DEVICE);
      if (deliverEvent) a.fire('storage',{key:DEVICE});
      const row = ['000000001000' + '1'.repeat(16), 0, true, '不要合并', '', ''];
      resolve(reject ? {ok:false,status:403} : ok({v:1, records:{[A]:row,[C]:row}}));
      await pending;
      assert.equal(a.storage.get(DEVICE), next);
      assert.equal(a.store.status().backupIssue, '');
      assert.deepEqual([...a.s.fav], [B]);
      assert.equal(a.s.notes[B], '只保留本机');
      await b.run();
      assert.equal(b.store.status().cloud, 'saved');
      assert.deepEqual(Object.keys(JSON.parse(b.requests[0].args.body).records), [B]);
      assert.deepEqual([...browser(a.storage).s.fav], [B]);
    }
  }
});

test('stale tabs cannot upload cached wishes after another tab clears storage and starts over', async () => {
  for (const fullClear of [false,true]) {
    const a = browser();
    a.store.apply([add(A,'已清空')]);
    a.store.setCloud(true);
    let resolve;
    a.env.fetch = () => new Promise(done => { resolve = done; });
    const pending = a.run();
    if (fullClear) a.storage.clear();
    else {
      for (const key of a.storage.batches()) a.storage.removeItem(key);
      a.storage.removeItem(DEVICE);
    }
    const b = browser(a.storage);
    if (fullClear) b.store.apply([add(B,'新列表')]);
    b.store.setCloud(true);
    const expected = fullClear ? [B] : [];
    const old = ['000000001000' + '1'.repeat(16),0,false,'已清空','',''];
    resolve(ok({v:1,records:{[A]:old}}));
    await pending;
    assert.deepEqual([...a.s.fav], expected);
    let sent;
    a.env.fetch = async (_, args) => ok(sent = JSON.parse(args.body));
    await a.run();
    assert.deepEqual(Object.keys(sent.records), expected);
    assert.deepEqual([...browser(a.storage).s.fav], expected);
  }
});

test('a missed clear event discards unsaved edits and readable rows of a damaged batch before a new backup', async () => {
  for (const partial of [false,true]) {
    const disk = new Storage();
    if (partial) disk.set(BATCH + 'partial', JSON.stringify({
      rows:{[A]:['0'.repeat(28),0,false,'旧稿','',''],[C]:null}, cpp:{}
    }));
    const a = browser(disk);
    if (!partial) a.store.apply([add(A)]);
    a.store.setCloud(true);
    if (!partial) {
      disk.noWrite = true;
      a.store.apply([change(A,'note','旧稿')]);
      disk.noWrite = false;
    }
    assert.equal(a.s.notes[A], '旧稿');
    disk.clear();
    const b = browser(disk);
    b.store.apply([add(B,'新列表')]);
    b.store.setCloud(true);
    a.store.retry();
    await a.run();
    assert.deepEqual(Object.keys(JSON.parse(a.requests[0].args.body).records), [B]);
    assert.deepEqual([...a.s.fav], [B]);
    assert.deepEqual([...browser(disk).s.fav], [B]);
    assert.equal(a.store.status().damaged, false);
  }
});

test('discard cached rows from a missing partial batch even when the rest of the journal remains', () => {
  const key = BATCH + 'partial';
  const rows = {[A]:['0'.repeat(28),0,false,'旧稿','',''],[C]:null};
  const disk = new Storage([[key, JSON.stringify({rows,cpp:{}})]]);
  const a = browser(disk);
  a.store.apply([add(B)]);
  disk.delete(key);
  a.store.retry();
  assert.deepEqual([...a.s.fav], [B]);
  assert.equal(a.store.status().damaged, false);
});

test('a stale editor cannot change a reimported legacy wish with identical timestamps after a clear', () => {
  const disk = new Storage([[LEGACY, JSON.stringify([A])]]);
  const a = browser(disk), expected = a.store.version(A);
  disk.clear();
  disk.set(LEGACY, JSON.stringify({ids:[A],notes:{[A]:'新清单'}}));
  browser(disk);
  const conflicts = [];
  assert.equal(a.store.apply([{...change(A,'note','旧稿'),expected}], reason => conflicts.push(reason)), 0);
  assert.deepEqual(conflicts, ['replaced']);
  assert.equal(a.s.notes[A], '新清单');
});

test('ordinary compaction keeps an unsaved draft and merges concurrent edits on the same journal', async () => {
  const a = browser(), disk = a.storage;
  a.store.apply([add(A)]);
  a.store.setCloud(true);
  const b = browser(disk);
  disk.noWrite = true;
  a.store.apply([change(A,'note','草稿'),add(B)]);
  disk.noWrite = false;
  b.store.apply([change(A,'done',true),add(C)]);
  for (let i = 0; i < 25; i++) b.store.apply([change(C,'note',String(i))]);
  a.store.retry();
  await a.run();
  const {records} = JSON.parse(a.requests[0].args.body);
  assert.deepEqual(records[A].slice(2,4), [true,'草稿']);
  assert.ok(records[B]);
  assert.equal(records[C][3], '24');
  assert.deepEqual(plain(browser(disk).s), plain(a.s));
});

test('a delayed response cannot erase edits or restore data after pause', async () => {
  const a = browser();
  a.store.apply([add(A)]);
  a.store.setCloud(true);
  let resolve, sent;
  a.env.fetch = (_, args) => new Promise(yes => { resolve = yes; sent = JSON.parse(args.body); });
  const first = a.run();
  assert.equal(a.store.status().cloud, 'syncing');
  a.store.apply([change(A,'note','刚编辑'), add(B)]);
  resolve(ok(sent));
  await first;
  assert.equal(a.store.status().cloud,'pending');
  assert.equal(a.s.notes[A], '刚编辑');
  const second = a.run();
  a.store.setCloud(false);
  resolve(ok({v:1,records:{[C]:['0'.repeat(28),0,false,'', '', '']}}));
  await second;
  assert.equal(a.store.status().cloud, 'off');
  assert.deepEqual([...a.s.fav], [B,A]);
  assert.equal(a.timers.size, 0);
});

test('pause persists under batch quota pressure and is retried before any new upload', () => {
  const a = browser();
  a.store.setCloud(true);
  const disk = a.storage;
  disk.setItem = function (key, value) {
    if (key.startsWith(BATCH)) throw Error('batch exceeds quota');
    Storage.prototype.setItem.call(this, key, value);
  };
  a.store.apply([add(A)]);
  assert.equal(a.store.status().local, false);
  assert.equal(a.store.setCloud(false), true);
  assert.equal(JSON.parse(disk.get(DEVICE)).enabled, 0);
  delete disk.setItem;
  a.store.retry();
  assert.equal(a.store.setCloud(true), true);
  disk.noWrite = true;
  assert.equal(a.store.setCloud(false), false);
  disk.noWrite = false;
  a.fire('online');
  assert.equal(a.store.status().cloud, 'off');
  assert.equal(JSON.parse(disk.get(DEVICE)).enabled, 0);
  assert.equal(a.timers.size, 0);
  assert.equal(a.requests.length, 0);
});

test('network and protocol failures never report success, retry restores valid server records', async () => {
  const a = browser();
  a.store.setCloud(true);
  const configured = a.storage.get(DEVICE);
  a.env.fetch = async () => { throw Error('offline'); };
  await a.run();
  assert.equal(a.store.status().cloud, 'pending');
  a.env.fetch = async () => ({ok:false});
  await a.run();
  assert.equal(a.store.status().cloud, 'error');
  a.env.fetch = async () => ok({v:1,records:{[A]:['0'.repeat(28),0,false,'', '', ''],me:[]}});
  await a.run();
  assert.equal(a.store.status().cloud, 'error');
  assert.deepEqual([...a.s.fav], []);
  a.env.fetch = async () => ok({v:1,records:{[A]:['0'.repeat(28),0,true,'恢复', '', '']}});
  a.store.retry();
  await a.run();
  assert.equal(a.store.status().cloud,'saved');
  assert.equal(a.s.done[A],true);
  assert.equal(a.s.notes[A], '恢复');
  assert.deepEqual(a.changes.at(-1), {data:true});
  assert.equal(a.storage.get(DEVICE), configured);
  assert.equal(browser(a.storage).s.notes[A], '恢复');
});

test('real SQLite round trip recovers after an offline reload and merges a delayed tab', async t => {
  const {spawn} = require('node:child_process');
  const {once} = require('node:events');
  const http = require('node:http');
  const worker = spawn('python3', ['-B', '-c', [
    'import sys, tempfile, threading',
    'from server.records import Server',
    'with tempfile.TemporaryDirectory() as folder:',
    '    with Server("https://map.example", folder + "/records.sqlite3", 0) as server:',
    '        threading.Thread(target=server.serve_forever, daemon=True).start()',
    '        print(server.server_port, flush=True)',
    '        sys.stdin.readline()',
    '        server.shutdown()'
  ].join('\n')], {cwd:path.join(__dirname,'..'), stdio:['pipe','pipe','inherit']});
  const exit = once(worker,'exit');
  t.after(async () => {
    worker.stdin.end();
    assert.equal((await exit)[0], 0);
  });
  const port = await Promise.race([
    once(worker.stdout,'data').then(([buf]) => Number(buf.toString())),
    exit.then(() => { throw Error('test server failed to start'); })
  ]);
  assert.ok(port > 0);
  // Supply the browser's origin and host, as the HTTPS proxy does.
  function fetch(url, args) {
    return new Promise((resolve,reject) => {
      const req = http.request({
        hostname:'127.0.0.1',port,path:url,method:args.method,signal:args.signal,
        headers:{...args.headers, Origin:'https://map.example', Host:'map.example',
          'Content-Length': Buffer.byteLength(args.body)}
      }, res => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { text += chunk; });
        res.on('end', () => resolve({ok:res.statusCode === 200, status:res.statusCode, json:async () => JSON.parse(text)}));
      });
      req.on('error',reject);
      req.end(args.body);
    });
  }
  const first = browser(undefined, {fetch});
  first.store.apply([add(A,'逛展'),add(B),{...add(X,'从不上传'),data:cpp}]);
  first.store.setCloud(true);
  await first.run();
  assert.equal(first.store.status().cloud, 'saved');
  const delayed = browser(new Storage(first.storage), {fetch});
  first.env.navigator.onLine = false;
  first.store.apply([change(A,'done',true),change(B,'remove')]);
  first.store.apply([add(C,'大厅')]);
  const second = browser(first.storage, {fetch});
  await second.run();
  assert.equal(second.store.status().cloud,'saved');
  delayed.store.apply([change(A,'note','集合🎏'),change(B,'done',true)]);
  await delayed.run();
  assert.equal(delayed.store.status().cloud,'saved');
  const onlyDevice = new Storage([[DEVICE,first.storage.get(DEVICE)]]);
  const restored = browser(onlyDevice, {fetch});
  await restored.run();
  assert.equal(restored.store.status().cloud, 'saved');
  assert.deepEqual([...restored.s.fav], [C,A]);
  assert.deepEqual(plain(restored.s.notes), {[C]:'大厅',[A]:'集合🎏'});
  assert.deepEqual(plain(restored.s.done), {[A]:true});
  assert.deepEqual(plain(restored.s.cpp), {});

  // Write a second real backup, then put its full credential into the
  // first browser, with and without local wishes. Neither copy may change.
  const other = browser(undefined, {fetch});
  other.store.apply([add(B,'另一份备份')]);
  other.store.setCloud(true);
  await other.run();
  const recover = async config => {
    const a = browser(new Storage([[DEVICE,config]]), {fetch});
    await a.run();
    return a;
  };
  const original = restored.storage.get(DEVICE), foreign = other.storage.get(DEVICE);
  for (const cleared of [false,true]) {
    const disk = new Storage(restored.storage);
    const offline = browser(disk, {navigator:{onLine:false}});
    offline.store.apply([change(C,'remove'),change(A,cleared ? 'remove' : 'note','新备份')]);
    disk.set(DEVICE, foreign);
    const current = browser(disk, {fetch});
    current.fire('online');
    assert.equal(current.timers.size, 0);
    const expected = cleared ? {} : {[A]:'新备份'};
    assert.deepEqual(plain(current.s.notes), expected);
    current.store.setCloud(true);
    await current.run();
    assert.equal(current.store.status().cloud, 'saved');
    assert.deepEqual(plain((await recover(disk.get(DEVICE))).s.notes), expected);
    assert.deepEqual(plain((await recover(original)).s.notes), {[C]:'大厅',[A]:'集合🎏'});
    assert.deepEqual(plain((await recover(foreign)).s.notes), {[B]:'另一份备份'});
  }
  const invalid = new Storage(restored.storage);
  invalid.set(DEVICE, JSON.stringify({...JSON.parse(original),token:'f'.repeat(64)}));
  const rejected = browser(invalid, {fetch});
  await rejected.run();
  assert.equal(rejected.store.status().backupIssue, 'rejected');
  assert.deepEqual(plain(rejected.s.notes), {[C]:'大厅',[A]:'集合🎏'});
  assert.equal(rejected.timers.size, 0);
});
