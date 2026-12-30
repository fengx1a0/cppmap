const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const window = {};
require('../tools/load-event.cjs').loadEvent(window);
for (const file of ['floor.js', 'map.js', 'routing.js', 'geo.js']) {
  Function('window', readFileSync(join(__dirname, '..', file), 'utf8'))(window);
}
const { CPGeo: geo, MapCP: map } = window;
const near = (a, b, epsilon) => assert.ok(Math.abs(a - b) <= epsilon, [a, b].join(' ≈ '));

test('中央广场为原点，一层场馆和寻路点来回转换保持平面米坐标', () => {
  assert.deepEqual(geo.project(...geo.origin), [0, 0]);
  assert.deepEqual(geo.unproject(0, 0), geo.origin);
  for (const { at } of Object.values(map.index)) {
    const [x, y] = geo.project(...geo.unproject(...at));
    near(x, at[0], 1e-6);
    near(y, at[1], 1e-6);
  }
  for (const hall of map.H.slice(1)) {
    const ll = geo.unproject(...hall.center);
    assert.equal(map.hallAt(...geo.project(...ll)), hall.id);
  }
});

test('从圆庭沿真北和顺时针各方向走 500 米，位置与投影方位一致', () => {
  // GeographicLib 2.1 Geodesic.WGS84.Direct(31.1916904, 121.2974656, azimuth, 500)
  const targets = [
    [0, 31.196200072197477, 121.2974656],
    [45, 31.194879166655856, 121.30117512976811],
    [90, 31.191690293079702, 121.30271149140152],
    [180, 31.18718072463867, 121.2974656],
    [270, 31.191690293079702, 121.29221970859847],
    [315, 31.194879166655856, 121.29375607023188]
  ];
  for (const [azimuth, lat, lon] of targets) {
    const [x, y] = geo.project(lat, lon);
    const angle = geo.bearing(azimuth) * Math.PI / 180;
    assert.ok(Math.hypot(x - 500 * Math.sin(angle), y + 500 * Math.cos(angle)) < .02);
  }
  near(geo.bearing(0), 31.14, 1e-9);
  near(geo.toTrue(0), 328.86, 1e-9);
  near(geo.bearing(58.86), 90, 1e-9);
  near(geo.bearing(-31.14), 0, 1e-9);
  near(geo.toTrue(720 + 31.14), 0, 1e-9);
  for (let d = 0; d < 360; d++) {
    near(geo.toTrue(geo.bearing(d)), d, 1e-9);
    near(geo.bearing(geo.toTrue(d)), d, 1e-9);
  }
});

test('iPhone 磁北方位只补偿一次上海磁偏角', () => {
  near(geo.magneticBearing(0), 24.62, 1e-9);
  near(geo.magneticBearing(6.52), geo.bearing(0), 1e-9);
  near(geo.magneticBearing(335.38), 0, 1e-9);
  for (const value of [-1, NaN, null, '0']) assert.ok(Number.isNaN(geo.magneticBearing(value)));
});

test('未参与拟合的车道中点、虹馆和地铁站分别落在对应轴线附近', () => {
  // © OpenStreetMap contributors, ODbL. 节点和用途见 docs/positioning.md。
  const mid = (a, b) => geo.project((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  const west = mid([31.1903454, 121.2950628], [31.1905008, 121.2949534]);
  const east = mid([31.1930977, 121.2999773], [31.1929419, 121.3000871]);
  const south = mid([31.1900358, 121.2987614], [31.1899371, 121.298575]);
  for (const [x, y] of [west, east]) near(y, 0, 1);
  near(south[0], 0, 1);
  assert.ok(west[0] < -270 && east[0] > 280 && south[1] > 220);
  const theatre = geo.project(31.1927939, 121.2998954);
  const metro = geo.project(31.1911622, 121.2965478);
  assert.ok(theatre[0] > 250 && Math.abs(theatre[1]) < 20);
  assert.ok(metro[0] < -100 && Math.abs(metro[1]) < 10);
  const roof = geo.project(31.19169421, 121.29751690);
  assert.ok(Math.hypot(...roof) > 4 && Math.hypot(...roof) < geo.uncertainty);
});

test('无效位置和角度不会变成圆庭或朝北，远处读数不会被夹到场馆边缘', () => {
  for (const invalid of [null, undefined, NaN, Infinity, '0']) {
    assert.ok(geo.project(invalid, 0).every(Number.isNaN));
    assert.ok(geo.unproject(0, invalid).every(Number.isNaN));
    assert.ok(Number.isNaN(geo.bearing(invalid)));
    assert.ok(Number.isNaN(geo.toTrue(invalid)));
  }
  assert.ok(geo.project(121, 31).every(Number.isNaN));
  assert.ok(geo.project(31, -181).every(Number.isNaN));
  assert.ok(Math.hypot(...geo.project(31.1, 121.3)) > 10000);
});
