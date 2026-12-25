'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { replay } = require('../tools/replay-heading.cjs');
const result = replay();
const { walking, turn, bias, burst } = Object.fromEntries(result.groups.map(g => [g.phase, g]));

test('方向文档中的步行覆盖率和误差表与本版固定输入的复演一致', () => {
  const doc = readFileSync(join(__dirname, '../docs/heading.md'), 'utf8');
  const rows = doc.split(/\r?\n/).filter(line => line.startsWith('|'))
    .map(line => line.split('|').slice(1, -1).map(cell => cell.trim()));
  const methods = {
    '相邻 3 秒位置差分': 'delta3s',
    '系统直接报告的航向': 'device',
    '单独罗盘': 'compass',
    '多笔位置与罗盘，缺系统航向和速度': 'positionsCompass',
    '位置、航向和罗盘': 'fused',
    '另加入运动传感器': 'withMotion'
  };
  for (const [label, key] of Object.entries(methods)) {
    const stats = walking[key];
    const expected = [stats.availablePct.toFixed(2) + '%', stats.usable30Pct.toFixed(2) + '%',
      stats.medianDeg.toFixed(2) + '°', stats.p95Deg.toFixed(2) + '°'];
    const row = rows.find(cells => cells[0] === label);
    assert.deepEqual(row?.slice(1), expected, label + ' 请运行 npm run test:heading 核对 docs/heading.md');
  }
});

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
