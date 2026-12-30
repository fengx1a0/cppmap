// Run with npm run test:walls or node tests/wall-routes.cjs.
// Deterministic offline observations on only the public map geometry. No steps.
'use strict';
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const start = Date.parse('2026-12-26T11:00:00+08:00');
let now = start;
const w = {};
require('../tools/load-event.cjs').loadEvent(w);
for (const file of ['floor', 'map', 'routing', 'geo', 'tracker']) {
  Function('window', 'Date', readFileSync(join(__dirname, '..', file + '.js'), 'utf8'))(w, { now: () => now });
}
const { MapCP: M, HallKit: K, CPGeo: G, CPTracker: T } = w;
const N = M.nav;
N.init();
const point = at => ({ k: 'position', at, p: at, name: '测试点', h: M.hallAt(...at) || 0 });
const left = point(M.world(1, 179.4, 9.54));
const right = point(M.world(1, 180.6, 9.54));
const pairs = [
  ['normal', 'hub'], ...[1, 2, 3, 4, 5, 6].map(i => ['normal', 'h' + i]),
  ['cos', '贰T69'], ['normal', 'h8'], ['normal', '贰T69'], ['normal', '捌I31'],
  ['normal', '壹A01'], ['normal', 'CPS03'], ['normal', 'CPS75'], ['normal', '创181'],
  ['normal', 'CPB87'], ['h1', 'h2'], ['h2', 'h3'], ['h3', 'h4'], ['h4', 'h5'],
  ['h5', 'h6'], ['h6', 'h8'], ['nh33', '壹A01'], ['h8', 'h1'], ['壹A01', '贰T69'],
  ['贰T69', '捌I31'], ['壹A01', 'CPS03'], ['h1', 'west'], ['h7', 'east'], [left, right]
];

function replay(route, velocity, speed, accuracy, fault = null, tail = 1) {
  now = start;
  const t = T.create(M, K, G), s = t.state;
  t.useRoute(route, now);
  const frames = Math.ceil(route.dist / (3 * velocity)) + 1 + tail;
  let refused = 0, consecutive = 0, longest = 0, maxError = 0, rerouted = false;
  let firstRefused = null, recovery = null, badAccepted = false;
  for (let i = 0; i < frames; i++) {
    now = start + 3000 * i;
    t.tick(now);
    const d = Math.min(i * 3 * velocity, route.dist);
    const expected = T.along(route, d);
    const bad = fault && fault.frame === i;
    const input = bad ? fault.at : expected;
    const [latitude, longitude] = G.unproject(...input);
    const ok = t.fix({ timestamp: now, coords: { latitude, longitude, speed, accuracy } }, now, false);
    const error = s.p ? M.distance(s.p, expected) : Infinity;
    if (!ok) {
      refused++;
      firstRefused ??= d;
      longest = Math.max(longest, ++consecutive);
    } else {
      if (bad) badAccepted = true;
      if (fault && i > fault.frame && recovery === null) recovery = (i - fault.frame) * 3;
      consecutive = 0;
    }
    maxError = Math.max(maxError, error);
    rerouted ||= s.route !== route;
  }
  return { velocity, speed, accuracy, frames, refused, longest, firstRefused, maxError,
    rerouted, badAccepted, recovery, finalDelay: consecutive, paused: s.paused, finalError: s.p ? M.distance(s.p, route.to.at) : Infinity, remaining: route.dist - s.progress };
}

let distance = 0, doors = 0, turns = 0, detour;
const clean = [], noisy = [];
for (const [a, b] of pairs) {
  const r = N.route(a, b);
  assert.ok(r && r.dist > 0);
  if (a === left) detour = r;
  const route = a === left ? '1.1 绕墙' : a + '→' + b;
  distance += r.dist;
  doors += r.stops.filter(s => s.kind === 'door').length;
  turns += r.stops.filter(s => s.kind === 'turn').length;
  for (const v of [1.25, 1.5]) for (const speed of [v, null]) for (const acc of [3, 12]) {
    clean.push({ route, ...replay(r, v, speed, acc) });
  }
}
for (const v of [1.35, 1.4, 1.5]) for (const speed of [v, null]) for (const acc of [3, 12]) {
  const frame = 4, uv = M.uv(1, T.along(detour, frame * 3 * v));
  const at18 = M.uv(1, T.along(detour, 18));
  for (const [label, at] of [
    ['wall', M.world(1, 180, uv[1])], ['other side', M.world(1, 180.8, uv[1])],
    ['wall at 18 m', M.world(1, 180, at18[1])], ['other side at 18 m', M.world(1, 180.8, at18[1])],
    ['far side', right.at]
  ]) {
    if (v === 1.5 && label.includes('18 m')) continue;
    noisy.push({ label, ...replay(detour, v, speed, acc, { frame, at }, 19) });
  }
}
function summarize(rows) {
  const sum = key => rows.reduce((n, row) => n + row[key], 0);
  return { runs: rows.length, fixes: sum('frames'), refused: sum('refused'),
    longestRefusalSeconds: 3 * Math.max(...rows.map(row => row.longest)),
    maxError: +Math.max(...rows.map(row => row.maxError)).toFixed(2),
    maxFinalError: +Math.max(...rows.map(row => row.finalError)).toFixed(2),
    recoveredWithinSeconds: rows[0].label ? Math.max(...rows.map(row => row.recovery)) : undefined,
    rerouted: sum('rerouted'), paused: sum('paused'), pendingAtEnd: rows.filter(row => row.finalDelay).length };
}
console.log('Geometry', { routes: pairs.length, meters: +distance.toFixed(2), doors, turns });
console.log('Normal GPS', summarize(clean));
console.table(clean.filter(row => row.refused).map(({ route, velocity, speed, accuracy, firstRefused, maxError }) =>
  ({ route, velocity, speed, accuracy, firstRefused, maxError: +maxError.toFixed(2) })));
console.log('One faulty frame before a turn', summarize(noisy));
// Null-speed GPS can hold the marker within 3 m in a straight line. Path length can be longer at bends.
const failures = [
  ...clean.filter(row => row.longest > 1 || row.rerouted || row.paused || row.finalDelay || row.finalError > 3),
  ...noisy.filter(row => row.recovery === null || row.recovery > 6 || row.badAccepted || row.rerouted ||
    row.paused || row.finalDelay || row.finalError > 3)
];
if (failures.length) {
  console.table(failures);
  process.exitCode = 1;
}
