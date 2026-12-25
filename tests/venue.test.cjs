const { test } = require('node:test');
const assert = require('node:assert/strict');
const { evaluate, verifySnapshot } = require('../tools/venue-evaluation.cjs');
const { axes, counterexamples, plan } = evaluate();
const near = (actual, expected, epsilon = .01) =>
  assert.ok(Math.abs(actual - expected) < epsilon, actual + ' ≈ ' + expected);

test('未参与道路拟合的两座天桥、北侧过街点和南侧停车入口分居四个方向', () => {
  const { east, west, north, south, westToEast, westToEast2017, southToNorth } = axes;
  assert.ok(east[0] > 330 && west[0] < -330 && north[1] < -370 && south[1] > 290);
  assert.ok(Math.max(Math.abs(east[1]), Math.abs(west[1])) < 1);
  assert.ok(Math.abs(north[0]) < 5 && Math.abs(south[0]) < 1);
  near(westToEast.meters, 675.87);
  near(westToEast.trueBearing, 58.93);
  near(westToEast2017.trueBearing, 58.98);
  near(southToNorth.trueBearing, 329.15);
  assert.ok(Math.abs(westToEast.trueBearing - axes.mapRight) < .1);
  assert.ok(Math.abs(southToNorth.trueBearing - axes.mapUp) < .3);
});

test('保留未标楼层的银行与历史地铁口作为反例，防止当成一层控制点', () => {
  near(counterexamples.bankDistance, 35.79);
  assert.deepEqual(counterexamples.metroExits.map(p => p.hall), [4, 4]);
});

test('按八馆模型计算角度敏感度、对门间距与摊位间距', () => {
  for (const n of plan.length) near(n, 269);
  for (const n of plan.width) near(n, 106);
  near(plan.maxRadius, 397.85);
  near(plan.angleError1deg, 6.94);
  near(plan.scaleError1pct, 3.98);
  near(plan.inner7[0], 89.92);
  near(plan.inner7[1], 89.73);
  near(plan.inner8[0], 89.92);
  near(plan.inner8[1], 89.73);
  near(plan.opposite7and8, 30);
  near(plan.adjacent1, 14.76);
  near(plan.booths, 1);
});

test('用合成灰度点检验图标间距计算，拒绝空白图与缺失节点', () => {
  assert.throws(() => verifySnapshot({ elements: [] }), /节点.*缺失/);
  assert.throws(() => evaluate(Buffer.from('P5')), /PGM/);
  const image = Buffer.alloc(1548 * 2100, 255);
  const pgm = () => Buffer.concat([Buffer.from('P5\n1548 2100\n255\n'), image]);
  assert.throws(() => evaluate(pgm()), /像素数量异常/);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    for (const [a, b] of [[241, 222], [381, 81]]) for (const shift of [0, 96]) {
      for (const [x, y] of [[a, b], [b, a]]) {
        const cx = 795 + sx * (x + shift), cy = 1025 + sy * (y + shift);
        for (let i = -9; i <= 9; i++) for (let j = -9; j <= 9; j++) {
          if (i * i + j * j <= 81) image[(cy + i) * 1548 + cx + j] = 0;
        }
      }
    }
  }
  const { diagram } = evaluate(pgm());
  assert.equal(diagram.symbols, 32);
  near(diagram.origin[0], 795);
  near(diagram.origin[1], 1025);
  near(diagram.pixelsPerMeter, 96 * Math.SQRT2 / 90);
  assert.ok(diagram.inner[1] < 0 && diagram.outer[0] > 0);
});
