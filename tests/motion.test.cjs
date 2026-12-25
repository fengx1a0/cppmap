// 可复现的合成信号测试，未连接手机硬件。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const window = {};
Function('window', readFileSync(join(__dirname, '..', 'motion.js'), 'utf8'))(window);
const { create } = window.CPMotion;
const { PI, sin, cos } = Math;
const G = 9.80665;
const unknown = { heading: null, confidence: 0 };
const compass = (h, a = 8) => ({ webkitCompassHeading: h, webkitCompassAccuracy: a });
const absolute = (alpha, beta = 0, gamma = 0) => ({ absolute: true, alpha, beta, gamma });
const total = z => ({ accelerationIncludingGravity: { x: 0, y: 0, z: G + z } });

function simulate(m, seconds, event, { hz = 60, start = 0, jitter = 0 } = {}) {
  const steps = [];
  for (let t = 0, i = 0; t < seconds; i++) {
    const now = start + Math.round(t * 1000);
    const step = m.motion(event(t, now), now);
    if (step) {
      assert.equal(step.at, now);
      assert.ok(step.meters >= .38 && step.meters <= .92);
      assert.ok(step.confidence >= 0 && step.confidence <= 1);
      if (step.heading != null) assert.ok(step.heading >= 0 && step.heading < 360);
      steps.push(step);
    }
    t += (1 + jitter * sin(2.37 * i)) / hz;
  }
  return steps;
}
const walking = t => total(1.5 * sin(4 * PI * t));

test('含重力的三轴向量能在不同采样率、手机倾角和重力符号下计步', () => {
  for (const hz of [10, 20, 30, 60, 120]) {
    const steps = simulate(create(), 10, t => {
      const phase = 2 * PI * 1.8 * t;
      const g = -G + 1.2 * sin(phase) + .5 * sin(2 * phase + .5) + .12 * sin(156 * t);
      return { accelerationIncludingGravity: { x: .6 * g * sin(t), y: .6 * g * cos(t), z: .8 * g } };
    }, { hz, jitter: .2 });
    assert.ok(steps.length >= 15 && steps.length <= 17, hz + ' Hz ' + steps.length);
    assert.ok(steps.every(s => s.heading === null && s.confidence === 0));
  }
});

test('同时传入两组加速度时能识别不对称的落脚脉冲，忽略横向晃动', () => {
  const play = enabled => simulate(create(), 10, t => {
    const p = (t * 2) % 1;
    const z = enabled ? 3 * Math.exp(-((p - .3) ** 2) / .002) - .7 * Math.exp(-((p - .65) ** 2) / .045) : 0;
    const x = 6.5 * sin(1.8 * PI * t);
    return { acceleration: { x, y: 0, z }, accelerationIncludingGravity: { x, y: 0, z: z - G } };
  });
  assert.equal(play(false).length, 0);
  assert.ok(Math.abs(play(true).length - 18) <= 1);
});

test('只有线性加速度时，沿不同主轴的往复运动每个周期只计一步', () => {
  for (const axis of ['x', 'y', 'z']) {
    const steps = simulate(create(), 10, t => ({
      acceleration: { x: .025 * cos(t), y: .02 * sin(t), z: 0, [axis]: 1.1 * sin(4 * PI * t) }
    }));
    assert.equal(steps.length, 18);
  }
});

test('轻缓步行可触发，步幅随步频改变，原地停留后不续推', () => {
  const m = create();
  const slow = simulate(m, 12, t => total(.41 * sin(2 * PI * t)));
  assert.equal(slow.length, 10);
  assert.equal(simulate(m, 20, () => total(0), { start: 12000 }).length, 0);
  const brisk = simulate(m, 10, walking, { start: 32000 });
  assert.ok(brisk.length >= 17 && brisk.length <= 18);
  assert.ok(slow.at(-1).meters < brisk.at(-1).meters);
});

test('逐渐加速和减速时，间歇缺失几帧加速度也能继续计步', () => {
  for (const missing of ['gravity', 'linear', 'both']) {
    const steps = simulate(create(), 30, t => {
      const i = Math.round(t * 60);
      const dropout = i % 29 < 4 || i % 31 === 7;
      const cycles = 1.65 * t + .56 * sin(t);
      const z = 1.3 * sin(2 * PI * cycles) + .15 * cos(1.8 * PI * cycles);
      return {
        acceleration: dropout && missing !== 'gravity' ? null : { x: .03, y: .05, z },
        accelerationIncludingGravity: dropout && missing !== 'linear' ? null : { x: .03, y: .05, z: G + z }
      };
    });
    // 约 49 个周期，前两次起伏用于确认步频。
    assert.ok(steps.length >= 44 && steps.length <= 48, missing + ' ' + steps.length);
  }
});

test('静置抖动、重力旋转、短暂取放、快速摇动与连续猛甩不推进', () => {
  const cases = [
    t => total(.1 * sin(41 * t) + .11 * sin(8 * t) + .04 * sin(.1 * t)),
    t => ({ accelerationIncludingGravity: { x: G * sin(6 * t), y: G * cos(6 * t), z: 0 } }),
    t => total(t % 4 < .9 ? 3 * sin(4 * PI * t) : 0),
    t => total(3 * sin(10 * PI * t)),
    t => total(9 * sin(4 * PI * t)),
    t => ({ ...walking(t), rotationRate: { alpha: 45, beta: 150, gamma: 30 } })
  ];
  for (const event of cases) assert.equal(simulate(create(), 25, event).length, 0, String(event));
});

// 构造摆动和短促冲击。陀螺仪用度/秒，两组加速度之差为恒定重力。
function oscillation(t, rate, amplitude, spin, impact = false, lateral = false) {
  const phase = 2 * PI * rate * t;
  const signal = amplitude * sin(phase) + (impact ? 20 : 0);
  const x = lateral ? signal : 0, z = lateral ? 0 : signal;
  return {
    acceleration: { x, y: 0, z },
    accelerationIncludingGravity: { x, y: 0, z: z - G },
    rotationRate: { alpha: spin * cos(phase / 2) + (impact ? 240 : 0), beta: 0, gamma: 0 }
  };
}

test('每步一帧大角速度与冲击不会清空已建立的步频', () => {
  const steps = simulate(create(), 12, (t, now) =>
    oscillation(t, 2, 1.5, 0, now % 500 === 120), { hz: 50 });
  assert.ok(steps.length >= 20 && steps.length <= 22);
});

test('连续摆动时保留步伐，设备罗盘即使自报准确也降权', () => {
  const m = create();
  const steps = simulate(m, 12, (t, now) => {
    m.orientation(compass(180, 4), now);
    return oscillation(t, 2, 1.5, 200, now % 500 === 120);
  }, { hz: 50 });
  assert.ok(steps.length >= 19 && steps.length <= 22);
  assert.ok(steps.every(s => s.heading === 180 && s.confidence < .2));
  simulate(m, 3, (t, now) => {
    m.orientation(compass(180, 4), now);
    return oscillation(t, 0, 0, 0);
  }, { hz: 50, start: 12000 });
  assert.ok(m.heading(15000).confidence > .8);
});

test('缺少倾角字段时也能通过重力方向看出屏幕接近竖直', () => {
  const m = create();
  simulate(m, 2, (t, now) => {
    m.orientation(compass(10, 4), now);
    return { acceleration: { x: 0, y: 0, z: 0 }, accelerationIncludingGravity: { x: 0, y: G, z: 0 } };
  });
  assert.ok(m.heading(2000).confidence < .2);
});

test('伴随转动的水平晃动、过快振动、持续大幅甩动仍然拒绝', () => {
  for (const event of [
    t => oscillation(t, 1, 6.5, 180, false, true),
    t => oscillation(t, 3, 1.8, 0),
    t => oscillation(t, 2.5, 9, 180),
    t => oscillation(t, 1.8, 1.8, 300)
  ]) assert.equal(simulate(create(), 12, event, { hz: 50 }).length, 0, String(event));
});

test('空事件、无权限、非数值或缺失传感器分量不会产生步数或假北向', () => {
  const m = create();
  for (const event of [null, {}, { acceleration: null }, { acceleration: { x: null, y: null, z: 2 } },
    { accelerationIncludingGravity: { x: NaN, y: 0, z: 3 } }, { acceleration: { x: 0, y: 0, z: Infinity } }]) {
    assert.equal(m.motion(event, 0), null);
    m.orientation(event, 0);
    assert.deepEqual(m.heading(0), unknown);
  }
  assert.equal(m.motion(total(1), NaN), null);
  assert.equal(m.motion(total(1), 10), null);
  for (let i = 0; i < 100; i++) assert.equal(m.motion(walking(i * .1), 10), null);
});

test('回调间断、时间倒退和 reset 均会清空之前的步频，恢复后须重新确认', () => {
  for (const start of [30000, 500, 10000]) {
    const m = create();
    assert.equal(simulate(m, 10, walking).length, 18);
    if (start === 10000) m.reset();
    assert.equal(simulate(m, 1, walking, { start }).length, 0);
    assert.equal(simulate(m, 5, walking, { start: start + 1000 }).length, 10);
  }
});

test('罗盘跨过北向时走短弧，跳点降权，连续转向后跟随', () => {
  const m = create();
  m.orientation(compass(359), 0);
  m.orientation(compass(1), 100);
  const north = m.heading(100);
  assert.ok(north.heading < 2 || north.heading > 358);
  assert.ok(north.confidence > .7);
  m.orientation(compass(164), 150);
  const spike = m.heading(150);
  assert.equal(spike.heading, north.heading);
  assert.ok(spike.confidence < .2);
  for (let now = 200; now <= 1000; now += 20) m.orientation(compass(100), now);
  assert.ok(Math.abs(m.heading(1000).heading - 100) < .1);
  assert.ok(m.heading(1000).confidence > .7);
});

test('Apple 磁北读数优先，横竖屏转换立即校正，只有绝对 alpha 可降级使用', () => {
  const m = create();
  for (const [angle, expected] of [[0, 270], [90, 0], [-90, 180], [180, 90], [270, 180]]) {
    m.orientation({ ...compass(270), absolute: true, alpha: 45 }, 50, angle);
    assert.equal(m.heading(50).heading, expected);
  }
  m.orientation({ alpha: 23, absolute: false }, 100);
  assert.deepEqual(m.heading(100), unknown);
  m.orientation({ alpha: 23, absolute: true }, 125, 90);
  assert.deepEqual(m.heading(125), { heading: 67, confidence: .4 });
  m.orientation({ ...compass(0), beta: 88 }, 200, 0);
  assert.ok(m.heading(200).confidence < .1);
});

test('绝对方向需跨多个时刻稳定，只有 alpha、重复帧或短时突发均不够', () => {
  const m = create();
  for (let now = 0; now <= 1000; now += 50) {
    m.orientation({ absolute: true, alpha: 270 }, now);
    assert.ok(m.heading(now).confidence < .5);
  }
  for (const now of [1100, 1100, 1103, 1200, 1204, 1400, 1400]) {
    m.orientation(absolute(270), now);
    assert.ok(m.heading(now).confidence < .5);
  }
  m.orientation(absolute(270), 1500);
  assert.equal(m.heading(1500).heading, 90);
  assert.ok(m.heading(1500).confidence >= .52);
  m.reset();
  for (let now = 0; now <= 200; now += 10) m.orientation(absolute(270), now);
  assert.ok(m.heading(200).confidence < .5);
});

test('Android 相对角不产生方向，也不覆盖或续期跨北向的绝对角', () => {
  const m = create();
  const relative = { absolute: false, alpha: 130, beta: 5, gamma: 3 };
  for (const event of [relative, { alpha: 130, beta: 5, gamma: 3 }, { ...relative, absolute: 1 }]) {
    m.orientation(event, 0);
    assert.deepEqual(m.heading(0), unknown);
  }
  for (let now = 0; now <= 1000; now += 50) {
    m.orientation(absolute(now % 100 ? 359 : 1, 25, 10), now);
    m.orientation(relative, now + 5);
  }
  const sample = m.heading(1005);
  assert.ok(sample.heading < 2 || sample.heading > 358);
  assert.ok(sample.confidence >= .52);
  m.orientation(relative, 2200);
  assert.ok(m.heading(2200).confidence < .5);
  m.orientation(relative, 3000);
  assert.deepEqual(m.heading(3000), unknown);
  m.orientation(absolute(180), 3100);
  assert.ok(m.heading(3100).confidence < .5);
});

test('绝对方向按屏幕上沿投影，切换横竖屏须重新确认，横屏双轴倾斜可校正', () => {
  const m = create();
  let now = 0;
  for (const [angle, expected] of [[0, 0], [90, 63.43495], [180, 180], [-90, 243.43495]]) {
    // beta = 30°、gamma = 45° 时，设备右沿向东、向北的水平分量之比为 2:1。
    m.orientation(absolute(0, 30, 45), now, angle);
    assert.ok(m.heading(now).confidence < .5);
    for (let i = 0; i < 10; i++) m.orientation(absolute(0, 30, 45), now += 50, angle);
    assert.ok(Math.abs(m.heading(now).heading - expected) < .001);
    assert.ok(m.heading(now).confidence >= .52);
    now += 50;
  }
});

test('绝对方向排除空值、越界、近乎竖直、屏幕朝下和反复跳动的读数', () => {
  const m = create();
  for (const event of [absolute(null), absolute(360), absolute(-1), absolute(20, null),
    absolute(20, 0, null), absolute(20, NaN), absolute(20, 0, Infinity), absolute(20, 361),
    absolute(20, 0, 91), absolute(20, 89), absolute(20, 0, -89), absolute(20, -180)]) {
    for (let now = 0; now <= 800; now += 50) m.orientation(absolute(20), now);
    assert.ok(m.heading(800).confidence >= .52);
    m.orientation(event, 850);
    assert.deepEqual(m.heading(850), unknown);
  }
  for (let now = 0; now <= 2000; now += 20) {
    m.orientation(absolute(now % 40 ? 40 : 60), now);
    assert.ok(m.heading(now).confidence < .5);
  }
  for (let now = 2020; now <= 3000; now += 20) m.orientation(absolute(40), now);
  assert.ok(m.heading(3000).confidence >= .52);
  m.orientation(absolute(200), 3020);
  assert.ok(m.heading(3020).confidence < .2);
  m.reset();
  assert.deepEqual(m.heading(3020), unknown);
});

test('安卓计步携带磁北方向，定位模块可按场馆磁偏角单独换算', () => {
  const m = create();
  const steps = simulate(m, 5, (t, now) => {
    m.orientation(absolute(294.62, 25, -12), now);
    return walking(t);
  });
  assert.equal(steps.length, 8);
  assert.ok(steps.every(s => Math.abs(s.heading - 65.38) < .001 && s.confidence >= .52));
});

test('罗盘精度差或过期后降权，无效读数和 reset 立即使旧方向失效', () => {
  const m = create();
  for (const event of [compass(0, -1), compass(180, 60), compass(-1), compass(NaN),
    { alpha: null, absolute: true }, { webkitCompassHeading: null, alpha: 0 }]) {
    m.orientation(compass(0), 0);
    assert.equal(m.heading(0).heading, 0);
    m.orientation(event, 50);
    assert.deepEqual(m.heading(50), unknown);
  }
  m.orientation(compass(20, 38), 100);
  assert.ok(m.heading(100).confidence < .4);
  assert.ok(m.heading(1300).confidence < m.heading(100).confidence);
  assert.deepEqual(m.heading(2100), unknown);
  m.orientation(compass(200), 2200);
  m.reset();
  assert.deepEqual(m.heading(2200), unknown);
});

test('计步时附带当前朝向，可信定位校准逐步生效，每个实例独立', () => {
  const m = create();
  const last = () => {
    m.reset();
    return simulate(m, 5, (t, now) => {
      m.orientation(compass(52), now);
      return walking(t);
    }).at(-1);
  };
  const initial = last();
  assert.equal(initial.heading, 52);
  assert.ok(initial.confidence > .7);
  for (const value of [NaN, null, Infinity, .05, 2.3]) m.calibrate(value);
  assert.equal(last().meters, initial.meters);
  m.calibrate(.85);
  const adjusted = last().meters;
  assert.ok(adjusted > initial.meters && adjusted < .85);
  assert.equal(simulate(create(), 5, walking).at(-1).meters, initial.meters);
});

test('Safari 与标准绝对角使用相同的横屏投影，双轴倾斜时拒绝朝下的手机', () => {
  for (const angle of [0,90,-90,180]) {
    const safari=create(), android=create();
    for (let now=0;now<=1000;now+=100) {
      safari.orientation({...compass(30,4),beta:30,gamma:45},now,angle);
      android.orientation(absolute(330,30,45),now,angle);
    }
    const a=safari.heading(1000), b=android.heading(1000);
    assert(a.confidence>=.52 && b.confidence>=.52);
    assert(Math.abs(a.heading-b.heading)<.001);
    for(const beta of [120,90,-100,NaN]){
      safari.orientation({...compass(30,4),beta,gamma:4},1100,angle);
      assert.deepEqual(safari.heading(1100),unknown);
    }
  }
});

test('切换横屏只换朝向坐标，不重置步频或把甩手机当作稳定朝向',()=>{
  function run(rotate) {
    const m=create();
    return simulate(m,10,(t,now)=>{
      m.orientation(compass(70,4),now,rotate&&now>=4000&&now<8000?90:0);
      return walking(t);
    }).map(step=>step.at);
  }
  assert.equal(run(false).length,18);
  assert.deepEqual(run(true),run(false));
  const m=create();
  simulate(m,6,(t,now)=>{
    m.orientation(compass(35,4),now,now>=4000?90:0);
    if(now>=4000&&now<=4150)assert(m.heading(now).confidence<.25);
    return oscillation(t,2,1.5,200,now%500===120);
  },{hz:50});
});

test('陀螺仪连续且仅微动时，罗盘单独突转一秒不会把方向指向相反侧',()=>{
  const m=create(),samples=[];
  for(let now=0;now<=3000;now+=20){
    m.motion({...total(0),rotationRate:{alpha:.8,beta:.3,gamma:-.3}},now);
    if(now%100)continue;
    const burst=now>=1000&&now<2100;
    m.orientation(compass(burst?155:30,5),now);
    const h=m.heading(now);
    if(burst){
      assert(h.confidence<.52);
      if(h.heading!==null)assert.equal(h.heading,30);
    }
    if(h.confidence>=.52)samples.push(h.heading);
  }
  assert(samples.length>10&&samples.every(x=>x===30));
  assert(m.heading(3000).confidence>=.52);
});
test('真实转动、缺失或空壳陀螺仪和屏幕旋转不被当成单独的磁场冲击',()=>{
  for(const type of ['rotation','zero','absent','display']){
    const m=create();
    for(let now=0;now<=1900;now+=20){
      const turning=now>800&&now<=1100;
      const rate=type==='zero'?0:type==='rotation'&&turning?300:1;
      const spin=type==='absent'?null:{alpha:rate,beta:0,gamma:0};
      m.motion({...total(0),rotationRate:spin},now);
      if(now%100)continue;
      if(type==='display')m.orientation(compass(25,5),now,now>=1100?90:0);
      else m.orientation(compass(now>=1100?115:25,5),now);
    }
    const h=m.heading(1900);
    assert(h.confidence>.52&&Math.abs(h.heading-115)<.1,type);
  }
});

test('静止证据须有连续重力数据，停采、设备抬起和重新行走立即失效',()=>{
  const m=create();
  assert(!m.still(0));
  for(let i=0;i<130;i++)m.motion(total(0),i*20);
  assert(m.still(2590));assert(!m.still(3000));
  m.motion(total(0),3020);assert(!m.still(3020));
  for(let i=1;i<=120;i++)m.motion(total(0),3020+i*20);
  assert(m.still(5420));m.motion(total(1.2),5440);assert(!m.still(5440));
  m.reset();
  for(let i=0;i<200;i++)m.motion({acceleration:{x:0,y:0,z:0}},i*20);
  assert(!m.still(4000));
});
