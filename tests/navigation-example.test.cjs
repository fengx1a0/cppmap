'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { M, K, origin, finish, far } = require('../examples/corridor.cjs');
const { replay } = require('../examples/replay.cjs');

test('虚构场地检查边界、净距及不可用的坐标', () => {
  const { nav } = M;
  const { mid, n, unit, pass } = nav.footprint();
  assert.equal(pass.length, n * n);
  assert.equal(pass[mid * n + mid], 1);
  const edge = mid * unit;
  assert.equal(K.zoneAt(edge, 0), 1);
  assert.equal(K.zoneAt(edge + 1, 0), 0);
  assert.equal(nav.clear([edge, 0], .2), false);
  for (const at of [[edge + 1, 0], [NaN, 0], [1], null]) {
    assert.equal(nav.nearest(at), null);
    assert.equal(nav.route({ at }, finish), null);
  }
});

test('双向门牌里程和临时位置重算都采用米制坐标', () => {
  for (const [from, to, d] of [[origin, far, 20], [far, origin, 60]]) {
    const r = M.nav.route(from, to);
    assert.deepEqual(r.lens, [0, 80]);
    assert.equal(r.stops[1].kind, 'door');
    assert.equal(r.stops[1].d, d);
    assert.deepEqual(r.stops[1].p, [20, 0]);
  }
  const here = { k: 'position', at: [43, 4], name: '临时位置' };
  const r = M.nav.route(here, finish, 'walk');
  assert.equal(r.dist, 5);
  assert.equal(r.preference, 'walk');
  assert.equal(r.stops.length, 2);
});

test('40 米同一段合成步行，固定前偏 20 米时对照有无起点确认', () => {
  const auto = replay({ bias: 20 });
  const manual = replay({ bias: 20, confirm: true });
  assert.deepEqual(auto.samples.map(s => s.sec), [0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 30]);
  assert.equal(auto.samples.at(-1).truth, 40);
  assert.equal(auto.steps, 58);
  assert.deepEqual(auto.samples.map(s => s.steps), manual.samples.map(s => s.steps));
  assert.ok(auto.samples.every(s => s.received && s.accepted));
  assert.ok(manual.samples.every(s => s.received && !s.accepted && s.reason === 'anchorMismatch'));
  assert.ok(manual.samples.slice(1).every(s => s.source === 'steps' && !s.arrived));
  assert.ok(auto.mean > 18 && Math.abs(auto.max - 20) < .001);
  assert.ok(manual.mean < 1 && manual.max < 2);
});

test('静止时持续定位或中途断讯都不产生步数或位移', () => {
  for (const outage of [false, true]) {
    const still = replay({ stationary: true, outage });
    assert.equal(still.steps, 0);
    assert.equal(still.max, 0);
    assert.ok(still.samples.every(s => s.source !== 'steps'));
  }
});

test('中途缺失五笔定位时使用识别出的步数，可靠读数恢复后纠正误差', () => {
  const control = replay();
  assert.ok(control.max < .001);
  const { samples, steps } = replay({ outage: true });
  assert.equal(steps, control.steps);
  const missing = samples.filter(s => !s.received);
  assert.deepEqual(missing.map(s => s.sec), [9, 12, 15, 18, 21]);
  assert.ok(missing.every(s => s.source === 'steps' && !s.accepted));
  const before = missing.at(-1), after = samples.find(s => s.sec === 24);
  assert.ok(before.lost && before.error > 1);
  assert.ok(after.accepted && !after.lost && after.source === 'gps' && after.error < .001);
});
