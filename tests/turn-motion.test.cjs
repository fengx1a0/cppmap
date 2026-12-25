'use strict';
// 合成 DeviceMotion / DeviceOrientation 流，未连接手机硬件。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const window = {};
Function('window', readFileSync(join(__dirname, '..', 'motion.js'), 'utf8'))(window);
const { create } = window.CPMotion;
const { sin, cos, PI } = Math;
const epoch = 1780000000000, G = 9.80665;
const safari = h => ({ webkitCompassHeading: h, webkitCompassAccuracy: 6 });
const android = h => ({ absolute: true, alpha: (360 - h) % 360 });
const north = t => t < 0 ? (Math.floor(t / 100) % 2 ? 359 : 1) : null;
const halfTurn = t => t >= 0 && t < 1500 ? 120 : 0;

// t = 0 为转身开始。设备绕竖直轴转动，屏幕俯仰 tilt 度。
function replay({ hz = 50, ios = true, tilt = 0, stop = 0, until = 6800,
  rate = halfTurn, bearing = north, walks = t => t < -stop || t >= 0,
  edit = (t, event) => event, screen = () => 0, duplicates = false } = {}) {
  const m = create(), start = 4000 + stop, steps = [], turns = [];
  const y = sin(tilt * PI / 180), z = cos(tilt * PI / 180);
  const vector = v => ({ x: 0, y: y * v, z: z * v });
  let now;
  for (let i = 0; ; i++) {
    const stamp = Math.round(i * 1000 / hz), t = stamp - start;
    if (t > until) break;
    now = epoch + stamp;
    const h = bearing(t);
    if (h != null) {
      const sample = typeof h === 'object' ? h : (ios ? safari(h) : android(h));
      m.orientation({ timeStamp: stamp, beta: tilt, gamma: 0, ...sample }, now, screen(t));
    }
    const a = walks(t) ? 1.35 * sin(4 * PI * t / 1000) : 0;
    const spin = rate(t);
    const event = edit(t, {
      timeStamp: stamp, acceleration: vector(a), accelerationIncludingGravity: vector((ios ? -G : G) + a),
      rotationRate: { alpha: 0, beta: spin * y, gamma: spin * z }
    });
    if (event === undefined) continue;
    const step = m.motion(event, now);
    if (duplicates) assert.equal(m.motion(event, now), null);
    const turn = m.turn(now);
    if (step) steps.push({ t, step, turn });
    if (turn) turns.push({ t, turn });
  }
  return { m, now, steps, turns, began: epoch + start };
}

test('两种重力符号与 10–120 Hz 采样下，持平或略倾斜向左右掉头都能在步行中确认', () => {
  for (const ios of [true, false]) for (const hz of [10, 20, 60, 120]) {
    const rate = t => t >= 0 && t < 1500 ? (ios ? 1 : -1) * 60 * PI * sin(t * PI / 1500) : 0;
    const { m, now, turns, steps, began } = replay({ hz, ios, rate, tilt: hz === 10 ? 0 : 25, duplicates: true });
    const measured = steps.filter(s => s.turn);
    assert.ok(measured.length >= 5, JSON.stringify({ ios, hz, measured }));
    const { angle, at } = measured[0].turn;
    assert.ok(angle > 170 && angle <= 180);
    assert.ok(at >= began + 1300 && at <= began + 1500);
    assert.ok(turns[0].t >= at - began + 300);
    assert.ok(turns.every(x => x.turn.at === at && x.turn.angle === angle && x.turn.reverse === true));
    assert.ok(measured.every(s => s.step.heading === null && s.step.confidence === 0));
    assert.deepEqual(m.heading(now), { heading: null, confidence: 0 });
    assert.equal(m.turn(now), null);
    assert.ok(began + turns.at(-1).t <= at + 5000);
  }
});

test('仅含重力的三轴加速度可以复核，罗盘短缺、跨北向和横屏下同样适用', () => {
  for (const ios of [true, false]) {
    const { turns } = replay({ ios, screen: () => 90, bearing: t => t < 0 ? north(t) :
      t < 1800 ? (ios ? { webkitCompassHeading: null } : { absolute: true, alpha: null }) : 180,
      edit: (t, e) => ({ ...e, acceleration: null, timeStamp: undefined }) });
    assert.ok(turns.length);
    assert.ok(turns.every(s => Math.abs(s.turn.angle - 180) < .01));
  }
});

test('缺少可信转前罗盘、重复读数、过期方向、转后可靠罗盘指向原方向均不认掉头', () => {
  for (const bearing of [() => null, () => ({ alpha: 0, absolute: false }),
    () => ({ ...safari(0), webkitCompassAccuracy: 45 }), () => ({ ...safari(0), timeStamp: 1 }),
    t => t < -1500 ? 0 : null, () => 0]) {
    assert.equal(replay({ bearing }).turns.length, 0, String(bearing));
  }
});

test('固定源时刻不能重复确认 Android 方向，也不能给两种罗盘续期', () => {
  for (const sensor of [safari, android]) {
    const m = create();
    for (let t = 0; t <= 2500; t += 100) {
      m.orientation({ ...sensor(45), beta: 0, gamma: 0, timeStamp: 1 }, epoch + t);
      if (sensor === android) assert.ok(m.heading(epoch + t).confidence < .52);
    }
    assert.deepEqual(m.heading(epoch + 2500), { heading: null, confidence: 0 });
    m.orientation({ ...safari(80), timeStamp: 2601 }, epoch + 2600);
    for (const stamp of [null, NaN, 2590, 2601, 2602, 5000]) {
      m.orientation({ ...safari(190), timeStamp: stamp }, epoch + 3000);
    }
    assert.equal(m.heading(epoch + 3000).heading, 80);
    assert.equal(m.heading(epoch + 4600).heading, null);
    m.orientation({ ...safari(90), timeStamp: 4601 }, epoch + 4600);
    assert.equal(m.heading(epoch + 4600).heading, 90);
  }
});

test('Android 相对角不占绝对角的同帧时刻，低精度时钟按独立采样确认', () => {
  const m = create();
  for (let t = 0; t <= 1000; t += 20) {
    const timeStamp = Math.floor(t / 100) * 100;
    m.orientation({ absolute: false, alpha: 0, timeStamp }, epoch + t);
    m.orientation({ ...android(40), beta: 0, gamma: 0, timeStamp }, epoch + t);
    if (t < 300) assert.ok(m.heading(epoch + t).confidence < .52);
  }
  assert.ok(m.heading(epoch + 1000).confidence >= .52);
  m.reset();
  for (let t = 0; t <= 500; t += 100) {
    m.orientation({ ...android(40), beta: 0, gamma: 0, timeStamp: t / 8 }, epoch + t);
  }
  assert.ok(m.heading(epoch + 500).confidence < .52);
});

test('原生时间戳按采集时刻到期，脚本事件沿用回放时钟', () => {
  const m = create();
  window.performance = { timeOrigin: epoch };
  try {
    m.orientation({ ...safari(50), isTrusted: true, timeStamp: 100 }, epoch + 3000);
    m.orientation({ ...safari(60), timeStamp: epoch + 100 }, epoch + 3000);
    assert.equal(m.heading(epoch + 3000).heading, null);
    m.orientation({ ...safari(70), isTrusted: true, timeStamp: 3900 }, epoch + 4000);
    assert.equal(m.heading(epoch + 4000).heading, 70);
    assert.equal(m.heading(epoch + 5900).heading, null);
  } finally {
    delete window.performance;
  }
  m.reset();
  for (let t = 0; t <= 1000; t += 100) {
    const event = Object.assign(new Event('deviceorientationabsolute'), android(90), { beta: 0, gamma: 0 });
    m.orientation(event, epoch + t);
  }
  assert.ok(m.heading(epoch + 1000).confidence >= .52);
});

test('小抖动、摆臂、快速折返、两段分开的直角弯和整圈都不累计为掉头', () => {
  for (const rate of [t => 10 * sin(t / 80), t => 170 * sin(t / 120), t => halfTurn(t) - halfTurn(t - 1500),
    t => (t >= 0 && t < 750) || (t >= 1300 && t < 2050) ? 120 : 0,
    t => 2 * halfTurn(t), t => t >= 0 && t < 450 ? 400 : 0, t => halfTurn(t) * .75]) {
    assert.equal(replay({ rate }).turns.length, 0, String(rate));
  }
});

test('抬手、翻转、错误旋转轴、冲击或三轴缺失使本次转动失效', () => {
  for (const bad of [() => null, e => ({ ...e, rotationRate: null }),
    e => ({ ...e, rotationRate: { alpha: 120, beta: 0, gamma: 0 } }),
    e => ({ ...e, rotationRate: { alpha: null, beta: 0, gamma: 120 } }),
    e => ({ ...e, rotationRate: { alpha: 0, beta: NaN, gamma: 120 } }),
    e => ({ ...e, accelerationIncludingGravity: null }),
    e => ({ ...e, accelerationIncludingGravity: { x: 0, y: -G, z: 0 } }),
    e => ({ ...e, accelerationIncludingGravity: { x: 0, y: 0, z: G } }),
    e => ({ ...e, acceleration: { x: 8, y: 0, z: 0 }, accelerationIncludingGravity: { x: 8, y: 0, z: -G } })]) {
    assert.equal(replay({ edit: (t, e) => t === 700 ? bad(e) : e }).turns.length, 0, String(bad));
  }
  assert.equal(replay({ tilt: 60 }).turns.length, 0);
});

test('断流、重复或倒退的传感器时间戳、横竖屏切换和停用都会清掉旧证据', () => {
  for (const edit of [(t, e) => t >= 600 && t <= 800 ? undefined : e,
    (t, e) => t === 700 ? { ...e, timeStamp: e.timeStamp - 20 } : e,
    (t, e) => t < 0 ? e : { ...e, timeStamp: e.timeStamp - t / 2 },
    (t, e) => t === 700 ? { ...e, timeStamp: e.timeStamp - 300 } : e]) {
    assert.equal(replay({ edit }).turns.length, 0);
  }
  assert.equal(replay({ screen: t => t < 750 ? 0 : 90, bearing: t => t < 0 ? 0 : 180 }).turns.length, 0);
  for (const reset of ['clearHeading', 'reset']) {
    const { m, now } = replay({ until: 3500 });
    assert.ok(m.turn(now));
    for (const t of [NaN, now - 1, now + 200]) assert.equal(m.turn(t), null);
    m[reset]();
    assert.equal(m.turn(now), null);
  }
});

test('连续转角超过时限不报告，已确认掉头后再转开也不保留先前证据', () => {
  assert.equal(replay({ rate: t => t >= 0 && t < 3600 ? 50 : 0 }).turns.length, 0);
  const { turns } = replay({ rate: t => halfTurn(t) - halfTurn(t - 3200) });
  assert.ok(turns.length);
  assert.ok(turns.at(-1).t < 3400);
});

test('转前转后均需确认步伐，停留 15 秒后转身仍可复核，持续静止则不沿用', () => {
  for (const walks of [() => false, t => t < 0, t => t >= 1500, t => t < 0 || t > 4500]) {
    assert.equal(replay({ walks }).turns.length, 0);
  }
  const { turns, steps } = replay({ stop: 15000, walks: t => t < -15000 || t >= 1500 });
  assert.ok(turns.length);
  assert.ok(steps.filter(s => s.turn).length >= 5);
  const { m, now } = replay({ walks: t => t < 3000, until: 6000 });
  assert.equal(m.still(now), true);
  assert.equal(m.turn(now), null);
});
