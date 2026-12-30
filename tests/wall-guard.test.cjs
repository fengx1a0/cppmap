// 使用真实馆图、系统定位投影和导航器。坐标、时间和步伐均为合成输入。
'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const start = Date.parse('2026-12-26T11:00:00+08:00');
let now = start;
beforeEach(() => { now = start; });
const window = {};
require('../tools/load-event.cjs').loadEvent(window);
for (const name of ['floor', 'map', 'routing', 'geo', 'tracker']) {
  const source = readFileSync(join(__dirname, '..', name + '.js'), 'utf8');
  Function('window', 'Date', source)(window, { now: () => now });
}
const { MapCP: M, HallKit: K, CPGeo: geo, CPTracker: T } = window;
const N = M.nav;
N.init();
const point = at => ({ k: 'position', at, p: at, name: '测试点', h: M.hallAt(...at) || 0 });
const path = (from, to) => N.route(point(from), point(to));
const left = M.world(1, 179.4, 9.54), wall = M.world(1, 180, 9.54), right = M.world(1, 180.6, 9.54);
const detour = path(left, right);

function fix(t, p, { dt = 500, speed = 0, accuracy = 3, still = false } = {}) {
  now += dt;
  t.tick(now);
  const [latitude, longitude] = geo.unproject(...p);
  return t.fix({ timestamp: now, coords: { latitude, longitude, accuracy, speed } }, now, still);
}

function step(t, bearing, dt = 500) {
  const heading = (geo.toTrue(bearing) - geo.declination + 360) % 360;
  return t.step({ at: now += dt, meters: .7, heading, confidence: .95 });
}

function begin(from, route = null) {
  const t = T.create(M, K, geo);
  if (route) t.useRoute(route, now);
  assert.ok(fix(t, from, { dt: 0 }));
  assert.ok(M.distance(t.state.p, from) < 1);
  assert.ok(t.state.lastFix);
  return t;
}

// 每次回调都检查，包括计时器触发失讯、暂停前后，不能只看恢复后的最终位置。
function drift(t, bad, seconds, options = {}) {
  const s = t.state, { route, progress } = s, origin = s.p.slice();
  const saved = structuredClone(s.lastFix), since = now;
  while (now - since < seconds * 1000) {
    fix(t, bad, options);
    const label = '第 ' + (now - since) / 1000 + ' 秒';
    assert.ok(s.p && N.clear(s.p) && M.distance(origin, s.p) < 1 &&
      N.validLeg(origin, s.p) && N.straight(origin, s.p, .21), label + ' 箭头离开了原位');
    assert.deepEqual(s.lastFix, saved, label + ' 覆盖了可信起点');
    assert.ok(s.route === route, label + ' 误触发重算');
    assert.ok(Math.abs(s.progress - progress) < 1, label + ' 路线进度跳变');
    assert.equal(s.running, !!route, label);
    assert.equal(s.near, false, label);
    assert.equal(s.arrived, false, label);
  }
}

test('1.1 馆墙内和隔墙误报持续 3–8 秒，原路线不缩短，回本侧后立即恢复', () => {
  assert.ok(N.clear(left) && N.clear(right) && !N.clear(wall));
  assert.ok(Math.abs(M.distance(left, right) - 1.2) < .01);
  assert.ok(!N.straight(left, right, .21) && detour.dist > 40);
  for (const [bad, seconds, options] of [
    [wall, 3, { speed: 0 }],
    [right, 8, { speed: null, dt: 2000, accuracy: 12 }],
    [right, 8, { speed: 1.2 }]
  ]) {
    const t = begin(left, detour);
    drift(t, bad, seconds, options);
    const here = T.along(detour, 3);
    assert.ok(fix(t, here, { speed: 1.2 }));
    assert.ok(M.distance(t.state.p, here) < 1);
    assert.ok(M.distance(t.state.lastFix.p, here) < 1);
    assert.ok(t.state.route === detour && !t.state.paused && !t.state.lost);
  }
});

test('静止时每秒两次隔墙误报持续一分钟，失讯或位置过时也不放行', () => {
  for (const options of [{ speed: 0 }, { speed: null, still: true }]) {
    const t = begin(left, detour);
    drift(t, right, 60, options);
    assert.ok(fix(t, left));
    assert.ok(!t.state.paused && !t.state.lost);
    assert.equal(t.state.lastFix.at, now);
  }
});

test('墙端只需绕行约 4 米，连续静止误报也不能当成已绕到对面', () => {
  for (const offset of [.8, 1.5, 2]) {
    const a = M.world(1, 180 - offset, 27.1), b = M.world(1, 180 + offset, 27.1);
    assert.ok(N.clear(a, .35) && N.clear(b, .35) && !N.straight(a, b, .18));
    assert.ok(path(a, b).dist < 5);
    for (const speed of [0, null, 1.2]) {
      for (const dt of [500, 1000, 3000]) drift(begin(a), b, 60, { speed, dt });
    }
  }
});

test('墙端对侧两米内来回抖动，不能当成真实步行', () => {
  const a = M.world(1, 179.2, 27.1);
  for (const dt of [1000, 3000]) {
    const t = begin(a);
    for (let i = 0; i < 20; i++) {
      const b = M.world(1, 180.8 + (i % 2) * 2, 27.1);
      assert.ok(N.clear(b,.35) && !N.straight(a,b,.18));
      assert.equal(fix(t, b, { dt, speed: null }), false);
      assert.ok(M.distance(t.state.p,a) < .01);
    }
    assert.ok(fix(t, a, { dt, speed: null }));
  }
});

test('未选路线时也保护可信位置，恢复缓存后不能被连续隔墙误报改写', () => {
  const t = begin(right);
  drift(t, left, 8);
  const restored = T.create(M, K, geo);
  assert.ok(restored.restore(structuredClone(t.state.lastFix), now));
  drift(restored, left, 8);
  assert.ok(fix(restored, right));
  assert.equal(restored.state.lastFix.at, now);
});

test('先收到场外坐标暂停，随后的隔墙定位不能冒充有效恢复', () => {
  const t = begin(left, detour);
  assert.equal(fix(t, [500, 0]), false);
  assert.ok(t.state.paused);
  drift(t, right, 8);
  assert.ok(fix(t, left));
  assert.ok(!t.state.paused && t.state.route === detour);
});

test('连续 14 秒粗定位或场外误报后，精度变好也不能把静止用户移到墙对面', () => {
  for (const [bad, accuracy] of [[right, 25], [[500, 0], 3]]) {
    const t = begin(left, detour);
    drift(t, bad, 14, { accuracy, speed: 0 });
    drift(t, right, 8, { accuracy: 3, speed: 0 });
    assert.ok(fix(t, left));
    assert.equal(t.state.lastFix.at, now);
    assert.ok(!t.state.paused && !t.state.lost);
  }
});

test('只手动确认了本侧起点时，不能把墙对面的定位写成首个系统定位', () => {
  const t = T.create(M, K, geo);
  t.useRoute(detour, now);
  assert.ok(t.manual(detour.from, now));
  assert.equal(t.state.lastFix, null);
  drift(t, right, 8);
  assert.ok(fix(t, left));
  assert.ok(M.distance(t.state.lastFix.p, left) < 1);
});

test('沿墙行走时对侧也报出连贯轨迹，箭头仍跟随本侧步伐', () => {
  const t = begin(left, detour), saved = structuredClone(t.state.lastFix);
  for (let i = 1; i <= 16; i++) {
    const expected = T.along(detour, i * .7);
    const bad = M.world(1, 180.8, M.uv(1, expected)[1]);
    assert.ok(N.clear(bad) && !N.straight(expected, bad, .21));
    assert.ok(step(t, 135, 250));
    fix(t, bad, { dt: 250, speed: 1.4 });
    assert.ok(t.state.route === detour && !t.state.paused && !t.state.near && !t.state.arrived);
    assert.ok(M.distance(t.state.p, expected) < 1 && N.straight(expected, t.state.p, .21));
    assert.ok(Math.abs(t.state.progress - i * .7) < 1);
    assert.deepEqual(t.state.lastFix, saved);
  }
  assert.ok(fix(t, T.along(detour, 12), { speed: 1.4 }));
  assert.equal(t.state.lastFix.at, now);
});

test('断讯后沿墙折返，已经计入步伐的时间不能再用来绕墙', () => {
  const t = begin(left, detour);
  for (let i = 0; i < 18; i++) step(t, 135);
  assert.ok(t.state.progress > 11);
  for (let i = 0; i < 18; i++) step(t, 315);
  assert.ok(t.state.progress < 3 && path(t.state.p, right).dist > 35);
  drift(t, right, 8);
  assert.ok(fix(t, left));
  assert.ok(M.distance(t.state.lastFix.p, left) < 1);
});

test('误报后按真实路线绕过墙端，定位能跟随拐弯并在对侧到达', () => {
  const t = begin(left, detour);
  drift(t, right, 3);
  let previous = left;
  for (let d = 1.4; d < detour.dist; d += 1.4) {
    const p = T.along(detour, d);
    assert.ok(N.straight(previous, p, .21));
    previous = p;
    fix(t, p, { dt: 1000, speed: 1.4 });
    assert.ok(t.state.route === detour && M.distance(t.state.p, p) < 2);
    assert.ok(N.straight(p, t.state.p, .21));
    assert.ok(Math.abs(t.state.progress - d) < 2);
    if (d < detour.dist - 6) assert.ok(!t.state.arrived);
  }
  fix(t, right, { dt: 2000 });
  fix(t, right, { dt: 2000 });
  assert.ok(t.state.arrived && !t.state.running);
  assert.ok(M.distance(t.state.lastFix.p, right) < 1);
});

test('没有计步时，转弯前一帧落入墙内或对侧，不会锁死后续真实步行', () => {
  for (const v of [1.35, 1.4, 1.5]) for (const speed of [null, v]) {
    for (const x of [180, 180.8]) {
      const t = begin(left, detour);
      for (let sec = 3; sec <= 36; sec += 3) {
        const d = Math.min(detour.dist, sec * v), p = T.along(detour, d);
        if (sec === 12) {
          const bad = M.world(1, x, M.uv(1, p)[1]);
          const good = t.state.lastFix;
          assert.equal(fix(t, bad, { dt: 3000, speed }), false);
          assert.equal(t.state.lastFix, good);
          continue;
        }
        fix(t, p, { dt: 3000, speed });
        if (sec >= 18) {
          assert.ok(Math.abs(t.state.progress - d) < 1, [v, speed, x, sec, t.state.progress].join('/'));
          assert.ok(N.clear(t.state.p, .18));
        }
        if (d < detour.dist - 6) assert.ok(!t.state.arrived);
        if (t.state.arrived) break;
      }
      assert.ok(t.state.arrived);
    }
  }
});

test('连续飞点不能用时间自证，随后同一侧恢复连续行走时仍可接回', () => {
  for (const speed of [1.4, null]) {
    const t = begin([0, 0], path([0, 0], [243, 0]));
    drift(t, [100, 0], 36, { dt: 1000, speed });
    for (let i = 0; i < 5; i++) {
      const p = [44 + i * 1.4, 0];
      fix(t, p, { dt: 1000, speed });
      if (i >= 3) assert.ok(M.distance(t.state.p, p) < 2);
    }
    assert.ok(!t.state.paused && !t.state.lost);
  }
});

test('路线吸附不能把原本同侧可直达的定位移到障碍物后方', () => {
  const a = [82.537812, 21.471529], b = [86.414214, 8.928932];
  const t = begin(a, N.route('normal', '壹A01'));
  const q = T.projectOnRoute(t.state.route, b, t.state.progress, 16);
  assert.ok(N.straight(a, b, .18) && N.straight(b, q.point, .18));
  assert.ok(!N.straight(a, q.point, .001));
  assert.ok(fix(t, b, { dt: 1000, speed: null }));
  assert.ok(N.straight(a, t.state.p, .18));
  assert.ok(M.distance(t.state.p, b) < 1);
  assert.equal(t.state.route.to, M.index['壹A01']);
});

test('首次定位在 7.1 馆封闭门正中时，箭头落到可走区域，不覆盖门线', () => {
  const closed = M.H[7].portals.filter(d => d.id !== 1);
  assert.equal(closed.length, 17);
  for (const door of closed) {
    const p = M.world(7, door.u, door.v);
    const q = T.floorPoint(M, K, p, 3);
    assert.ok(q && N.clear(q, .32) && N.validLeg(p, q));
    const [u, v] = M.uv(7, q);
    assert.ok(Math.abs((u - door.u) * door.dv - (v - door.v) * door.du) >= .34);
  }
});

test('开阔直道上短暂失讯，连续百米飞点不能触发到达', () => {
  const a = [0, 0], b = [100, 0];
  assert.ok(N.straight(a, b, .21));
  for (const speed of [0, null]) {
    const t = begin(a, path(a, b));
    assert.equal(fix(t, a, { accuracy: 60 }), false);
    assert.ok(t.state.lost);
    drift(t, b, 8, { speed });
    assert.ok(fix(t, [3, 0], { speed: 1.2 }));
    assert.ok(M.distance(t.state.p, [3, 0]) < 1);
  }
});

test('广场建筑实体内的误报不当作离馆，仍能沿原路线计步', () => {
  const core = [51, 16], route = N.route('hub', 'cos');
  assert.equal(K.zoneAt(...core), -1);
  assert.ok(!K.ground.clear(...core, .18));
  const t = begin([46, 0], route);
  assert.equal(fix(t, core), false);
  assert.equal(t.state.paused, false);
  for (let i = 0; i < 6; i++) assert.ok(step(t, 90));
  assert.ok(t.state.progress > 49 && t.state.route === route);
  assert.ok(fix(t, [51, 0], { speed: 1.2 }));
});

test('只有粗定位时，单次侧向飘移不能覆盖已走的直道或强行改线', () => {
  const t = T.create(M, K, geo), route = N.route('hub', 'cos');
  t.useRoute(route, now);
  assert.ok(fix(t, [0, 0], { dt: 0, accuracy: 28, speed: 1.4 }));
  for (let i = 0; i < 20; i++) assert.ok(step(t, 90));
  assert.equal(fix(t, [14, 18], { accuracy: 28, speed: 1.4 }), false);
  assert.equal(t.state.route, route);
  assert.ok(M.distance(t.state.p, [14, 0]) < .1);
  assert.equal(t.state.lastFix, null);
  assert.ok(fix(t, [16, 0], { speed: 1.4 }));
  assert.equal(t.state.lastFix.at, now);
});

test('7.1 馆只允许从 01 门顺向出馆，反向或 02 门两侧的短时跳点不能换边', () => {
  for (const id of [1, 2]) {
    const door = M.H[7].portals.find(d => d.id === id);
    const side = d => M.world(7, door.u - door.dv * d, door.v + door.du * d);
    const inside = side(1.2), outside = side(-1.2);
    assert.ok(N.inSeven(inside) && !N.inSeven(outside));
    assert.ok(!N.validLeg(outside, inside));
    drift(begin(outside), inside, 8);
    assert.equal(N.validLeg(inside, outside), id === 1);
    if (id === 2) {
      drift(begin(inside), outside, 8);
    } else {
      const t = begin(inside, path(inside, outside));
      assert.ok(fix(t, outside, { dt: 2000, speed: 1.2 }));
      assert.ok(!N.inSeven(t.state.p) && !N.inSeven(t.state.lastFix.p));
      assert.ok(!t.state.paused);
    }
  }
});

test('西步道北京时间 15 点起不再跨线，午夜开放后可正常定位到另一侧', () => {
  const a = [-87, 0], b = [-85, 0];
  now = Date.parse('2026-12-26T14:59:59.500+08:00');
  assert.ok(N.validLeg(a, b));
  const t = begin(a);
  drift(t, b, 8);
  assert.ok(!N.validLeg(a, b));
  const r = path(a, b);
  assert.ok(r.closed && r.dist > 100);
  drift(begin(a, r), b, 8);
  now = Date.parse('2026-12-26T23:59:50+08:00');
  const reopening = begin(a);
  drift(reopening, b, 8);
  assert.ok(fix(reopening, b, { dt: 2000, speed: 1 }));
  assert.ok(N.validLeg(a, b));
  assert.ok(M.distance(reopening.state.p, b) < 1);
  assert.ok(M.distance(reopening.state.lastFix.p, b) < 1);
});

test('西步道关门时原位落入禁行范围，两侧都能沿本侧离开门线', () => {
  for (const sign of [-1, 1]) {
    now = Date.parse('2026-12-26T14:59:59.500+08:00');
    const near = [K.westFlow.gate + sign * .15, 0];
    const away = [K.westFlow.gate + sign * 1.25, 0];
    assert.ok(N.clear(near));
    const t = begin(near);
    now += 500;
    assert.ok(!N.clear(near) && N.clear(away) && N.validLeg(near, away));
    for (let i = 0; i < 2; i++) {
      fix(t, away, { dt: 1000, speed: 1.1 });
      assert.ok(N.validLeg(near, t.state.p));
    }
    assert.ok(N.clear(t.state.p) && M.distance(t.state.p, away) < 1);
    assert.ok(M.distance(t.state.lastFix.p, away) < 1);
    assert.ok(!t.state.paused && !t.state.lost);
  }
});
