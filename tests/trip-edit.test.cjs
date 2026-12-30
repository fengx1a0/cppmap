'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');

// The plaza, A, B, C and D lie in that order along one aisle. A GPS fix
// beyond D reverses the shortest walk. Use the real planner for both cases.
const index = Object.fromEntries([...'ABCD'].map((id, i) =>
  [id, { id, code: id, h: 1, k: 'booth', at: [i + 1, 0] }]));
const points = ids => Array.from(ids, id => index[id]);
const distance = (a, b) => Math.abs(a[0] - b[0]);
const M = {
  index, distance, hub: { id: 'hub', at: [0, 0] },
  nav: {
    title: p => p.id, clear: () => true, isExitOnly: () => false, restricted: () => false,
    route(from, to) {
      const dist = distance(from.at, to.at);
      return { from, to, dist, points: [from.at, to.at], lens: [0, dist],
        stops: [{ d: 0 }, { kind: 'to', d: dist }], ops: 0, ordinary: 0, narrow: 0 };
    }
  }
};
const noop = () => {};
const ids = plan => plan.order.map(p => p.id).join('');

function fixture(saved = '') {
  const window = { HallKit: { westFlow: { closed: () => false } } };
  for (const file of ['trip-planner.js', 'trip.js']) {
    Function('window', 'document', readFileSync(require.resolve('../' + file), 'utf8'))(
      window, { getElementById: () => null });
  }
  const { plan } = window.CPTripPlanner;
  let request, shared, onOrigin;
  window.CPTripPlanner.plan = (map, places, start, pref, options) => {
    const result = plan(map, places, start, pref, options);
    request = { start, ...options, result };
    return result;
  };
  const view = { canGuide: true };
  const locating = {
    view,
    begin(_, options) {
      view.on = view.guiding = true;
      onOrigin = options.onOrigin;
      return true;
    },
    replan(route) { view.track.route = route; },
    stop() { view.on = view.guiding = false; view.track = null; }
  };
  const s = { preference: 0, fav: [...saved], notes: {}, done: {} };
  const wishes = {
    points: () => points(s.fav),
    rememberTrip(plan, auto) { shared = { order: ids(plan), auto }; }
  };
  const trip = window.CPTrip.create(M, s, {
    locating, wishes, render: noop, overview: noop, frameRoute: noop, focusSearch: noop,
    push: noop, resetPage: noop, notify: noop, back: () => trip.goBack()
  });
  async function preview(order, start) {
    await request.result;
    assert.equal(s.trip.mode, 'preview');
    assert.equal(s.trip.start, start);
    assert.equal(ids(s.route), order);
    assert.deepEqual(s.trip.ids, new Set(order));
    assert.deepEqual(shared, { order, auto: start === null });
    assert.deepEqual(s.fav, [...saved]);
  }
  async function fix() {
    const at = [5, 0];
    view.track = { p: at };
    onOrigin({ k: 'position', at, p: at });
    await request.result;
    assert.equal(view.track.route.to, index.D);
    assert.deepEqual(shared, { order: 'DCBA', auto: true });
  }
  return { trip, s, act: trip.action, preview, fix, latest: () => request };
}

test('导入路线未改动时保留原序，预览移除站点后按距离重排，移除起点后自动选首站', async () => {
  const { trip, act, preview, latest } = fixture();
  trip.open(points('DACB'));
  await preview('DACB', 'D');
  act('tripEdit');
  act('tripPlan');
  await preview('DACB', 'D');
  act('tripRemove', 'B');
  await preview('DCA', 'D');
  assert.equal(latest().start, 'D');
  act('tripRemove', 'D');
  await preview('AC', null);
  assert.equal(latest().start, null);
});

test('编辑时取消固定起点以 null 请求自动规划', async () => {
  const { trip, act, preview, latest } = fixture();
  trip.open(points('DACB'));
  await preview('DACB', 'D');
  act('tripEdit');
  act('tripHere');
  act('tripPlan');
  await preview('ABCD', null);
  assert.equal(latest().start, null);
});

test('搜索追加的非收藏站经心愿同步和再编辑仍保留，固定起点不变', async () => {
  const { trip, act, s, preview } = fixture('AD');
  trip.open();
  await preview('AD', null);
  act('tripEdit');
  act('tripFirst', 'D');
  act('tripAdd');
  act('tripPick', 'B');
  trip.changed();
  assert.equal(s.trip.mode, 'choose');
  assert.deepEqual(s.trip.ids, new Set('ADB'));
  act('tripPlan');
  await preview('DBA', 'D');
  act('tripEdit');
  act('tripPlan');
  await preview('DBA', 'D');
});

test('返回先取消搜索并保留草稿，再取消编辑恢复原路线和起点', async () => {
  const { trip, act, s, preview } = fixture();
  trip.open(points('DACB'));
  await preview('DACB', 'D');
  act('tripEdit');
  act('tripToggle', 'D');
  act('tripFirst', 'B');
  act('tripAdd');
  assert.equal(trip.goBack(), true);
  assert.equal(s.trip.mode, 'choose');
  assert.deepEqual(s.trip.ids, new Set('ACB'));
  assert.equal(s.trip.start, 'B');
  assert.equal(trip.goBack(), true);
  await preview('DACB', 'D');
});

test('导入路线重选首站后，规划中的刷新仍按新首站和新站点集合规划', async () => {
  const { trip, act, s, preview, latest } = fixture();
  trip.open(points('DACB'));
  await preview('DACB', 'D');
  act('tripEdit');
  act('tripToggle', 'B');
  act('tripFirst', 'A');
  act('tripPlan');
  assert.equal(s.trip.mode, 'busy');
  s.preference = 1;
  trip.refresh();
  await preview('ACD', 'A');
  assert.equal(latest().start, 'A');
  assert.equal(s.route.preference, 1);
});

test('导入的自动路线经 GPS 重排，返回预览再编辑未改动时沿用定位后的顺序', async () => {
  const { trip, act, preview, fix } = fixture();
  trip.open(points('ABDC'), true);
  await preview('ABDC', null);
  trip.start();
  await fix();
  assert.equal(trip.goBack(), true);
  await preview('DCBA', null);
  act('tripEdit');
  act('tripPlan');
  await preview('DCBA', null);
});

test('快速追加地点后取消重算，旧请求不能覆盖草稿或原路线', async () => {
  const { trip, act, s, preview, latest } = fixture();
  trip.open(points('DAC'));
  await preview('DAC', 'D');
  act('tripAdd');
  act('tripPick', 'B');
  const pending = latest();
  assert.equal(s.trip.mode, 'busy');
  assert.equal(trip.goBack(), true);
  assert.equal(pending.signal.aborted, true);
  assert.equal(s.trip.mode, 'choose');
  assert.deepEqual(s.trip.ids, new Set('DACB'));
  assert.equal(trip.goBack(), true);
  await assert.rejects(pending.result, { name: 'AbortError' });
  assert.equal(s.trip.mode, 'preview');
  assert.equal(ids(s.route), 'DAC');
  assert.equal(s.trip.start, 'D');
});

test('从心愿单选作起点后，另一标签移除收藏也不改变正在编辑的路线', async () => {
  const { trip, act, s, latest } = fixture('B');
  trip.open(points('DA'));
  await latest().result;
  act('tripEdit');
  act('tripFirst', 'B');
  s.fav = [];
  trip.changed();
  act('tripPlan');
  await latest().result;
  assert.equal(s.trip.start, 'B');
  assert.equal(ids(s.route), 'BAD');
  assert.deepEqual(s.fav, []);
});
