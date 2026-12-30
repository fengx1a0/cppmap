// Baseline CP33 geometry, with the exterior main doors checked against NECC plans.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const window = {};
let now;
function time(value) {
  now = Date.parse('2026-12-26T' + value + '+08:00');
}
time('11:00:00');
require('../tools/load-event.cjs').loadEvent(window);
for (const name of ['floor.js', 'map.js', 'routing.js']) {
  const source = readFileSync(join(__dirname, '..', name), 'utf8');
  Function('window', 'Date', source)(window, { now: () => now });
}
const { HallKit: K, MapCP: M } = window;
const N = M.nav;
N.init();

// Hash raw mask bytes. For geometric records ignore sub-micrometre rounding across engines.
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const geometry = rows => hash(JSON.stringify(rows, (_, v) => typeof v === 'number' ? Math.round(v * 1e6) : v));
const xy = p => p.slice(0, 2);

test('点位中心、寻路落点和展馆门号与原平面图一致', () => {
  const points = Object.values(M.index).map(p => [p.id, xy(p.p), xy(p.at), p.u, p.v, p.w, p.d]);
  const doors = M.H.slice(1).map(h => h.portals.map(d => [d.id, d.u, d.v, d.w]));
  assert.equal(points.length, 11586);
  assert.equal(geometry(points), 'c6062aa09de392e780ae57ed1745702f3a617d65bcf45a55945713d16727d219');
  assert.equal(geometry(doors), '2df19a41b40739430c6ac88fbe865bd3aed740b9034ceafd26df73f75e5f2865');
});

test('八馆外侧大门按场馆成果图编号，与对应的内侧大门相对', () => {
  for (const hall of M.H.slice(1)) {
    const gates = hall.portals.filter(d=>d.main);
    assert.deepEqual(gates.map(d=>d.id),hall.id<=2?[1,5,8,16,19]:[1,4,7,17,20]);
    for(const outer of gates.filter(d=>d.edge===2)){
      assert(gates.some(d=>d.inner&&Math.abs(outer.u-d.u)<1));
    }
  }
});

test('广场、商铺、钻石楼轮廓和全部地面障碍一致', () => {
  const contours = [K.cores.map(c => c.plan), K.retailBays.map(b => b.footprint), K.diamonds.slice(1).map(d => d.outline)];
  const obstacles = K.ground.obstacles.map(q => q.rect
    ? [q.a, ...q.rect, q.tx, q.ty, q.w, q.d]
    : [q.a, q.b, q.r]);
  assert.equal(obstacles.length, 3248);
  assert.equal(geometry(obstacles), 'd609aba1d0009b384b6d31ecc8873bc2dcb32cacc6623f3c73aba570211f6539');
  assert.equal(geometry(contours), '89bfafeea3ed8c798743cee52254b3bb7e3634b41361c5690a454e0eabb46ceb');
});

test('逐格核对半米路网、分区、连通范围和 29 厘米净空', () => {
  time('11:00:00');
  const { z, n, mid, unit, pass } = N.footprint();
  assert.deepEqual([n, mid, unit, N.component()], [1453, 726, .5, 1191360]);
  assert.equal(hash(z), '99bfd4ec436712e24f0d37858ed1dc0d6f212a5a231030870f33a54267b23ae2');
  assert.equal(hash(pass), 'b192aafb33df931654e01025f4c65786f2d9486cc831088fbe9d1d9788c1d84d');
  const clearance = new Uint8Array(n * n);
  for (let i = 0; i < clearance.length; i++) {
    const x = (i % n - mid) * unit, y = (Math.floor(i / n) - mid) * unit;
    const zone = K.zoneAt(x, y);
    if (Math.max(zone, 0) !== z[i]) assert.fail('分区不匹配 ' + [x, y]);
    if (zone > 0 && K.ground.clear(x, y, .29)) clearance[i] = 1;
  }
  assert.equal(hash(clearance), 'ef9b6641582d035af8fdb417ed7b08d67ab9971e6c04abf0d6f0f548a2dc423a');
});

test('7.1 馆只能从 01 门出馆，馆外不能规划到馆内任意点', () => {
  const doors = M.H[7].portals;
  assert.equal(doors.length, 18);
  for (const d of doors) {
    const side = t => M.world(7, d.u - d.dv * t, d.v + d.du * t);
    const inside = side(1.2), outside = side(-1.2);
    assert.equal(N.inSeven(inside), true);
    assert.equal(N.inSeven(outside), false);
    assert.equal(N.validLeg(inside, outside), d.id === 1);
    assert.equal(N.validLeg(outside, inside), false);
  }
  const targets = Object.values(M.index).filter(p => p.h === 7);
  assert.equal(targets.length, 12);
  for (const p of targets) {
    assert.equal(N.route('hub', p), null, p.id);
    assert.ok(N.route('normal', p), p.id);
  }
});

test('西步道按北京时间 15 点切换，午夜恢复，侧路持续可用', () => {
  const a = M.hub.at, b = M.index.west.at;
  for (const [t, closed] of [['14:59:59', false], ['15:00:00', true], ['23:59:59', true], ['00:00:00', false]]) {
    time(t);
    assert.equal(K.westFlow.closed(), closed);
    assert.equal(N.validLeg(a, b), !closed);
    assert.equal(N.validLeg(b, a), !closed);
    assert.equal(N.straight(a, b, .265), !closed);
    assert.equal(N.validLeg([-87, 20], [-85, 20]), true);
    if (t === '14:59:59' || t === '15:00:00') {
      const r = N.route('hub', 'west');
      assert.equal(r.closed, closed);
      assert.equal(r.westSide, true);
      assert.equal(r.westGate, false);
      assert.equal(Math.round(r.dist), 703);
    }
  }
});

test('六种入场点、商铺、相邻摊位、跨馆路线和四种偏好', () => {
  time('11:00:00');
  const cases = [
    ['normal', '贰T69', 0, 375.339702, '7-1 2-3'],
    ['normal', '贰T69', N.WIDE, 383.335854, '7-1 2-1'],
    ['normal', '贰T69', N.MAIN, 372.858097, '7-1 2-1'],
    ['normal', '贰T69', N.WIDE | N.MAIN, 383.335854, '7-1 2-1'],
    ['cos', 'CPS03', 0, 446.476891, '6-1'],
    ['vip', '捌I31', 0, 523.047242, '8-1'],
    ['nh33', 'bag', N.WIDE, 560.186127, '6-19'],
    ['ex33', 'med', 0, 124.450793, ''],
    ['pro33', 'north', N.MAIN, 293.120916, '2-16'],
    ['normal', '壹A01', N.MAIN, 382.401728, '7-1 1-1'],
    ['R-L106', 'D-L114', 0, 188.801468, ''],
    ['壹A01', '壹A03', 0, 2, ''],
    ['info1', 'info2', N.WIDE | N.MAIN, 220.613256, '1-1 2-1']
  ];
  for (const [from, to, pref, dist, doors] of cases) {
    const r = N.route(from, to, pref), note = [from, to, pref].join(' ');
    assert.ok(r, note);
    assert.ok(Math.abs(r.dist - dist) < .000001, note);
    assert.equal(r.minutes, Math.max(1, Math.ceil(r.dist / 66)), note);
    assert.equal(r.stops.filter(d => d.hall).map(d => d.hall + '-' + d.gate.id).join(' '), doors, note);
    for (let i = 1; i < r.points.length; i++) assert.ok(N.validLeg(r.points[i - 1], r.points[i]), note);
  }
});
