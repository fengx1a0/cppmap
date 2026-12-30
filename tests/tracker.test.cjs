// 合成系统定位和设备事件，使用实际路网。所有时间固定，不访问浏览器或设备。
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const start = Date.parse('2026-12-26T11:00:00+08:00');
let now = start;
beforeEach(() => { now = start; });
const window = {};
require('../tools/load-event.cjs').loadEvent(window);
for (const file of ['floor', 'map', 'routing', 'geo', 'motion', 'tracker']) {
  const source = readFileSync(join(__dirname, '..', file + '.js'), 'utf8');
  Function('window', 'Date', source)(window, { now: () => now });
}
const { MapCP: M, HallKit: K, CPGeo: geo, CPMotion, CPTracker: T } = window;
const N = M.nav;
N.init();
const create = () => T.create(M, K, geo);
const near = (a, b, tolerance = 1e-5) => assert.ok(Math.abs(a - b) <= tolerance, a + ' ≈ ' + b);
const atPoint = (a, b) => near(M.distance(a, b), 0);
const point = at => ({ k: 'position', at, p: at, name: '测试点', h: M.hallAt(...at) || 0 });
const path = (a = [0, 0], b = [30, 0]) => N.route(point(a), point(b));

function begin(route = path()) {
  assert.ok(route);
  const tracker = create();
  tracker.useRoute(route, now);
  return tracker;
}
function reading(p, accuracy = 3, timestamp = now, extra = {}) {
  const [latitude, longitude] = geo.unproject(...p);
  return { timestamp, coords: { latitude, longitude, accuracy, ...extra } };
}
function fix(t, p, delay = 2000, accuracy = 3) {
  now += delay;
  return t.fix(reading(p, accuracy), now);
}
function walk(t, mapDirection = 90, meters = .7) {
  now += 500;
  const heading = mapDirection == null ? null : (geo.toTrue(mapDirection) - geo.declination + 360) % 360;
  return t.step({ at: now, meters, heading, confidence: heading == null ? 0 : .95 });
}
function checkRoute(r) {
  assert.ok(r);
  for (let i = 1; i < r.points.length; i++) {
    const a = r.points[i - 1], b = r.points[i];
    assert.ok(N.validLeg(a, b));
    assert.ok(N.straight(a, b, .21));
  }
}

test('未定位或拒绝定位时不把路线起点当作当前位置，手动确认后才可推算', () => {
  const t = begin();
  for (const reason of ['timeout', 'denied']) {
    t.lose(reason);
    t.tick(now += 10000);
    assert.equal(walk(t), false);
    assert.equal(t.state.p, null);
    assert.equal(t.state.progress, 0);
  }
  assert.equal(t.manual(t.state.route.from, now), true);
  assert.equal(t.state.source, 'manual');
  t.tick(now += 10000);
  atPoint(t.state.p, [0, 0]);
  assert.equal(walk(t), true);
  near(t.state.progress, .7);
  assert.equal(t.state.source, 'steps');
  assert.equal(t.state.lastFix, null);
});

test('无效、过期、乱序或低精度读数不能覆盖最后一次精确定位', () => {
  const t = begin();
  assert.ok(fix(t, [10, 0]));
  const original = structuredClone(t.state.lastFix);
  now += 3000;
  for (const bad of [null, {}, reading([25, 0], 3, NaN), reading([25, 0], 3, now + 5000),
    reading([25, 0], 3, now - 15000), reading([25, 0], 3, original.at),
    reading([25, 0], 3, original.at - 100), reading([25, 0], NaN), reading([25, 0], 0),
    reading([25, 0], 3, now, { latitude: null }), reading([25, 0], 3, now, { longitude: 181 }),
    reading([25, 0], 80)]) {
    assert.equal(t.fix(bad, now), false);
    assert.deepEqual(t.state.lastFix, original);
    atPoint(t.state.p, [10, 0]);
  }
  assert.equal(t.state.arrived, false);
  assert.ok(fix(t, [12, 0]));
  atPoint(t.state.lastFix.p, [12, 0]);
});

test('恢复时校验缓存，旧锚点只显示，更新较晚的过时回调不能倒退时间', () => {
  const saved = { at: now - 2000, p: [12, 0], accuracy: 3 };
  const t = create();
  for (const bad of [{ at: now + 1 }, { at: now - 900001 }, { accuracy: 0 }, { accuracy: 30 },
    { p: [NaN, 0] }, { p: [1000, 0] }, { p: [1] }]) {
    assert.equal(t.restore({ ...saved, ...bad }, now), false);
    assert.equal(t.state.p, null);
  }
  assert.ok(t.restore(saved, now));
  t.useRoute(path(), now);
  assert.equal(t.state.source, 'last');
  atPoint(t.state.p, saved.p);
  assert.equal(t.fix(reading([2, 0], 3, saved.at - 5000), now), false);
  assert.deepEqual(t.state.lastFix, saved);
  const older = create();
  assert.ok(older.restore({ ...saved, at: now - 60000 }, now));
  older.useRoute(path(), now);
  assert.ok(older.state.paused);
  assert.equal(walk(older), false);
  assert.ok(fix(older, [21, 0]));
  assert.equal(older.state.paused, false);
  atPoint(older.state.p, [21, 0]);
});

test('短时断讯下重复百米飞点不能自证，确实有时间走到的新位置可重新接入', () => {
  const t = begin(path([0, 0], [130, 0]));
  assert.ok(fix(t, [0, 0]));
  assert.equal(fix(t, [0, 0], 1000, 60), false);
  assert.equal(fix(t, [100, 0], 1000), false);
  atPoint(t.state.p, [0, 0]);
  atPoint(t.state.lastFix.p, [0, 0]);
  assert.equal(fix(t, [100, 0]),false);
  atPoint(t.state.lastFix.p, [0, 0]);
  assert.ok(fix(t, [100, 0],50000));
  atPoint(t.state.p, [100, 0]);
  assert.equal(t.state.source, 'gps');
  assert.equal(t.state.paused, false);
});

test('手动确认不会永久偏移后续系统定位，也不会改变精确定位缓存', () => {
  const t = begin();
  assert.ok(fix(t, [15, 0]));
  assert.ok(t.manual(t.state.route.from, now += 1200));
  atPoint(t.state.lastFix.p, [15, 0]);
  atPoint(t.state.p, [0, 0]);
  fix(t, [45, 0], 30000);
  assert.ok(fix(t, [45, 0]));
  atPoint(t.state.lastFix.p, [45, 0]);
  atPoint(t.state.p, [45, 0]);
  assert.equal(t.state.arrived, false);
});

test('系统真北方位与 Safari 磁北方位对齐，失去定位后只累计已检测的步长', () => {
  const t = begin(), detector = CPMotion.create();
  assert.ok(t.fix(reading([0, 0], 3, now, { heading: 58.86, speed: 1.1 }), now));
  near(t.state.heading, 90);
  const radius = t.state.radius, cached = structuredClone(t.state.lastFix);
  t.tick(now += 10000);
  assert.equal(t.state.source, 'last');
  let meters = 0;
  for (let i = 0; i < 400; i++) {
    now += 20;
    detector.orientation({ webkitCompassHeading: 65.38, webkitCompassAccuracy: 6 }, now);
    const z = 9.80665 + 1.5 * Math.sin(4 * Math.PI * i / 50);
    const step = detector.motion({ accelerationIncludingGravity: { x: 0, y: 0, z } }, now);
    if (!step) continue;
    assert.ok(t.step(step));
    meters += step.meters;
    near(t.state.heading, 90);
  }
  assert.ok(meters > 8);
  assert.equal(t.state.source, 'steps');
  assert.ok(t.state.radius > radius);
  assert.deepEqual(t.state.lastFix, cached);
  t.tick(now += 10000);
  near(t.state.progress, meters);
  atPoint(t.state.p, [meters, 0]);
  assert.ok(fix(t, [14, 0]));
  assert.equal(t.state.source, 'gps');
  atPoint(t.state.p, [14, 0]);
  assert.equal(t.state.lost, false);
  near(t.state.radius, radius);
});

test('没有可靠朝向时标记推算不确定，长距离或长时间中断会暂停', () => {
  const t = begin(N.route('hub', 'north'));
  assert.ok(t.manual(M.hub, now));
  assert.ok(walk(t, null));
  assert.ok(t.state.uncertain);
  for (let i = 0; i < 260 && !t.state.paused; i++) walk(t, null);
  assert.ok(t.state.paused);
  assert.ok(t.state.progress < t.state.route.dist);
  assert.equal(t.state.arrived, false);
  assert.equal(t.state.lastFix, null);
  assert.ok(fix(t, [0, -20]));
  assert.ok(walk(t, 0));
  const before = t.state.progress;
  t.tick(now += 50000);
  assert.ok(t.state.paused);
  assert.equal(walk(t, 0), false);
  near(t.state.progress, before);
});

test('步长校准需要足够的实测步数和两个精确定位点，每次校准只消费一次', () => {
  const t = begin();
  assert.ok(fix(t, [0, 0]));
  for (let i = 0; i < 30; i++) assert.ok(walk(t));
  assert.equal(t.takeStride(), null);
  assert.ok(fix(t, [21, 0]));
  near(t.takeStride(), .7);
  assert.equal(t.takeStride(), null);
});

test('偏离路线时从临时坐标重算，保留目标与偏好，当前位置不进入点位库', () => {
  const pref = N.WIDE | N.MAIN, original = N.route('hub', 'north', pref);
  const keys = Object.keys(M.index), count = M.points.length;
  const t = begin(original);
  assert.ok(fix(t, [25, 10]));
  const r = t.state.route;
  assert.notEqual(r, original);
  assert.equal(r.preference, pref);
  assert.equal(r.to, original.to);
  assert.equal(r.from.k, 'position');
  atPoint(r.from.at, [25, 10]);
  atPoint(r.points[0], t.state.p);
  checkRoute(r);
  assert.equal(t.state.progress, 0);
  assert.equal(original.from, M.hub);
  assert.deepEqual(Object.keys(M.index), keys);
  assert.equal(M.points.length, count);
  assert.ok(!Object.values(M.index).includes(r.from));
});

test('全部公开点位均可在原分区内确认起点', () => {
  for (const { id, at } of Object.values(M.index)) {
    const p = T.floorPoint(M, K, at.slice(0, 2), 3);
    assert.ok(p && N.clear(p) && N.nearest(p), id);
    assert.ok(M.distance(at, p) <= 3 && N.validLeg(at, p), id);
    assert.equal(K.zoneAt(...p), K.zoneAt(...at), id);
  }
});

test('障碍物上的临时点仅吸附到附近可用通道，场外读数不能吸附进场或报到达', () => {
  const post = [113, 13.4], q = T.floorPoint(M, K, post, 3);
  assert.equal(N.clear(post), false);
  assert.ok(q && N.clear(q) && N.nearest(q));
  assert.ok(M.distance(post, q) <= 3);
  assert.equal(K.zoneAt(...q), K.zoneAt(...post));
  for (const outside of [[306, 0], [500, 0], [0, -10000]]) {
    assert.equal(T.floorPoint(M, K, outside, 9), null);
    const t = begin(path([280, 0], [303, 0]));
    assert.ok(fix(t, [299, 0]));
    assert.equal(fix(t, outside), false);
    assert.equal(fix(t, outside), false);
    assert.ok(t.state.paused);
    assert.equal(t.state.reason, 'outside');
    assert.equal(t.state.arrived, false);
    assert.equal(walk(t), false);
    assert.ok(fix(t, [292, 0]));
    assert.equal(t.state.paused, false);
    atPoint(t.state.p, [292, 0]);
  }
});

test('隔墙两侧仅相距 1.2 米，定位仍需从本侧绕行，不能投到另一侧终点', () => {
  const a = M.world(1, 179.4, 9.54), b = M.world(1, 180.6, 9.54);
  assert.ok(N.clear(a) && N.clear(b));
  assert.equal(N.straight(a, b, .21), false);
  near(M.distance(a, b), 1.2);
  const t = begin(path(M.world(1, 191, 9.54), b));
  assert.ok(fix(t, a));
  assert.ok(fix(t, a));
  atPoint(t.state.p, a);
  assert.ok(t.state.route.dist - t.state.progress > 35);
  checkRoute(t.state.route);
  assert.equal(t.state.arrived, false);
  assert.equal(t.state.near, false);
});

function gateSide(id, meters) {
  const d = M.H[7].portals.find(gate => gate.id === id);
  return M.world(7, d.u - d.dv * meters, d.v + d.du * meters);
}

test('7.1 馆外定位不能向馆内规划，馆内临时起点出馆只能走 01 门', () => {
  const target = M.index['WC-7.1-0-1'];
  assert.equal(N.route('hub', target), null);
  const t = begin(N.route('normal', target));
  assert.ok(fix(t, [0, 0]));
  assert.equal(t.state.reason, 'restricted');
  assert.ok(t.state.paused);
  assert.equal(walk(t), false);
  const out = begin(N.route('hub', 'north'));
  assert.ok(fix(out, gateSide(2, 1.2)));
  const r = out.state.route;
  assert.ok(r.exitsSeven);
  assert.deepEqual(r.stops.filter(s => s.hall === 7).map(s => s.gate.id), [1]);
  checkRoute(r);
});

test('7.1 非出口门两次异侧读数不能代替从 01 门实际绕行', () => {
  const a = gateSide(2, 1.2), b = gateSide(2, -1.2);
  for (const [from, to] of [[a, b], [b, a]]) {
    assert.equal(N.validLeg(from, to), false);
    const t = begin(N.route('normal', 'hub'));
    assert.ok(fix(t, from));
    assert.equal(fix(t, to), false);
    atPoint(t.state.p, from);
    assert.equal(fix(t, to),false);
    atPoint(t.state.p, from);
    assert.ok(fix(t, from));
    assert.equal(t.state.route.exitsSeven, N.inSeven(from));
    checkRoute(t.state.route);
  }
});

test('7.1 的 01 门允许按实测步数出馆，反向步数不能推回馆内', () => {
  const t = begin(path(gateSide(1, 3), gateSide(1, -3)));
  assert.ok(t.manual(t.state.route.from, now));
  for (let i = 0; i < 6; i++) assert.ok(walk(t, 45));
  assert.ok(!N.inSeven(t.state.p));
  for (let i = 0; i < 8; i++) {
    walk(t, 225);
    assert.ok(!N.inSeven(t.state.p));
  }
  assert.ok(t.state.paused);
  assert.equal(t.state.reason, 'restricted');
  assert.equal(t.state.arrived, false);
});

test('门号校准只能使用当前路线上的门，校准后拒绝早于确认的旧定位', () => {
  const r = N.route('normal', '贰T69'), t = begin(r);
  const i = r.stops.findIndex(s => s.hall === 7 && s.gate.id === 1);
  for (const invalid of [-1, 0, 1.5, String(i), r.stops.length - 1, r.stops.length]) {
    assert.equal(t.atDoor(invalid, now), false);
    assert.equal(t.state.p, null);
  }
  assert.ok(t.atDoor(i, now));
  assert.equal(t.state.source, 'manual');
  assert.equal(t.state.lastFix, null);
  assert.ok(!N.inSeven(t.state.p));
  const progress = t.state.progress;
  assert.ok(progress >= r.stops[i].d && progress - r.stops[i].d < 1);
  atPoint(t.state.p, T.along(r, progress));
  assert.equal(t.fix(reading(r.from.at, 3, now - 200), now), false);
  assert.equal(t.state.progress, progress);
  assert.equal(t.state.arrived, false);
});

test('西步道 15 点后吸附与重算均不得越线，北京时间次日零点恢复', () => {
  const a = [-87, 0], b = [-85, 0], gate = [K.westFlow.gate, 0];
  now = Date.parse('2026-12-26T14:59:59+08:00');
  assert.ok(N.validLeg(a, b));
  const t = begin(path([-70, 0], b));
  assert.ok(fix(t, a, 0));
  assert.equal(t.state.arrived, false);
  now += 2000;
  assert.equal(N.validLeg(a, b), false);
  const snap = T.floorPoint(M, K, gate, 3);
  assert.ok(!snap || N.validLeg(gate, snap));
  t.useRoute(path([-70, 0], b), now);
  fix(t, a, 0);
  assert.ok(fix(t, a));
  assert.equal(t.state.arrived, false);
  assert.equal(t.state.near, false);
  assert.ok(t.state.route.closed);
  assert.ok(t.state.route.dist > 100);
  checkRoute(t.state.route);

  now = Date.parse('2026-12-26T23:59:59+08:00');
  // Keep endpoints far enough apart for unambiguous automatic arrival.
  const overnight = begin(path([-60, 0], b));
  assert.ok(fix(overnight, a, 0));
  assert.equal(overnight.state.near, false);
  now += 1000;
  assert.ok(N.validLeg(a, b));
  overnight.useRoute(path([-60, 0], b), now);
  assert.equal(overnight.state.route.closed, false);
  assert.ok(fix(overnight, b));
  assert.equal(overnight.state.arrived, false);
  assert.ok(fix(overnight, b));
  assert.ok(overnight.state.arrived);
});

test('步进过滤重复时间和无效步长，连续偏航暂停，恢复定位后重新匹配', () => {
  const t = begin();
  assert.ok(t.manual(t.state.route.from, now));
  assert.ok(walk(t));
  for (const bad of [null, { at: now, meters: .8 }, { at: now - 200, meters: .8 },
    { at: now + 100, meters: NaN }, { at: now + 100, meters: 4 }]) {
    assert.equal(t.step(bad), false);
  }
  near(t.state.progress, .7);
  for (let i = 0; i < 7; i++) walk(t, 0);
  assert.ok(t.state.paused);
  assert.equal(t.state.reason, 'direction');
  assert.ok(fix(t, [9, 0]));
  assert.equal(t.state.paused, false);
  assert.ok(walk(t));
  near(t.state.progress, 9.7);
});

test('推算到终点、粗定位及过时读数不能结束导航，连续两次精确定位后停止', () => {
  const t = begin(), end = t.state.route.to.at;
  assert.ok(t.manual(t.state.route.from, now));
  for (let i = 0; i < 44; i++) walk(t);
  assert.ok(t.state.near);
  assert.ok(t.state.running);
  assert.equal(t.state.arrived, false);
  assert.equal(t.state.lastFix, null);
  for (let i = 0; i < 2; i++) {
    now += 2000;
    assert.equal(t.fix(reading(end, 3, now - 11000), now), false);
  }
  assert.equal(t.state.arrived, false);
  fix(t, end, 2000, 20);
  fix(t, end, 2000, 20);
  assert.equal(t.state.arrived, false);
  assert.ok(fix(t, end));
  assert.equal(t.state.arrived, false);
  assert.equal(t.fix(reading(end), now), false);
  assert.equal(t.state.arrived, false);
  assert.ok(fix(t, end));
  assert.ok(t.state.arrived);
  assert.equal(t.state.running, false);
  near(t.state.progress, t.state.route.dist);
  assert.equal(walk(t), false);
});

test('弱信号、无效回调、超时或重新选路线都会取消上一次到达候选', () => {
  for (const interrupt of [
    t => fix(t, [30, 0], 1000, 70),
    t => t.fix(reading([30, 0], 3, now += 1000, { latitude: NaN }), now),
    t => t.tick(now += 10000),
    t => t.useRoute(path(), now += 1000)
  ]) {
    const t = begin();
    assert.ok(fix(t, [30, 0]));
    interrupt(t);
    assert.ok(fix(t, [30, 0]));
    assert.equal(t.state.arrived, false);
    assert.ok(fix(t, [30, 0]));
    assert.ok(t.state.arrived);
  }
});

test('终点附近步进不会延长系统定位有效期，恢复后重新等待两次定位', () => {
  const t = begin();
  assert.ok(fix(t, [29, 0]));
  assert.ok(walk(t));
  assert.equal(t.state.source, 'steps');
  t.tick(now += 12000);
  assert.ok(t.state.lost);
  assert.ok(fix(t, [30, 0]));
  assert.equal(t.state.arrived, false);
  assert.ok(fix(t, [30, 0]));
  assert.ok(t.state.arrived);
});

test('相邻摊位和同址起终点需要手动确认，零长度路线不产生无效坐标', () => {
  for (const r of [N.route('壹A01', '壹A03'), N.route('normal', 'h7'), N.route('hub', 'hub')]) {
    const t = begin(r);
    assert.ok(fix(t, r.from.at));
    assert.ok(fix(t, r.from.at));
    assert.ok(t.state.near);
    assert.ok(t.state.running);
    assert.equal(t.state.arrived, false);
    assert.ok(t.state.p.every(Number.isFinite));
    atPoint(T.along(r, r.dist), r.to.at);
    t.finish();
    assert.ok(t.state.arrived);
    assert.equal(t.state.running, false);
    assert.equal(t.state.progress, r.dist);
  }
});

test('手动校准能应对持续馆外坐标，精度很差的定位不能打断计步，可信馆内位置及时纠正',()=>{
  const t=begin();
  assert(!fix(t,[725,10]));assert(t.state.paused);
  assert(t.manual(t.state.route.from,now));
  for(let i=0;i<6;i++){
    assert(!fix(t,[720+i,10],330));
    assert.equal(t.state.reason,'offMapEstimate');
    assert(!t.state.paused);
    assert(walk(t,null));
    assert(!fix(t,[25,0],180,30));
    near(t.state.progress,.7*(i+1));
    assert.equal(t.state.lastFix,null);
  }
  assert(fix(t,[7,0]));near(t.state.progress,7);
  assert.equal(t.state.source,'gps');
  assert(!fix(t,[720,10]));assert(t.state.paused);
});

test('撤销位置授权时清除偏航重算中的自动起点，恢复最初的公开路线',()=>{
  const selected=N.route('hub','cos'),t=begin(selected);
  assert(fix(t,[0,25]));
  assert.notEqual(t.state.route,selected);
  t.revoke();
  assert.equal(t.state.route,selected);assert.equal(t.state.p,null);
  assert.equal(t.state.lastFix,null);assert.equal(t.state.heading,null);
  assert(!walk(t));assert(t.manual(M.hub,now));assert(walk(t));
});

test('1.1 馆相邻两门仅隔 14.76 米，重复的固定偏移不应让静止用户自动到达',()=>{
  const a=M.world(1,5.19,2),b=M.world(1,19.95,2);
  near(M.distance(a,b),14.76);
  for(const [offset,accuracy] of [[8,8],[13,3],[14.76,4]]){
    const t=begin(path(a,b));
    for(let i=0;i<4;i++){
      now+=3000;
      assert(t.fix(reading(M.world(1,5.19+offset,2),accuracy,now,{speed:0}),now));
    }
    assert(t.state.near);
    assert(!t.state.arrived&&t.state.running);
    t.finish();assert(t.state.arrived);
  }
});

test('同一排摊位持续偏移 20 米时，只能提示附近，不能自动确认摊号',()=>{
  const r=N.route('壹A36','壹A01'),t=begin(r);
  for(let seconds=0;seconds<=18;seconds+=3){
    now+=3000;
    const simulated=M.world(1,142.92,76.25+1.1*seconds);
    t.fix(reading(simulated,6,now,{speed:1.1}),now);
    assert(!t.state.arrived);
  }
  assert(M.distance(M.world(1,142.92,56.25+1.1*18),r.to.at)>20);
  assert(t.state.near&&t.state.running);
  t.finish();assert(t.state.arrived);
});

test('静止过滤要求明确速度及相同区域，恢复走动、精度提高和超时后及时释放',()=>{
  const t=begin(path([0,0],[100,0]));
  const update=(x,speed,accuracy=12,dt=3000)=>{
    now+=dt;
    assert(t.fix(reading([x,0],accuracy,now,{speed}),now));
    return t.state.progress;
  };
  near(update(0,0),0);
  near(update(11,0),0);
  near(update(-5,.1),0);
  near(update(10,1.2),10);
  near(update(18,0),18);
  near(update(29,0),18);
  near(update(26,0,4),26);
  near(update(34,null),34);
  near(update(40,0),40);
  near(update(49,0,12,12000),49);
});

test('短步段平滑同一通道内的定位跳动，断讯后先按新位置校正',()=>{
  const t=begin(path([0,0],[100,0]));
  assert(fix(t,[0,0]));
  for(let i=0;i<5;i++)assert(walk(t));
  const from=t.state.progress;
  now+=200;
  assert(t.fix(reading([12,0],12,now,{speed:1.2}),now));
  assert(t.state.progress>from&&t.state.progress<8);
  atPoint(t.state.lastFix.p,[12,0]);
  t.lose('timeout');
  for(let i=0;i<6;i++)assert(walk(t));
  assert(fix(t,[19,0],3000,12));
  near(t.state.progress,19);
});

test('手动校准后明显偏离的系统点不立即覆盖，近点或保护期结束后可纠正',()=>{
  for(const mode of ['near','timer','idle']){
    const t=begin(path([0,0],[150,0]));
    assert(t.manual(t.state.route.from,now));
    assert(!fix(t,[20,0],3000,6));
    assert.equal(t.state.reason,'anchorMismatch');
    assert(!t.state.lastFix);
    if(mode==='idle'){
      assert(fix(t,[20,0],11000,6));near(t.state.progress,20);
      continue;
    }
    for(let i=0;i<7;i++)assert(walk(t));
    assert(!fix(t,[24,0],1000,6));
    assert.equal(t.state.source,'steps');near(t.state.progress,4.9);
    if(mode==='near')assert(fix(t,[7,0]));
    else {
      for(let i=0;i<110;i++)assert(walk(t));
      assert(fix(t,[100,0]));
    }
    assert.equal(t.state.reason,'');
    assert.equal(t.state.source,'gps');
    near(t.state.progress,mode==='near'?7:100);
  }
});

test('连续步伐与单次逆向或横向定位冲突时保留进度、路线及可信缓存', () => {
  for (const [p, accuracy, speed] of [
    [[10, 0], 12, 0], [[10, 0], 12, 1.2], [[23.5, 14], 12, null], [[23.5, 9], 3, 1]
  ]) {
    const r = path([0, 0], [100, 0]), t = begin(r);
    assert.ok(fix(t, [20, 0]));
    const original = structuredClone(t.state.lastFix);
    for (let i = 0; i < 5; i++) assert.ok(walk(t));
    const at = t.state.measuredAt;
    assert.equal(t.fix(reading(p, accuracy, now += 400, { speed }), now), false);
    assert.equal(t.state.source, 'steps');
    assert.equal(t.state.reason, 'jump');
    assert.equal(t.state.measuredAt, at);
    assert.equal(t.state.route, r);
    assert.deepEqual(t.state.lastFix, original);
    near(t.state.progress, 23.5);
    assert.ok(walk(t));
    assert.ok(fix(t, [24.2, 0], 200));
    near(t.state.progress, 24.2);
    assert.equal(t.state.reason, '');
    assert.equal(t.state.route, r);
  }
});

test('连续一致的准确读数可纠正前进方向或切换通道，近乎同时的回调不能自证', () => {
  for (const p of [[12, 0], [24, 14]]) {
    const r = path([0, 0], [100, 0]), t = begin(r);
    assert.ok(fix(t, [20, 0]));
    for (let i = 0; i < 5; i++) assert.ok(walk(t));
    assert.equal(fix(t, p, 200), false);
    assert.equal(fix(t, p, 50), false);
    assert.ok(walk(t));
    assert.ok(fix(t, p, 700));
    atPoint(t.state.p, p);
    atPoint(t.state.lastFix.p, p);
    assert.equal(t.state.source, 'gps');
    assert.equal(t.state.route.to, r.to);
    assert.equal(t.state.route === r, p[1] === 0);
    checkRoute(t.state.route);
  }
});

test('连续步伐中的小幅逆向噪声受到限制，频繁定位也能识别真实掉头', () => {
  const t = begin(path([0, 0], [100, 0]));
  assert.ok(fix(t, [20, 0]));
  for (let i = 0; i < 5; i++) assert.ok(walk(t));
  assert.ok(t.fix(reading([21.5, 0], 12, now += 200, { speed: 0 }), now));
  assert.ok(t.state.progress >= 23.25 && t.state.progress <= 23.5);
  const startD = t.state.progress;
  for (let i = 0; i < 2; i++) {
    assert.equal(walk(t, 270), false);
    assert.ok(fix(t, [startD, 0], 350));
  }
  assert.ok(walk(t, 270));
  near(t.state.progress, startD - .7);
  assert.equal(t.state.reason, 'reverse');
  assert.ok(walk(t, 270));
  assert.equal(fix(t, [startD + 8, 0], 200, 12), false);
  near(t.state.progress, startD - 1.4);
});

test('转弯附近允许步行估算与实际转向有几米差距，正反向均只计实走步长', () => {
  // 4.1 馆这段双向通道在距起点 213.38 米处转弯。
  const r = N.route('hub', '肆A26');
  for (const [d, heading, sign] of [[210, 225, 1], [217, 115, -1]]) {
    const t = begin(r);
    assert.ok(t.manual(point(T.along(r, d)), now));
    for (let i = 0; i < 10; i++) {
      const moved = walk(t, heading);
      assert.equal(moved, sign > 0 || i >= 2);
      near(t.state.progress, d + sign * .7 * (sign > 0 ? i + 1 : Math.max(0, i - 1)));
      atPoint(t.state.p, T.along(r, t.state.progress));
    }
    assert.equal(t.state.paused, false);
    assert.equal(t.state.lastFix, null);
  }
});

test('转向容差不能绕过 7.1 馆 01 门的出馆限制', () => {
  const r = N.route('normal', '捌A01'), t = begin(r);
  assert.ok(t.manual(point(T.along(r, 27)), now));
  for (let i = 0; i < 10; i++) assert.ok(walk(t, 90));
  near(t.state.progress, 34);
  for (let i = 0; i < 10; i++) {
    walk(t, 186);
    assert.equal(N.inSeven(t.state.p), false);
  }
  assert.equal(t.state.paused, true);
  assert.equal(t.state.reason, 'restricted');
});

test('晚到的旧坐标不能覆盖较新的步伐，持续弱定位不能反复证实同一误差', () => {
  const r = path([0, 0], [100, 0]), t = begin(r);
  assert.ok(fix(t, [20, 0]));
  const saved = structuredClone(t.state.lastFix);
  for (let i = 0; i < 6; i++) assert.ok(walk(t));
  const measured = t.state.measuredAt;
  assert.equal(t.fix(reading([21, 0], 3, now - 2000), now), false);
  assert.equal(t.state.measuredAt, measured);
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 5; j++) assert.ok(walk(t));
    assert.equal(fix(t, [16, 0], 100, 18), false);
    assert.equal(t.state.route, r);
    assert.deepEqual(t.state.lastFix, saved);
    assert.equal(t.state.source, 'steps');
  }
  near(t.state.progress, 41.7);
  assert.ok(t.state.lost);
  assert.ok(fix(t, [42, 0], 800));
  near(t.state.progress, 42);
  assert.equal(t.state.lost, false);
});

test('停步后没有可靠方向时只扩大范围，移动中自动恢复，旧位置不能重新放行',()=>{
  const t=begin(path([0,0],[165,0]));
  assert(fix(t,[48,0]));
  for(let i=0;i<8;i++)assert(walk(t));
  const d=t.state.progress,radius=t.state.radius;
  t.tick(now+=6000);
  for(let i=0;i<12;i++)assert.equal(walk(t,null),false);
  assert(t.state.holding);assert(!t.state.paused);assert(!t.state.caution);
  near(t.state.progress,d);
  assert(t.state.radius>radius+5);
  assert.equal(t.state.near,false);
  assert(!t.fix(reading([35,0],4,now-2200),now));
  assert(t.state.holding);
  assert(!walk(t,270));assert(!walk(t,270));assert(walk(t,270));
  assert(!t.state.holding);
  near(t.state.progress,d-.7);
  assert(!t.state.caution);
  assert(fix(t,[45,0]));
  near(t.state.progress,45);assert(!t.state.holding);
});

test('连续步行可短时接力，长时间双源失效不无限向前。单个方向读数与粗坐标不消除未决状态',()=>{
  for(const weak of [true,false]) {
    const t=begin(path([0,0],[160,0]));
    assert(fix(t,[20,0]));
    for(let i=0;i<5;i++)assert(walk(t));
    const origin=t.state.progress;
    for(let i=0;i<60;i++) {
      walk(t,null);
      if(weak&&i%6===5)fix(t,[t.state.progress,0],10,18);
    }
    assert(t.state.holding && t.state.caution);assert(t.state.progress-origin<=22.01);
    assert(!t.state.paused);
    assert(!walk(t,90));assert(t.state.holding);
    assert(!fix(t,[40,0],100,21));assert(t.state.holding);
    assert(fix(t,[40,0],320,5));
    assert(!t.state.holding&&!t.state.caution);
    near(t.state.progress,40);
  }
});

test('丢方向前曾有逆向或侧向冲突，旋转屏幕后也不按原路线前推',()=>{
  for(const sequence of [[270,270],[270,270,270],[0,0]]) {
    const t=begin(path([0,0],[160,0]));assert(fix(t,[30,0]));
    for(let i=0;i<8;i++)walk(t);
    for(const h of sequence)walk(t,h);
    if(sequence.length===3)t.breakSequence();
    const d=t.state.progress;
    for(let i=0;i<10;i++)assert(!walk(t,null));
    assert(t.state.holding);near(t.state.progress,d);
    assert(!t.state.caution);
    for(let i=0;i<4;i++)walk(t,90);
    assert(!t.state.holding);assert(t.state.progress>d);
  }
});

test('一次转身、单次缓弯、长时间稳定的横向移动、单步摇摆均不显示额外提醒',()=>{
  const scenarios=[
    [[90,42],[0,38]],[[90,24],[30,6],[330,6],[270,24]],
    [[90,42],[270,34]],Array.from({length:80},(_,i)=>[i%2?20:160,1])
  ];
  for(const seq of scenarios){
    const t=begin(path([0,0],[190,0]));assert(fix(t,[50,0]));
    for(const [h,n] of seq)for(let i=0;i<n;i++) {
      walk(t,h);assert(!t.state.caution);
    }
    assert(!t.state.arrived);
    // 极长的不确定路段可超过 39 米的推算上限。此时等位置更新，不能向未知方向补步。
    for(let i=0;i<5;i++)walk(t,90);
    if(t.state.reason==='drift') {
      assert(t.state.radius>38);assert(!t.state.caution);
      assert(fix(t,[50,0]));
    }
    assert(!t.state.paused&&!t.state.holding);
  }
});

test('有步伐且持续缺定位和多次方向冲突才提示，正常方向恢复、静置、可信位置或重规划可自动消退',()=>{
  for(const action of ['steps','idle','gps','plan']){
    const t=begin(path([0,0],[190,0]));assert(fix(t,[50,0]));
    const start=now;
    for(const h of [90,180,270,0,180,90])for(let i=0;i<8;i++){
      walk(t,h);
      if(now-start<20000)assert(!t.state.caution);
    }
    assert(t.state.caution,action);
    if(action==='steps')for(let i=0;i<12;i++)walk(t,90);
    if(action==='idle')t.tick(now+=8000);
    if(action==='gps')assert(fix(t,[65,0]));
    if(action==='plan')t.useRoute(t.state.route,now);
    assert(!t.state.caution,action);
    for(const h of [90,180,270,0,180,90])for(let i=0;i<8;i++){
      walk(t,h);assert(!t.state.caution,'同一轮不重复提示，短期恢复后仍有静默期');
    }
  }
});

test('长时间方向缺失时，零星一个方向样本不能反复打断判断',()=>{
  const t=begin(path([0,0],[175,0]));assert(fix(t,[50,0]));
  for(let i=0;i<10;i++)walk(t);
  const origin=t.state.progress;
  now+=5500;
  for(let i=0;i<32;i++)walk(t,i%8===7?90:null);
  assert(t.state.holding&&t.state.caution);
  near(t.state.progress,origin);
  for(let i=0;i<11;i++)walk(t,90);
  assert(!t.state.holding&&!t.state.caution);
});

test('短时陀螺反转证据只能更改已确认的步行方向，过期、转屏或缺帧停止逆推',()=>{
  for(const kind of ['valid','stale','reset','noReference','future']){
    const t=begin(path([0,0],[155,0]));assert(fix(t,[55,0]));
    for(let i=0;i<10;i++)walk(t,kind==='noReference'?null:90);
    now+=7000;
    const d=t.state.progress;
    const turn={angle:178,at:kind==='future'?now+6000:kind==='stale'?now-5500:now,reverse:true};
    const relative=()=>t.step({at:now+=500,meters:.7,heading:null,confidence:0,turn});
    if(kind==='reset')t.breakSequence();
    assert(!relative());assert(!t.state.caution);
    if(kind==='valid'){
      assert(relative());assert(relative());
      near(t.state.progress,d-1.4);
      assert(t.state.uncertain);
      assert(!walk(t,null));near(t.state.progress,d-1.4);
    }else{
      assert(!relative());near(t.state.progress,d);
    }
    assert(t.state.holding);
  }
});

test('同一路段位置纠正强度随读数精度与新鲜度变化',()=>{
  const corrected=(accuracy,age=0)=>{
    const t=begin(path([0,0],[150,0]));
    assert(fix(t,[30,0]));
    for(let i=0;i<8;i++)walk(t);
    const before=t.state.progress;
    now+=700;
    assert(t.fix(reading([before+4,0],accuracy,now-age,{speed:1.25}),now));
    return t.state.progress-before;
  };
  assert(corrected(3)>corrected(8));
  assert(corrected(8)>corrected(14));
  assert(corrected(14)>corrected(18));
  assert(corrected(6)>corrected(6,600));
});
