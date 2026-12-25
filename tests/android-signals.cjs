// 仅离线回放含重力的加速度。数据及复验方法见 docs/android-signals.md。
'use strict';
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const [validation, raw] = process.argv.slice(2);
if (!validation) {
  console.error('用法  node tests/android-signals.cjs /path/to/validation [/path/to/RawData]');
  process.exit(2);
}
const window = {};
Function('window', readFileSync(join(__dirname, '..', 'motion.js'), 'utf8'))(window);
const lines = file => readFileSync(file, 'utf8').trim().split(/\r?\n/);

function numbers(row, count, where) {
  const values = row.trim().split(/,|\s+/).map(v => v ? Number(v) : NaN);
  if (values.length !== count || !values.every(Number.isFinite)) throw Error('数据格式异常 ' + where);
  return values;
}

function oxford(file) {
  const samples = lines(join(validation, file));
  // 0 表示保留原始采样。前四列为纳秒时间戳和三轴 m/s²，第六列仅作对照。
  const runs = [0, 60, 30, 20].map(hz => ({ hz, model: window.CPMotion.create(), next: 0, steps: 0 }));
  let start, previous = 0, reference = 0;
  for (const [index, row] of samples.entries()) {
    const [ns, x, y, z, , count] = numbers(row, 7, file + ':' + (index + 1));
    if (!Number.isSafeInteger(ns) || ns < previous || !Number.isInteger(count) ||
        count < reference || (!index && count !== 0)) throw Error('时间戳或参考步数异常 ' + file);
    previous = ns;
    reference = count;
    if (!index) start = ns;
    const elapsed = ns - start;
    for (const run of runs) {
      // 取到达目标时刻的首帧。长间隙不补样，重复时间戳不重复取样。
      if (run.hz) {
        const slot = Math.floor(elapsed * run.hz / 1e9);
        if (slot < run.next) continue;
        run.next = slot + 1;
      }
      if (run.model.motion({ accelerationIncludingGravity: { x, y, z } }, Math.round(elapsed / 1e6))) run.steps++;
    }
  }
  if (!reference) throw Error('缺少参考步数 ' + file);
  const [original, hz60, hz30, hz20] = runs.map(run => run.steps);
  return { file, reference, original, hz60, hz30, hz20 };
}

function hapt(dir) {
  const activities = { 1: 'walking', 4: 'sitting', 5: 'standing', 6: 'lying' };
  const totals = {};
  const pad = n => String(n).padStart(2, '0');
  let last, data;
  for (const row of lines(join(dir, 'labels.txt'))) {
    const [exp, user, id, start, end] = numbers(row, 5, 'labels.txt');
    const activity = activities[id];
    if (!activity) continue;
    const file = 'acc_exp' + pad(exp) + '_user' + pad(user) + '.txt';
    if (file !== last) {
      data = lines(join(dir, file));
      last = file;
    }
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || start > end || end > data.length) {
      throw Error('标签越界 ' + row);
    }
    const model = window.CPMotion.create();
    let steps = 0;
    // 标签按行号从 1 起算，包含两端。原始记录为 50 Hz，单位从 g 转成 m/s²。
    for (let i = start; i <= end; i++) {
      const [x, y, z] = numbers(data[i - 1], 3, file + ':' + i).map(v => v * 9.80665);
      if (model.motion({ accelerationIncludingGravity: { x, y, z } }, (i - start) * 20)) steps++;
    }
    const total = totals[activity] ??= { segments: 0, frames: 0, steps: 0, zero: 0 };
    total.segments++;
    total.frames += end - start + 1;
    total.steps += steps;
    if (!steps) total.zero++;
  }
  for (const name of Object.values(activities)) {
    if (totals[name]?.segments !== (name === 'walking' ? 127 : 120)) throw Error('HAPT 标签数量异常 ' + name);
    totals[name].seconds = totals[name].frames / 50;
  }
  return totals;
}

const files = readdirSync(validation).filter(name => /^user[12]_[a-z]+_\d+\.csv$/.test(name)).sort();
if (files.length !== 12) throw Error('需要 Oxford validation 的全部 12 份 CSV');
console.table(files.map(oxford));
if (raw) console.table(hapt(raw));
