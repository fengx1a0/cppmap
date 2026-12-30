'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const window = {};
const clock = time => Date.parse('2026-12-26T' + time + '+08:00');
let now = clock('11:00:00');
require('../tools/load-event.cjs').loadEvent(window);
for (const file of ['floor.js', 'map.js', 'routing.js', 'trip-planner.js']) {
  const source = readFileSync(join(__dirname, '..', file), 'utf8');
  Function('window', 'Date', source)(window, { now: () => now });
}
const { MapCP: M, CPTripPlanner: { plan } } = window;
const N = M.nav;
N.init();

const pick = (...ids) => ids.map(id => M.index[id]);
const withRoute = route => ({ ...M, nav: { ...N, route } });
const ids = points => points.map(p => p.id);
function position(id) {
  const { at, h } = M.index[id], p = at.slice(0, 2);
  return { k: 'position', name: '当前位置', at: p, p, h };
}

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
  const map = withRoute(() => assert.fail('单站无需寻路'));
  const trip = await plan(map, places, '壹A01');
  assert.deepEqual(await plan(map, places, null, 0, { origin: position('hub') }), trip);
  checkTrip(trip, places, '壹A01');
  assert.equal(trip.dist, 0);
  assert.equal(trip.minutes, 0);
  assert.notDeepEqual(trip.points[0], places[0].p.slice(0, 2));
});

test('同一清单按当前位置自动选择首站，预览与固定该顺序重算的站间路线完全相同', async () => {
  const places = Object.freeze(pick('壹C08', '壹B11', '壹A01', '壹C05'));
  for (const [here, first] of [['壹A03', '壹A01'], ['壹C09', '壹C08'], ['壹B01', '壹B11']]) {
    const origin = position(here);
    const trip = await plan(M, places, null, 0, { origin });
    checkTrip(trip, places, first);
    assert.deepEqual(trip, await plan(M, trip.order, first, 0, { ordered: true }));
    assert.ok(!trip.points.some(p => M.distance(p, origin.at) === 0));
  }
  const manual = await plan(M, places, '壹A01', 0, { origin: position('壹C09') });
  assert.deepEqual(manual, await plan(M, places, '壹A01'));
  await assert.rejects(plan(M, places, null, 0, { ordered: true }), { code: 'invalid' });
});

test('七站自动顺序与全部 5040 种行程中按偏好从当前位置出发的最短步行距离一致', async () => {
  const places = pick('壹C08', '壹B11', '壹A01', '壹C05', '壹C34', '壹E21', '壹F13');
  const origin = position('壹E01'), preference = N.WIDE | N.MAIN;
  const costs = new Map([origin, ...places].map(from => [from, new Map(places.filter(to => to !== from)
    .map(to => [to, N.route(from, to, preference).dist]))]));
  function best(from, rest) {
    if (!rest.length) return 0;
    return Math.min(...rest.map(to => costs.get(from).get(to) + best(to, rest.filter(p => p !== to))));
  }
  let calls = 0;
  const map = withRoute((a, b, pref) => {
    calls++;
    assert.equal(pref, preference);
    assert.notEqual(b, origin);
    return N.route(a, b, pref);
  });
  const trip = await plan(map, places, null, preference, { origin });
  checkTrip(trip, places, '壹F13', preference);
  assert.ok(calls <= places.length ** 2);
  const approach = costs.get(origin).get(trip.from);
  assert.ok(approach > Math.min(...costs.get(origin).values()));
  assert.ok(Math.abs(approach + trip.dist - best(origin, places)) < 1e-8);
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

test('馆外自动规划保留 7.1 馆内各站且不逆行，从馆内出发的接入信息不进入预览', async () => {
  const places = pick('hub', 'h7', 'normal', 'WC-7.1-0-1');
  const origin = position('壹A01');
  const map = withRoute((a, b, pref) => {
    assert.notEqual(a, origin);
    assert.ok(!N.restricted(a, b));
    return N.route(a, b, pref);
  });
  const trip = await plan(map, places, null, 0, { origin });
  checkTrip(trip, places, 'h7');
  assert.deepEqual(ids(trip.order), ['h7', 'normal', 'WC-7.1-0-1', 'hub']);
  assert.equal(trip.legs[0].dist, 0);
  assert.equal(trip.exitsSeven, true);
  const outside = pick('court0', 'hub');
  const preview = await plan(M, outside, null, 0, { origin: position('normal') });
  assert.equal(preview.exitsSeven, false);
  assert.deepEqual(preview, await plan(M, preview.order, preview.from.id, 0, { ordered: true }));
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

test('首站比较期间遇到西步道分流，自动排序也按新规则重新比较接入距离', async () => {
  const places = pick('court1', 'hub'), origin = position('D-L115');
  const approaches = [];
  const map = withRoute((a, b, pref) => {
    const leg = N.route(a, b, pref);
    if (a === origin) {
      approaches.push(leg.closed);
      now = clock('15:00:00');
    }
    return leg;
  });
  try {
    now = clock('14:59:59');
    const trip = await plan(map, places, null, 0, { origin });
    assert.equal(approaches[0], false);
    assert.equal(approaches[1], true);
    assert.deepEqual(trip, await plan(M, places, null, 0, { origin }));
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

test('自动规划优先可接入的首站，接入全部失败时仍提供合法站间预览', async () => {
  const places = pick('壹A02', '壹A01', '壹A03'), origin = position('壹A04');
  const one = withRoute((a, b) => a === origin && b !== places[1] ? null : N.route(a, b));
  checkTrip(await plan(one, places, null, 0, { origin }), places, '壹A01');
  const none = withRoute((a, b) => a === origin ? null : N.route(a, b));
  const trip = await plan(none, places, null, 0, { origin });
  checkTrip(trip, places, trip.from.id);
  assert.ok(Math.abs(trip.dist - 2) < 1e-8);
  await assert.rejects(plan(withRoute(() => null), places, null, 0, { origin }), { code: 'unreachable' });
});

test('未传位置时以中央广场为参考，广场本身也可作为收藏站', async () => {
  const places = pick('court1', 'hub', 'court3');
  const trip = await plan(M, places, null);
  checkTrip(trip, places, 'hub');
  for (const origin of [M.hub, null, { k: 'position', at: [999, 999] }]) {
    assert.deepEqual(trip, await plan(M, places, null, 0, { origin }));
  }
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

test('全量自动规划先逛 7.1 馆，各馆连续且每个目录点只出现一次', async () => {
  const places = Object.values(M.index).filter(p => p.at && p.k !== 'external');
  const origin = position('壹A01');
  let calls = 0;
  const map = withRoute((...args) => { calls++; return N.route(...args); });
  const trip = await plan(map, places, null, 0, { origin });
  checkTrip(trip, places, trip.from.id);
  assert.equal(calls, places.length - 1);
  const halls = trip.order.map(p => p.h).filter((h, i, a) => h && h !== a[i - 1]);
  assert.equal(halls[0], 7);
  assert.equal(halls.length, new Set(halls).size);
  const booths = M.H[1].tables.slice(0, 12);
  checkTrip(await plan(M, booths, null, 0, { origin: position('壹A13') }), booths, '壹A12');
});

test('自动规划首段也响应进度和取消', async () => {
  const controller = new AbortController(), origin = position('壹A12');
  const progress = [];
  const map = withRoute((a, b) => {
    assert.equal(a, origin);
    return N.route(a, b);
  });
  await assert.rejects(plan(map, pick('壹A01', '壹A03'), null, 0, {
    origin, signal: controller.signal, progress(done, total) {
      progress.push(done / total);
      if (done) controller.abort();
    }
  }), { name: 'AbortError', code: 'aborted' });
  assert.deepEqual(progress, [0, .25]);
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
