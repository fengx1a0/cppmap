'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const window = {};
const clock = time => Date.parse('2026-12-26T' + time + '+08:00');
let now = clock('11:00:00');
for (const file of ['floor.js', 'map.js', 'trip-planner.js']) {
  const source = readFileSync(join(__dirname, '..', file), 'utf8');
  Function('window', 'Date', source)(window, { now: () => now });
}
const { MapCP: M, CPTripPlanner: { plan } } = window;
const N = M.nav;
N.init();

const pick = (...ids) => ids.map(id => M.index[id]);
const withRoute = route => ({ ...M, nav: { ...N, route } });
const ids = points => points.map(p => p.id);

function checkTrip(r, places, start, preference = 0) {
  assert.equal(r.order.length, places.length);
  assert.deepEqual(ids(r.order).sort(), ids(places).sort());
  assert.equal(r.from, M.index[start]);
  assert.equal(r.from, r.order[0]);
  assert.equal(r.to, r.order.at(-1));
  assert.equal(r.legs.length, places.length - 1);
  assert.equal(r.preference, preference);
  assert.equal(r.closed, window.HallKit.westFlow.closed());
  assert.deepEqual(r.points[0], r.from.at.slice(0, 2));
  assert.deepEqual(r.points.at(-1), r.to.at.slice(0, 2));
  assert.equal(r.points.length, r.lens.length);
  assert.equal(r.lens[0], 0);
  assert.equal(r.lens.at(-1), r.dist);
  assert.equal(r.stops[0].kind, 'from');
  assert.equal(r.stops.at(-1).d, r.dist);
  assert.equal(r.minutes, Math.ceil(r.dist / 66));
  let dist = 0, point = 0, step = 0;
  for (const [i, leg] of r.legs.entries()) {
    assert.equal(leg.from, r.order[i]);
    assert.equal(leg.to, r.order[i + 1]);
    assert.equal(leg.preference, preference);
    assert.equal(leg.closed, r.closed);
    assert.equal(leg.stops[0].d, 0);
    assert.equal(leg.stops.at(-1).kind, 'to');
    for (let j = 0; j < leg.points.length; j++) {
      assert.deepEqual(r.points[point + j], leg.points[j]);
      assert.equal(r.lens[point + j], dist + leg.lens[j]);
    }
    for (const stop of leg.stops.slice(1)) {
      const joined = r.stops[++step];
      assert.equal(joined.label, stop.label);
      assert.equal(joined.d, dist + stop.d);
    }
    point += leg.points.length - 1;
    dist += leg.dist;
  }
  assert.equal(point + 1, r.points.length);
  assert.equal(step + 1, r.stops.length);
  assert.equal(dist, r.dist);
  for (let i = 1; i < r.points.length; i++) {
    assert.ok(N.validLeg(r.points[i - 1], r.points[i]));
    assert.ok(N.straight(r.points[i - 1], r.points[i], .24));
  }
}

test('单站只取摊位的通行落点，不调用寻路或插入其他起点', async () => {
  const places = pick('壹A01');
  const trip = await plan(withRoute(() => assert.fail('单站无需寻路')), places, '壹A01');
  checkTrip(trip, places, '壹A01');
  assert.equal(trip.dist, 0);
  assert.equal(trip.minutes, 0);
  assert.notDeepEqual(trip.points[0], places[0].p.slice(0, 2));
});

test('小清单固定首站，摊排之间按实际步行长度择序，保留有方向的路线', async () => {
  const places = Object.freeze(pick('壹C08', '壹B11', '壹A01', '壹C05'));
  const trip = await plan(M, places, '壹A01');
  checkTrip(trip, places, '壹A01');
  assert.deepEqual(ids(trip.order), ['壹A01', '壹B11', '壹C05', '壹C08']);
  const direct = pick('壹A01', '壹B11', '壹C08', '壹C05');
  const asCrowFlies = seq => seq.slice(1).reduce((d, p, i) => d + M.distance(seq[i].at, p.at), 0);
  assert.ok(asCrowFlies(direct) < asCrowFlies(trip.order));
  assert.ok(trip.dist < (await plan(M, direct, '壹A01', 0, { ordered: true })).dist);
  assert.equal(trip.legs[1].dist, N.route('壹B11', '壹C05').dist);
  assert.notEqual(trip.legs[1].dist, N.route('壹C05', '壹B11').dist);
});

test('按原顺序重算四种偏好，累计里程、门禁和窄路信息', async () => {
  const places = pick('normal', '贰T69', '壹A01');
  for (const pref of [0, 1, 2, 3]) {
    const trip = await plan(M, places, 'normal', pref, { ordered: true });
    checkTrip(trip, places, 'normal', pref);
    assert.deepEqual(trip.order, places);
    for (const key of ['ordinary', 'narrow', 'ops']) {
      assert.equal(trip[key], trip.legs.reduce((total, leg) => total + leg[key], 0));
    }
    assert.equal(trip.narrow > 0, !!(pref & N.WIDE));
    assert.equal(trip.ordinary === 0, !!(pref & N.MAIN));
  }
});

test('7.1 馆同位置的不同收藏都保留，先走完馆内再经 01 门出馆', async () => {
  const places = pick('hub', 'h7', 'normal', 'WC-7.1-0-1');
  const trip = await plan(M, places, 'normal');
  checkTrip(trip, places, 'normal');
  assert.deepEqual(ids(trip.order), ['normal', 'h7', 'WC-7.1-0-1', 'hub']);
  assert.equal(trip.legs[0].dist, 0);
  assert.equal(trip.exitsSeven, true);
  const doors = trip.stops.filter(s => s.hall === 7);
  assert.deepEqual(doors.map(s => [s.gate.id, s.entering]), [[1, false]]);
  await assert.rejects(plan(M, places, 'hub'), { code: 'restricted' });
  await assert.rejects(plan(M, pick('normal', 'hub', 'h7'), 'normal', 0, { ordered: true }), { code: 'restricted' });
});

test('规划途中遇到西步道分流或午夜恢复，所有路段按新规则重算', async () => {
  const places = pick('D-L115', 'court1', 'hub');
  try {
    now = clock('14:59:59');
    for (const time of ['15:00:00', '00:00:00']) {
      let calls = 0;
      const map = withRoute((...args) => {
        const leg = N.route(...args);
        if (++calls === 1) now = clock(time);
        return leg;
      });
      const trip = await plan(map, places, 'D-L115', 0, { ordered: true });
      checkTrip(trip, places, 'D-L115');
      assert.equal(calls, 3);
      assert.equal(trip.closed, time === '15:00:00');
      assert.ok(trip.westSide && !trip.westGate);
    }
  } finally {
    now = clock('11:00:00');
  }
});

test('无效或重复点位、空清单、非选中首站和临时位置均不能生成预览', async () => {
  const live = { k: 'position', at: M.hub.at, id: '@here' };
  for (const [places, start] of [
    [[], 'hub'], [pick('hub'), 'west'], [pick('hub', 'hub'), 'hub'],
    [[M.hub, null], 'hub'], [[live, M.hub], '@here'], [[{ ...M.hub, at: [NaN, 0] }], 'hub']
  ]) await assert.rejects(plan(M, places, start), { code: 'invalid' });
});

test('不可达时尝试其他站序，无法走完全程时拒绝结果', async () => {
  const places = pick('壹A01', '壹A02', '壹A03');
  const blocked = withRoute((a, b) => a === places[0] && b === places[1] ? null : N.route(a, b));
  const trip = await plan(blocked, places, '壹A01');
  checkTrip(trip, places, '壹A01');
  assert.deepEqual(ids(trip.order), ['壹A01', '壹A03', '壹A02']);
  await assert.rejects(plan(blocked, places, '壹A01', 0, { ordered: true }), { code: 'unreachable' });
  const isolated = withRoute((a, b) => b === places[1] ? null : N.route(a, b));
  await assert.rejects(plan(isolated, places, '壹A01'), { code: 'unreachable' });
});

test('大清单按馆就近排列，跨馆不折返，路网调用次数与站数成正比', async () => {
  const places = [M.hub, M.index.normal, M.index.h7];
  for (let i = 0; i < 100; i++) {
    for (const hall of [1, 2, 8]) places.push(M.H[hall].tables[i * 11]);
  }
  let calls = 0;
  const progress = [];
  const map = withRoute((...args) => { calls++; return N.route(...args); });
  const trip = await plan(map, places, 'normal', 0, { progress: (done, total) => progress.push(done / total) });
  checkTrip(trip, places, 'normal');
  assert.equal(calls, places.length - 1);
  assert.equal(trip.order[1], M.index.h7);
  const halls = trip.order.map(p => p.h).filter((h, i, a) => i === 0 || h !== a[i - 1]);
  assert.equal(halls.length, 5);
  assert.equal(progress[0], 0);
  assert.equal(progress.at(-1), 1);
  assert.ok(progress.every((p, i) => i === 0 || p > progress[i - 1]));
});

test('已取消和计算途中取消都不会返回部分路线，长任务会让出事件循环', async () => {
  const places = M.H[1].tables.slice(0, 170);
  const controller = new AbortController();
  const signal = controller.signal, error = { name: 'AbortError', code: 'aborted' };
  let calls = 0;
  const map = withRoute((...args) => {
    if (++calls === 1) setTimeout(() => controller.abort(), 0);
    return N.route(...args);
  });
  await assert.rejects(plan(map, places, places[0].id, 0, { signal }), error);
  assert.ok(calls > 0 && calls < places.length - 1);
  const count = calls;
  await assert.rejects(plan(map, places, places[0].id, 0, { signal }), error);
  assert.equal(calls, count);
});
