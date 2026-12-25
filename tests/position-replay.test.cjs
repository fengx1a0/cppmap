'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { replay } = require('../tools/replay-position.cjs');
const results = replay();
const byId = Object.fromEntries(results.map(row => [row.id, row]));

test('复演可重复，入场断讯前后的真值与观测仍和对照组逐秒配对', () => {
  const [baseline] = replay('entry');
  const [gap] = replay('reentry');
  assert.deepEqual(replay('reentry'), [gap]);
  for (const [i, run] of baseline.runs.entries()) {
    const other = gap.runs[i];
    assert.equal(run.seed, other.seed);
    assert.equal(run.trace.length, other.trace.length);
    for (const [j, point] of run.trace.entries()) {
      const q = other.trace[j];
      assert.deepEqual(q.truth, point.truth);
      assert.deepEqual(q.raw, q.sec > 12 && q.sec < 42 ? null : point.raw);
    }
    assert.ok(other.recovery != null && other.recovery <= 3);
  }
});

test('保留无位置和暂停样本，无估计的误差为空', () => {
  const { weak, outer20, clear, medium } = byId;
  for (const row of [weak, outer20]) {
    assert.ok(row.samples > 0);
    assert.equal(row.samples, row.missing);
    assert.equal(row.median, null);
    assert.equal(row.p95, null);
    assert.equal(row.usable10Pct, 0);
    assert.equal(row.trustedPct, 0);
  }
  assert.equal(outer20.pausedPct, 100);
  assert.equal(outer20.runs[0].stationaryTravel, null);
  assert.ok(clear.p95 < medium.p95);
});

test('连续明确静止时，三条 90 秒轨迹均无假步数且合计图标移动不足 5 米', () => {
  const { still } = byId;
  assert.equal(still.runs.length, 3);
  assert.equal(still.accepted, 93);
  assert.equal(still.missing, 0);
  for (const r of still.runs) {
    assert.equal(r.steps, 0);
    assert.ok(Number.isFinite(r.stationaryTravel));
  }
  assert.ok(still.runs.reduce((sum, r) => sum + r.stationaryTravel, 0) < 5);
});

test('系统持续外偏 20 米，同一批观测下先确认起点可降低行走误差', () => {
  const [plain] = replay('aisle20'), [anchored] = replay('manual20');
  const a = plain.runs[0], b = anchored.runs[0];
  assert.equal(a.trace.length, 47);
  assert.equal(b.trace.length, a.trace.length);
  assert.equal(anchored.fixes, 16);
  assert.equal(b.steps, a.steps);
  assert.equal(b.trace[0].source, 'manual');
  for (const [i, q] of b.trace.entries()) {
    assert.deepEqual(q.truth, a.trace[i].truth);
    assert.deepEqual(q.raw, a.trace[i].raw);
    if (!q.raw) continue;
    const bias = Math.hypot(q.raw[0] - q.truth[0], q.raw[1] - q.truth[1]);
    assert.ok(Math.abs(bias - 20) < 1e-6);
    if (q.sec > 0) assert.equal(q.reason, 'anchorMismatch');
  }
  assert.equal(anchored.accepted, 0);
  assert.equal(anchored.walking.samples, 34);
  assert.equal(anchored.walking.usable10Pct, 100);
  assert.ok(anchored.walking.p95 < 3 && anchored.walking.p95 < plain.walking.p95);
  assert.ok(anchored.usable10Pct > plain.usable10Pct);
  assert.ok(b.nearMax != null && b.nearMax < a.nearMax);
  assert.equal(b.finalError, b.trace.at(-1).error);
  // 最后两秒即使重新采纳偏点，47 个时点的 P95 也可能保持不变。
  // Both estimates can reach the goal by real steps even when biased
  // coordinates are rejected. Compare the whole walk rather than its last point.
  assert.ok(anchored.max < 3 && b.finalError < 3);
  assert.ok(plain.max > 15 && plain.walking.median > anchored.walking.median);
  assert.equal(b.arrival, null);
});

test('长断讯计步会暂停，错误方向有保护，重新收到可信位置后能恢复', () => {
  const { short, long, wrong, blind, stride } = byId;
  assert.equal(short.gap.pausedPct, 0);
  assert.ok(long.gap.pauses.drift > 0);
  assert.ok(wrong.gap.pauses.direction > 0);
  assert.equal(long.gap.missing, 0);
  for (const row of [short, long, wrong, blind, stride]) {
    assert.equal(row.gap.fixes, 0);
    const { recovery } = row.runs[0];
    assert.ok(recovery != null && recovery <= 3);
  }
});

test('保留冻结点的累计误差，即使短时仍在真值十米内也不计为可用', () => {
  const [row] = replay('steps');
  const { trace } = row.runs[0];
  const held = trace.filter(q => q.holding);
  assert.ok(held.some(q => !q.paused && q.error <= 10));
  assert.ok(held.every(q => !q.trusted && !q.near));
  assert.ok(held.every(q => q.estimate && Number.isFinite(q.error)));
  assert.ok(held.at(-1).error > held[0].error + 30);
  assert.equal(row.max, Math.max(...trace.map(q => q.error)));
  assert.equal(row.holdingPct, 100 * held.length / trace.length);
  const usable = trace.filter(q => !q.paused && !q.holding && q.error != null && q.error <= 10);
  assert.equal(row.usable10Pct, 100 * usable.length / trace.length);
});

test('走错岔路时限制无方向外推，持续缺方向后才提示，恢复位置后撤去提示', () => {
  const [row] = replay('blind');
  const { trace, recovery } = row.runs[0];
  const held = trace.filter(q => q.holding);
  assert.ok(held.length > 1 && !held[0].caution);
  assert.ok(held.every(q => q.gap && !q.trusted));
  for (const q of held) assert.deepEqual(q.estimate, held[0].estimate);
  const warnings = trace.filter(q => q.caution);
  assert.ok(warnings.length > 0 && warnings.every(q => q.sec >= 20 && q.holding));
  assert.equal(row.cautionPct, 100 * warnings.length / trace.length);
  assert.equal(recovery, 0);
  const first = trace.find(q => q.sec === row.inputs.gap[1]);
  assert.ok(first.accepted && first.trusted && !first.holding && !first.caution);
  for (const id of ['short', 'reentry', 'long', 'wrong', 'still']) {
    assert.equal(byId[id].cautionPct, 0, id);
  }
});

test('离线门号对照能减轻短步长偏差，估算、相邻门和摊号均不能自动确认抵达', () => {
  const { clear, steps, doors, wing8, aisle20 } = byId;
  assert.equal(doors.runs[0].corrections, 2);
  assert.ok(doors.p95 < steps.p95);
  assert.ok(doors.usable10Pct > steps.usable10Pct);
  assert.ok(Math.abs(wing8.runs[0].distance - 14.76) < .01);
  assert.ok(clear.runs.every(r => r.arrival?.cause === 'fix'));
  for (const row of [steps, doors, wing8, aisle20]) assert.equal(row.runs[0].arrival, null);
  for (const row of results) for (const r of row.runs) {
    if (!r.arrival) continue;
    assert.equal(r.arrival.early, false, row.id);
    assert.equal(r.arrival.cause, 'fix', row.id);
  }
});

test('有稳定步伐时抑制中等场内漂移，保留弱信号时真实的不确定性',()=>{
  const {medium,coarse}=byId;
  assert(medium.p95<8&&medium.usable10Pct>97);
  assert(medium.accepted<medium.fixes&&medium.accepted>0);
  assert(coarse.p95>10&&coarse.trustedPct===0);
});
