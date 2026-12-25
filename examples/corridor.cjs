'use strict';

// 虚构的开阔正方形。没有墙、单行道或真实出入口，禁止用于现场导航。
const mid = 256, n = mid * 2 + 1;
const grid = { mid, n, unit: 1, pass: new Uint8Array(n * n).fill(1) };
const origin = { id: 'origin', name: '起点', k: 'marker', at: [0, 0] };
const finish = { id: 'finish', name: '终点', k: 'marker', at: [40, 0] };
const far = { id: 'far', name: '远端标记', k: 'marker', at: [80, 0] };

function clear(p, margin = 0) {
  return Array.isArray(p) && p.length === 2 &&
    p.every(v => Number.isFinite(v) && Math.abs(v) + margin <= mid);
}

// 仅在这个无障碍的凸区域内才能只检验两个端点。
const straight = (a, b, margin = 0) => clear(a, margin) && clear(b, margin);
function route(from, to, preference) {
  const a = from?.at, b = to?.at;
  if (!straight(a, b)) return null;
  const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!dist) return null;
  const stops = [{ kind: 'start', p: a, d: 0, label: from.name }];
  // 走廊正中有一块模拟门牌，供双向手动校准测试。
  if (a[1] === 0 && b[1] === 0 && (a[0] - 20) * (b[0] - 20) < 0) {
    stops.push({ kind: 'door', p: [20, 0], d: Math.abs(20 - a[0]), label: '模拟门牌' });
  }
  stops.push({ kind: 'end', p: b, d: dist, label: to.name });
  return { from, to, preference, points: [a, b], lens: [0, dist], dist, stops };
}

const M = {
  nav: {
    footprint: () => grid,
    nearest: p => clear(p) ? p : null,
    clear, straight, validLeg: straight, route,
    restricted: () => false,
    location: (x, y) => `模拟场地 (${x.toFixed(1)}, ${y.toFixed(1)})`
  }
};
const K = { zoneAt: (x, y) => clear([x, y]) ? 1 : 0 };
module.exports = { M, K, origin, finish, far };
