'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { mapFor } = require('../tools/load-event.cjs');
const draw = Function('window', 'document', readFileSync(require.resolve('../drawing.js'), 'utf8'));

function exhibition({ westClose = '16:45', labels = true } = {}) {
  const event = {
    id: 'DEMO', name: '展会', dates: ['2027-03-01'], venue: 'necc',
    halls: [{ id: 2, name: '插画馆', badge: '插画' }, { id: 3, name: '检票' },
      { id: 7, name: '工艺馆', badge: '春季手作🧑‍🎨插画文创市集与艺术展览' }],
    flow: { oneWay: [{ hall: 2, door: 5 }], queues: [3], westClose },
    mapLabels: labels ? [{ id: 'arrival', text: '北侧接驳', line: 'S12', lineColor: '#125fa5' }] : []
  };
  const layout = {
    rows: [
      { hall: 2, key: 'AX', segments: [{ x: 142, y: 33, dir: 1, step: -2.5, count: 4,
        horizontal: true, depth: 4, offset: 1.2 }], zones: [{ end: 4, name: '书画' }] },
      { hall: 2, key: 'B', segments: [{ x: 117, y: 43, dir: -1, step: 1.5, count: 4,
        depth: 3.3, offset: .7 }], zones: [{ end: 4, name: '剪纸' }] }
    ],
    places: [
      { id: 'arrival', kind: 'entry', hall: 0, x: 0, y: -295, name: '访客入口' },
      { id: 'seal', kind: 'stamp', hall: 2, x: 107, y: 57, name: '纪念章' },
      { id: 'small', kind: 'booth', hall: 2, x: 132, y: 66, width: .82, depth: 1.2, code: 'Z1', name: '印刷工作室' },
      { id: 'large', kind: 'biz', hall: 2, x: 184, y: 57, width: 17, depth: 14, code: 'L1', name: '艺术商店' }
    ],
    barriers: [{ hall: 2, x: 125, y: 85, width: 12, depth: .58 }]
  };
  const venue = { ...require('../venues/necc.json'), fixtures: [] };
  const w = mapFor({ event, layout, venue, ui: {}, access: {} });
  // Substitute a single floor pixel for the routing raster. Keep the real
  // event model, obstacle geometry and portal configuration in these tests.
  w.MapCP.nav.footprint = () => ({ n: 1, z: [1] });
  const bitmap = { createImageData: () => ({ data: new Uint8Array(4) }), putImageData() {} };
  draw(w, { createElement: () => ({ getContext: () => bitmap }) });
  return w.MapCP;
}

function render(M, center, k, angle = 0, w = 960, h = 720, state = {}) {
  const v = Object.assign(new M.MapView(...center.slice(0, 2), k, angle),
    { w, h, vw: w, vh: h, cx: w / 2, cy: h / 2 });
  const text = [], rectangles = [], strokes = [];
  const c = {
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, drawImage() {},
    beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, closePath() {},
    arc() {}, fill() {}, clip() {}, strokeRect() {}, strokeText() {}, setLineDash() {},
    stroke() { strokes.push(this.strokeStyle); },
    measureText(str) { return { width: Array.from(str).length * 10 }; },
    fillText(str, x, y) { text.push({ str, x, y }); },
    fillRect(x, y, width, depth) {
      rectangles.push({ x: x + width / 2, y: y + depth / 2, width, depth, color: this.fillStyle });
    }
  };
  M.plane(c, v);
  const hits = M.decorate(c, v, { mapBottom: h, ...state });
  for (const [i, [x, y, r, b, p]] of hits.entries()) {
    assert.ok(x >= 0 && y >= 0 && r <= w && b <= h, p.id);
    for (const q of hits.slice(i + 1)) {
      assert.ok(r <= q[0] || b <= q[1] || x >= q[2] || y >= q[3], p.id + ' / ' + q[4].id);
    }
  }
  return { v, hits, ids: hits.map(q => q[4].id), text, names: text.map(q => q.str), rectangles, strokes };
}

test('按本场馆名和线路标记总览，未开放馆没有点击区域', () => {
  const M = exhibition();
  const { names, ids, rectangles } = render(M, [0, 0], 1);
  assert.ok(names.includes('插画') && names.includes('未开放'));
  assert.ok(names.includes('S12') && names.includes('北侧接驳'));
  assert.ok(names.some(s => s.startsWith('春季手作') && s.endsWith('…') && s.isWellFormed()));
  assert.deepEqual(ids.filter(id => /^h\d+$/.test(id)).sort(), ['h2', 'h3', 'h7']);
  assert.equal(rectangles.filter(r => r.color === M.tints[3]).length, M.H[3].queueRails.length);
  const mobile = render(M, [0, 0], .42, .31, 320, 480, { mobile: true });
  assert.ok(!mobile.ids.includes('h1') && mobile.ids.includes('h2'));
});

test('横竖排桌距、朝向、排号、临时隔墙和独立点位共用米制坐标', () => {
  const M = exhibition(), o = M.H[2];
  const { rectangles, ids, text, v } = render(M, o.center, 7, -o.a);
  const has = (...dims) => rectangles.some(r => [r.x, r.y, r.width, r.depth]
    .every((n, i) => Math.abs(n - dims[i]) < 1e-5));
  assert.ok(has(138.25, 31.8, 10, 4));
  assert.ok(has(117.7, 45.25, 3.3, 6));
  assert.ok(has(125, 85, 12, .58));
  assert.equal(rectangles.filter(r => r.color === '#465348').length, 8);
  for (const id of ['small', 'large', 'seal', 'row2AX', 'row2B']) assert.ok(ids.includes(id), id);
  const label = text.find(t => t.str === 'AX');
  const [x, y] = v.at(M.world(2, 134.5, 33));
  assert.ok(label.x < x && Math.abs(label.y - y) < 1);
});

test('宽桌距先显示摊号，稀疏布局保留小展台，长编号仍能区分尾号', () => {
  const M = exhibition(), o = M.H[2];
  const wide = render(M, o.center, 5, -o.a);
  assert.ok(o.racks[0].items.some(p => wide.ids.includes(p.id)));
  assert.ok(!o.racks[1].items.some(p => wide.ids.includes(p.id)));
  const sparse = render(M, o.center, 1.95, -o.a, 560, 320, { sel: o.poi });
  assert.ok(sparse.ids.includes('small'));
  const selected = M.index.small;
  selected.code = '纸上漫游🧑‍🎨工艺区'.repeat(4) + '047';
  const { names } = render(M, selected.p, 18, -o.a, 320, 480, { mobile: true, sel: selected });
  assert.ok(names.some(s => s.endsWith('…047') && s.isWellFormed()));
});

test('仅限出馆的门号随本场规则变化，原排队馆可使用全部普通门', () => {
  const M = exhibition();
  const numbers = o => render(M, o.center, 5, -o.a).names.filter(n => /^\d{2}$/.test(n));
  assert.deepEqual(numbers(M.H[2]), ['05']);
  assert.ok(numbers(M.H[7]).length > 1);
});

test('西步道可换时或取消，未配置地图短名时直接使用入口名', () => {
  const M = exhibition();
  const west = m => render(m, [-90, 0], 4);
  const enabled = west(M);
  assert.ok(enabled.names.includes('16:45 封闭') && enabled.strokes.includes('#eca419'));
  const free = exhibition({ westClose: null, labels: false }), disabled = west(free);
  assert.ok(!disabled.names.some(s => s.includes('封闭')) && !disabled.strokes.includes('#eca419'));
  assert.ok(disabled.strokes.includes('#1489c9'), '固定隔墙始终显示');
  assert.ok(render(free, [0, 0], 1).names.includes('访客入口'));
});
