'use strict';

// 运行共享的浏览器脚本，不启用定位权限、网络或本机传感器。
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { M, K, origin, finish } = require('./corridor.cjs');
const window = {};
for (const filename of ['geo.js', 'motion.js', 'tracker.js']) {
  const code = readFileSync(require.resolve('../' + filename), 'utf8');
  runInNewContext(code, { window }, { filename });
}
const { CPGeo, CPMotion, CPTracker } = window;

function replay({ confirm = false, bias = 0, stationary = false, outage = false } = {}) {
  const tracker = CPTracker.create(M, K, CPGeo);
  const detector = CPMotion.create();
  const start = Date.UTC(2025, 0, 1);
  const route = M.nav.route(origin, finish);
  tracker.useRoute(route, start - 1);
  if (confirm && !tracker.manual(origin, start - 1)) throw Error('模拟起点不可用');

  const samples = [];
  let steps = 0;
  for (let ms = 0; ms <= 30000; ms += 20) {
    const now = start + ms, sec = ms / 1000;
    // 真值与计步分开。只有计步器从 50 Hz 合成波形识别出一步，才向跟踪器报告。
    const z = 9.80665 + (stationary ? 0 : 1.5 * Math.sin(4 * Math.PI * sec));
    const step = detector.motion({ accelerationIncludingGravity: { x: 0, y: 0, z } }, now);
    if (step) {
      steps++;
      tracker.step(step);
    }
    if (ms % 1500 === 0) tracker.tick(now);
    if (ms % 3000 !== 0) continue;

    const speed = stationary ? 0 : route.dist / 30;
    const truth = sec * speed;
    const received = !(outage && sec > 6 && sec < 24);
    let accepted = false;
    if (received) {
      const [latitude, longitude] = CPGeo.unproject(truth + bias, 0);
      const coords = { latitude, longitude, speed, accuracy: 4 };
      accepted = tracker.fix({ coords, timestamp: now }, now);
      if (accepted) detector.calibrate(tracker.takeStride());
    }

    // 偏移可能触发重算路线，用原坐标系中的位置比较，避免把新路线进度当成走过的距离。
    const { p, source, lost, reason, arrived } = tracker.state;
    if (!p) throw Error('缺少可比较的位置');
    const error = Math.hypot(p[0] - truth, p[1]);
    samples.push({ sec, truth, error, steps, received, accepted, source, lost, reason, arrived });
  }
  const mean = samples.reduce((sum, s) => sum + s.error, 0) / samples.length;
  const max = Math.max(...samples.map(s => s.error));
  return { samples, steps, mean, max };
}

if (require.main === module) {
  console.log('合成回放 · 40 米 / 30 秒 · 每 3 秒定位 · 仅验证程序行为，不能外推实地精度');
  for (const [label, options] of [
    ['无偏移', {}],
    ['偏移 +20 米，未确认起点', { bias: 20 }],
    ['偏移 +20 米，已确认起点', { bias: 20, confirm: true }],
    ['静止', { stationary: true }],
    ['途中断讯后恢复', { outage: true }]
  ]) {
    const { samples, steps, mean, max } = replay(options);
    const received = samples.filter(s => s.received).length;
    const accepted = samples.filter(s => s.accepted).length;
    console.log(`${label} · 识别 ${steps} 步 · 采纳 ${accepted}/${received} 笔 · 平均误差 ${mean.toFixed(2)} 米 · 最大误差 ${max.toFixed(2)} 米`);
    if (options.outage) {
      for (const s of samples.filter(s => s.sec === 21 || s.sec === 24)) {
        console.log(`  第 ${s.sec} 秒 · ${s.source} · 位置误差 ${s.error.toFixed(2)} 米`);
      }
    }
  }
}

module.exports = { replay };
