'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const { join } = require('node:path');
const dir = join(__dirname, '..', 'tools', 'walklab');
const { analyze, summary } = require(join(dir, 'stats.js'));
const mark = (id, t) => ({ type: 'mark', id, t });
const motion = t => ({ type: 'motion', t, frames: 50 });
const step = (t, meters = .7) => ({ type: 'step', t, meters, angle: null, confidence: 0 });
const heading = (t, angle) => ({ type: 'heading', t, angle, kind: 'compass' });
const fix = (t, x = 0, y = 0, age = 0) => ({ type: 'fix', t, x, y, age, accuracy: 5, speed: null, course: null });
const straight = (...events) => ({ mode: 'straight', distance: 10, duration: 3000,
  events: [mark('start', 0), ...events, mark('end', 3000)] });

function roundTrip() {
  const events = [
    ...[0, -1, 1, -3, 3].map((x, i) => fix(i * 3000, x)), step(14000),
    mark('start', 15000),
    ...Array.from({ length: 20 }, (_, i) => motion(16000 + i * 1000)),
    ...Array.from({ length: 12 }, (_, i) => step(19500 + i * 500, .75)),
    ...Array.from({ length: 20 }, (_, i) => step(25500 + i * 500, .55)),
    fix(15000), fix(16000, 1), fix(20000, 5), fix(23000, 8), fix(25000, 10),
    fix(26000, 9), fix(30000, 5), fix(33000, 3), fix(35000, 3, 4),
    heading(21000, 359), heading(22000, 0), heading(23000, 1), heading(25000, 90),
    heading(27000, 179), heading(28000, 180), heading(29000, 181),
    { type: 'calibration', t: 12000, ok: true }, { type: 'calibration', t: 23000, ok: false },
    mark('turn', 25000), mark('end', 35000), motion(36000), step(36100), fix(37000, 3, 4)
  ];
  return { mode: 'return', duration: 38000, distance: 10, events };
}

test('往返按打点逐段比较，剔除静置、收尾，保留正负偏差和独立的闭合差', () => {
  const run = roundTrip(), before = structuredClone(run);
  const s = analyze(run);
  assert.deepEqual(run, before);
  assert(s.complete && !s.interrupted);
  assert.deepEqual(s.still, { fixes: 5, spanMs: 12000, driftM: 3, steps: 1 });
  assert.deepEqual([s.walkingMs, s.motionFrames, s.steps, s.stepM, s.referenceM, s.errorPct],
    [20000, 1000, 32, 20, 20, 0]);
  assert.deepEqual(s.legs.map(l => [l.id, l.steps, l.stepM, l.errorM, l.errorPct]),
    [['out', 12, 9, -1, -10], ['back', 20, 11, 1, 10]]);
  assert.deepEqual([s.fixes, s.totalFixes, s.accuracyM, s.legs[0].displacementM, s.closureM], [9, 15, 5, 10, 5]);
  assert.deepEqual([s.turnDetected, s.turnDeg, s.calibrated], [true, 180, false]);
  assert.deepEqual(s.calibrations, { success: 1, failure: 1 });
  assert.deepEqual(s.warnings, []);
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s);
  const text = summary(run, s);
  assert.match(text, /手机走测/);
  assert.match(text, /去程.*-10\.0%/);
  assert.match(text, /回程.*\+10\.0%/);
  assert.match(text, /校准成功 1 次，失败 1 次，最后一次校准失败/);
  assert.match(text, /不能证明绝对定位精度/);
  assert(text.length < 900);
});

test('准备阶段识别到多步时只报告波动，提示静置漂移不可靠；多次校准保留最后结果', () => {
  const run = roundTrip();
  run.events.push(step(12000), step(13000), { type: 'calibration', t: 30000, ok: true });
  const s = analyze(run), text = summary(run, s);
  assert.deepEqual([s.still.steps, s.still.driftM, s.steps], [3, 3, 32]);
  assert.match(text, /准备阶段 5 点.*距中位点最远 3\.0 米，识别 3 步/);
  assert.match(text, /静置漂移不可靠/);
  assert.match(text, /校准成功 2 次，失败 1 次，最后一次校准成功/);
  assert.equal(s.calibrated, true);
});

test('同毫秒先结算再打点时，静置、两程和收尾的帧及步数不串段', () => {
  const run = { mode: 'return', distance: 10, duration: 3000, events: [
    motion(1000), step(1000, .6), mark('start', 1000), step(1000, .7),
    motion(2000), step(2000, .7), mark('turn', 2000), step(2000, .8),
    motion(3000), step(3000, .8), mark('end', 3000), step(3000), motion(3000)
  ] };
  const s = analyze(run);
  assert.equal(s.still.steps, 1);
  assert.deepEqual(s.legs.map(l => [l.steps, l.motionFrames, l.stepM]), [[2, 50, 1.4], [2, 50, 1.6]]);
  const empty = analyze({ ...run, events: [mark('start', 0), mark('end', 0), step(1000)] });
  assert.deepEqual([empty.complete, empty.walkingMs, empty.steps, empty.errorM], [false, 0, null, null]);
});

test('零毫秒可以出发，缺测与运动帧下的零步分开处理，自由行走不衍生参考距离', () => {
  const none = analyze(straight());
  assert.equal(none.walkingMs, 3000);
  assert.deepEqual([none.steps, none.stepM, none.errorM, none.errorPct, none.calibrated, none.accuracyM],
    [null, null, null, null, null, null]);
  const still = analyze(straight(motion(1000), motion(2000), motion(3000)));
  assert.deepEqual([still.steps, still.stepM, still.errorM, still.errorPct], [0, 0, -10, -100]);
  const free = analyze({ ...straight(step(1000), step(2000)), mode: 'free', distance: null });
  assert.deepEqual([free.steps, free.stepM, free.errorM, free.referenceM, free.turnDetected], [2, 1.4, null, null, null]);
  const unknown = analyze({ ...roundTrip(), distance: null });
  assert.equal(unknown.closureM, 5);
  assert.equal(unknown.errorPct, null);
  assert(unknown.legs.every(l => l.referenceM === null && l.errorM === null));
});

test('定位更新按测量时间统计，中位数排除两端空窗，最长未更新计入首尾', () => {
  const run = { mode: 'return', distance: 10, duration: 30000, events: [
    fix(500), fix(1500), mark('start', 2000), fix(8300, 1, 0, 300), fix(9500, 2, 0, 500),
    mark('turn', 10000), fix(13000, 4, 0, 1000), mark('end', 23000), fix(24000)
  ] };
  const s = analyze(run);
  assert.deepEqual([s.fixIntervalMs, s.maxFixGapMs], [2000, 11000]);
  assert.match(summary(run, s), /定位更新间隔中位数 2\.0 秒，最长未更新 11\.0 秒/);
  run.events.find(e => e.id === 'end').t = 15000;
  assert.equal(analyze(run).maxFixGapMs, 6000);
  const internal = analyze(straight(fix(0), fix(2500), fix(3000)));
  assert.deepEqual([internal.fixIntervalMs, internal.maxFixGapMs], [1500, 2500]);
});

test('定位空窗不跨后台，恢复后整段缺测仍计入最长前台空窗', () => {
  const run = { mode: 'free', distance: null, duration: 42000, events: [
    mark('start', 0), fix(1000), fix(2000), { type: 'hide', t: 4000 }, fix(10000),
    { type: 'show', t: 20000 }, fix(20100, 3, 0, 500), { type: 'hide', t: 25000 },
    { type: 'show', t: 35000 }, fix(37000), fix(39000), mark('end', 42000)
  ] };
  const s = analyze(run);
  assert.deepEqual([s.fixes, s.fixIntervalMs, s.maxFixGapMs], [4, 1500, 5000]);
  run.events = run.events.filter(e => ![1000, 39000].includes(e.t));
  const separate = analyze(run);
  assert.deepEqual([separate.fixes, separate.fixIntervalMs, separate.maxFixGapMs], [2, null, 5000]);
  const instant = analyze({ ...run, duration: 8000, events: [
    { type: 'hide', t: 500 }, { type: 'show', t: 1500 }, mark('start', 5000),
    { type: 'hide', t: 5000 }, { type: 'show', t: 5000 }, fix(6000), fix(7000), mark('end', 8000)
  ] });
  assert.deepEqual([instant.fixIntervalMs, instant.maxFixGapMs], [1000, 1000]);
});

test('没有前台定位时两项均留空，单点只能计算两端空窗', () => {
  const run = straight(), empty = analyze(run);
  assert.deepEqual([empty.fixIntervalMs, empty.maxFixGapMs], [null, null]);
  assert.match(summary(run, empty), /定位更新间隔中位数 无数据，最长未更新 无数据/);
  const single = analyze(straight(fix(1000)));
  assert.deepEqual([single.fixIntervalMs, single.maxFixGapMs], [null, 2000]);
});

test('未打点、缺折返点或缺一程计步数据，都不对全程报零误差', () => {
  const run = roundTrip();
  const omit = fn => analyze({ ...run, events: run.events.filter(e => !fn(e)) });
  const early = omit(e => e.id === 'end');
  assert.deepEqual([early.complete, early.errorM, early.legs[0].errorM, early.legs[1].errorM], [false, null, -1, null]);
  const unmarked = omit(e => e.id === 'turn');
  assert.deepEqual([unmarked.complete, unmarked.errorM, unmarked.legs[0].errorM], [false, null, null]);
  const missed = omit(e => e.type === 'motion' || e.t > 25000 && e.type === 'step');
  assert.deepEqual([missed.complete, missed.stepM, missed.legs[1].steps, missed.errorM], [true, 9, null, null]);
  const waiting = omit(e => e.t >= 15000);
  assert.deepEqual([waiting.complete, waiting.still.fixes, waiting.walkingMs, waiting.steps], [false, 5, 0, null]);
});

test('切后台剔除时间、步数和迟到的位置，受影响的比较留空，完整另一程仍可用', () => {
  const run = roundTrip();
  run.events.push({ type: 'hide', t: 20100 }, { type: 'show', t: 21900 },
    step(21000), fix(21000, 100), fix(22000, 200, 0, 1200));
  const s = analyze(run);
  assert(s.complete && s.interrupted && s.legs[0].interrupted && !s.legs[1].interrupted);
  assert.deepEqual([s.walkingMs, s.fixes, s.steps, s.legs[0].errorM, s.legs[1].errorM], [18200, 9, 29, null, 1]);
  assert.deepEqual([s.errorM, s.closureM, s.turnDetected], [null, null, null]);
});

test('单独缺运动帧不污染定位统计，打点附近缺失定位时也不从更早位置补齐', () => {
  const run = roundTrip();
  run.events = run.events.filter(e => e.type !== 'motion' || e.t <= 26000 || e.t >= 31000);
  const s = analyze(run);
  assert(s.interrupted && s.legs[1].interrupted);
  assert.deepEqual([s.stepM, s.errorM, s.legs[0].errorM, s.closureM], [20, null, -1, 5]);
  assert.deepEqual([s.turnDetected, s.turnDeg], [null, null]);
  run.events = run.events.filter(e => e.type !== 'fix' || e.t <= 30000);
  const sparse = analyze(run);
  assert.equal(sparse.closureM, null);
  assert.equal(sparse.legs[1].displacementM, null);
  run.events.push(fix(35100, 3, 4), fix(37000, 3, 4));
  assert.equal(analyze(run).closureM, 5);
});

test('定位按观测时间归段，静置少于五点、跨度不足或分属两次前台均无漂移指标', () => {
  const run = { mode: 'free', distance: null, duration: 21000, events: [
    fix(0), fix(3000), fix(6000), fix(9000), mark('start', 15000), fix(15100, 6, 0, 3100),
    fix(15200, 9, 0, 3200), fix(16000, 8), fix(19000, 200, 0, 9000), mark('end', 20000)
  ] };
  const s = analyze(run);
  assert.deepEqual([s.still.fixes, s.still.driftM, s.fixes], [5, 6, 1]);
  run.events[0].t = 1;
  assert.equal(analyze(run).still.driftM, null);
  run.events[0].t = 0;
  run.events.push({ type: 'hide', t: 1000 }, { type: 'show', t: 2000 });
  const resumed = analyze(run);
  assert(resumed.interrupted && !resumed.legs[0].interrupted);
  assert.deepEqual([resumed.still.fixes, resumed.still.driftM], [4, null]);
});

test('跨北向只差两度，转身瞬间的高频刷新不决定方向，无样本或分散时不判转向', () => {
  const run = roundTrip();
  run.events = run.events.filter(e => e.type !== 'heading');
  assert.equal(analyze(run).turnDetected, null);
  for (let t = 21000; t <= 23000; t += 1000) run.events.push(heading(t, 359));
  for (let t = 24500; t <= 25500; t += 10) run.events.push(heading(t, 170));
  for (let t = 27000; t <= 29000; t += 1000) run.events.push(heading(t, 1));
  const s = analyze(run);
  assert.deepEqual([s.turnDeg, s.turnDetected], [2, false]);
  run.events.at(-1).angle = 181;
  assert.equal(analyze(run).turnDeg, null);
});

test('折返点前后长时间停留和零星步伐不贡献方向，优先取两侧最近的持续行进段', () => {
  const events = [mark('start', 0), mark('turn', 20000), mark('end', 50000),
    step(16000), step(16500), step(26000), step(26500)];
  for (let t = 1000; t <= 50000; t += 1000) events.push(motion(t));
  for (let t = 13000; t <= 35000; t += 500) events.push(heading(t, 30));
  for (const [start, angle] of [[1000, 90], [8000, 30], [36000, 210], [43000, 90]]) {
    for (let t = start; t <= start + 4000; t += 500) events.push(step(t), heading(t, angle));
  }
  const run = { mode: 'return', duration: 50000, distance: null, events };
  const s = analyze(run);
  assert.deepEqual([s.turnDeg, s.turnDetected], [180, true]);
  // 最近的行进段没有方向时，不借用停留时或更远路段的方向。
  run.events = events.filter(e => e.type !== 'heading' || e.t < 36000 || e.t > 40000);
  assert.equal(analyze(run).turnDeg, null);
});

test('方向读数和运动帧不能单独证明行进，无计步时需连续且精度足够的速度读数', () => {
  const run = roundTrip();
  run.events = run.events.filter(e => e.type !== 'step');
  const s = analyze(run);
  assert.deepEqual([s.turnDeg, s.turnDetected], [null, null]);
  assert.match(summary(run, s), /夹角 无法判断/);
  for (const t of [21000, 22000, 27000, 28000, 29000]) run.events.push(fix(t));
  for (const e of run.events) if (e.type === 'fix') e.speed = 1;
  assert.equal(analyze(run).turnDeg, 180);
  run.events.at(-1).accuracy = 100;
  assert.equal(analyze(run).turnDeg, null);
  run.events.at(-1).accuracy = 5;
  run.events.at(-1).speed = .1;
  assert.equal(analyze(run).turnDeg, null);
});

test('方向跳变或长时间缺测切断连续读数，仅保留有足够样本的稳定段', () => {
  const run = roundTrip();
  run.events.push(heading(27500, 40));
  assert.equal(analyze(run).turnDeg, null);
  run.events.push(heading(30000, 180), heading(31000, 180));
  assert.equal(analyze(run).turnDetected, true);
  run.events = run.events.filter(e => e.type !== 'heading' || e.t < 27500 || e.t >= 30000);
  assert.equal(analyze(run).turnDetected, null);
});

test('全程冻结与真实走回到同一读数分开，粗定位也不充当闭合依据', () => {
  const run = roundTrip();
  for (const e of run.events) if (e.type === 'fix') e.x = e.y = 0;
  assert.equal(analyze(run).closureM, null);
  run.events.find(e => e.type === 'fix' && e.t === 25000).x = 10;
  assert.equal(analyze(run).closureM, null);
  run.events.find(e => e.type === 'fix' && e.t === 26000).x = 9;
  assert.equal(analyze(run).closureM, 0);
  for (const e of run.events) if (e.type === 'fix') e.accuracy = 70;
  assert.equal(analyze(run).accuracyM, 70);
  assert.equal(analyze(run).closureM, null);
});

test('浏览器和 Node 共用逻辑，摘要不信任传入的统计、警告或任意原始字段', () => {
  const w = {};
  Function('window', 'module', readFileSync(join(dir, 'stats.js'), 'utf8'))(w, undefined);
  const run = roundTrip(), s = analyze(run);
  assert.deepEqual(w.WalkStats.analyze(run), s);
  const normal = summary(run, s);
  s.warnings.push('恶意字段');
  assert.equal(summary(run, s), normal);
  assert.equal(summary(run, { steps: '恶意字段' }), normal);
  assert.equal(w.WalkStats.summary(run), normal);
  assert.doesNotMatch(normal, /latitude|longitude|timestamp|恶意|\b[xy]\b/i);
  for (const e of [
    { ...fix(1), latitude: 31.2 }, { ...step(1), uid: 'secret' },
    { ...fix(2), coords: { longitude: 121.1 } }, { ...fix(2), x: Infinity },
    { ...step(1), t: 1800000000000 }, { ...motion(1), frames: '12' },
    { type: '<script>', t: 1 }, JSON.parse('{"type":"hide","t":1,"__proto__":{"secret":1}}')
  ]) assert.throws(() => analyze(straight(e)), TypeError);
  assert.throws(() => analyze({ ...run, timestamp: 1800000000000 }), TypeError);
});

test('离线工具只复算 run，导出文件中的旧结果、原始定位或解析异常都不回显', () => {
  const cli = (input, ...args) => spawnSync(process.execPath, [join(dir, 'analyze.cjs'), ...args],
    { input, encoding: 'utf8' });
  const run = roundTrip();
  const file = { schema: 'aislemap.walklab.v1', version: '1.4.0', run, stats: { steps: 99999 }, replay: { text: 'secret' } };
  const result = cli(JSON.stringify(file), '--json');
  assert.equal(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout), analyze(run));
  assert.equal(cli(JSON.stringify(run)).stdout.trim(), summary(run));
  for (const input of ['{"secret":', JSON.stringify({ ...file, latitude: 'secret' }),
    JSON.stringify({ ...file, run: { ...run, coords: 'secret' } })]) {
    const failed = cli(input);
    assert.equal(failed.status, 1);
    assert.equal(failed.stdout, '');
    assert.doesNotMatch(failed.stderr, /secret|latitude|coords/);
  }
});
