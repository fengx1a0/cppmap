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

function evaluate() {
  const window = {};
  for (const file of ['tools/field/doors.js', 'geo.js']) {
    Function('window', readFileSync(join(__dirname, '..', file), 'utf8'))(window);
  }
  const { CPGeo: geo, CPFieldDoors: doors } = window;
  const [east, eastFar, w1, w2, n1, n2, south, bank, m3, m4] =
    nodes.map(([, , lat, lon]) => geo.project(lat, lon));
  const west = center([w1, w2]), north = center([n1, n2]);
  const baseline = (a, b) => ({
    meters: distance(a, b),
    trueBearing: geo.toTrue(Math.atan2(b[0] - a[0], a[1] - b[1]) * 180 / Math.PI)
  });
  const gate = (id, n) => doors.find(d => d.hall === id && d.id === n).pos;
  return {
    attribution: '© OpenStreetMap contributors, ODbL https://www.openstreetmap.org/copyright',
    axes: { mapUp: geo.mapUp, mapRight: geo.toTrue(90), east, west, north, south, westToEast: baseline(west, east),
      westToEast2017: baseline(west, eastFar), southToNorth: baseline(south, north) },
    unverifiedFloor: {bank, metroExits: [m3, m4]},
    plan: {
      checks8: [1, 4, 7].map(n => gate(8,n)),
      inner8: [distance(gate(8, 1), gate(8, 4)), distance(gate(8, 4), gate(8, 7))],
      opposite7and8: distance(gate(7, 4), gate(8, 4))
    }
  };
}

if (require.main === module) {
  const { values } = parseArgs({ options: {
    osm: { type: 'string' }, query: { type: 'boolean' }
  } });
  if (values.query) {
    console.log('[out:json][timeout:20][date:"2026-12-25T00:03:04Z"];node(id:' +
      nodes.map(n => n[0]).join(',') + ');out meta;');
  } else {
    if (values.osm) verifySnapshot(JSON.parse(readFileSync(values.osm, 'utf8')));
    const result = evaluate();
    const round = (_, v) => typeof v === 'number' ? +v.toFixed(3) : v;
    console.log(JSON.stringify(result, round, 2));
  }
}

module.exports = { evaluate, verifySnapshot };
