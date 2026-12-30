'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { mapFor } = require('../tools/load-event.cjs');
const venue = require('../venues/necc.json');

// Reuse the same physical venue with different admission and floor layouts.
function setup({ oneWay = [], queues = [], westClose = null, closed = [], rows, barriers } = {}) {
  const halls = venue.halls.slice(1).filter(h => !closed.includes(h.id)).map(h => ({ id: h.id, name: h.label }));
  const event = { id: 'ROUTING', venue: 'necc', dates: ['2026-12-26'], halls, flow: { oneWay, queues, westClose } };
  const layout = { rows, barriers, places: [{ id: 'west', kind: 'leave', hall: 0, x: -298, y: 0, name: '西广场' }] };
  let time = '17:00:00';
  const clock = { now: () => Date.parse('2026-12-26T' + time + '+08:00') };
  const w = mapFor({ event, layout, venue, access: {}, ui: {} }, clock.now);
  for (const file of ['tracker', 'trip-planner']) {
    const source = readFileSync(require.resolve('../' + file + '.js'), 'utf8');
    Function('window', 'Date', source)(w, clock);
  }
  const { MapCP: M, HallKit: K, CPTracker: T, CPTripPlanner: { plan } } = w;
  M.nav.init();
  return { M, K, T, N: M.nav, plan, setTime: t => { time = t; } };
}
const point = (at, name) => ({ k: 'position', at, h: 0, name });
const crossHall = M => [point(M.world(7, 99, -2), '内廊'), point(M.world(7, 99, 108), '外廊')];
function checkLegs(M, route) {
  assert.ok(route);
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1], b = route.points[i];
    assert.ok(M.nav.validLeg(a, b));
    assert.ok(M.nav.straight(a, b, .24));
  }
}

test('取消管控后 7.1 馆双向开放，移除检票排队栏和西步道限时口', () => {
  const { M, K, N } = setup();
  assert.equal(N.isExitOnly(7), false);
  assert.equal(N.exitDoor(7), null);
  assert.equal(N.restricted(M.hub, M.index.h7), false);
  assert.equal(M.H[7].queueRails.length, 0);
  assert.ok(N.clear(M.world(7, 98, 20)));
  checkLegs(M, N.route('hub', 'h7'));
  const r = N.route(...crossHall(M));
  checkLegs(M, r);
  assert.deepEqual(r.stops.filter(s => s.hall === 7).map(s => s.entering), [true, false]);
  assert.equal(r.exitHall, 0);
  assert.equal(r.exitsSeven, false);
  assert.equal(K.westFlow.closed(), false);
  assert.ok(N.validLeg([-85, 0], [-87, 0]));
  const west = N.route('hub', 'west');
  assert.equal(Math.round(west.dist), 298);
  assert.equal(west.westGate || west.westSide || west.closed, false);
});

test('封馆保留建筑原分区、禁用通行格，临时定位点和路线均不能穿过', () => {
  const { M, K, N, T } = setup({ closed: [7] });
  assert.equal(M.index.h7, undefined);
  const inside = M.world(7, 99, 53);
  assert.equal(K.zoneAt(...inside), 7);
  assert.equal(K.walkableWorld(...inside), false);
  assert.equal(K.ground.clear(...inside.slice(0, 2)), false);
  assert.equal(N.clear(inside), false);
  assert.equal(N.nearest(inside), 0);
  assert.equal(T.floorPoint(M, K, inside, 3), null);
  const { z, pass } = N.footprint();
  assert.ok(z.includes(7));
  assert.ok(pass.every((v, i) => z[i] !== 7 || v === 0));
  const [a, b] = crossHall(M);
  assert.equal(N.restricted(a, point(inside)), true);
  assert.equal(N.route(point(inside), b), null);
  assert.equal(N.route(a, point(inside)), null);
  assert.equal(N.validLeg(a.at, b.at), false);
  const detour = N.route(a, b);
  checkLegs(M, detour);
  assert.ok(!detour.stops.some(s => s.hall === 7));
});

test('多馆同时单向，逐门按镜像、外侧和斜墙实际开口判定出馆方向与宽度', () => {
  const oneWay = [5, 20, 4, 22, 17, 1, 19, 21].map((door, i) => ({ hall: i + 1, door }));
  const { M, N, K, T } = setup({ oneWay });
  for (const { hall, door } of oneWay) {
    const h = M.H[hall], exit = N.exitDoor(hall);
    assert.ok(N.isExitOnly(hall));
    assert.equal(exit.id, door);
    assert.equal(N.validLeg(M.world(hall, 120, -2), M.world(hall, 120, 108)), false);
    for (const d of h.portals) {
      const side = (t, offset = 0) => M.world(hall,
        d.u - d.dv * t * h.s + d.du * offset, d.v + d.du * t * h.s + d.dv * offset);
      const inside = side(1.5), outside = side(-1.5);
      assert.equal(N.exitHall(point(inside)), hall);
      assert.equal(N.validLeg(inside, outside), d === exit);
      assert.equal(N.validLeg(outside, inside), false);
      assert.equal(N.onClosedDoor(d.pos), d !== exit);
      if (d !== exit) {
        const snapped = T.floorPoint(M, K, d.pos, 3);
        assert.ok(snapped && !N.onClosedDoor(snapped));
        continue;
      }
      const edge = d.w / 2 + .1;
      assert.equal(N.validLeg(side(1.5, edge), side(-1.5, edge)), false);
      const a = point(inside, '馆内'), b = point(outside, '馆外');
      assert.ok(N.restricted(b, a));
      assert.equal(N.route(b, a), null);
      const route = N.route(a, b);
      checkLegs(M, route);
      assert.equal(route.exitHall, hall);
      const step = route.stops.find(s => s.hall === hall);
      assert.equal(step.gate, d);
      assert.equal(step.label, '从 ' + M.hallname(hall) + ' ' + M.number(door) + ' 门出馆');
    }
  }
});

test('自动规划先走完指定单向馆，两座只出不进的馆无法连成一程', async () => {
  const { M, plan } = setup({ oneWay: [{ hall: 3, door: 4 }, { hall: 4, door: 17 }] });
  const { h3, h4, h7 } = M.index;
  const wc = M.H[3].points.find(p => p.k === 'wc');
  const trip = await plan(M, [h7, M.hub, ...M.H[1].points.slice(0, 4), h3, wc], null);
  assert.deepEqual(trip.order.slice(0, 2).map(p => p.h), [3, 3]);
  assert.equal(trip.exitHall, 3);
  assert.equal(trip.exitsSeven, false);
  checkLegs(M, trip);
  await assert.rejects(plan(M, [M.hub, h3], 'hub'), { code: 'restricted', hall: 3 });
  await assert.rejects(plan(M, [h3, h4], null), { code: 'restricted', hall: 4 });
});

test('跨馆移动检票设施，按实际排长、深度和偏移避开摊位，绕过临时隔断', () => {
  const { M, N } = setup({
    queues: [3],
    rows: [{
      hall: 3, key: 'A', zones: [{ end: 16, name: '展示区' }],
      segments: [
        { x: 147, y: 51.5, horizontal: true, dir: 1, count: 10, step: 2, depth: 4, offset: 1.5 },
        { x: 195, y: 48, dir: -1, count: 6, step: 2, depth: 6, offset: 0 }
      ]
    }],
    barriers: [
      { hall: 3, x: 220, y: 53, width: .5, depth: 20 },
      { hall: 3, x: 147, y: 53.5, width: 1, depth: .5 }
    ]
  });
  const at = (u, v) => M.world(3, u, v);
  assert.ok(M.H[3].queueRails.length);
  assert.ok(!N.clear(at(98, 20)) && N.clear(M.world(7, 98, 20)));
  assert.ok(!N.clear(at(165.8, 48.1)) && N.clear(at(167, 50)) && N.clear(at(156, 53)));
  assert.ok(!N.clear(at(192.2, 58.8)) && N.clear(at(191.5, 53)));
  const table = M.H[3].tables[0];
  assert.deepEqual(table.p, at(147, 51.5));
  assert.ok(!N.clear(at(147, 53.5)) && N.clear(table.at));
  const a = at(218, 53), b = at(222, 53);
  assert.equal(N.straight(a, b), false);
  const route = N.route(point(a, '甲'), point(b, '乙'));
  checkLegs(M, route);
  assert.ok(route.dist > 20);
});

test('西步道按展会指定的上海时间分流，次日零时恢复', () => {
  const { K, N, setTime } = setup({ westClose: '12:37' });
  assert.equal(K.westFlow.closeAt, (12 * 60 + 37) * 60000);
  for (const [time, closed] of [['12:36:59', false], ['12:37:00', true], ['23:59:59', true], ['00:00:00', false]]) {
    setTime(time);
    assert.equal(K.westFlow.closed(), closed);
    assert.equal(N.validLeg([-85, 0], [-87, 0]), !closed);
    assert.equal(N.straight([-85, 0], [-87, 0]), !closed);
  }
});
