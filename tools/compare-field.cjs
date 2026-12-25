'use strict';

// 只解析 tools/field/field.js 的「复制摘要」。地点和参考长度限于页面选项。
const { readFileSync } = require('node:fs');
const local = '任意地点', outside = '场馆范围外';
const target = /^(任意地点|中央广场 · 圆庭中心|[12]\.1 馆 · 0[158] 号门|[3-8]\.1 馆 · 0[147] 号门) · 静置 \d+ 秒(（提前结束）)?$/;
const rounded = value => value === '不足 1' ? 0 : Number(value);

function parse(block) {
  const [header, title, primary, detail, note] = block.split('\n');
  if (!/^逛展地图 AisleMap · 第 \d+ 轮$/.test(header)) return;
  const walk = /^直线步测 · 参考 (10|20|30|50) 米$/.exec(title);
  if (walk) {
    const estimate = /^(\d{1,6}) 步 · 估算 (\d{1,6}\.\d) 米$/.exec(primary);
    if (!estimate || !/^估算减参考为 [+-]?\d+\.\d 米$/.test(detail)) return;
    const steps = +estimate[1], meters = +estimate[2], distance = +walk[1];
    const gap = note === '运动数据有中断，可能漏步。';
    if (!steps && (meters || note !== '收到运动数据，但未识别到步伐。')) return;
    if (steps && !gap && note !== '起步时可能漏计前几步。') return;
    const delta = Math.round(meters * 10) - distance * 10; // 按步测页显示的分米计算。
    return { distance, steps, meters, gap, percent: delta * 10 / distance };
  }

  const still = target.exec(title);
  const samples = /^(\d+) 个样本，跨度 (\d+) 秒$/m.exec(block);
  const accuracy = /^设备自报精度中位数 (不足 1|\d{1,8}) 米$/m.exec(block);
  if (!still || !samples || !accuracy) return;
  const place = still[1].replace(' · ', ' ').replace('号门', '门');
  if (primary === '样本不足' || +samples[1] < 5 || +samples[2] < 12) return { place, short: true };
  const spread = /^散布中位数 (不足 1|\d{1,8}) 米$/m.exec(block);
  const offset = /^中位位置偏差 (不足 1|\d{1,3}) 米$/.exec(primary);
  const far = block.includes('读数超出场馆地图范围');
  if (!spread) return;
  if (place === local || far) {
    if (primary !== spread[0]) return;
  } else if (!offset) return;
  const row = {
    place: far ? outside : place, spread: rounded(spread[1]), accuracy: rounded(accuracy[1]),
    early: !!still[2], stale: block.includes('没有新定位'), repeated: block.includes('重复定位'),
    coarse: block.includes('定位较粗'), large: block.includes('偏差很大')
  };
  if (offset) {
    row.offset = rounded(offset[1]);
    // 不足一米时页面省略方向，不能由距离反推分量，也不能填成 (0, 0)。
    const xy = /^图上偏移 x ([+-]?\d{1,3}) 米，y ([+-]?\d{1,3}) 米$/m.exec(block);
    if (xy) row.xy = [+xy[1], +xy[2]];
  }
  return row;
}

function median(values) {
  const a = values.slice().sort((a, b) => a - b);
  return (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2;
}
const middle = points => [0, 1].map(i => median(points.map(p => p.xy[i])));
const maximum = values => values.reduce((m, n) => Math.max(m, n));
const meters = n => n < 1 ? '不足 1 米' : n + ' 米';
const percent = n => (n > 0 ? '+' : '') + n.toFixed(1) + '%';

function walkSummary(distance, rows) {
  const valid = rows.filter(r => r.steps && !r.gap);
  const line = [distance + ' 米直线', '有效 ' + valid.length + ' 轮'];
  if (valid.length) {
    const errors = valid.map(r => r.percent), absolute = errors.map(Math.abs);
    line.push('步数中位数 ' + median(valid.map(r => r.steps)),
      '估算距离中位数 ' + median(valid.map(r => r.meters)).toFixed(1) + ' 米',
      '相对偏差中位数 ' + percent(median(errors)),
      '取绝对值后中位数 ' + median(absolute).toFixed(1) + '%，最大 ' + maximum(absolute).toFixed(1) + '%');
  }
  const zero = rows.filter(r => !r.steps).length, gaps = rows.filter(r => r.gap).length;
  if (zero) line.push('另有 0 步 ' + zero + ' 轮（站定负对照或漏检）');
  if (gaps) line.push('剔除运动中断 ' + gaps + ' 轮');
  return line.join(' · ');
}

function stillSummary(place, rows, points) {
  const valid = rows.filter(r => !r.short);
  const line = [place, '有效 ' + valid.length + ' 轮'];
  if (valid.length) {
    line.push('散布 ' + meters(median(valid.map(r => r.spread))),
      '自报精度 ' + meters(median(valid.map(r => r.accuracy))));
    if (place !== local && place !== outside) {
      const errors = valid.map(r => r.offset), vectors = valid.filter(r => r.xy);
      line.push('距参考点 ' + meters(median(errors)) + '，最大 ' + meters(maximum(errors)));
      if (vectors.length) points.push({ place, xy: middle(vectors) });
      if (vectors.length < valid.length) line.push('缺少图上分量 ' + (valid.length - vectors.length) + ' 轮');
    } else line.push('仅测散布');
  }
  for (const [key, reason] of Object.entries({
    short: '剔除样本不足', early: '提前结束', stale: '末段无新定位',
    repeated: '疑似重复定位', coarse: '定位较粗或波动大', large: '偏差过大'
  })) {
    const count = rows.filter(r => r[key]).length;
    if (count) line.push(reason + ' ' + count + ' 轮');
  }
  return line.join(' · ');
}

function validate(points) {
  const lines = ['有图上偏移的不同参考点共 ' + points.length + ' 处。'];
  if (points.length < 3) return lines.concat('至少需要 3 处才做留一验证。同一点复测只算一处。');
  lines.push('留一验证（距离误差，模拟平移前 → 平移后）',
    '同一点先取 x、y 各自的中位数，再用其他点的分量中位数估计平移。');
  const before = [], after = [];
  for (const p of points) {
    // 整个测点留出，每个其他测点只贡献一对中位数。
    const [dx, dy] = middle(points.filter(q => q !== p));
    const [x, y] = p.xy;
    before.push(Math.hypot(x, y));
    after.push(Math.hypot(x - dx, y - dy));
    lines.push(p.place + '  ' + before.at(-1).toFixed(1) + ' → ' + after.at(-1).toFixed(1) + ' 米');
  }
  for (const [label, stat] of [['中位数', median], ['最大值', maximum]]) {
    lines.push(label + '  ' + stat(before).toFixed(1) + ' → ' + stat(after).toFixed(1) + ' 米');
  }
  return lines;
}

function compare(input) {
  const walks = new Map(), still = new Map();
  const blocks = input.trim().replace(/\r\n?/g, '\n').split(/\n{2,}|\n(?=逛展地图 AisleMap · 第 )/);
  let skipped = 0;
  for (const block of blocks) {
    const row = parse(block);
    if (!row) { skipped++; continue; }
    const groups = row.distance ? walks : still, key = row.distance || row.place;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  if (!walks.size && !still.size) return null;
  const lines = ['本机离线汇总，共识别 ' + (blocks.length - skipped) + ' 轮。未上传数据，未修改系统或地图。'];
  if (skipped) lines.push('另有 ' + skipped + ' 段格式不符，已跳过。');
  if (walks.size) {
    lines.push('\n步测（相对偏差为正表示高估）');
    for (const [d, rows] of [...walks].sort(([a], [b]) => a - b)) lines.push(walkSummary(d, rows));
  }
  if (still.size) {
    const points = [];
    lines.push('\n静置（各轮摘要的中位数）');
    for (const [place, rows] of still) lines.push(stillSummary(place, rows, points));
    lines.push('散布只反映读数波动，不能当作绝对偏差。摘要按整数米舍入，微小差异不宜解读。');
    if ([...still.keys()].some(p => p !== local && p !== outside)) {
      lines.push('', ...validate(points),
        '偏差包含站位和地图误差。仅一台设备无法分离手机偏差与地图平移，同一翼的测点不能代表全场。');
    }
  }
  return lines.join('\n');
}

module.exports = { compare };
if (require.main === module) {
  const report = !process.stdin.isTTY && compare(readFileSync(0, 'utf8'));
  if (report) console.log(report);
  else {
    console.error('请从 iPhone 自测页复制完整摘要，再运行 pbpaste | node tools/compare-field.cjs');
    process.exitCode = 1;
  }
}
