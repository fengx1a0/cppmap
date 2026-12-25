'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { compare } = require('../tools/compare-field.cjs');

// 全部是合成摘要，轮号可跨会话重复。
const center = '中央广场 · 圆庭中心', a = '8.1 馆 · 01 号门', b = '8.1 馆 · 04 号门', c = '1.1 馆 · 05 号门';
const header = '逛展地图 AisleMap · 第 1 轮';
const signed = n => (n > 0 ? '+' : '') + n;
const cli = input => spawnSync(process.execPath, [join(__dirname, '../tools/compare-field.cjs')], { input, encoding: 'utf8' });

function walk(distance, steps, meters, gap = false) {
  const delta = +(meters - distance).toFixed(1);
  return [header, '直线步测 · 参考 ' + distance + ' 米', steps + ' 步 · 估算 ' + meters.toFixed(1) + ' 米',
    '估算减参考为 ' + (delta > 0 ? '+' : '') + delta.toFixed(1) + ' 米',
    !steps ? '收到运动数据，但未识别到步伐。' : gap ? '运动数据有中断，可能漏步。' : '起步时可能漏计前几步。'].join('\n');
}

function still(place, x, y) {
  const local = place === '任意地点', offset = Math.hypot(x, y);
  const lines = [header, place + ' · 静置 30 秒'];
  if (!local) lines.push('中位位置偏差 ' + (Math.round(offset) || '不足 1') + ' 米');
  lines.push('散布中位数 2 米', '5 个样本，跨度 12 秒', '设备自报精度中位数 6 米');
  if (!local && offset >= 1) lines.push('相对参考点偏北，真方位 6°', '图上偏移 x ' + signed(x) + ' 米，y ' + signed(y) + ' 米');
  lines.push(local ? '散布只反映读数波动，无法判断与真实位置的距离。' : '偏差包含站位和地图误差，地图预留约 10 米。');
  return lines.join('\n');
}

test('按参考长度分别比较有符号与绝对百分比，中断和 0 步单列', () => {
  const report = compare([walk(30, 45, 31.5), walk(20, 27, 18), walk(20, 31, 22), walk(20, 0, 0),
    walk(20, 1, .7, true), walk(10, 0, 0), walk(50, 65, 45)].join('\n\n'));
  assert.match(report, /20 米直线 · 有效 2 轮 · 步数中位数 29 .*相对偏差中位数 0.0% .*取绝对值后中位数 10.0%，最大 10.0%.*0 步 1 轮.*运动中断 1 轮/);
  assert.match(report, /30 米直线 .*相对偏差中位数 \+5\.0%/);
  assert.match(report, /50 米直线 .*相对偏差中位数 -10\.0%/);
  assert.match(report, /10 米直线 · 有效 0 轮 · 另有 0 步 1 轮/);
  assert.doesNotMatch(report, /-100|NaN|Infinity/);
});

test('无参考点时只测散布。场馆外数据另列，读数过少或跨度不足不参加统计', () => {
  const local = still('任意地点');
  const far = local.replace('任意地点', a).replace('散布只反映', '读数超出场馆地图范围，仅统计散布。散布只反映');
  const short = still(a, 40, 30).replace('5 个样本', '4 个样本');
  const insufficient = [header, a + ' · 静置 8 秒（提前结束）', '样本不足', '3 个样本，跨度 8 秒',
    '设备自报精度中位数 15 米', '至少需要 5 个读数且跨 12 秒。请尝试静置 60 秒。'].join('\n');
  const report = compare([local, far, short, still(a, 1, 2).replace('12 秒', '11 秒'), insufficient].join('\n\n'));
  assert.match(report, /任意地点 · 有效 1 轮 · 散布 2 米 .*仅测散布/);
  assert.match(report, /场馆范围外 · 有效 1 轮 .*仅测散布/);
  assert.match(report, /8\.1 馆 01 门 · 有效 0 轮 · 剔除样本不足 3 轮/);
  assert.doesNotMatch(report, /距参考点|模拟平移/);
  assert.equal(compare(local).includes('留一验证'), false);
});

test('同一点复测不增加独立点数，省略方向的近距离观测不当作零向量', () => {
  const repeated = still(a, 6, -8).replace('30 秒', '15 秒（提前结束）').replace('偏差包含', '结束前 8 秒没有新定位。偏差包含');
  const near = still(center, 0, 0).replace('2 米', '不足 1 米').replace('偏差包含', '定位较粗或波动较大，请换点复测。多个读数重合，可能来自重复定位。偏差包含');
  const report = compare([repeated, repeated, still(a, 6, -8), still(b, 3, -4), near, still(c, .8, 0)].join('\n'));
  assert.match(report, /8\.1 馆 01 门 · 有效 3 轮 .*距参考点 10 米.*提前结束 2 轮.*末段无新定位 2 轮/);
  assert.match(report, /中央广场 圆庭中心 .*散布 不足 1 米.*距参考点 不足 1 米.*缺少图上分量 1 轮.*疑似重复定位.*定位较粗/);
  assert.match(report, /不同参考点共 2 处/);
  assert.doesNotMatch(report, /模拟平移/);
});

test('整点留出，先按点取两个分量的中位数，再让其他点等权估计平移', () => {
  const report = compare([still(a, 3, 4), still(a, 6, -8), still(a, 8, -9),
    still(b, 8, -8), still(center, 4, -8)].join('\n\n'));
  assert.match(report, /不同参考点共 3 处/);
  assert.match(report, /8\.1 馆 01 门  10\.0 → 0\.0 米/);
  assert.match(report, /8\.1 馆 04 门  11\.3 → 3\.0 米/);
  assert.match(report, /中央广场 圆庭中心  8\.9 → 3\.0 米/);
  assert.match(report, /中位数  10\.0 → 3\.0 米\n最大值  11\.3 → 3\.0 米/);
  assert.match(report, /同一翼.*不能代表全场/);
});

test('其他三点取中位数，校正使留出点更差的结果也显示', () => {
  const report = compare([still(a, 1, 0), still(b, 10, 0), still(c, 13, 0), still(center, 25, 0)].join('\n\n'));
  assert.match(report, /8\.1 馆 01 门  1\.0 → 12\.0 米/);
  assert.match(report, /中央广场 圆庭中心  25\.0 → 15\.0 米/);
});

test('错误输入简短提示，夹杂的个人文字和无效门号不参与统计、不回显', () => {
  const privateText = '私人记录 31.123456 121.765432';
  for (const input of ['', privateText, still('1.1 馆 · 04 号门', 1, 0), walk(30, 30, 20).split('\n').slice(0, -1).join('\n')]) {
    const { status, stdout, stderr } = cli(input);
    assert.equal(status, 1);
    assert.equal(stdout, '');
    assert.match(stderr, /^请从 iPhone 自测页复制完整摘要.*\n$/);
  }
  const { status, stdout, stderr } = cli('\ufeff' + [privateText, still(c, 3, 4)].join('\n\n').replaceAll('\n', '\r\n'));
  assert.equal(status, 0);
  assert.equal(stderr, '');
  assert.match(stdout, /1 段格式不符/);
  assert.doesNotMatch(stdout, /私人记录|31\.123456|121\.765432|逛展地图 AisleMap|图上偏移 x/);
});

test('文档里的纯合成示例可从标准输入直接复验', () => {
  const doc = readFileSync(join(__dirname, '../docs/compare-field.md'), 'utf8');
  const { status, stdout } = cli(doc.match(/<<'EOF'\n([\s\S]+?)\nEOF/)[1]);
  assert.equal(status, 0);
  assert.match(stdout, /中位数  10\.0 → 3\.0 米/);
  assert.match(stdout, /相对偏差中位数 -10\.0%/);
});
