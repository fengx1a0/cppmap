'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { replay } = require('../tools/replay-heading.cjs');
const result = replay();
const { walking, turn, bias, burst } = Object.fromEntries(result.groups.map(g => [g.phase, g]));

test('方向复演可重复，首个差分前的空窗和五轮交错缺测都保留在分母里', () => {
  assert.deepEqual(replay(), result);
  assert.equal(walking.samples, result.stopSec * 5 * result.seeds.length);
  assert.equal(walking.delta3s.availablePct, 100 * (result.stopSec - 3) / result.stopSec);
  for (const group of [walking, turn, bias, burst]) {
    assert.equal(group.device.availablePct, 80);
    assert.ok(group.fused.usable30Pct <= group.fused.availablePct);
  }
});

test('磁偏时融合可恢复部分方向，明确停步后不把手机朝向计作行进航向', () => {
  for (const group of [bias, burst]) {
    assert.ok(group.fused.usable30Pct > group.compass.usable30Pct);
  }
  assert.ok(result.stopped.samples > 0);
  assert.equal(result.stopped.delta3s, result.stopped.samples);
  assert.equal(result.stopped.fused, 0);
});

test('在相同磁扰下使用陀螺仪和加速度进行复核，位置差分不能无限推算静止后的方向',()=>{
  assert(walking.withMotion.usable30Pct>walking.delta3s.usable30Pct);
  assert(walking.withMotion.usable30Pct>walking.device.usable30Pct);
  assert(burst.withMotion.p95Deg<burst.fused.p95Deg);
  assert(result.stopped.noSpeedWithMotion<result.stopped.positions);
});
