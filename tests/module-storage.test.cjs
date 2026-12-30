'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {Script, createContext} = require('node:vm');
const {webcrypto} = require('node:crypto');
const scripts = ['store', 'wishes', 'trip', 'location'].map(name =>
  new Script(readFileSync(require.resolve('../' + name + '.js'), 'utf8'), {filename: name + '.js'}));

class Storage extends Map {
  get length() { return this.size; }
  key(i) { return [...this.keys()][i]; }
  getItem(key) { return this.get(key) ?? null; }
  setItem(key, value) { this.set(key, value); }
  removeItem(key) { this.delete(key); }
}

// Deliberately identical public IDs, on the same origin, with different events.
function tab(id, localStorage = new Storage(), sessionStorage = new Storage()) {
  const events = {}, timers = new Set(), requests = [], imports = [], field = {};
  const location = new URL('https://map.example/cpmap/');
  const win = createContext({
    CPEvent: {id, brand: '展会<' + id + '>'},
    crypto: webcrypto, AbortController, atob, btoa, TextEncoder, TextDecoder, clearInterval,
    isSecureContext: true, navigator: {onLine: true}, localStorage, sessionStorage, location,
    history: {replaceState() { location.hash = ''; }},
    document: {addEventListener() {}, getElementById(key) { if (key === 'wishPaste') return field; }},
    addEventListener(key, fn) { events[key] = fn; }, removeEventListener() {},
    setTimeout(fn) { timers.add(fn); return fn; }, clearTimeout(fn) { timers.delete(fn); },
    async fetch(url, args) {
      const data = JSON.parse(args.body);
      requests.push({url, auth: args.headers.Authorization, rows: data.records});
      return {ok: true, json: async () => data};
    },
    CPTripPlanner: {async plan(M, order, start, preference) {
      return {order, preference, from: order[0], to: order.at(-1)};
    }}
  });
  win.window = win;
  for (const script of scripts) script.runInContext(win);
  const M = {
    index: {hub: {id: 'hub', h: 0, at: [0, 0]}, h2: {id: 'h2', h: 2, at: [2, 2]}},
    nav: {restricted: (from, to) => from.h !== 2 && to.h === 2},
    hallname: h => h + '.1 馆', category: () => '场地'
  };
  const s = {preference: 0, page: 1, wishHall: -1};
  const store = win.CPRecords.create(M, s);
  const locating = win.CPLocation.create(M, {}, () => {});
  const ui = {
    store, locating, notify() {}, render() {}, push() {}, frameRoute() {}, resetPage(mode) { s.mode = mode; },
    esc: str => str.replace(/</g, '&lt;').replace(/>/g, '&gt;'), btn: () => '', head: () => '', wrap: html => html,
    intro: text => text, importRoute: route => imports.push(route)
  };
  const wishes = win.CPWish.create(M, s, ui);
  const trip = win.CPTrip.create(M, s, {...ui, wishes});
  return {
    store, s, events, requests, locating, imports, codec: wishes.codec(),
    async sync() {
      assert.equal(timers.size, 1);
      const [fn] = timers;
      timers.clear();
      await fn();
      assert.equal(store.status().cloud, 'saved');
    },
    scan(code) {
      wishes.action('wishImport');
      field.value = code;
      wishes.action('wishScan');
      return wishes.editor();
    },
    restore(code) {
      location.hash = 'trip=2&ios&' + code;
      assert.equal(trip.restoreLink(), true);
      assert.equal(location.hash, '');
    }
  };
}

test('同源切换展会隔离旧版迁移、心愿、设备凭证、备份授权和延迟同步', async () => {
  const disk = new Storage([['necc.cp33.toy.fav', JSON.stringify({ids: ['hub'], notes: {hub: '旧展'}})]]);
  const old = tab('CP33', disk);
  assert.equal(old.store.setCloud(true), true);
  const next = tab('DEMO26', disk);
  assert.equal(next.store.status().cloud, 'off');
  assert.deepEqual([...next.s.fav], []);
  next.store.apply([{type: 'add', id: 'hub', note: '新展', done: true}]);
  assert.equal(next.store.setCloud(true), true);
  await next.sync();
  await old.sync();
  assert.equal(old.requests[0].url, '/cpmap/api/sync');
  assert.equal(next.requests[0].url, '/cpmap/api/sync/DEMO26');
  assert.notEqual(old.requests[0].auth, next.requests[0].auth);
  assert.deepEqual(old.requests[0].rows.hub.slice(2, 4), [false, '旧展']);
  assert.deepEqual(next.requests[0].rows.hub.slice(2, 4), [true, '新展']);
  next.store.setCloud(false);
  old.events.storage({key: 'cpmap.demo26.v4.device', newValue: null});
  assert.equal(old.store.status().cloud, 'saved');
  assert.equal(tab('CP33', disk).s.notes.hub, '旧展');
  assert.equal(tab('DEMO26', disk).s.notes.hub, '新展');
  assert.equal(tab('DEMO26', disk).store.status().cloud, 'off');
});

test('清除当前展会的上次定位不会清除其他场次', () => {
  const cache = new Storage([['cpmap.cp33.lastfix.1', 'old'], ['cpmap.demo26.lastfix.1', 'new']]);
  tab('DEMO26', undefined, cache).locating.stop({forget: true});
  assert.deepEqual([...cache], [['cpmap.cp33.lastfix.1', 'old']]);
  tab('CP33', undefined, cache).locating.stop({forget: true});
  assert.equal(cache.size, 0);
});

const route = {kind: 'trip', ids: ['h2', 'hub'], preference: 2};
test('非 CP 展会的 W1、R1 及粘贴入口识别展会 ID，显示名称安全转义', () => {
  const cp = tab('CP33').codec;
  for (const id of ['DEMO26', 'ZX', 'EXPO_2026-A', 'X'.repeat(24)]) {
    const {codec, scan, imports, s} = tab(id);
    const wish = codec.encode([{id: 'hub', note: '集合'}], true);
    const code = codec.encodeRoute(route);
    assert.ok(wish.startsWith(id + '.W1.'));
    assert.ok(code.startsWith(id + '.R1.'));
    assert.equal(codec.decode(wish)[0].note, '集合');
    assert.match(scan(wish), /新地点 1 个/);
    assert.deepEqual([...s.fav], []);
    assert.deepEqual([...codec.decodeRoute('ROUTE ' + code).ids], route.ids);
    assert.throws(() => codec.decodeRoute('X' + code));
    assert.throws(() => cp.decode(wish), /场次/);
    assert.throws(() => cp.decodeRoute(code), /场次/);
    assert.throws(() => cp.decode(wish.replace(id, 'CP33')), /不匹配/);
    assert.throws(() => cp.decodeRoute(code.replace(id, 'CP33')), /校验/);
    assert.throws(() => codec.decodeRoute(code + cp.encodeRoute(route)), /一份/);
    const error = scan(cp.encodeRoute(route));
    assert.ok(error.includes('展会&lt;' + id + '&gt;'));
    assert.doesNotMatch(error, /展会</);
    assert.match(scan(codec.encodeRoute({...route, ids: ['hub', 'h2']})), /逆行进入 2\.1 馆/);
    scan('路线码：' + [...code].join('\n') + '，见！');
    assert.deepEqual(imports.map(item => [...item.ids]), [route.ids]);
  }
});

test('HTTPS 路线链接在读取系统偏好及打开路线前检查场次，保留旧版 CP33 W1', () => {
  const old = tab('CP33'), next = tab('DEMO26');
  const legacy = old.codec.encode(route.ids.map(id => ({id})));
  next.restore(legacy);
  next.restore(old.codec.encodeRoute(route));
  assert.equal(next.s.trip, undefined);
  assert.equal(next.locating.view.mode, 'auto');
  assert.equal(next.s.preference, 0);
  old.restore(legacy);
  next.restore(next.codec.encodeRoute(route));
  for (const current of [old, next]) {
    assert.deepEqual([...current.s.trip.ids], route.ids);
    assert.equal(current.locating.view.mode, 'ios');
    assert.equal(current.s.preference, 2);
    assert.deepEqual([...current.s.fav], []);
  }
});
