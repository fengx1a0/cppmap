// 离线回放指定目录中的 MotionSense CSV。仅报告算法输出，无逐步真值。
'use strict';
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const [root, group] = process.argv.slice(2);
if (!root || !['dev', 'check'].includes(group)) {
  console.error('用法  node tests/iphone-signals.cjs /path/to/A_DeviceMotion_data dev|check');
  process.exit(2);
}
const window = {};
Function('window', readFileSync(join(__dirname, '..', 'motion.js'), 'utf8'))(window);
const G = 9.80665, DEG = 180 / Math.PI;
const columns = ',attitude.roll,attitude.pitch,attitude.yaw,gravity.x,gravity.y,gravity.z,' +
  'rotationRate.x,rotationRate.y,rotationRate.z,userAcceleration.x,userAcceleration.y,userAcceleration.z';

function replay(path) {
  const lines = readFileSync(path, 'utf8').trim().split(/\r?\n/);
  if (lines.shift() !== columns || !lines.length) throw Error('CSV 表头或长度异常 ' + path);
  const model = window.CPMotion.create();
  // 各段从首帧开始分成互不重叠的 10 秒窗。尾部不足 10 秒的步数只进总量。
  const windows = new Uint8Array(Math.floor(lines.length / 500));
  let steps = 0, meters = 0;
  for (const [index, line] of lines.entries()) {
    const fields = line.split(',').map(v => v.trim() ? Number(v) : NaN);
    if (fields.length !== 13 || !fields.every(Number.isFinite) || fields[0] !== index) {
      throw Error(`CSV 数值或顺序异常 ${path} 第 ${index + 2} 行`);
    }
    const [, , , , gx, gy, gz, rx, ry, rz, x, y, z] = fields;
    const step = model.motion({
      acceleration: { x: x * G, y: y * G, z: z * G },
      accelerationIncludingGravity: { x: (x + gx) * G, y: (y + gy) * G, z: (z + gz) * G },
      rotationRate: { alpha: rx * DEG, beta: ry * DEG, gamma: rz * DEG }
    }, index * 20);
    if (step) {
      steps++;
      meters += step.meters;
      const slot = Math.floor(index / 500);
      if (slot < windows.length) windows[slot] = 1;
    }
  }
  return { frames: lines.length, steps, meters, windows: windows.length, empty: windows.filter(v => !v).length };
}

const trials = ['wlk_7', 'std_14', 'sit_13'];
if (group === 'check') trials.push('wlk_15');
for (const trial of trials) {
  const start = group === 'dev' || trial === 'wlk_15' ? 1 : 13;
  const end = group === 'dev' ? 12 : 24;
  let frames = 0, steps = 0, meters = 0, zero = 0, empty = 0, windows = 0;
  for (let id = start; id <= end; id++) {
    const result = replay(join(root, trial, `sub_${id}.csv`));
    frames += result.frames;
    steps += result.steps;
    meters += result.meters;
    empty += result.empty;
    windows += result.windows;
    if (!result.steps) zero++;
  }
  console.log({ trial, start, end, seconds: frames / 50, steps, meters: +meters.toFixed(2), zero, empty, windows });
}
