'use strict';

// 纯离线合成输入。没有现场轨迹，也不接触浏览器权限、网络或用户缓存。
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { parseArgs } = require('node:util');

const start = Date.parse('2026-12-26T11:00:00+08:00');
let now = start;
const window = {};
require('./load-event.cjs').loadEvent(window);
for (const name of ['floor', 'map', 'routing', 'geo', 'motion', 'tracker', 'direction']) {
  Function('window', 'Date', readFileSync(join(__dirname, '..', name + '.js'), 'utf8'))(
    window, { now: () => now });
}
const { MapCP: M, HallKit: K, CPGeo: geo, CPMotion, CPTracker } = window;
M.nav.init();

const hall = M.H[1];
function door(id) {
  const p = hall.portals.find(gate => gate.id === id);
  const at = M.world(hall.id, p.u, p.v + (p.inner ? 2 : -2));
  if (!M.nav.clear(at)) throw Error('门内测试点不可通行 ' + id);
  return { k: 'position', h: hall.id, name: '1.1 馆 ' + id + ' 门内', p: at, at };
}
const alongWing = [8 * hall.ca, 8 * hall.sa];
const outward = [-20 * hall.sa, 20 * hall.ca];
const admission = { from: 'normal', to: '捌A01' };
const stepsOnly = { ...admission, manual: true, noFixes: true, stride: .58, noCompass: true };
const aisle = { from: '壹A36', to: '壹A01', accuracy: 6, bias: outward };
const wrong = { walkTo: 'north', gap: [0, 30], walkSeconds: 30 };
const defaults = { from: 'hub', to: 'cos', accuracy: 4, noise95: 0, stride: .68 };
const cases = [
  { id: 'clear', accuracy: 4, noise95: 4 },
  { id: 'medium', accuracy: 12, noise95: 12 },
  { id: 'coarse', accuracy: 28, noise95: 28 },
  { id: 'weak', accuracy: 45, noise95: 45 },
  { id: 'entry', ...admission, accuracy: 8, noise95: 8 },
  { id: 'reentry', ...admission, accuracy: 8, noise95: 8, gap: [12, 42] },
  { id: 'cross', from: '壹A01', to: '贰A01', accuracy: 8, noise95: 8 },
  { id: 'still', staticSeconds: 90, accuracy: 12, noise95: 12, correlation: .85 },
  { id: 'short', gap: [12, 42] },
  { id: 'long', gap: [12, 180] },
  { id: 'stride', gap: [12, 102], stride: .50 },
  { id: 'wrong', ...wrong },
  { id: 'blind', ...wrong, noCompass: true },
  { id: 'steps', ...stepsOnly },
  { id: 'doors', ...stepsOnly, checkDoors: true },
  { id: 'wing8', from: door(1), to: door(2), staticSeconds: 30, accuracy: 8, bias: alongWing },
  { id: 'outer20', from: door(16), to: 'cos', staticSeconds: 30, accuracy: 6, bias: outward },
  { id: 'aisle20', ...aisle },
  { id: 'manual20', ...aisle, manual: true }
];
const seeds = [3301, 3302, 3303];
const cadence = 1.8;
const frameMs = 50;

// 用二维正态分布的径向 95 分位指定噪声，独立于设备自报 accuracy。
function makeNoise(seed, radius, rho) {
  let previous;
  function uniform() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return (seed + .5) / 2 ** 32;
  }
  return () => {
    const r = radius * Math.sqrt(Math.log(uniform()) / Math.log(.05));
    const a = 2 * Math.PI * uniform();
    const sample = [r * Math.cos(a), r * Math.sin(a)];
    if (previous && rho) {
      for (let i = 0; i < 2; i++) sample[i] = rho * previous[i] + Math.sqrt(1 - rho ** 2) * sample[i];
    }
    previous = sample;
    return sample;
  };
}

// 固定初始路径并独立插值。即使 tracker 选择了新的路径，真值也不能跟着它走。
function pose(path, d) {
  let i = 1;
  d = Math.min(d, path.dist);
  while (i < path.points.length - 1 && path.lens[i] < d) i++;
  const [x, y] = path.points[i - 1];
  const dx = path.points[i][0] - x, dy = path.points[i][1] - y;
  const t = Math.min(1, (d - path.lens[i - 1]) / Math.hypot(dx, dy));
  return { p: [x + t * dx, y + t * dy], direction: Math.atan2(dx, -dy) * 180 / Math.PI };
}

function run(options, seed) {
  now = start;
  const { from, to, walkTo, stride, gap, accuracy, bias = [0, 0],
    noise95, correlation = 0, staticSeconds, manual, noFixes, checkDoors, noCompass } = options;
  const route = M.nav.route(from, to);
  const truth = walkTo ? M.nav.route(from, walkTo) : route;
  if (!route || !truth) throw Error('无法复演路线 ' + options.id);
  const speed = stride * cadence;
  const walkSeconds = staticSeconds ? 0 : options.walkSeconds ?? truth.dist / speed;
  const duration = staticSeconds || Math.ceil(walkSeconds) + 12;
  const noise = makeNoise(seed, noise95, correlation);
  const tracker = CPTracker.create(M, K, geo);
  const detector = CPMotion.create();
  const bearings = window.CPDirection.create(geo, M.nav);
  const s = tracker.state;
  tracker.useRoute(route, now);
  if (manual && !tracker.manual(route.from, now)) throw Error('起点校准失败');
  const trace = [];
  let steps = 0, moved = 0, corrections = 0, lastP, nearMax = null, recovery = null;
  let fresh = false, arrival = null, lastD = -1;
  for (let ms = 0; ms <= duration * 1000; ms += frameMs) {
    now = start + ms;
    const sec = ms / 1000, moving = sec < walkSeconds;
    const d = speed * Math.min(sec, walkSeconds);
    const { p, direction } = pose(truth, d);
    const targetDistance = M.distance(p, route.to.at);
    const inGap = !!gap && sec > gap[0] && sec < gap[1];
    let raw = null, accepted = null;
    if (ms % 1500 === 0) tracker.tick(now);
    // 断讯期间也推进随机数，使 entry / reentry 恢复后的观测相同。
    const drift = ms % 3000 === 0 ? noise() : null;
    if (drift && !noFixes && !inGap) {
      raw = p.map((v, i) => v + bias[i] + drift[i]);
      const [latitude, longitude] = geo.unproject(...raw);
      const measurement = { timestamp: now, coords: { latitude, longitude, accuracy,
        speed: moving ? speed : 0, heading: moving ? geo.toTrue(direction) : null } };
      accepted = tracker.fix(measurement, now, detector.still(now));
      fresh = accepted && s.lastFix?.at === now;
      if (accepted) {
        bearings.fix(measurement, now, detector.heading(now), detector.still(now));
        const value = tracker.takeStride();
        if (value) detector.calibrate(value);
      } else if (s.reason) bearings.reset();
    }
    const arrivedByFix = s.arrived;
    if (checkDoors) {
      const index = route.stops.findIndex(q => q.kind === 'door' && lastD < q.d && q.d <= d);
      if (index >= 0) {
        if (!tracker.atDoor(index, now)) throw Error('门号校准失败');
        bearings.reset(); detector.reset();
        corrections++;
      }
    }
    lastD = d;
    if (!noCompass && ms % 200 === 0) detector.orientation({
      webkitCompassHeading: (geo.toTrue(direction) - geo.declination + 360) % 360,
      webkitCompassAccuracy: 6 }, now);
    const z = moving ? 1.5 * Math.sin(2 * Math.PI * cadence * sec) : 0;
    const step = detector.motion({ acceleration: { x: 0, y: 0, z },
      accelerationIncludingGravity: { x: 0, y: 0, z: 9.80665 + z } }, now);
    if (step && s.running) {
      steps++;
      tracker.step(bearings.correctStep(step));
    }
    if (s.near) nearMax = Math.max(nearMax || 0, targetDistance);
    if (s.arrived) {
      arrival = { sec, targetDistance, cause: arrivedByFix ? 'fix' : 'estimate',
        early: targetDistance > 5 || (!walkTo && route.dist - d > 6) };
    }
    if (ms % 1000 === 0 || s.arrived) {
      if (s.p && lastP) moved += M.distance(s.p, lastP);
      lastP = s.p?.slice();
      const error = s.p ? M.distance(p, s.p) : null;
      if (!p.every(Number.isFinite) || (s.p && !Number.isFinite(error))) {
        throw Error(options.id + ' 在第 ' + sec + ' 秒产生了无效坐标');
      }
      // A held marker is the last known point. Keep its error as the person
      // walks away, but never count it as a live fix or a recovery.
      const trusted = !!(fresh && !s.paused && !s.holding && !s.lost && now - s.lastFix.at <= 8500);
      if (gap && sec >= gap[1] && recovery == null && accepted && trusted && error != null && error <= 10) {
        recovery = sec - gap[1];
      }
      trace.push({ sec, moving, truth: p, targetDistance, raw, accepted, estimate: lastP ?? null, error,
        wrongHall: s.p ? M.hallAt(...p) !== M.hallAt(...s.p) : null, trusted, source: s.source,
        paused: s.paused, holding: s.holding, caution: s.caution, reason: s.reason, near: s.near, gap: inGap });
    }
    if (s.arrived) break; // 页面也会结束导航。结束后的秒数单列，不能伪造定位。
  }
  return { seed, trace, arrival, nearMax, recovery, steps, corrections, duration,
    finalError: trace.at(-1).error,
    stationaryTravel: staticSeconds && lastP ? moved : null, distance: route.dist };
}

function summarize(trace) {
  const errors = trace.map(q => q.error).filter(Number.isFinite).sort((a, b) => a - b);
  const quantile = p => errors[Math.ceil(errors.length * p) - 1] ?? null;
  const pct = fn => 100 * trace.filter(fn).length / trace.length;
  const pauses = {};
  for (const q of trace) if (q.paused) pauses[q.reason] = (pauses[q.reason] || 0) + 1;
  return { samples: trace.length, missing: trace.length - errors.length,
    fixes: trace.filter(q => q.raw).length, accepted: trace.filter(q => q.accepted).length,
    wrongHall: trace.filter(q => q.wrongHall).length,
    trustedPct: pct(q => q.trusted),
    usable10Pct: pct(q => !q.paused && !q.holding && q.error != null && q.error <= 10),
    holdingPct: pct(q => q.holding), cautionPct: pct(q => q.caution),
    pausedPct: pct(q => q.paused), pauses, median: quantile(.5), p95: quantile(.95), max: quantile(1) };
}

function replay(id) {
  const scenarios = cases.filter(q => !id || q.id === id);
  if (!scenarios.length) throw Error('未找到场景 ' + id);
  return scenarios.map(scenario => {
    const spec = { ...defaults, ...scenario };
    const walks = (spec.noise95 ? seeds : [seeds[0]]).map(seed => run(spec, seed));
    const trace = walks.flatMap(w => w.trace);
    const { id: name, from, to, ...inputs } = spec;
    return { id: name, inputs: { from: from.name || from, to: to.name || to, ...inputs }, ...summarize(trace),
      gap: spec.gap ? summarize(trace.filter(q => q.gap)) : undefined,
      walking: !spec.staticSeconds ? summarize(trace.filter(q => q.moving)) : undefined,
      runs: walks.map(({ trace, ...walk }) => ({ ...walk,
        remainingSeconds: walk.duration - trace.at(-1).sec, trace: id ? trace : undefined })) };
  });
}

if (require.main === module) {
  const { values } = parseArgs({ options: { trace: { type: 'string' } } });
  const output = { synthetic: true, start, cadence, frameMs, scenarios: replay(values.trace) };
  console.log(JSON.stringify(output, (_, x) => typeof x === 'number' ? +x.toFixed(3) : x, 2));
}
module.exports = { replay, pose, makeNoise };
