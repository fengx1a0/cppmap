// 只模拟浏览器权限、时钟和硬件回调。加载与生产验证页相同的坐标、场馆和计步代码。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const read = path => readFileSync(join(__dirname, '..', path), 'utf8');
const html = read('tools/field/index.html');
const libs = {};
for (const path of ['tools/field/doors.js', 'geo.js', 'motion.js']) Function('window', read(path))(libs);
const field = Function('window', 'document', 'navigator', 'Option', 'Date', 'setInterval', 'clearInterval',
  read('tools/field/field.js'));

function page() {
  let now = 1800000000000;
  const el = {}, timers = new Map(), listeners = new Map();
  for (const [, id] of html.matchAll(/ id="([\w-]+)"/g)) el[id] = { textContent: '', setAttribute() {} };
  el.target.value = 'local';
  el.target.options = [];
  el.target.add = option => el.target.options.push(option);
  el.distance.value = '20';
  el.duration.value = '30';
  const watch = [], clears = [], pulls = [], copies = [];
  let asks = 0;
  const api = {
    watchPosition(ok, fail, options) { return watch.push({ ok, fail, options }) - 1; },
    clearWatch(id) { clears.push(id); },
    getCurrentPosition(ok, fail, options) { pulls.push({ ok, fail, options }); }
  };
  const events = {
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type, fn) { if (listeners.get(type) === fn) listeners.delete(type); }
  };
  const w = { ...libs, ...events, DeviceMotionEvent: {
    requestPermission() { asks++; return Promise.resolve('granted'); }
  } };
  const doc = { ...events, getElementById: id => el[id] };
  const nav = { geolocation: api, clipboard: { writeText: s => copies.push(s) } };
  function Option(text, value) { Object.assign(this, { text, value }); }
  field(w, doc, nav, Option, { now: () => now }, (fn, ms) => {
    timers.set(fn, { ms, at: now + ms });
    return fn;
  }, fn => timers.delete(fn));
  function advance(ms) {
    const end = now + ms;
    for (const [fn, t] of timers) {
      while (timers.has(fn) && t.at <= end) { now = t.at; t.at += t.ms; fn(); }
    }
    now = end;
  }
  function fix([latitude, longitude], accuracy = 6, timestamp = now) {
    return { coords: { latitude, longitude, accuracy }, timestamp };
  }
  function still(key) {
    el.stillMode.onclick();
    el.target.value = key;
    el.target.onchange();
    el.start.onclick();
  }
  function hide() {
    doc.hidden = true;
    listeners.get('visibilitychange')();
    doc.hidden = false;
    listeners.get('visibilitychange')();
  }
  return { w, el, nav, api, watch, clears, pulls, copies, advance, fix, still, hide, timers, listeners,
    now: () => now, asks: () => asks };
}

test('初始无授权和监听，内侧主门沿用展馆实际编号', () => {
  assert.doesNotMatch(html, /(?:map|store|wishes)\.js/);
  const p = page();
  assert.equal(p.asks() + p.watch.length + p.timers.size, 0);
  assert.ok(!p.listeners.has('devicemotion'));
  assert.equal(p.el.target.options.length, 24);
  for (const [key, name] of [['1-5', '1.1 馆 · 05 号门'], ['7-4', '7.1 馆 · 04 号门']]) {
    assert.equal(p.el.target.options.find(o => o.value === key).text, name);
  }
  assert.ok(!p.el.target.options.some(o => o.value === '2-4'));
});

test('一次点击同步申请运动权限，步数和距离与独立 CPMotion 回放逐步相符，静止不补步', async () => {
  const p = page();
  p.el.start.onclick();
  assert.equal(p.asks(), 1);
  assert.equal(p.watch.length, 0);
  await Promise.resolve();
  const detector = libs.CPMotion.create();
  let steps = 0, meters = 0;
  for (let t = 0; t < 30000; t += 20) {
    const z = 9.80665 + (t < 15000 ? 1.5 * Math.sin(t * Math.PI / 250) : 0);
    const event = { accelerationIncludingGravity: { x: 0, y: 0, z } };
    const step = detector.motion(event, p.now());
    if (step) { steps++; meters += step.meters; }
    p.listeners.get('devicemotion')(event);
    p.advance(20);
  }
  p.el.stop.onclick();
  assert.ok(steps >= 25 && steps <= 30);
  assert.equal(p.el.primary.textContent, steps + ' 步 · 估算 ' + meters.toFixed(1) + ' 米');
  assert.ok(p.el.detail.textContent.includes((meters - 20).toFixed(1) + ' 米'));
  assert.equal(p.timers.size, 0);
  assert.ok(!p.listeners.has('devicemotion'));
});

test('拒绝权限、无效运动样本和切后台后迟到的授权均不产生结果', async () => {
  const p = page();
  p.w.DeviceMotionEvent.requestPermission = () => 'denied';
  p.el.start.onclick();
  await Promise.resolve();
  assert.match(p.el.detail.textContent, /未获运动权限/);
  p.w.DeviceMotionEvent.requestPermission = () => 'granted';
  p.el.start.onclick();
  p.hide();
  await Promise.resolve();
  assert.ok(!p.listeners.has('devicemotion'));
  p.el.start.onclick();
  await Promise.resolve();
  p.listeners.get('devicemotion')({ acceleration: null, accelerationIncludingGravity: { x: 0, y: 0, z: 0 } });
  p.advance(8000);
  assert.match(p.el.detail.textContent, /没有收到有效运动数据/);
  assert.equal(p.el.summary.textContent, '');
  assert.equal(p.timers.size, 0);
});

test('只有静止重力数据时不因计时增长距离，用户取消后不再记录', async () => {
  const p = page();
  p.el.start.onclick();
  await Promise.resolve();
  for (let i = 0; i < 1500; i++) {
    p.listeners.get('devicemotion')({ accelerationIncludingGravity: { x: 0, y: 0, z: 9.80665 } });
    p.advance(20);
  }
  p.el.stop.onclick();
  assert.equal(p.el.primary.textContent, '0 步 · 估算 0.0 米');
  assert.match(p.el.status.textContent, /未识别到步伐/);
  const summary = p.el.summary.textContent;
  p.el.start.onclick();
  await Promise.resolve();
  p.el.cancel.onclick();
  assert.equal(p.el.summary.textContent, summary);
  assert.ok(!p.listeners.has('devicemotion'));
  assert.equal(p.timers.size, 0);
});

test('门口静置用未吸附的原始位置，补取不重叠，去除过期、越界和重复时间戳，回收监听', async () => {
  const p = page();
  p.still('7-4');
  assert.equal(p.asks(), 0);
  assert.equal(p.watch.length, 1);
  const watch = p.watch[0];
  const [x, y] = libs.CPFieldDoors.find(o => o.hall === 7 && o.id === 4).pos;
  const xy = n => libs.CPGeo.unproject(x + 6 + n, y - 8);
  watch.ok(p.fix(xy(0), 6, p.now() - 2000));
  watch.ok(p.fix([91, 121]));
  watch.ok(p.fix(xy(0), 0));
  watch.ok(p.fix(xy(0), 6, p.now() * 1000));
  p.advance(3000);
  assert.equal(p.pulls.length, 1);
  assert.equal(p.pulls[0].options.maximumAge, 0);
  p.advance(3000);
  assert.equal(p.pulls.length, 1);
  watch.ok(p.fix(xy(-2)));
  p.pulls[0].ok(p.fix(xy(100)));
  assert.match(p.el.primary.textContent, /2 个样本/);
  for (const offset of [2, 1, -1]) { p.advance(3000); p.pulls.at(-1).ok(p.fix(xy(offset))); }
  p.advance(15000);
  assert.equal(p.el.primary.textContent, '中位位置偏差 10 米');
  assert.match(p.el.detail.textContent, /散布中位数 1 米\n5 个样本，跨度 15 秒/);
  assert.match(p.el.detail.textContent, /偏北，真方位 6°/);
  assert.match(p.el.detail.textContent, /图上偏移 x \+6 米，y -8 米/);
  assert.match(p.el.status.textContent, /没有新定位/);
  assert.deepEqual(p.clears, [0]);
  assert.equal(p.timers.size, 0);
  const summary = p.el.summary.textContent;
  watch.ok(p.fix(xy(100)));
  p.pulls.at(-1).ok(p.fix(xy(100)));
  await p.el.copy.onclick();
  assert.deepEqual(p.copies, [summary]);
  assert.doesNotMatch(summary, /31\.19|121\.29|180000000|uid/i);
  p.el.clear.onclick();
  assert.equal(p.el.summary.textContent, '');
});

test('异地散布按当地纬度近似，场馆外或样本不足时不外推偏差', () => {
  for (const key of ['local', 'center']) {
    const p = page();
    p.still(key);
    for (const n of [0, 1, -1, 2, -2]) {
      p.watch[0].ok(p.fix([60, 120 + n * .00036]));
      p.advance(3000);
    }
    p.el.stop.onclick();
    assert.equal(p.el.primary.textContent, '散布中位数 20 米');
    assert.match(p.el.summary.textContent, /静置 15 秒（提前结束）/);
    assert.doesNotMatch(p.el.summary.textContent, /中位位置偏差|真方位|120\./);
    if (key === 'center') assert.match(p.el.status.textContent, /超出场馆/);
    p.still('center');
    for (let i = 0; i < 5; i++) { p.watch[1].ok(p.fix(libs.CPGeo.origin)); p.advance(500); }
    p.el.stop.onclick();
    assert.equal(p.el.primary.textContent, '样本不足');
    assert.doesNotMatch(p.el.summary.textContent, /中位位置偏差|真方位/);
  }
});

test('拒绝定位、切后台、过期补取及页面隐藏时停止收集，旧请求不影响新一轮', () => {
  const p = page();
  p.still('center');
  p.watch[0].fail({ code: 1 });
  assert.match(p.el.detail.textContent, /未获定位权限/);
  p.still('center');
  p.watch[1].ok(p.fix(libs.CPGeo.origin));
  p.advance(3000);
  p.hide();
  p.still('local');
  p.pulls[0].fail({ code: 1 });
  p.watch[1].ok(p.fix(libs.CPGeo.origin));
  assert.equal(p.el.primary.textContent, '等待定位');
  p.listeners.get('pagehide')();
  assert.deepEqual(p.clears, [0, 1, 2]);
  assert.equal(p.timers.size, 0);
  assert.equal(p.el.summary.textContent, '');
});

test('相同粗定位重复返回不暗示真实精度，剪贴板不可用时仍可手动复制', async () => {
  const p = page();
  p.el.duration.value = '60';
  p.still('center');
  for (let i = 0; i < 20; i++) {
    p.watch[0].ok(p.fix(libs.CPGeo.origin, 120));
    p.advance(3000);
  }
  assert.match(p.el.detail.textContent, /设备自报精度中位数 120 米/);
  assert.doesNotMatch(p.el.detail.textContent, /真方位/);
  assert.match(p.el.status.textContent, /较粗/);
  assert.match(p.el.status.textContent, /重复定位/);
  assert.match(p.el.summary.textContent, /静置 60 秒/);
  p.nav.clipboard = undefined;
  await p.el.copy.onclick();
  assert.match(p.el.copyStatus.textContent, /长按/);
});
