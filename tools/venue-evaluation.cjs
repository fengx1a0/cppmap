'use strict';

// 只读本机文件。来源、取点规则和使用限制见 docs/venue-evaluation.md。
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { parseArgs } = require('node:util');

// © OpenStreetMap contributors, ODbL 1.0 https://www.openstreetmap.org/copyright
// Overpass 2026-12-25T00:03:04Z。node id、版本、WGS84 纬度、经度。
const nodes = [
  [5106630588, 2, 31.1932596, 121.3004968], // 东天桥近馆端
  [5106630587, 1, 31.1939570, 121.3018566], // 同一直段另一端
  [5108035953, 1, 31.1897742, 121.2946603], // 西天桥横段两端
  [5108035952, 1, 31.1904534, 121.2941855],
  [13233143955, 1, 31.1949979, 121.2962562], // 北侧过街点
  [13233143960, 1, 31.1941904, 121.2946919],
  [13234254777, 2, 31.1894427, 121.2990537], // 南侧停车入口
  [6102473585, 3, 31.1914777, 121.2972094], // 同名银行，未标楼层
  [3080483133, 1, 31.1914499, 121.2959696], // 地铁 3、4 号口
  [3080483433, 1, 31.1912479, 121.2955404]
];

function verifySnapshot(data) {
  const byId = new Map(data.elements.filter(n => n.type === 'node').map(n => [n.id, n]));
  for (const [id, version, lat, lon] of nodes) {
    const n = byId.get(id);
    if (!n || n.version !== version || n.lat !== lat || n.lon !== lon) {
      throw new Error('OSM 节点 ' + id + ' 缺失或已变化，需复核原始版本');
    }
  }
}

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const center = points => [0, 1].map(i => mean(points.map(p => p[i])));
const range = values => [Math.min(...values), Math.max(...values)];

// 可选输入是进博会 2025 服务点示意图第 2 页的灰度渲染。相对读图，不能得到经纬度。
function doorSymbols(pgm, halls) {
  const header = /^P5\s+1548\s+2100\s+255\r?\n/.exec(pgm.subarray(0, 64).toString('ascii'));
  if (!header || pgm.length !== header[0].length + 1548 * 2100) {
    throw new Error('需要 1548 × 2100 的 8 位 PGM，请按文档渲染第 2 页');
  }
  const pixels = pgm.subarray(header[0].length);
  // 基于图上四翼对称位置的粗读窗口。只按黑色门扇图标的像素重心细化。
  function mark(x, y) {
    for (let i = 0; i < 3; i++) {
      let n = 0, sx = 0, sy = 0;
      const cx = Math.round(x), cy = Math.round(y);
      for (let v = cy - 15; v <= cy + 15; v++) for (let u = cx - 15; u <= cx + 15; u++) {
        if (pixels[v * 1548 + u] > 60) continue;
        sx += u;
        sy += v;
        n++;
      }
      if (n < 240 || n > 370) throw new Error('图标像素数量异常，请核对 PDF 版本与渲染参数');
      x = sx / n;
      y = sy / n;
    }
    return [x, y];
  }
  const sides = [[1, -1], [1, -1], [-1, -1], [-1, -1], [-1, 1], [-1, 1], [1, 1], [1, 1]];
  const masks = [[241, 222], [337, 318], [381, 81], [477, 177]];
  const marks = sides.map(([sx, sy], i) => masks.map(([x, y]) => {
    if ([2, 3, 6, 7].includes(i + 1)) [x, y] = [y, x];
    return mark(795 + sx * x, 1025 + sy * y);
  }));
  const origin = center(marks.flat());
  const spans = marks.flatMap(([a, b, c, d]) => [distance(a, b), distance(c, d)]);
  const scale = mean(spans) / 90; // 单馆图相邻两排大门的标称间距，米
  const along = [], inner = [], outer = [];
  for (const hall of halls) {
    const ids = hall.id <= 2 ? [5, 8, 19, 16] : [4, 7, 20, 17];
    marks[hall.id - 1].forEach(([u, v], i) => {
      const [x, y] = hall.portals.find(p => p.id === ids[i]).pos;
      const dx = (u - origin[0]) / scale - x, dy = (v - origin[1]) / scale - y;
      along.push(hall.ca * dx + hall.sa * dy);
      (i < 2 ? inner : outer).push(hall.s * (-hall.sa * dx + hall.ca * dy));
    });
  }
  return { symbols: along.length, origin, spanPixels: range(spans), pixelsPerMeter: scale,
    along: range(along), inner: range(inner), outer: range(outer) };
}

function evaluate(pgm) {
  const window = {};
  require('./load-event.cjs').loadEvent(window);
  for (const file of ['floor.js', 'map.js', 'routing.js', 'geo.js']) {
    Function('window', readFileSync(join(__dirname, '..', file), 'utf8'))(window);
  }
  const { CPGeo: geo, MapCP: map } = window;
  const [east, eastFar, w1, w2, n1, n2, south, bank, m3, m4] =
    nodes.map(([, , lat, lon]) => geo.project(lat, lon));
  const west = center([w1, w2]), north = center([n1, n2]);
  const baseline = (a, b) => ({
    meters: distance(a, b),
    trueBearing: geo.toTrue(Math.atan2(b[0] - a[0], a[1] - b[1]) * 180 / Math.PI)
  });
  const halls = map.H.slice(1);
  const polygons = halls.map(h => h.poly.map(uv => map.world(h.id, ...uv)));
  const maxRadius = Math.max(...polygons.flat().map(p => Math.hypot(p[0], p[1])));
  const gate = (id, n) => map.H[id].portals.find(p => p.id === n).pos;
  return {
    attribution: '© OpenStreetMap contributors, ODbL https://www.openstreetmap.org/copyright',
    axes: { mapUp: geo.mapUp, mapRight: geo.toTrue(90), east, west, north, south, westToEast: baseline(west, east),
      westToEast2017: baseline(west, eastFar), southToNorth: baseline(south, north) },
    counterexamples: { bank, bankDistance: distance(bank, map.index['R-L115'].at),
      metroExits: [m3, m4].map(xy => ({ xy, hall: map.hallAt(...xy) })) },
    plan: { length: range(polygons.map(p => distance(p[0], p[1]))),
      width: range(polygons.map(p => distance(p[1], p[2]))), maxRadius,
      angleError1deg: 2 * maxRadius * Math.sin(Math.PI / 360),
      scaleError1pct: maxRadius / 100,
      outerMain: halls.map(h => h.portals.filter(p => p.edge === 2 && p.main).map(p => p.id)),
      checks8: [1, 4, 7].map(n => gate(8, n).slice(0, 2)),
      inner8: [distance(gate(8, 1), gate(8, 4)), distance(gate(8, 4), gate(8, 7))],
      inner7: [distance(gate(7, 1), gate(7, 4)), distance(gate(7, 4), gate(7, 7))],
      opposite7and8: distance(gate(7, 4), gate(8, 4)),
      adjacent1: distance(gate(1, 1), gate(1, 2)),
      booths: distance(map.index['壹A01'].at, map.index['壹A02'].at) },
    diagram: pgm ? doorSymbols(pgm, halls) : undefined
  };
}

if (require.main === module) {
  const { values } = parseArgs({ options: {
    osm: { type: 'string' }, pgm: { type: 'string' }, query: { type: 'boolean' }
  } });
  if (values.query) {
    console.log('[out:json][timeout:20][date:"2026-12-25T00:03:04Z"];node(id:' +
      nodes.map(n => n[0]).join(',') + ');out meta;');
  } else {
    if (values.osm) verifySnapshot(JSON.parse(readFileSync(values.osm, 'utf8')));
    const result = evaluate(values.pgm && readFileSync(values.pgm));
    const round = (_, v) => typeof v === 'number' ? +v.toFixed(3) : v;
    console.log(JSON.stringify(result, round, 2));
  }
}

module.exports = { evaluate, verifySnapshot };
