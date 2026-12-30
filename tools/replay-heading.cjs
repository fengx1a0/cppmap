'use strict';

// 仅模拟方向估计器。路线只生成真值，定位筛选器不接收计划路线或步数。
const { readFileSync } = require('node:fs');
const { pose, makeNoise } = require('./replay-position.cjs');
const window = {};
require('./load-event.cjs').loadEvent(window);
for (const name of ['floor', 'map', 'routing', 'geo', 'motion', 'tracker', 'direction']) {
  Function('window', readFileSync(require.resolve('../' + name + '.js'), 'utf8'))(window);
}
const { MapCP: map, HallKit, CPGeo: geo, CPMotion, CPDirection, CPTracker } = window;
map.nav.init();
const route = map.nav.route('normal', '捌A01');
const seeds = [3301, 3302, 3303, 3304, 3305], speed = .68 * 1.8, stop = 69;
const start = Date.parse('2026-12-26T11:00:00+08:00');
const methods = ['delta3s', 'device', 'compass', 'positions', 'positionsCompass', 'fused', 'withMotion'];
const windows = [
  { phase: 'turn', fromSec: 25, toSec: 31, biasDeg: 0 },
  { phase: 'bias', fromSec: 36, toSec: 54, biasDeg: 65 },
  { phase: 'burst', fromSec: 60, toSec: 63, biasDeg: 115 }
];

function run(seed) {
  // 4 米为二维位置噪声的径向 95 分位。角噪声各取一个分量，标准差约 6.54°、2.04°。
  const noise = makeNoise(seed, 4), courseNoise = makeNoise(seed + 100, 16);
  const compassNoise = makeNoise(seed + 200, 5);
  const detector = CPMotion.create(), motion = CPMotion.create();
  const positions = CPDirection.create(geo, map.nav), positionsCompass = CPDirection.create(geo, map.nav);
  const fused = CPDirection.create(geo, map.nav);
  const gyro = CPDirection.create(geo, map.nav), noSpeed = CPDirection.create(geo, map.nav);
  const withoutCourse = CPTracker.create(map, HallKit, geo);
  const tracker = CPTracker.create(map, HallKit, geo);
  const rows = [];
  let previous, previousAngle, delta3s = null, device = null;
  for (let ms = 0; ms < (stop + 12) * 1000; ms += 200) {
    const t = ms / 1000, now = start + ms;
    const { p, direction } = pose(route, Math.min(t, stop) * speed);
    const segment = windows.find(w => t >= w.fromSec && t < w.toSec);
    const offset = segment?.biasDeg ?? 0;
    const orientation = {
      webkitCompassHeading: (geo.toTrue(direction + offset + compassNoise()[0]) - geo.declination + 360) % 360,
      webkitCompassAccuracy: 6
    };
    // 额外组模拟 50 Hz 手持角速度和步行起伏。两组磁扰、罗盘和定位输入完全相同。
    const turn = previousAngle == null ? 0 : ((direction - previousAngle + 540) % 360 - 180) * 5;
    previousAngle = direction;
    for (let i = 0; i < 10; i++) {
      const time = t - (9 - i) * .02;
      const z = 9.80665 + (time < stop ? 1.5 : .018) * Math.sin(2 * Math.PI * 1.8 * time);
      motion.motion({ accelerationIncludingGravity: { x: 0, y: 0, z },
        rotationRate: { alpha: turn + Math.sin(time), beta: 1, gamma: .5 } }, now - (9 - i) * 20);
    }
    motion.orientation(orientation, now);
    detector.orientation(orientation, now);
    const sample = detector.heading(now);
    if (ms % 3000 === 0) {
      const jitter = noise(), raw = p.map((v, i) => v + jitter[i]);
      const [latitude, longitude] = geo.unproject(...raw);
      const coords = { latitude, longitude, accuracy: 4, heading: null, speed: null };
      // 每五笔缺一笔，五轮错开缺测。系统航向与差分保持到下笔回调，缺测即清空。
      const angle = geo.toTrue(direction + courseNoise()[0]);
      const heading = t < stop && t / 3 % 5 !== seed % 5 ? angle : null;
      device = heading === null ? null : geo.bearing(heading);
      if (previous) delta3s = Math.atan2(raw[0] - previous[0], previous[1] - raw[1]) * 180 / Math.PI;
      previous = raw;
      const bare = { timestamp: now, coords };
      if (withoutCourse.fix(bare, now)) {
        positions.fix(bare, now);
        positionsCompass.fix(bare, now, sample);
        noSpeed.fix(bare, now, null, motion.still(now));
      } else {
        positions.reset();
        positionsCompass.reset();
        noSpeed.reset();
      }
      const fix = { timestamp: now, coords: { ...coords, speed: t < stop ? speed : 0, heading } };
      if (tracker.fix(fix, now)) {
        fused.fix(fix, now, sample);
        gyro.fix(fix, now, motion.heading(now), motion.still(now));
      } else {
        fused.reset();
        gyro.reset();
      }
    }
    const result = fused.read(now, sample);
    rows.push({ phase: t >= stop ? 'stopped' : segment?.phase, direction, delta3s, device,
      withMotion: gyro.read(now, motion.heading(now), motion.still(now))?.angle,
      noSpeed: noSpeed.read(now, null, motion.still(now))?.angle,
      compass: sample.confidence >= .52 ? geo.magneticBearing(sample.heading) : null,
      positions: positions.read(now)?.angle, positionsCompass: positionsCompass.read(now, sample)?.angle,
      fused: result?.angle, course: result?.kind === 'course' ? result.angle : null });
  }
  return rows;
}

function stats(rows, key) {
  const errors = rows.filter(r => Number.isFinite(r[key]))
    .map(r => Math.abs((r[key] - r.direction + 540) % 360 - 180)).sort((a, b) => a - b);
  const pct = n => 100 * n / rows.length;
  const quantile = p => errors[Math.ceil(p * errors.length) - 1] ?? null;
  return { availablePct: pct(errors.length), usable30Pct: pct(errors.filter(e => e <= 30).length),
    medianDeg: quantile(.5), p95Deg: quantile(.95) };
}

function replay() {
  const rows = seeds.flatMap(run);
  const walking = rows.filter(r => r.phase !== 'stopped'), stopped = rows.filter(r => r.phase === 'stopped');
  const groups = ['walking', ...windows.map(w => w.phase)].map(phase => {
    const subset = phase === 'walking' ? walking : walking.filter(r => r.phase === phase);
    return { phase, samples: subset.length, ...Object.fromEntries(methods.map(k => [k, stats(subset, k)])) };
  });
  // 停步后手机仍有朝向，此时没有行进方向真值。只数仍报出航向的时点。
  const count = key => stopped.filter(r => Number.isFinite(r[key])).length;
  return { synthetic: true, seeds, speed, stopSec: stop, windows,
    metrics: '每 200 毫秒取样。覆盖率与误差不超过 30° 的可用率均将缺测计入分母，误差分位只计有方向时点。停步后只数行进航向。',
    groups, stopped: { samples: stopped.length,
    delta3s: count('delta3s'), device: count('device'), positions: count('positions'),
    noSpeedWithMotion: count('noSpeed'), fused: count('course') },
    limits: '只测方向模块，假设手机朝向行进方向，速度可知时无误差。withMotion 使用合成步态和低噪声角速度。共用地图与配准，未验证现场精度。' };
}

if (require.main === module) {
  console.log(JSON.stringify(replay(), (_, x) => typeof x === 'number' ? +x.toFixed(2) : x, 2));
}
module.exports = { replay };
