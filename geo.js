// 上海国家会展中心，CP33 一层米制平面。配准参数见 docs/positioning.md。
// © OpenStreetMap contributors (ODbL) https://www.openstreetmap.org/copyright
(function () {
  'use strict';

  const origin = Object.freeze([31.1916904, 121.2974656]);
  const mapUp = 328.86; // 图上方相对真北顺时针，单位度
  const declination = -6.52; // WMM-2025，场馆原点，2026-12-26，东偏为正
  const rad = Math.PI / 180;
  const c = Math.cos(mapUp * rad), s = Math.sin(mapUp * rad);

  // WGS84 椭球在圆庭纬度处的米/度，仅用于本场馆。
  const a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f);
  const phi = origin[0] * rad, d = Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const eastPerDegree = rad * a * Math.cos(phi) / d;
  const northPerDegree = rad * a * (1 - e2) / d ** 3;

  // 由东、北投影到图上向右、向下。该正交矩阵的逆矩阵与自身相同。
  function project(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) ||
        Math.abs(lat) > 90 || Math.abs(lon) > 180) return [NaN, NaN];
    const e = (lon - origin[1]) * eastPerDegree;
    const n = (lat - origin[0]) * northPerDegree;
    return [c * e - s * n, -s * e - c * n];
  }

  function unproject(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return [NaN, NaN];
    return [origin[0] + (-s * x - c * y) / northPerDegree,
      origin[1] + (c * x - s * y) / eastPerDegree];
  }

  function turn(deg, delta) {
    return Number.isFinite(deg) ? ((deg + delta) % 360 + 360) % 360 : NaN;
  }

  window.CPGeo = Object.freeze({
    origin, mapUp, declination, project, unproject,
    bearing: degTrueNorth => turn(degTrueNorth, -mapUp),
    magneticBearing: deg => Number.isFinite(deg) && deg >= 0 ? turn(deg, declination - mapUp) : NaN,
    toTrue: degMap => turn(degMap, mapUp),
    uncertainty: 10 // 米。地图配准预留量，不包含设备读数误差。
  });
})();
