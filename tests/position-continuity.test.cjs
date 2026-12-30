// 真实馆图和投影，时钟、定位和步伐均为合成输入。
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const start = Date.parse('2026-12-26T11:00:00+08:00');
let now = start;
const window = {};
require('../tools/load-event.cjs').loadEvent(window);
for (const name of ['floor', 'map', 'routing', 'geo', 'tracker']) {
  const source = readFileSync(join(__dirname, '..', name + '.js'), 'utf8');
  Function('window', 'Date', source)(window, { now: () => now });
}
const { MapCP: M, HallKit: K, CPGeo: geo, CPTracker: T } = window;
const N = M.nav;
N.init();
const point = at => ({ k: 'position', at, p: at, name: '测点', h: M.hallAt(...at) || 0 });

function fix(t, p, { dt = 1000, accuracy = 3, speed = 0, still = false } = {}) {
  now += dt;
  t.tick(now);
  const [latitude, longitude] = geo.unproject(...p);
  return t.fix({ timestamp: now, coords: { latitude, longitude, accuracy, speed } }, now, still);
}

function begin(route, from, options) {
  now = start;
  const t = T.create(M, K, geo);
  t.useRoute(route, now);
  assert.ok(fix(t, from, { ...options, dt: 0 }));
  assert.ok(M.distance(t.state.lastFix.p, from) < .01);
  return t;
}

function rejectDrift(t, p, options) {
  const { route, progress, lastFix } = t.state;
  assert.equal(fix(t, p, options), false);
  assert.equal(t.state.lastFix, lastFix);
  assert.equal(t.state.progress, progress);
  assert.ok(t.state.route === route);
  assert.ok(t.state.running && !t.state.arrived && !t.state.near);
}

function gateSides() {
  const door = N.exit7;
  const side = d => M.world(7, door.u - door.dv * d, door.v + door.du * d);
  return { inside: side(1.2), outside: side(-1.2) };
}

test('单向出口内静止，门外一笔漂移不能换边。原位立刻接回，实走可出不可进', () => {
  const { inside, outside } = gateSides();
  assert.ok(N.inSeven(inside) && !N.inSeven(outside));
  assert.ok(N.validLeg(inside, outside) && !N.validLeg(outside, inside));
  for (const from of [point(inside), 'normal']) {
    const route = N.route(from, 'hub'), t = begin(route, inside);
    rejectDrift(t, outside, { accuracy: 12 });
    assert.ok(N.inSeven(t.state.p));
    for (let i = 0; i < 120; i++) {
      assert.ok(fix(t, inside));
      assert.ok(N.inSeven(t.state.p) && !t.state.paused && !t.state.lost);
    }
    assert.ok(fix(t, outside, { dt: 2000, speed: 1.2 }));
    assert.ok(!N.inSeven(t.state.p) && !N.inSeven(t.state.lastFix.p));
    rejectDrift(t, inside, { dt: 2000, speed: 1.2 });
  }
});

test('强制校准可复核门内定位，单笔门内回调不能将门外用户反向移入', () => {
  const { inside, outside } = gateSides();
  const phone = { ...window, isSecureContext: true, document: { addEventListener() {} },
    addEventListener() {}, removeEventListener() {} };
  for (const name of ['motion', 'direction', 'location']) {
    const source = readFileSync(join(__dirname, '..', name + '.js'), 'utf8');
    Function('window', 'Date', 'setInterval', 'clearInterval', source)(phone,
      { now: () => now }, () => 1, () => {});
  }
  for (const firstOutside of [false, true]) {
    now = start;
    let watch, refresh, result;
    phone.navigator = { userAgent: 'iPhone', geolocation: {
      watchPosition(ok) { watch = ok; return 1; },
      clearWatch() {},
      getCurrentPosition(ok) { refresh = ok; }
    } };
    const loc = phone.CPLocation.create(M, K, () => {});
    const give = (ok, p, accuracy, dt = 1000) => {
      const [latitude, longitude] = geo.unproject(...p);
      ok({ timestamp: now += dt, coords: { latitude, longitude, accuracy, speed: 0 } });
    };
    assert.ok(loc.begin(N.route('normal', 'hub')));
    if (!firstOutside) give(watch, inside, 3);
    give(watch, outside, 12);
    loc.forceCalibrate(ok => { result = ok; });
    give(refresh, inside, 3, 100);
    assert.equal(result, !firstOutside);
    assert.equal(N.inSeven(loc.view.track.p), !firstOutside);
    loc.stop();
  }
});

test('普通地标前静止，重复的终点读数不能代替接近过程，真走到后能确认', () => {
  const route = N.route('hub', 'court3'), goal = route.to.at;
  const from = T.along(route, route.dist - 18.1);
  assert.ok(Math.abs(M.distance(from, goal) - 18.1) < .01);
  for (const speed of [0, null]) {
    const stopped = { dt: 2000, accuracy: 10, speed, still: speed === null };
    const t = begin(route, from, stopped);
    assert.ok(fix(t, from, stopped));
    for (let i = 0; i < 8; i++) rejectDrift(t, goal, stopped);
    assert.ok(M.distance(t.state.p, from) < .01);
    for (const d of [13.5, 9, 4.5]) {
      assert.ok(fix(t, T.along(route, route.dist - d), { dt: 3000, speed: 1.5 }));
      assert.ok(!t.state.arrived);
    }
    assert.ok(fix(t, goal, { dt: 3000 }));
    assert.ok(!t.state.arrived);
    assert.ok(fix(t, goal, { dt: 2000 }));
    assert.ok(t.state.arrived && !t.state.running);
  }
});

test('同一普通地标作为心愿站时，连续精确定位只提示附近，等待手动确认', () => {
  const route = N.route('hub', 'court3'), goal = route.to.at;
  for (const confirmStops of [false, true]) {
    const t = begin(route, T.along(route, route.dist - 3), { speed: 1.5 });
    t.state.confirmStops = confirmStops;
    assert.ok(fix(t, goal, { dt: 2000 }));
    assert.ok(fix(t, goal, { dt: 2000 }));
    assert.equal(t.state.arrived, !confirmStops);
    if (confirmStops) {
      assert.ok(t.state.near && t.state.running);
      t.finish();
      assert.ok(t.state.arrived && !t.state.running);
    }
  }
});

test('普通地标前十秒一报，静止偏移和随后的快速补取都不能确认抵达', () => {
  const route = N.route('hub', 'court3'), goal = route.to.at;
  const from = T.along(route, route.dist - 18.1);
  const stopped = { dt: 10000, accuracy: 10 };
  const t = begin(route, from, stopped);
  assert.ok(fix(t, from, stopped));
  for (let i = 0; i < 6; i++) rejectDrift(t, goal, stopped);
  rejectDrift(t, goal, { dt: 2000, accuracy: 10 });
  assert.ok(fix(t, from, { accuracy: 3 }));
  assert.ok(!t.state.paused && !t.state.lost);
});

test('直道 60 步，原点时间戳持续刷新不能抵消步伐。停步后新坐标无需等超时', () => {
  const route = N.route('hub', 'cos'), from = route.from.at;
  const heading = (geo.toTrue(90) - geo.declination + 360) % 360;
  for (const mode of ['停发', '正常', '每秒冻结', '每步冻结']) {
    const t = begin(route, from, { speed: 1.4 });
    for (let i = 1; i <= 60; i++) {
      assert.ok(t.step({ at: now += 500, meters: .7, heading, confidence: .95 }));
      if (mode === '正常' && i % 2 === 0) {
        assert.ok(fix(t, T.along(route, .7 * i), { dt: 0, speed: 1.4 }));
      } else if (mode === '每步冻结' || mode === '每秒冻结' && i % 2 === 0) {
        fix(t, from, { dt: 0, speed: 1.4 });
      }
      assert.ok(Math.abs(t.state.progress - i * .7) < 1.5, mode + '，第 ' + i + ' 步');
    }
    if (mode.endsWith('冻结')) {
      assert.equal(t.state.source, 'steps');
      assert.ok(t.state.lost && now - t.state.lastFix.at > 8500);
    }
    const end = T.along(route, 42);
    for (let i = 0; i < 30; i++) {
      assert.ok(fix(t, end));
      assert.ok(M.distance(t.state.p, end) < .01 && !t.state.lost && !t.state.paused);
      assert.equal(t.state.lastFix.at, now);
    }
  }
});

test('粗定位冻结时推算到上限即暂停，只刷新时间或精度不能重启推算', () => {
  const route = N.route('hub', 'cos'), from = route.from.at;
  const heading = (geo.toTrue(90) - geo.declination + 360) % 360;
  const t = T.create(M, K, geo);
  now = start;
  t.useRoute(route, now);
  const weak = { dt: 0, speed: null, accuracy: 18 };
  assert.ok(fix(t, from, weak));
  for (let i = 1; i <= 240 && !t.state.paused; i++) {
    t.step({ at: now += 500, meters: .7, heading, confidence: .95 });
    if (i % 2 === 0) assert.equal(fix(t, from, weak), false);
  }
  assert.ok(t.state.paused && t.state.reason === 'drift');
  assert.ok(t.state.progress > 100 && t.state.progress <= 160);
  assert.equal(t.state.lastFix, null);
  const here = t.state.p.slice();
  rejectDrift(t, from, { accuracy: 3 });
  assert.ok(t.state.paused && t.state.reason === 'drift');
  assert.ok(fix(t, here));
  assert.ok(!t.state.paused && !t.state.lost);
  assert.ok(M.distance(t.state.lastFix.p, here) < .01);
});

test('隔墙首笔误报后每隔十秒才更新也不能借时间换边，同频真实绕行可恢复', () => {
  const a = M.world(1, 179.4, 9.54), b = M.world(1, 180.6, 9.54);
  const route = N.route(point(a), point(b));
  assert.ok(!N.straight(a, b, .18) && route.dist > 40 && M.distance(a, b) < 1.3);
  for (const speed of [null, 0, 1.4]) {
    const t = begin(route, a);
    for (let i = 0; i <= 36; i++) {
      rejectDrift(t, b, { dt: i ? 10000 : 1000, speed });
      assert.ok(M.distance(t.state.p, a) < .01);
    }
    for (const d of [14, 28, route.dist]) {
      const p = T.along(route, d);
      assert.ok(fix(t, p, { dt: 10000, speed: speed === null ? null : 1.4 }));
      assert.ok(M.distance(t.state.p, p) < 1 && !t.state.paused && !t.state.lost);
      assert.ok(!t.state.arrived);
    }
    assert.ok(fix(t, b, { dt: 2000 }));
    assert.ok(t.state.arrived);
  }
});

test('跨馆 18 秒飞点不能缩短路线，停发 210 秒后同一位置可重新接入', () => {
  const route = N.route('normal', '壹A01'), from = [71, 70], next = M.index['贰T69'].at;
  const options = { accuracy: 4, speed: null };
  for (const repeats of [0, 36]) {
    const t = begin(route, from, options);
    const remaining = () => Math.round(t.state.route.dist - t.state.progress);
    assert.equal(remaining(), 281);
    rejectDrift(t, next, { ...options, dt: 18000 });
    for (let i = 0; i < repeats; i++) rejectDrift(t, next, { ...options, dt: 10000 });
    assert.equal(remaining(), 281);
    assert.ok(fix(t, next, { ...options, dt: 210000 }));
    assert.ok(!t.state.paused && !t.state.lost && t.state.source === 'gps');
    assert.equal(t.state.route.to, route.to);
    assert.equal(remaining(), 201);
  }
});

test('直道远跳每十秒重复六分钟不算行走，真正停发后按新定位恢复', () => {
  const route = N.route('hub', 'cos'), far = T.along(route, 100);
  for (const speed of [null, 0, 1.4]) {
    const t = begin(route, route.from.at, { speed });
    rejectDrift(t, far, { speed });
    for (let i = 0; i < 36; i++) rejectDrift(t, far, { speed, dt: 10000 });
    assert.ok(fix(t, far, { speed, dt: 50000 }));
    assert.ok(M.distance(t.state.p, far) < .01 && !t.state.paused && !t.state.lost);
  }
});
