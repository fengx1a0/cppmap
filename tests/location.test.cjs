// Simulated iOS and Android events and wall clock. No real device, GPS or network.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { Script, createContext } = require('node:vm');

const read = name => readFileSync(require.resolve('../' + name + '.js'), 'utf8');
const start = Date.parse('2026-12-26T11:00:00+08:00');
const floor = {};
require('../tools/load-event.cjs').loadEvent(floor);
for (const name of ['floor', 'map', 'routing']) Function('window', 'Date', read(name))(floor, { now: () => start });
const { MapCP: map, HallKit: halls } = floor;
map.nav.init();
// This real route follows y = 0, so x is also the travelled distance in metres.
const route = map.nav.route('hub', 'east');
const scripts = ['geo', 'motion', 'tracker', 'direction', 'location', 'navigation-ui'].map(name => new Script(read(name), { filename: name + '.js' }));
const flush = () => new Promise(resolve => setImmediate(resolve));
const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
const android = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/159.0.0.0 Mobile Safari/537.36';

function events() {
  const handlers = new Map();
  return {
    addEventListener(type, fn) {
      if (!handlers.has(type)) handlers.set(type, new Set());
      handlers.get(type).add(fn);
    },
    removeEventListener(type, fn) { handlers.get(type)?.delete(fn) },
    emit(type, event = {}) { for (const fn of handlers.get(type) || []) fn(event) },
    count(type) { return handlers.get(type)?.size || 0 }
  };
}

function phone(t, { secure = true, userAgent = iphone, online = true, permission = () => 'granted', setup } = {}) {
  let now = start, next = 0;
  const timers = new Map(), active = new Set(), watches = [], prompts = [], updates = [];
  const cache = new Map(), writes = [], leaks = [];
  function unexpected(...args) { leaks.push(args) }
  const doc = { ...events(), hidden: false };
  const sensor = name => ({ requestPermission() { prompts.push(name); return permission(name) } });
  const win = {
    ...events(), document: doc, isSecureContext: secure, screen: { orientation: { angle: 0 } },
    DeviceMotionEvent: sensor('motion'), DeviceOrientationEvent: sensor('orientation'),
    Date: { now: () => now },
    setInterval(fn, ms) {
      timers.set(++next, { fn, ms, at: now + ms });
      return next;
    },
    clearInterval(id) { timers.delete(id) },
    setTimeout(fn, ms) {
      const id = win.setInterval(() => { timers.delete(id); fn() }, ms);
      return id;
    },
    clearTimeout(id) { timers.delete(id) },
    sessionStorage: {
      getItem(key) { return cache.get(key) ?? null },
      setItem(key, value) { writes.push(value); cache.set(key, value) },
      removeItem(key) { cache.delete(key) }
    },
    fetch: unexpected, XMLHttpRequest: unexpected, WebSocket: unexpected,
    indexedDB: { open: unexpected }, localStorage: { setItem: unexpected }, caches: { open: unexpected },
    history: { pushState: unexpected, replaceState: unexpected },
    navigator: {
      userAgent, onLine: online, sendBeacon: unexpected,
      serviceWorker: { controller: { postMessage: unexpected } },
      geolocation: {
        watchPosition(success, error, options) {
          const id = watches.push({ success, error, options }) - 1; // Zero is a valid watch ID.
          active.add(id);
          return id;
        },
        clearWatch(id) { active.delete(id) }
      }
    }
  };
  win.window = win;
  if(setup)setup(win);
  const context = createContext(win);
  for (const script of scripts) script.runInContext(context);
  const loc = win.CPLocation.create(map, halls, kind => updates.push(kind));
  t.after(() => {
    assert.deepEqual(leaks, [], '定位数据不能进入网络、地址栏或持久存储');
    for (const raw of writes) {
      const fix = JSON.parse(raw);
      assert.deepEqual(Object.keys(fix).sort(), ['accuracy', 'at', 'p']);
      assert.ok(fix.accuracy > 0 && fix.accuracy <= 15 && fix.p.length === 2);
      assert.ok(halls.zoneAt(...fix.p) > 0, '会话缓存只保留场馆内的平面坐标');
    }
  });

  function advance(ms) {
    const end = now + ms;
    while (timers.size) {
      const timer = [...timers.values()].sort((a, b) => a.at - b.at)[0];
      if (timer.at > end) break;
      now = timer.at;
      timer.at += timer.ms;
      timer.fn();
    }
    now = end;
  }
  function position(x, accuracy = 4, timestamp = now, y = 0) {
    const [latitude, longitude] = win.CPGeo.unproject(x, y);
    return { timestamp, coords: { latitude, longitude, accuracy } };
  }
  function walk() {
    for (let i = 0; i < 200; i++) {
      advance(20);
      const z = 9.80665 + 1.5 * Math.sin(4 * Math.PI * i / 50);
      win.emit('devicemotion', { accelerationIncludingGravity: { x: 0, y: 0, z } });
    }
  }
  function resources(n, motion = n, orientation = n) {
    assert.deepEqual([...active], n ? [watches.length - 1] : [], 'watchPosition');
    assert.equal(timers.size, n, 'heartbeat');
    assert.equal(win.count('devicemotion'), motion, 'devicemotion');
    assert.equal(win.count('deviceorientation'), orientation, 'deviceorientation');
    assert.equal(win.count('deviceorientationabsolute'),loc.view.android?orientation:0,'deviceorientationabsolute');
  }
  return {
    win, loc, view: loc.view, prompts, updates, watches, active, cache, writes, resources,
    now: () => now, advance, walk, position,
    calibrate(){
      const results=[];
      loc.forceCalibrate((...args)=>results.push(args));
      return results;
    },
    fix(...args) { watches.at(-1).success(position(...args)) },
    fail(code) { watches.at(-1).error({ code }) },
    hide(hidden) { doc.hidden = hidden; doc.emit('visibilitychange') }
  };
}

test('导航限安全的手机环境，载入和单独定位都不会申请运动权限', t => {
  for (const options of [{secure:false},{secure:false,userAgent:android},{ userAgent: 'Mozilla/5.0 (Macintosh) Safari/605.1' }]) {
    const p = phone(t, options);
    assert.equal(p.loc.begin(route), false);
    p.resources(0);
    assert.deepEqual(p.prompts, []);
  }
  const p = phone(t);
  p.resources(0);
  assert.equal(p.watches.length, 0);
  assert.equal(p.loc.begin(), true);
  p.resources(1, 0, 0);
  const { enableHighAccuracy, maximumAge, timeout } = p.watches[0].options;
  assert.ok(enableHighAccuracy && maximumAge === 0 && timeout > 0 && Number.isFinite(timeout));
  p.fail(1);
  p.advance(90000);
  p.resources(0);
  assert.ok(!p.view.on && p.view.denied);
  assert.equal(p.watches.length, 1);
  assert.deepEqual(p.prompts, []);
});

test('页面隐藏时不启动定位或弹出传感器请求，拒绝后也不会在后台重试', async t => {
  const p = phone(t, { permission: () => 'denied' });
  p.hide(true);
  p.loc.begin(route);
  p.resources(0);
  assert.equal(p.prompts.length, 0);
  p.hide(false);
  p.loc.begin(route);
  await flush();
  p.fail(1);
  p.hide(true);
  p.loc.retry();
  p.hide(false);
  p.advance(60000);
  assert.equal(p.prompts.length, 2);
  assert.equal(p.watches.length, 1);
});

test('授权在用户操作时同步申请，停止后迟到的授权、定位成功及拒绝回调都失效', async t => {
  let grant;
  const pending = new Promise(resolve => { grant = resolve });
  const p = phone(t, { permission: () => pending });
  p.loc.begin(route);
  assert.deepEqual(p.prompts.sort(), ['motion', 'orientation']);
  p.loc.stop({ forget: true });
  const n = p.updates.length;
  grant('granted');
  await flush();
  p.fix(6);
  p.fail(1);
  p.loc.retry();
  p.win.emit('pageshow');
  p.advance(60000);
  p.resources(0);
  assert.equal(p.updates.length, n);
  assert.equal(p.writes.length, 0);
  assert.equal(p.watches.length, 1);
  assert.equal(p.prompts.length, 2);
  assert.equal(p.view.track, null);
});

test('停止后重新导航，旧授权和旧定位回调不能影响新会话', async t => {
  let grant, first = true;
  const pending = new Promise(resolve => { grant = resolve });
  const p = phone(t, { permission: () => first ? pending : 'denied' });
  p.loc.begin(route);
  first = false;
  p.loc.begin(route);
  grant('granted');
  await flush();
  p.resources(1, 0, 0);
  p.fix(12);
  p.watches[0].error({ code: 1 });
  p.watches[0].success(p.position(24));
  assert.equal(p.view.motion, 'denied');
  assert.ok(p.view.hasSignal && !p.view.denied);
  assert.equal(p.writes.length, 1);
  p.loc.stop({ forget: true });
  p.resources(0);
  assert.equal(p.cache.size, 0);
});

test('缓存恢复及强制校准后都拒绝更早采集、但刚刚回调的读数', t => {
  const p = phone(t);
  p.loc.begin();
  p.fix(10);
  p.loc.stop();
  p.advance(2000);
  p.loc.begin(route);
  assert.equal(p.view.track.source, 'last');
  p.fix(26, 4, start - 3000);
  assert.equal(p.view.track.lastFix.at, start);
  assert.equal(p.writes.length, 1);
  const requests=captureSamples(p),results=p.calibrate();
  requests[0].ok(p.position(0));
  assert.deepEqual(results,[[true]]);
  p.fix(20, 4, start + 500);
  assert.equal(p.view.track.source, 'gps');
  assert.ok(p.view.track.progress < .01);
  assert.equal(p.writes.length, 2);
});

test('屏幕旋转校正罗盘，后续无方向的定位回调不应让过期方向一直有效', async t => {
  const p = phone(t);
  p.loc.begin(route);
  await flush();
  p.fix(0);
  const compass = { webkitCompassHeading: 30, webkitCompassAccuracy: 4 };
  for (const angle of [0, 90, -90]) {
    p.advance(300);
    if (angle === -90) {
      delete p.win.screen.orientation;
      p.win.orientation = angle;
    } else p.win.screen.orientation.angle = angle;
    p.win.emit('deviceorientation', compass);
    const expected = p.win.CPGeo.magneticBearing((30 + angle + 360) % 360);
    assert.ok(Math.abs(p.view.track.heading - expected) < 1e-6);
  }
  for (let i = 0; i < 8; i++) {
    p.advance(1000);
    p.fix(0);
  }
  assert.equal(p.view.track.heading, null);
});

test('页面挂起时撤销全部监测，回前台只恢复一次并等候新锚点', async t => {
  const p = phone(t);
  p.loc.begin(route);
  p.fix(2);
  p.hide(true);
  p.win.emit('pagehide');
  await flush(); // Motion permission arrives in the background.
  p.resources(0);
  const n = p.updates.length;
  p.advance(30000);
  p.fix(16);
  p.fail(1);
  p.walk();
  p.win.emit('pageshow'); // Still hidden.
  p.resources(0);
  assert.equal(p.updates.length, n);
  assert.equal(p.writes.length, 1);
  p.hide(false);
  p.win.emit('pageshow');
  p.resources(1);
  assert.equal(p.watches.length, 2);
  assert.equal(p.prompts.length, 2);
  assert.ok(p.view.track.paused && !p.view.hasSignal);
  p.walk();
  assert.notEqual(p.view.track.source, 'steps');
  p.fix(20);
  assert.ok(!p.view.track.paused && p.view.hasSignal);
  p.win.emit('pagehide');
  p.loc.stop();
  p.win.emit('pageshow');
  p.resources(0);
});

test('定位超时和暂时不可用会重试，旧回调失效，长时间静默后只留一个监听', t => {
  const p = phone(t);
  p.loc.begin();
  p.advance(14000);
  assert.equal(p.view.waiting, false);
  assert.equal(p.view.track.reason, 'timeout');
  for (const [code, reason] of [[3, 'timeout'], [2, 'unavailable']]) {
    const old = p.watches.at(-1);
    p.fail(code);
    assert.equal(p.view.track.reason, reason);
    p.advance(8000);
    assert.notEqual(p.watches.at(-1), old);
    old.error({ code: 1 });
    old.success(p.position(5));
    p.resources(1, 0, 0);
    assert.ok(!p.view.denied && !p.view.track.p);
  }
  p.fix(8);
  const count = p.watches.length;
  p.advance(30000);
  assert.equal(p.watches.length, count + 1);
  p.resources(1, 0, 0);
  assert.ok(p.view.track.lost && !p.view.hasSignal);
  p.advance(180000);
  p.resources(0);
});

test('定位被拒绝后不自动重试或虚设起点，断网时主动强制校准可恢复定位和计步', async t => {
  const p = phone(t, { online: false });
  p.loc.begin(route);
  await flush();
  p.fix(0);
  p.fail(1);
  assert.equal(p.cache.size, 0);
  p.hide(true);
  p.hide(false);
  p.advance(60000);
  p.walk();
  assert.ok(p.view.guiding && p.view.denied && !p.view.track.p);
  assert.equal(p.active.size, 0);
  assert.equal(p.watches.length, 1);
  assert.equal(p.view.signal,'none');
  assert.equal(p.view.track.progress,0);
  assert.equal(p.writes.length, 1);
  const results=p.calibrate();
  assert.equal(p.active.size,1);
  p.fix(12);
  assert.deepEqual(results,[[true]]);
  p.resources(1);
  assert.equal(p.prompts.length, 2);
  assert.ok(!p.view.denied && p.view.hasSignal);
  assert.equal(p.view.track.source, 'gps');
  assert.ok(Math.abs(p.view.track.progress - 12) < .01);
  p.walk();
  assert.equal(p.view.track.source, 'steps');
  assert.ok(p.view.track.progress > 13 && p.view.track.progress < 20);
});

test('缺少定位接口或同步抛出 SecurityError 时校准失败，运动权限异常不阻塞路线', async t => {
  for (const securityError of [true, false]) {
    const p = phone(t, { permission(name) {
      if (name === 'motion') throw Error('blocked');
      return Promise.reject(Error('blocked'));
    } });
    if (securityError) p.win.navigator.geolocation.watchPosition = () => { throw new DOMException('blocked', 'SecurityError') };
    else delete p.win.navigator.geolocation;
    p.loc.begin(route);
    await flush();
    assert.equal(p.view.denied, securityError);
    assert.equal(p.view.motion, 'denied');
    assert.deepEqual(p.calibrate(),[[false]]);
    assert.equal(p.view.calibrating,false);
    assert.equal(p.view.signal,'none');
    assert.equal(p.prompts.length,2);
    p.walk();
    assert.equal(p.view.track.p,null);
    assert.equal(p.view.track.route,route);
    assert.equal(p.view.track.progress, 0);
    assert.equal(p.writes.length, 0);
    p.loc.stop();
    p.resources(0);
  }
});

test('运动被拒不影响定位刷新，不重复弹窗，明确重试获准后才计步', async t => {
  let grant = false;
  const p = phone(t, { permission: () => grant ? 'granted' : 'denied' });
  p.loc.begin(route);
  await flush();
  p.resources(1, 0, 0);
  p.fix(1);
  p.advance(3500);
  p.fix(6);
  p.walk();
  assert.equal(p.view.track.source, 'gps');
  assert.ok(Math.abs(p.view.track.progress - 6) < .01);
  p.fail(3);
  p.advance(9000);
  assert.equal(p.prompts.length, 2);
  grant = true;
  p.loc.retry();
  await flush();
  p.resources(1);
  p.walk();
  assert.equal(p.view.track.source, 'steps');
  assert.equal(p.writes.length, 2);
});

test('无信号时强制校准拒绝旧读数，不将所选起点或馆门当成当前位置', t => {
  const p = phone(t, { online: false });
  const inside = map.nav.route('hub', '贰T69');
  const door = inside.stops.findIndex(stop => stop.kind === 'door');
  assert.ok(door > 0);
  p.loc.begin(route);
  p.fail(2);
  p.loc.replan(inside);
  const results=p.calibrate();
  p.fix(0, 4, start - 100);
  assert.deepEqual(results,[[false]]);
  assert.equal(p.view.track.route,inside);
  assert.equal(p.view.track.p,null);
  assert.equal(p.view.track.progress,0);
  assert.equal(p.view.signal,'none');
  assert.equal(p.writes.length, 0);
  p.loc.stop();
  p.resources(0);
});

test('过期、未来、异常值、孤立跳点、弱信号和馆外位置不替换可靠位置', t => {
  const p = phone(t);
  p.loc.begin();
  p.fix(800);
  p.advance(1000);
  p.fix(16, 5, start - 60000);
  assert.equal(p.writes.length, 0);
  p.fix(6);
  const known = p.view.track.lastFix;
  assert.ok(known);
  p.advance(1000);
  p.fix(16, 5, p.now() + 60000);
  p.fix(16, 5, start);
  p.fix(16, 0);
  p.fix(16, NaN);
  p.watches.at(-1).success({ timestamp: p.now(), coords: { latitude: 135, longitude: 200, accuracy: 4 } });
  p.fix(230);
  p.advance(1000);
  p.fix(12, 150);
  p.advance(1000);
  p.fix(-800);
  assert.equal(p.view.track.lastFix, known);
  assert.equal(p.writes.length, 1);
  assert.equal(p.cache.size, 1);
  const fix = JSON.parse(p.writes[0]);
  assert.ok(Math.abs(fix.p[0] - 6) < .01 && Math.abs(fix.p[1]) < .01);
  p.advance(1000);
  p.fix(11);
  assert.equal(p.writes.length, 2);
  assert.equal(p.cache.size, 1);
  assert.equal(p.view.track.lastFix.at, p.now());
});

test('会话记录只在有效期内恢复，旧点不参与计步推算，过期清除', async t => {
  const p = phone(t);
  p.loc.begin();
  p.fix(5);
  p.loc.stop();
  p.advance(60000);
  p.loc.begin(route);
  await flush();
  p.walk();
  assert.ok(p.view.track.paused && p.view.track.source === 'last');
  p.advance(900000);
  assert.equal(p.cache.size, 0);
  assert.equal(p.view.track.lastFix, null);
  p.fix(10);
  p.loc.stop();
  p.advance(901000);
  p.loc.begin();
  assert.equal(p.cache.size, 0);
  assert.equal(p.view.track.p, null);
});

test('会话存储被封锁、写入失败或缓存损坏时仍能在内存定位及停止', t => {
  function blocked() { throw Error('storage blocked') }
  for (const scenario of ['blocked', 'quota', 'malformed', 'outside']) {
    const p = phone(t);
    if (scenario === 'blocked') Object.defineProperty(p.win, 'sessionStorage', { get: blocked });
    if (scenario === 'quota') p.win.sessionStorage.setItem = blocked;
    if (scenario === 'malformed') p.win.sessionStorage.getItem = () => '{';
    if (scenario === 'outside') p.win.sessionStorage.getItem = () =>
      JSON.stringify({ at: start - 500, accuracy: 4, p: [950, 900] });
    p.loc.begin();
    assert.equal(p.view.track.p, null);
    p.fix(10);
    assert.equal(p.view.track.source, 'gps');
    if (scenario === 'blocked' || scenario === 'quota') assert.equal(p.writes.length, 0);
    p.loc.stop({ forget: true });
    p.resources(0);
    assert.equal(p.cache.size, 0);
  }
});

test('自动到达和明确确认到达都只结束一次，之后不处理旧回调、计步或再申请权限', async t => {
  for (const auto of [true, false]) {
    const p = phone(t);
    p.loc.begin(route);
    await flush();
    p.loc.arrive();
    assert.ok(p.view.guiding);
    p.fix(route.to.at[0]);
    assert.ok(p.view.track.near && p.view.guiding);
    p.advance(2000);
    if (auto) p.fix(route.to.at[0]);
    else p.loc.arrive();
    p.resources(0);
    assert.ok(p.view.arrival && !p.view.on && !p.view.guiding);
    assert.equal(p.updates.filter(kind => kind === 'arrive').length, 1);
    const n = p.updates.length;
    p.walk();
    p.fix(1);
    p.fail(1);
    p.loc.retry();
    p.loc.arrive();
    p.hide(true);
    p.hide(false);
    p.advance(60000);
    assert.equal(p.updates.length, n);
    assert.equal(p.prompts.length, 2);
    assert.equal(p.watches.length, 1);
    p.resources(0);
  }
});

test('部分运动权限获批后重试，若方向权限被撤销须注销之前的罗盘监听', async t => {
  let allowHeading = true;
  const p = phone(t, { permission: name => name === 'orientation' && allowHeading ? 'granted' : 'denied' });
  p.loc.begin(route);
  await flush();
  p.resources(1, 0, 1);
  p.fix(8);
  allowHeading = false;
  p.loc.retry();
  await flush();
  p.resources(1, 0, 0);
  p.win.emit('deviceorientation', { webkitCompassHeading: 10, webkitCompassAccuracy: 5 });
  assert.equal(p.view.track.heading, null);
});

test('在终点附近收到权限拒绝、馆外报告或长时间挂起后，旧点不能确认到达', t => {
  for (const reason of ['denied', 'outside', 'stale']) {
    const p = phone(t);
    p.loc.begin(route);
    p.fix(route.to.at[0]);
    assert.ok(p.view.track.near);
    p.advance(2000);
    if (reason === 'denied') p.fail(1);
    if (reason === 'outside') p.fix(800);
    if (reason === 'stale') {
      p.hide(true);
      p.advance(60000);
      p.hide(false);
    }
    assert.equal(p.view.track.near, false, reason);
    p.loc.arrive();
    assert.ok(p.view.guiding && !p.view.arrival);
    assert.equal(p.view.signal,reason==='stale'?'finding':'none');
    assert.equal(p.view.track.route,route);
  }
});

test('WebKit 提供微秒级定位时间时先校正单位，保留毫秒级先后顺序',t=>{
  const p=phone(t);
  p.loc.begin(route);
  p.fix(3,4,p.now()*1000);
  assert.ok(Math.abs(p.view.track.progress-3)<.01);
  p.advance(2000);
  p.fix(8,4,p.now());
  assert.ok(Math.abs(p.view.track.progress-8)<.01);
  p.fix(14,4,(p.now()-1000)*1000);
  p.fix(14,4,(p.now()+1900)*1000);
  assert.ok(Math.abs(p.view.track.progress-8)<.01);
});

test('手机竖屏时忽略基础显示器的横屏角度，横屏时按手机旋转纠正',async t=>{
  const p=phone(t);
  p.loc.begin(route);await flush();p.fix(0);
  for(const [type,angle,actual] of [['portrait-primary',90,0],['landscape-primary',0,90],['landscape-secondary',180,-90]]){
    p.advance(300);
    p.win.screen.orientation={type,angle};p.win.orientation=actual;
    p.win.emit('deviceorientation',{webkitCompassHeading:75,webkitCompassAccuracy:6});
    const expected=p.win.CPGeo.magneticBearing((75+actual+360)%360);
    assert.ok(Math.abs(expected-p.view.track.heading)<1e-5);
  }
});

function captureSamples(p){
  const requests=[];
  p.win.navigator.geolocation.getCurrentPosition=(ok,fail,options)=>requests.push({ok,fail,options});
  return requests;
}

function findOrigin(p,options){
  const calls=[];
  p.loc.findOrigin((point,reason)=>calls.push([point,reason]),options);
  return calls;
}

test('未知系统可用定位规划，首个可靠点立即停表退订，导航仍需指定手机系统',t=>{
  const p=phone(t,{userAgent:''}),samples=captureSamples(p);
  const size=Object.keys(map.index).length;
  assert.equal(p.watches.length,0);
  const calls=findOrigin(p);
  p.resources(1,0,0);
  assert(!p.view.on&&!p.view.guiding&&!p.view.track);
  assert.equal(samples.length,0);
  const {enableHighAccuracy,maximumAge,timeout}=p.watches[0].options;
  assert(enableHighAccuracy&&maximumAge===0&&timeout>0&&timeout<=8000);
  p.fix(15,16);p.advance(1000);p.fix(800);p.advance(1000);
  assert.deepEqual(calls,[]);assert.equal(p.writes.length,0);
  p.fix(6,15,p.now()*1000);
  const [[point,reason]]=calls;
  assert.equal(reason,'');assert.equal(point.k,'position');
  assert.equal(point.name,'当前位置 · '+map.nav.location(...point.p));
  assert.equal(point.measuredAt,p.now());assert.equal(point.accuracy,15);
  assert.equal(point.h,0);assert.equal(point.at,point.p);
  assert(Math.abs(point.p[0]-6)<.01&&Math.abs(point.p[1])<.01);
  assert.equal(Object.keys(map.index).length,size);
  assert.equal(map.nav.route(point,'h7'),null,'当前位置也不能逆向进入 7.1 馆');
  const r=map.nav.route(point,'east');
  assert(r&&r.from===point);
  assert.equal(p.loc.begin(r),false);
  p.resources(0);
  p.advance(20000);p.fix(28);p.fail(1);
  assert.equal(calls.length,1);assert.equal(p.writes.length,1);
  assert(!p.view.denied);assert.deepEqual(p.prompts,[]);
});

test('单次定位落在摊位时就近接入同馆半米网格，地点目录保持不变',t=>{
  const p=phone(t),requests=captureSamples(p);
  delete p.win.navigator.geolocation.watchPosition;
  const calls=findOrigin(p),raw=map.index['贰T69'].p;
  assert.equal(requests.length,1);
  assert.equal(requests[0].options.maximumAge,0);
  requests[0].ok(p.position(raw[0],5,p.now(),raw[1]));
  const [[point]]=calls;
  assert.equal(point.h,2);
  assert(!map.nav.clear(raw)&&map.nav.clear(point.p)&&map.nav.nearest(point.p));
  assert(point.p.every(v=>Number.isInteger(v*2)));
  assert(map.nav.validLeg(raw,point.p));
  assert(map.nav.route(point,'hub'));
  assert(!('id' in point));
  requests[0].fail({code:1});p.advance(10000);
  assert.equal(calls.length,1);assert.equal(p.cache.size,1);
  assert.deepEqual(p.prompts,[]);p.resources(0);
});

test('规划定位在非安全环境、接口缺失、后台及同步拒绝时各返回一次明确原因',t=>{
  for(const [reason,options] of [
    ['upgrade',{secure:false,setup(win){win.location={protocol:'http:'}}}],
    ['unavailable',{secure:false}],
    ['missing',{setup(win){delete win.navigator.geolocation}}],
    ['missing',{setup(win){win.navigator.geolocation={}}}],
    ['hidden',{setup(win){win.document.hidden=true}}],
    ['denied',{setup(win){
      Object.defineProperty(win.navigator,'geolocation',{get(){throw new DOMException('blocked','SecurityError')}});
    }}],
    ['denied',{setup(win){
      win.navigator.geolocation.watchPosition=()=>{throw new DOMException('blocked','NotAllowedError')};
    }}]
  ]){
    const p=phone(t,options),calls=findOrigin(p);
    p.advance(20000);
    assert.deepEqual(calls,[[null,reason]]);
    assert.deepEqual(p.prompts,[]);assert.equal(p.watches.length,0);p.resources(0);
  }
});

test('规划定位限制总等待时间，弱信号、异常时间、无效坐标、场外和静默都不产生起点',t=>{
  for(const single of [true,false]){
    for(const [reason,reading] of [
      ['weak',p=>p.position(3,15.01)],
      ['weak',p=>p.position(3,0)],
      ['weak',p=>p.position(3,NaN)],
      ['weak',p=>p.position(3,5,(p.now()-8501)*1000)],
      ['weak',p=>p.position(3,5,p.now()+1501)],
      ['weak',p=>({timestamp:p.now(),coords:{accuracy:3,latitude:100,longitude:200}})],
      ['outside',p=>p.position(800)],
      ['timeout',null]
    ]){
      const p=phone(t),requests=captureSamples(p);
      if(single)delete p.win.navigator.geolocation.watchPosition;
      const calls=findOrigin(p),send=single?requests[0].ok:p.watches[0].success;
      p.advance(7300);
      if(reading)send(reading(p));
      if(single&&reading)assert.equal(calls.length,1);
      p.advance(700);p.resources(0);
      send(p.position(2));p.advance(10000);
      assert.deepEqual(calls,[[null,reason]]);
      assert.equal(p.cache.size,0);assert.deepEqual(p.prompts,[]);
    }
  }
});

test('取消、换请求、开始导航、停止和页面挂起均使旧定位失效，后台返回时不自行重试',t=>{
  for(const single of [true,false]){
    const p=phone(t),requests=captureSamples(p);
    if(single)delete p.win.navigator.geolocation.watchPosition;
    for(const action of ['cancel','replace','begin','stop','hidden','pagehide']){
      const calls=findOrigin(p);
      const {success,error}=p.watches.at(-1)||{},request=requests.at(-1);
      if(action==='cancel')p.loc.cancelOrigin();
      if(action==='replace'){
        const second=findOrigin(p);
        if(single)requests.at(-1).fail({code:2});else p.fail(2);
        assert.deepEqual(second,[[null,'unavailable']]);
      }
      if(action==='begin'){assert(p.loc.begin());p.loc.stop()}
      if(action==='stop')p.loc.stop();
      if(action==='hidden'){p.hide(true);p.hide(false)}
      if(action==='pagehide'){p.win.emit('pagehide');p.win.emit('pageshow')}
      (single?request.ok:success)(p.position(5));
      (single?request.fail:error)({code:1});
      p.advance(20000);p.resources(0);
      assert.deepEqual(calls,['hidden','pagehide'].includes(action)?[[null,'hidden']]:[]);
      assert(!p.view.denied);assert.equal(p.writes.length,0);
    }
    assert.deepEqual(p.prompts,[]);
  }
});

test('同步回调也释放零号定位监听，成功后不会再处理同一请求的拒绝和超时',t=>{
  const p=phone(t),api=p.win.navigator.geolocation,startWatch=api.watchPosition;
  api.watchPosition=(ok,fail,options)=>{
    const id=startWatch(ok,fail,options);
    ok(p.position(5));fail({code:1});
    return id;
  };
  const calls=findOrigin(p);
  p.resources(0);p.advance(10000);
  assert.equal(calls.length,1);assert.equal(calls[0][0].k,'position');
  assert(!p.view.denied);assert.equal(p.writes.length,1);
});

test('主动重试排除请求前的旧采样，主线程阻塞时也不让迟到的成功回调抢先通过',t=>{
  const p=phone(t);
  findOrigin(p);p.fix(10);p.advance(1000);
  const retry=findOrigin(p,{refresh:true});
  p.fix(10,4,start*1000);
  assert.deepEqual(retry,[]);assert.equal(p.writes.length,1);
  p.fix(12);
  assert.equal(retry[0][0].measuredAt,p.now());
  const late=findOrigin(p,{refresh:true});
  p.win.Date.now=()=>p.now()+9000;
  p.fix(14,4,p.win.Date.now());
  assert.deepEqual(late,[[null,'timeout']]);assert.equal(p.writes.length,2);
  p.resources(0);
});

test('仅本页主动取得且 8.5 秒内的可靠点可复用，主动重试始终请求新位置，拒绝或遗忘后失效',t=>{
  const p=phone(t);
  p.cache.set('cpmap.cp33.lastfix.1',JSON.stringify({at:p.now(),p:[26,0],accuracy:3}));
  const calls=findOrigin(p);
  assert.deepEqual(calls,[],'不能使用前一页留下的会话记录规划');
  p.fix(4);calls[0][0].p[0]=999;
  p.loc.cancelOrigin();p.advance(8500);
  const [[cached]]=findOrigin(p);
  assert(Math.abs(cached.p[0]-4)<.01);assert.equal(cached.measuredAt,start);
  assert.equal(p.watches.length,1);assert.equal(p.writes.length,1);
  p.advance(1);
  const newCalls=findOrigin(p);
  assert.deepEqual(newCalls,[]);p.fix(9);
  const retry=findOrigin(p,{refresh:true});
  assert.deepEqual(retry,[]);assert.equal(p.watches.length,3);
  p.fail(1);
  assert.deepEqual(retry,[[null,'denied']]);assert.equal(p.cache.size,0);
  assert.deepEqual(findOrigin(p),[[null,'denied']]);
  assert.equal(p.watches.length,3);
  const granted=findOrigin(p,{refresh:true});
  p.fix(13);assert(granted[0][0]&&!p.view.denied);
  p.loc.stop({forget:true});
  assert.equal(p.cache.size,0);
  assert.deepEqual(findOrigin(p),[]);p.loc.cancelOrigin();p.resources(0);
  p.loc.begin();p.fix(18);p.loc.stop();
  const [[latest]]=findOrigin(p);
  assert(Math.abs(latest.p[0]-18)<.01);p.resources(0);
});

test('禁用会话存储时导航可接力规划位置，临时起点不能用于强制校准，超过 45 秒先等新定位',async t=>{
  for(const delay of [3000,45001]){
    const p=phone(t,{setup(win){
      Object.defineProperty(win,'sessionStorage',{get(){throw Error('blocked')}});
    }});
    const calls=findOrigin(p);p.fix(12);
    const [[point]]=calls,r=map.nav.route(point,'east');
    assert.equal(p.writes.length,0);assert.deepEqual(p.prompts,[]);
    p.advance(delay);
    assert(p.loc.begin(r));await flush();
    assert.equal(p.view.track.source,'last');assert.equal(p.view.track.measuredAt,start);
    assert.equal(p.view.track.paused,delay>45000);
    const requests=captureSamples(p),results=p.calibrate();
    requests[0].ok(p.position(12,4,point.measuredAt));
    assert.deepEqual(results,[[false]]);
    assert.equal(p.view.track.source,'last');
    assert.equal(p.view.track.measuredAt,start);
    p.fail(3);p.walk();
    assert.equal(p.view.track.progress>0,delay<=45000);
    p.fix(17);assert.equal(p.view.track.source,'gps');
    p.fail(1);assert.equal(p.view.track.p,null);
    p.loc.stop();p.resources(0);
    assert.deepEqual(findOrigin(p),[[null,'denied']]);
  }
});

test('拒绝后即使会话缓存无法删除，后续导航也不会恢复已撤销的位置',t=>{
  const p=phone(t);
  findOrigin(p);p.fix(7);
  p.win.sessionStorage.removeItem=()=>{throw Error('read only')};
  const retry=findOrigin(p,{refresh:true});p.fail(1);
  assert.deepEqual(retry,[[null,'denied']]);assert.equal(p.cache.size,1);
  p.loc.begin(route);
  assert.equal(p.view.track.p,null);assert.equal(p.view.track.lastFix,null);
  p.loc.stop();p.resources(0);
});

test('实测跳变、场外、精度变差或刷新失败时不复用旧起点，导航仍保留上次定位可供参考',t=>{
  for(const report of ['jump','outside','coarse','weak','retry','cancel']){
    const p=phone(t);
    p.loc.begin();p.fix(2);p.advance(1000);
    if(report==='jump')p.fix(220);
    if(report==='outside')p.fix(800);
    if(report==='coarse')p.fix(8,16);
    if(report==='weak')p.fix(8,90);
    p.loc.stop();
    if(report==='retry'||report==='cancel'){
      const retry=findOrigin(p,{refresh:true});
      if(report==='retry'){
        p.fail(3);assert.deepEqual(retry,[[null,'timeout']]);
      }else p.loc.cancelOrigin();
    }
    const calls=findOrigin(p);
    assert.equal(calls.length,report==='cancel'?1:0,report);
    p.loc.cancelOrigin();
    assert.equal(p.cache.size,1);assert.equal(p.writes.length,1);
    p.loc.begin(route);
    assert.equal(p.view.track.source,'last');assert.equal(p.view.track.measuredAt,start);
    assert(Math.abs(p.view.track.p[0]-2)<.01);
    p.loc.stop();p.resources(0);
  }
});

test('重新允许定位后即使第一读数仍在场外，下一次也可正常请求定位',t=>{
  const p=phone(t);
  findOrigin(p);p.fail(1);assert(p.view.denied);
  const retry=findOrigin(p,{refresh:true});
  p.fix(800);p.advance(8000);
  assert.deepEqual(retry,[[null,'outside']]);assert(!p.view.denied);
  const next=findOrigin(p);
  assert.deepEqual(next,[]);p.fix(4);
  assert.equal(next[0][0].k,'position');p.resources(0);
});

test('只在前台导航补取定位，已知获权但尚无读数时也尝试，等待授权期间不重复请求',async t=>{
  for(const state of ['granted','prompt','unsupported']){
    const p=phone(t),requests=captureSamples(p);
    p.win.navigator.permissions={async query({name}){
      if(state==='unsupported')throw Error('unknown permission');
      return {state:name==='geolocation'?state:'prompt'};
    }};
    p.loc.begin();p.fix(0);p.advance(9000);p.win.emit('online');
    assert.equal(requests.length,0);
    p.loc.stop({forget:true});p.loc.begin(route);await flush();
    p.advance(3000);
    assert.equal(requests.length,state==='granted'?1:0);
    p.advance(30000);p.win.emit('online');
    assert.equal(requests.length,state==='granted'?1:0);
    assert.equal(p.watches.length,2);
    assert.equal(p.view.track.p,null);
    if(state==='granted')requests[0].fail({code:3});
    p.fail(2);p.win.emit('online');
    assert.equal(requests.length,state==='granted'?2:1);
    requests.at(-1).fail({code:1});
    p.win.emit('online');p.advance(30000);
    assert(p.view.denied);assert.equal(p.active.size,0);
    assert.equal(requests.length,state==='granted'?2:1);
    assert.equal(p.prompts.length,2);
    p.loc.stop();p.resources(0);
  }
});

test('离线时定位保持监听，连续新读数免补取，静默约三秒后一次只取一个新位置',async t=>{
  const p=phone(t,{online:false}),requests=captureSamples(p);
  p.loc.begin(route);await flush();p.fix(0);
  for(let i=1;i<=5;i++){p.advance(1500);p.fix(i)}
  p.advance(2999);assert.equal(requests.length,0);
  p.advance(1);assert.equal(requests.length,1);
  const {enableHighAccuracy,maximumAge,timeout}=requests[0].options;
  assert(enableHighAccuracy&&maximumAge===0&&timeout>0&&timeout<=3000);
  p.advance(3000);p.win.emit('online');
  assert.equal(requests.length,1);
  p.fix(9);requests[0].fail({code:3});
  assert(p.view.hasSignal&&!p.view.track.lost);
  p.advance(3000);assert.equal(requests.length,2);
  requests[1].ok(p.position(15,4,p.now()*1000));
  assert(Math.abs(p.view.track.progress-15)<.01);
  p.advance(3000);requests[2].ok(p.position(20,4,p.now()-3000));
  assert(Math.abs(p.view.track.progress-15)<.01,'重复采样不能推进位置');
  p.advance(3000);assert.equal(requests.length,4);
  requests[3].fail({code:3});
  assert.equal(p.view.hasSignal,false);
  p.win.navigator.onLine=true;p.win.emit('online');
  assert.equal(requests.length,5);
  requests[4].ok(p.position(18));
  assert(Math.abs(p.view.track.progress-18)<.01);
  assert.equal(p.watches.length,1);assert.equal(p.prompts.length,2);p.resources(1);
  p.loc.stop();p.resources(0);
});

test('迟到的定位按采集时间过期，重复弱读数不延后下一次补取',async t=>{
  const p=phone(t),requests=captureSamples(p);
  p.loc.begin(route);await flush();p.fix(1,4,start-8000);
  p.advance(1500);
  assert.equal(p.view.hasSignal,false);
  assert.equal(p.view.track.source,'last');
  p.fix(100,80);p.advance(1500);
  assert.equal(requests.length,1);
  requests[0].ok(p.position(50,80));p.advance(1000);p.fix(60,80);p.advance(2000);
  assert.equal(requests.length,2);assert(Math.abs(p.view.track.progress-1)<.01);
  requests[1].ok(p.position(7));p.win.emit('online');
  assert.equal(requests.length,2);assert(Math.abs(p.view.track.progress-7)<.01);
  p.loc.stop();p.resources(0);
});

test('补取期间切换系统保留进度，挂起、重新校准、拒绝和重试后旧回调均失效',async t=>{
  const p=phone(t,{setup(win){win.localStorage=preferences()}}),requests=captureSamples(p);
  p.loc.begin(route);await flush();p.fix(5);p.advance(3000);
  p.loc.selectSystem('android');p.resources(1);
  requests[0].ok(p.position(9));assert(Math.abs(p.view.track.progress-9)<.01);
  p.advance(3000);p.hide(true);p.win.emit('online');p.advance(9000);
  p.resources(0);assert.equal(requests.length,2);
  p.hide(false);p.fix(12);p.advance(3000);
  requests[1].fail({code:1});assert(!p.view.denied);
  const results=p.calibrate();p.win.emit('online');p.advance(3000);
  assert.equal(requests.length,4);assert.equal(p.active.size,1);
  requests[3].ok(p.position(15));assert.deepEqual(results,[[true]]);
  p.resources(1);p.advance(500);
  requests[2].ok(p.position(25));
  assert(Math.abs(p.view.track.progress-15)<.01);assert.equal(p.view.track.source,'gps');
  p.fail(2);p.win.emit('online');p.fail(1);
  p.loc.retry();p.advance(1000);p.fix(6);p.advance(3000);
  requests[4].ok(p.position(25));assert(Math.abs(p.view.track.progress-6)<.01);
  requests[5].fail({name:'SecurityError'});
  assert(p.view.denied);assert.equal(p.cache.size,0);assert.equal(p.view.track.p,null);
  p.advance(30000);p.win.emit('online');assert.equal(requests.length,6);
  p.loc.stop();p.resources(0);assert.equal(p.win.count('online'),0);
});

test('折叠时只在实测步行后显示步行估算，标示预估范围，定位恢复后移除估算',async t=>{
  const p=phone(t),requests=captureSamples(p),ui=p.win.CPNavUI;
  const readout=()=>ui.readout(p.view);
  p.loc.begin(route);await flush();p.fail(2);
  p.walk();assert.equal(p.view.track.p,null);assert.doesNotMatch(readout(),/步行估算|预估范围/);
  p.fix(0);p.fail(2);p.advance(3000);
  assert(p.view.track.progress<.01);assert.doesNotMatch(readout(),/步行估算/);
  p.walk();assert.match(readout(),/步行估算/);assert.match(readout(),/预估范围/);
  assert.equal(p.view.signal,'none');assert.equal(ui.marker({loc:p.view}).uncertain,true);
  const distance=p.view.track.progress;p.advance(10000);
  assert.equal(p.view.track.progress,distance);
  assert(p.view.noMotionData);assert.match(readout(),/步行估算/);
  requests[0].ok(p.position(14));
  assert.match(readout(),/信号正常/);assert.doesNotMatch(readout(),/步行估算/);
  assert.match(readout(),/预估范围/);assert.equal(ui.marker({loc:p.view}).uncertain,false);
  assert(Math.abs(p.view.track.progress-14)<.01);
  p.loc.stop();p.resources(0);
});

test('目的地附近静止时只补取新鲜定位，结束后迟到的定位无效',async t=>{
  for(const stopped of [false,true]){
    const p=phone(t);
    const pending=captureSamples(p);
    p.loc.begin(route);await flush();p.fix(route.to.at[0]);
    p.advance(3600);
    assert.equal(pending.length,1);
    assert.equal(pending[0].options.maximumAge,0);
    if(stopped)p.loc.stop();
    pending[0].ok(p.position(route.to.at[0]));
    assert.equal(p.view.arrival,!stopped);
    assert.equal(p.view.on,false);
    p.resources(0);
  }
});

test('允许运动访问但没有传感器回调时可告知用户，数据恢复后撤销提醒',async t=>{
  const p=phone(t);
  p.loc.begin(route);await flush();
  p.advance(10000);
  assert.equal(p.view.noMotionData,true);
  p.win.emit('devicemotion',{accelerationIncludingGravity:{x:0,y:0,z:9.807}});
  assert.equal(p.view.noMotionData,false);
  p.loc.stop();p.resources(0);
});

test('强制校准立即取一次高精度定位，保留监听和计步，重复点击不叠加，校准成功后跟随',async t=>{
  const p=phone(t),requests=captureSamples(p);
  p.loc.begin(route);await flush();
  const walking=p.position(10);walking.coords.speed=1.25;p.watches[0].success(walking);
  p.advance(500);p.view.follow=false;
  const results=p.calibrate(),duplicate=p.calibrate();
  assert(p.view.calibrating);assert.equal(p.updates.at(-1),'quality');
  assert.equal(requests.length,1);
  const {enableHighAccuracy,maximumAge,timeout}=requests[0].options;
  assert(enableHighAccuracy&&maximumAge===0&&timeout>=4000&&timeout<=6000);
  p.walk();assert(p.view.track.progress>11);
  assert.equal(p.view.track.source,'steps');assert.equal(p.view.signal,'normal');
  assert.equal(p.watches.length,1);assert.equal(requests.length,1);
  assert.deepEqual(results,[]);assert.deepEqual(duplicate,[]);
  requests[0].ok(p.position(15,4,p.now()*1000));
  assert.deepEqual(results,[[true]]);assert.deepEqual(duplicate,[]);
  assert(!p.view.calibrating&&p.view.follow);
  assert.equal(p.updates.at(-1),'fix');assert.equal(p.view.signal,'normal');
  assert.equal(p.view.track.route,route);assert.equal(p.view.track.measuredAt,p.now());
  assert.equal(p.prompts.length,2);p.resources(1);
  requests[0].fail({code:1});assert.equal(p.view.denied,false);
  p.loc.stop();p.resources(0);
});

test('原地校准允许浏览器复核同一实时读数，不延长时效、不重复计算到达或跳过新坐标',t=>{
  for(const action of ['still','move','denied','hide','other','expired','lost']){
    const p=phone(t),requests=captureSamples(p);
    p.loc.begin(route);
    const end=route.to.at[0];
    p.fix(end);p.advance(action==='expired'?3100:1750);
    if(action==='lost')p.fail(2);
    const results=p.calibrate(),request=requests.at(-1);
    assert.equal(request.options.maximumAge,['lost','expired'].includes(action)?0:3000);
    request.ok(p.position(action==='other'?end-1:end,4,start));
    if(action==='move')p.fix(end-10);
    if(action==='denied')p.fail(1);
    if(action==='hide')p.hide(true);
    p.advance(350);
    assert.deepEqual(results,action==='hide'?[]:[[action==='still'||action==='move']],action);
    assert.equal(p.view.arrival,false);
    if(action==='move')assert(Math.abs(p.view.track.progress-(end-10))<.01);
    if(action==='still'){
      assert.equal(p.view.track.measuredAt,start);
      assert.equal(p.writes.length,1);
      p.advance(6500);
      assert.equal(p.view.signal,'none');
    }
    p.loc.stop();p.resources(0);
  }
});

test('强制校准只接受可用的新读数，拒绝跳点、场外、过差精度、无效时间和静默，不改变可靠位置',t=>{
  for(const [kind,expected] of [['jump','weak'],['outside','none'],['poor','weak'],['invalid','none'],
      ['stale','none'],['future','none'],['timeout','none'],['late','none'],['error','none']]){
    const p=phone(t),requests=captureSamples(p);
    p.loc.begin(route);p.fix(5);p.advance(100);p.view.follow=false;
    const {p:point,lastFix,progress}=p.view.track,results=p.calibrate();
    const {ok,fail,options}=requests[0];
    if(kind==='jump')ok(p.position(120));
    if(kind==='outside')ok(p.position(800));
    if(kind==='poor')ok(p.position(10,200));
    if(kind==='invalid')ok(p.position(10,NaN));
    if(kind==='stale')ok(p.position(10,5,p.now()-1));
    if(kind==='future')ok(p.position(10,5,p.now()+50000));
    if(kind==='timeout'){
      p.advance(options.timeout-1);assert.deepEqual(results,[]);p.advance(1);
    }
    if(kind==='late'){
      p.win.Date.now=()=>p.now()+options.timeout;
      ok(p.position(10,5,p.win.Date.now()));
    }
    if(kind==='error'){fail({code:2});p.advance(300)}
    assert.deepEqual(results,[[false]],kind);
    assert.equal(p.view.signal,expected,kind);assert(!p.view.calibrating&&!p.view.follow);
    assert.equal(p.view.track.p,point,kind);assert.equal(p.view.track.lastFix,lastFix,kind);
    assert.equal(p.view.track.progress,progress);assert.equal(p.view.track.route,route);
    assert.equal(p.view.track.paused,false);assert.equal(p.writes.length,1);
    fail({code:1});ok(p.position(15));
    assert.deepEqual(results,[[false]]);assert.equal(p.cache.size,1);assert.equal(p.writes.length,1);
    assert.equal(requests.length,1);p.loc.stop();p.resources(0);
  }
});

test('平台短暂报告位置不可用后，紧接着的持续定位可完成本次校准',t=>{
  const p=phone(t),requests=captureSamples(p);
  p.loc.begin(route);p.fail(2);
  const result=p.calibrate();
  requests[0].fail({code:2});p.advance(40);p.fail(2);p.fix(12);
  p.advance(500);
  assert.deepEqual(result,[[true]]);
  assert.equal(p.view.signal,'normal');
  assert(Math.abs(p.view.track.progress-12)<.01);
  p.loc.stop();p.resources(0);
});

test('强制校准可使用已验证的粗定位，保留信号弱，后续监听恢复精确定位',async t=>{
  for(const oneShot of [false,true]){
    const p=phone(t,{permission:()=>'denied'});
    const requests=oneShot?captureSamples(p):[];
    if(oneShot)delete p.win.navigator.geolocation.watchPosition;
    p.loc.begin(route);await flush();
    const results=p.calibrate();
    if(oneShot){
      assert.equal(requests.length,2);
      requests[0].ok(p.position(2));assert.deepEqual(results,[]);
      requests[1].ok(p.position(8,18));
    }else{
      assert.deepEqual([...p.active],[0,1]);
      p.fix(8,18);
      assert.deepEqual([...p.active],[0]);
      p.fail(1);assert(!p.view.denied);
    }
    assert.deepEqual(results,[[true]]);
    assert.equal(p.view.signal,'weak');assert(p.view.hasSignal);
    assert(Math.abs(p.view.track.progress-8)<.01);assert.equal(p.cache.size,0);
    p.advance(3000);
    if(oneShot)requests[2].ok(p.position(12));
    else p.watches[0].success(p.position(12));
    assert.equal(p.view.signal,'normal');assert.equal(p.prompts.length,2);
    assert.equal(p.cache.size,1);assert(Math.abs(p.view.track.progress-12)<.01);
    p.loc.stop();p.resources(0);
  }
});

test('定位监听先收到新读数可结束强制校准，停止、挂起和下一次导航不处理旧请求',async t=>{
  for(const scenario of ['watch','hide','stop','replace']){
    const p=phone(t),requests=captureSamples(p);
    p.loc.begin(route);await flush();
    const results=p.calibrate();
    if(scenario==='watch')p.fix(3);
    if(scenario==='hide'){
      p.hide(true);p.resources(0);
      assert.deepEqual(p.calibrate(),[]);assert.equal(requests.length,1);
      p.hide(false);
    }
    if(scenario==='stop')p.loc.stop();
    if(scenario==='replace')p.loc.begin(route);
    assert.equal(p.view.calibrating,false);
    p.advance(100);
    requests[0].ok(p.position(10));requests[0].fail({code:1});p.advance(6000);
    assert.equal(p.view.denied,false);
    assert.deepEqual(results,scenario==='watch'?[[true]]:[]);
    assert.equal(p.writes.length,scenario==='watch'?1:0);
    p.loc.stop();p.resources(0);
  }
});

test('仅单次定位时拒绝后强制校准可恢复定时补取，不重复询问运动权限',async t=>{
  const p=phone(t),requests=captureSamples(p);
  delete p.win.navigator.geolocation.watchPosition;
  p.loc.begin(route);await flush();
  requests[0].fail({code:1});p.advance(6000);
  assert(p.view.denied);assert.equal(requests.length,1);
  const results=p.calibrate();
  requests[1].ok(p.position(4));
  assert.deepEqual(results,[[true]]);assert.equal(requests.length,2);
  assert.equal(p.view.signal,'normal');assert(!p.view.denied);
  p.advance(3000);assert.equal(requests.length,3);
  requests[2].ok(p.position(10));assert(Math.abs(p.view.track.progress-10)<.01);
  assert.equal(p.prompts.length,2);p.loc.stop();p.resources(0);
});

test('仅能监听时校准超时、挂起和同步成功都释放临时监听，不影响主监听',async t=>{
  const p=phone(t);
  p.loc.begin(route);await flush();
  const timeout=p.calibrate();
  p.advance(5000);
  assert.deepEqual(timeout,[[false]]);
  assert.deepEqual([...p.active],[0]);
  p.fix(15);p.fail(1);assert(!p.view.denied&&!p.view.track.p);
  const hidden=p.calibrate();
  p.hide(true);p.resources(0);p.hide(false);
  p.watches[2].success(p.position(20));assert.deepEqual(hidden,[]);
  assert.equal(p.view.track.p,null);p.resources(1);
  const api=p.win.navigator.geolocation,watch=api.watchPosition;
  api.watchPosition=(ok,fail,options)=>{
    const id=watch(ok,fail,options);
    ok(p.position(3));return id;
  };
  assert.deepEqual(p.calibrate(),[[true]]);
  assert.deepEqual([...p.active],[3]);assert.equal(p.view.signal,'normal');
  assert.equal(p.prompts.length,2);p.loc.stop();p.resources(0);
});

function directEvents(win) {
  win.DeviceMotionEvent = function DeviceMotionEvent() {};
  win.DeviceOrientationEvent = function DeviceOrientationEvent() {};
}

test('Android Chrome、Firefox、厂商与应用内浏览器在 HTTPS 主动开始后才订阅', async t=>{
  for(const userAgent of [android,'Mozilla/5.0 (Android 15; Mobile; rv:145.0) Gecko/145.0 Firefox/145.0',
      android+' SamsungBrowser/28.0',android+' MicroMessenger/8.0','Mozilla/5.0 (Linux; Adr 13; zh-CN)',
      'Mozilla/5.0 (Linux) Reduced']){
    const p=phone(t,{userAgent,setup(win){
      directEvents(win);
      if(userAgent.endsWith('Reduced'))win.navigator.userAgentData={platform:'Android',mobile:true};
    }});
    assert.equal(p.view.android,true);assert.equal(p.view.canGuide,true);
    p.resources(0);
    assert.ok(p.loc.begin());p.resources(1,0,0);
    p.fix(0);p.loc.stop({forget:true});
    assert.ok(p.loc.begin(route));await flush();
    p.resources(1);assert.deepEqual(p.prompts,[]);
    p.fix(0);p.fail(2);p.walk();
    assert(p.view.track.progress>1&&p.view.track.uncertain);
    p.hide(true);p.resources(0);p.hide(false);p.resources(1);
    p.loc.stop();p.resources(0);
  }
});

test('Android 绝对方向与相对事件交错，横屏原生设备以实际角度为准',async t=>{
  const p=phone(t,{userAgent:android,setup:directEvents});
  p.loc.begin(route);await flush();p.fix(0);
  for(const [type,angle] of [['landscape-primary',0],['portrait-primary',90],['landscape-secondary',270]]){
    p.win.screen.orientation={type,angle};
    for(let n=0;n<12;n++){
      p.advance(100);
      p.win.emit('deviceorientationabsolute',{absolute:true,alpha:300,beta:0,gamma:0});
      p.win.emit('deviceorientation',{absolute:false,alpha:123,beta:10,gamma:0});
    }
    const expected=p.win.CPGeo.magneticBearing(60+angle);
    assert(Math.abs(p.view.track.heading-expected)<.001);
  }
  for(let n=0;n<80;n++){
    p.advance(100);
    p.win.emit('deviceorientation',{absolute:false,alpha:240,beta:0,gamma:0});
  }
  assert.equal(p.view.track.heading,null);
  p.loc.stop();p.resources(0);
});

test('Android 有权限方法时同步请求绝对方向，方向弹窗挂起不阻塞定位和计步',async t=>{
  let grant;
  const args=[];
  const p=phone(t,{userAgent:android,setup(win){
    win.DeviceOrientationEvent.requestPermission=absolute=>{
      args.push(absolute);
      return new Promise(resolve=>{grant=resolve});
    };
  }});
  p.loc.begin(route);
  assert.deepEqual(args,[true]);assert.deepEqual(p.prompts,['motion']);
  await flush();p.resources(1,1,0);p.fix(0);p.fail(3);p.walk();
  assert(p.view.track.progress>1);
  p.loc.stop();grant('granted');await flush();p.resources(0);
});

test('Android 待系统授权时不自动撤销重订，先收到回调后再处理长时间无响应',async t=>{
  const p=phone(t,{userAgent:android,setup:directEvents});
  p.loc.begin(route);await flush();
  p.advance(75000);assert.equal(p.watches.length,1);p.resources(1);
  p.fix(0);p.advance(30000);
  assert.equal(p.watches.length,2);p.resources(1);
  p.fail(1);p.advance(85000);assert.equal(p.watches.length,2);
  p.loc.stop();p.resources(0);
});

test('Firefox 低频线性加速度仍可计步，空壳与全零重力不能虚报有效运动数据',async t=>{
  const p=phone(t,{userAgent:android,setup:directEvents});
  p.loc.begin(route);await flush();p.fix(0);
  const blank={x:null,y:null,z:null};
  for(let i=0;i<100;i++){
    p.advance(100);
    p.win.emit('devicemotion',{accelerationIncludingGravity:i%2?blank:{x:0,y:0,z:0},acceleration:blank});
  }
  assert.equal(p.view.noMotionData,true);assert(p.view.track.progress<.01);
  for(let i=0;i<55;i++){
    p.advance(i%3===0?120:100);
    const value=1.6*Math.sin(4*Math.PI*(p.now()-start)/1000);
    p.win.emit('devicemotion',{accelerationIncludingGravity:blank,acceleration:{x:0,y:0,z:value}});
  }
  assert.equal(p.view.noMotionData,false);assert(p.view.track.progress>3);
  p.loc.stop();p.resources(0);
});

test('Android 当前页缺少部分或全部接口时按可用能力降级',async t=>{
  for(const missing of ['gps','motion','both']){
    const p=phone(t,{userAgent:android,setup(win){
      directEvents(win);
      if(missing!=='gps')delete win.DeviceMotionEvent;
      if(missing!=='motion')delete win.navigator.geolocation;
    }});
    if(missing==='both'){
      assert.equal(p.view.canGuide,false);
      assert.equal(p.loc.begin(route),false);p.resources(0);
      continue;
    }
    assert.equal(p.loc.begin(route),true);await flush();
    if(missing==='gps'){
      assert.equal(p.view.geoMissing,true);
      p.advance(65000);assert.equal(p.watches.length,0);
      assert.deepEqual(p.calibrate(),[[false]]);
      p.walk();assert.equal(p.view.track.progress,0);assert.equal(p.view.track.p,null);
    }else{
      p.resources(1,0,1);p.fix(4);assert(p.view.hasSignal);
      assert.equal(p.view.motion,'unsupported');
    }
    p.loc.stop();p.resources(0);
  }
});

test('Chrome 无有效运动数据时，用户重试才切换加速度计，后台停止且恢复不重复计步',async t=>{
  const devices=[];
  const p=phone(t,{userAgent:android,setup(win){
    directEvents(win);
    win.Accelerometer=class {
      constructor(options){assert.equal(options.frequency,60);devices.push(this)}
      start(){this.running=true}
      stop(){this.running=false}
    };
  }});
  p.loc.begin(route);await flush();
  p.advance(12000);assert(p.view.noMotionData);assert.equal(devices.length,0);
  p.loc.retry();await flush();
  p.fix(0);
  const first=devices[0];assert(first.running);p.resources(1,0,1);
  for(let i=0;i<190;i++){
    p.advance(20);
    Object.assign(first,{x:0,y:0,z:9.807+1.6*Math.sin(4*Math.PI*i/50)});
    first.onreading();
  }
  assert(p.view.track.progress>1);
  const late=first.onreading;
  p.hide(true);assert(!first.running);p.resources(0);p.hide(false);
  assert.equal(devices.length,2);assert(devices[1].running);p.resources(1,0,1);
  const before=p.view.track.progress;late();assert.equal(p.view.track.progress,before);
  devices[1].onerror({error:{name:'NotAllowedError'}});
  assert.equal(p.view.motion,'denied');assert(!devices[1].running);
  p.loc.stop();p.resources(0);late();
});

test('系统拒绝访问运动数据时不切换接口，硬件异常不阻断 GPS',async t=>{
  for(const kind of ['denied','missing','blocked']){
    let constructed=0;
    const p=phone(t,{userAgent:android,permission:()=>'denied',setup(win){
      if(kind!=='denied')delete win.DeviceMotionEvent;
      win.Accelerometer=class {
        constructor(){
          constructed++;
          throw new DOMException('unavailable',kind==='missing'?'NotReadableError':'SecurityError');
        }
      };
    }});
    p.loc.begin(route);await flush();p.fix(0);p.advance(1000);p.fix(5);
    assert.equal(constructed,kind==='denied'?0:1);
    assert.equal(p.view.motion,kind==='missing'?'unavailable':'denied');
    assert(p.view.hasSignal&&p.view.track.progress>4);
    p.loc.stop();p.resources(0);
  }
});

test('定位监听或强制校准返回权限撤销时丢弃系统位置和衍生路线，停止推步',async t=>{
  for(const revokeViaCalibration of [false,true]){
    const p=phone(t,{userAgent:android,setup:directEvents}),requests=captureSamples(p);
    p.loc.begin(route);await flush();p.fix(1);
    p.walk();assert.equal(p.view.track.source,'steps');
    const results=p.calibrate();
    if(revokeViaCalibration)requests.at(-1).fail({code:1});
    else p.fail(1);
    assert.deepEqual(results,[[false]]);assert(!p.view.calibrating);
    requests.at(-1).ok(p.position(8));assert(p.view.denied);
    assert.equal(p.cache.size,0);assert.equal(p.view.track.lastFix,null);
    assert.equal(p.view.track.p,null);p.walk();
    assert.equal(p.view.track.progress,0);assert.equal(p.view.track.route,route);
    p.loc.stop();p.resources(0);
  }
});

test('系统锁定竖屏时，应用内横屏开关也会校正手机上沿指向',async t=>{
  const p=phone(t,{userAgent:android,setup:directEvents});
  p.loc.begin(route);await flush();p.fix(2);
  const prev=map.screen;
  try{
    for(const rotation of [0,90,0]){
      map.screen={rotation};
      for(let n=0;n<10;n++){
        p.advance(100);
        p.win.emit('deviceorientationabsolute',{absolute:true,alpha:300,beta:0,gamma:0});
      }
      assert(Math.abs(p.view.track.heading-p.win.CPGeo.magneticBearing(60+rotation))<.01);
    }
  }finally{map.screen=prev;p.loc.stop()}
});

const systemPreference = 'cpmap.nav.system.v1';
function preferences(values = new Map()) {
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key,value) => values.set(key,value),
    removeItem: key => values.delete(key)
  };
}

test('系统信息缺失或冲突时不猜测，用户指定后可定位，自动模式能重新识别', t => {
  for (const setup of [
    nav=>{nav.userAgentData={mobile:true}},
    nav=>{nav.userAgent=android;nav.userAgentData={platform:'iOS'}},
    nav=>{nav.userAgent=iphone;nav.userAgentData={platform:'Android'}},
    nav=>{for(const k of ['userAgent','platform','userAgentData','maxTouchPoints'])
      Object.defineProperty(nav,k,{configurable:true,get(){throw new DOMException('private','SecurityError')}})}
  ]) {
    const p=phone(t,{userAgent:'',setup(win){win.localStorage=preferences();setup(win.navigator)}});
    assert.equal(p.view.mobile,false);assert.equal(p.view.mode,'auto');
    assert.equal(p.loc.begin(route),false);assert.equal(p.loc.begin(null),false);
    assert(p.loc.selectSystem('android'));assert(p.view.android&&!p.view.ios);
    assert(p.loc.selectSystem('ios'));assert(p.view.ios&&!p.view.android);
    assert.deepEqual(p.prompts,[]);p.resources(0);
    assert(p.loc.selectSystem('auto'));assert.equal(p.view.system,'');
    Object.defineProperty(p.win.navigator,'userAgentData',{value:{platform:'iOS'}});
    Object.defineProperty(p.win.navigator,'userAgent',{value:''});
    p.loc.selectSystem('auto');assert.equal(p.view.system,'ios');
    assert(p.loc.begin(null));p.resources(1,0,0);p.loc.stop();p.resources(0);
  }
});

test('手动系统偏好只写枚举，错误值无效，临时选择不覆盖已保存偏好', t => {
  const values=new Map([[systemPreference,'not-a-profile'],['unrelated','unchanged']]);
  const create=()=>phone(t,{setup(win){win.localStorage=preferences(values)}});
  const p=create();assert.equal(p.view.system,'ios');
  for(const id of [null,undefined,'auto:ios','ANDROID','__proto__',1])assert.equal(p.loc.selectSystem(id),false);
  assert.equal(values.get(systemPreference),'not-a-profile');
  p.loc.selectSystem('android');
  assert.equal(values.get(systemPreference),'android');assert.equal(p.view.temporary,false);
  const q=create();assert.equal(q.view.system,'android');assert.equal(q.view.detected,'ios');
  q.loc.selectSystem('ios',{temporary:true});
  assert.equal(q.view.temporary,true);assert.equal(q.view.system,'ios');
  assert.equal(create().view.system,'android');
  q.loc.selectSystem('auto');
  assert.deepEqual([...values],[['unrelated','unchanged']]);
  assert.equal(create().view.mode,'auto');p.resources(0);q.resources(0);
});

test('系统偏好无法保存或只读时立即生效并标为本页，刷新不冒充已保存', t => {
  for(const fail of ['blocked','quota','silent']){
    const p=phone(t,{userAgent:'',setup(win){
      const deny=()=>{throw new Error('blocked')};
      win.localStorage=preferences();
      if(fail==='blocked')Object.defineProperty(win,'localStorage',{get:deny});
      else win.localStorage.setItem=fail==='silent'?()=>{}:deny;
    }});
    assert(p.loc.selectSystem('ios'));
    assert(p.view.temporary&&p.view.ios&&p.view.canGuide);p.resources(0);
    assert(p.loc.begin());p.fix(7);assert(p.view.hasSignal);p.loc.stop();
  }
});

test('运行中切换系统保留方向以外的进度与定位订阅，未识别时退回普通路线',async t=>{
  const p=phone(t,{userAgent:'',setup(win){win.localStorage=preferences()}});
  p.loc.selectSystem('android');p.loc.begin(route);await flush();p.fix(0);p.walk();
  const progress=p.view.track.progress,watch=p.watches[0];
  assert(progress>0);assert.equal(p.prompts.length,2);
  for(const id of ['ios','android','android','ios']){
    assert(p.loc.selectSystem(id));
    assert.equal(p.view.track.progress,progress);
    assert.equal(p.view.track.route,route);
    assert.equal(p.watches.length,1);assert.equal(p.prompts.length,2);
    p.resources(1);
  }
  p.loc.selectSystem('auto');p.resources(0);
  assert.equal(p.view.guiding,false);assert.equal(p.view.track,null);assert.equal(p.cache.size,0);
  watch.success(p.position(30));assert.equal(p.cache.size,0);
});

test('系统切换后旧授权失效，等待用户重试。拒绝授权不会因切换而恢复',async t=>{
  let ok,grant=new Promise(resolve=>{ok=resolve});
  const p=phone(t,{permission:()=>grant,setup(win){win.localStorage=preferences()}});
  p.loc.begin(route);p.loc.selectSystem('android');ok('granted');await flush();
  p.resources(1,0,0);assert.equal(p.view.motion,'unavailable');
  grant='denied';p.loc.retry();await flush();p.fail(1);p.loc.selectSystem('ios');
  assert.equal(p.view.motion,'denied');assert(p.view.denied);
  assert.equal(p.active.size,0);assert.equal(p.win.count('devicemotion'),0);
  assert.equal(p.prompts.length,4);assert.equal(p.watches.length,2);
  p.loc.stop();p.resources(0);
});

test('切换时清理安卓备用传感器，后台不重启，明文入口不申请任何传感器',async t=>{
  let starts=0,stops=0;
  const p=phone(t,{userAgent:android,setup(win){
    win.localStorage=preferences();
    delete win.DeviceMotionEvent;
    win.Accelerometer=class{start(){starts++}stop(){stops++}};
  }});
  p.loc.begin(route);await flush();assert.equal(starts,1);
  p.loc.selectSystem('ios');assert.equal(stops,1);assert.equal(p.view.motion,'unsupported');
  p.hide(true);p.loc.selectSystem('android');p.resources(0);
  p.hide(false);assert.equal(starts,1);
  p.loc.retry();await flush();assert.equal(starts,2);p.loc.stop();assert.equal(stops,2);
  for(const protocol of ['http:','https:']){
    const q=phone(t,{secure:false,userAgent:'',setup(win){
      win.location={protocol};win.localStorage=preferences();
    }});
    q.loc.selectSystem('android');
    assert.equal(q.view.canGuide,protocol==='http:');
    assert.equal(q.loc.begin(route),false);q.resources(0);assert.deepEqual(q.prompts,[]);
  }
});

test('信号由定位质量和采集时间决定，断网不影响，跳点和粗定位降级，过期清空',async t=>{
  const p=phone(t,{online:false}),readout=()=>p.win.CPNavUI.readout(p.view);
  p.loc.begin(route);await flush();
  assert.equal(p.view.signal,'finding');assert.match(readout(),/定位中/);
  p.fix(0,200);assert.equal(p.view.signal,'weak');assert.match(readout(),/信号弱/);
  assert.equal(p.view.track.p,null);p.advance(7500);
  const updateCount=p.updates.length;
  p.advance(1500);assert.equal(p.updates.length,updateCount+1);assert.equal(p.updates.at(-1),'quality');
  assert.equal(p.view.signal,'none');assert.match(readout(),/无信号/);
  p.advance(100);p.fix(1,15);assert.equal(p.view.signal,'normal');
  p.advance(500);p.fix(100);assert.equal(p.view.signal,'weak');
  assert.equal(p.view.track.reason,'jump');assert(Math.abs(p.view.track.progress-1)<.01);
  p.advance(500);p.fix(2,16);assert.equal(p.view.signal,'weak');
  p.advance(500);p.fix(3);assert.equal(p.view.signal,'normal');
  p.advance(8500);assert.equal(p.view.signal,'normal');
  p.advance(1);assert.equal(p.view.signal,'none');
  p.fix(800);assert.equal(p.view.signal,'none');
  p.loc.stop();p.resources(0);
});

test('只提供单次位置的浏览器可在前台定时定位，等待授权、切到后台、拒绝后不叠加请求',async t=>{
  const p=phone(t),requests=captureSamples(p);
  delete p.win.navigator.geolocation.watchPosition;
  p.loc.begin();
  assert.equal(requests.length,1);
  requests[0].ok(p.position(0));
  p.advance(9000);assert.equal(requests.length,1);
  p.advance(3000);assert.equal(requests.length,2);
  p.loc.stop({forget:true});
  p.loc.begin(route);await flush();
  p.advance(12000);
  assert.equal(requests.length,3);
  requests[1].ok(p.position(15));assert.equal(p.view.track.p,null);
  requests[2].ok(p.position(7));assert(p.view.hasSignal);
  p.advance(3000);assert.equal(requests.length,4);
  p.hide(true);p.advance(12000);assert.equal(requests.length,4);
  p.hide(false);assert.equal(requests.length,5);
  requests[3].ok(p.position(25));assert(!p.view.hasSignal);
  requests[4].fail({code:1});p.win.emit('online');p.advance(12000);
  assert.equal(requests.length,5);
  assert(p.view.denied);assert(!p.view.track.p);
  p.loc.stop();p.resources(0);
});

test('首页罗盘单独授权，取消和切后台能清掉箭头，停止后迟到的许可也不能重启',async t=>{
  let grant;
  const p=phone(t,{permission:()=>new Promise(resolve=>{grant=resolve})});
  p.loc.begin();p.fix(0);
  assert.equal(p.view.compass,'off');
  p.loc.toggleCompass();assert.equal(p.view.compass,'asking');p.loc.toggleCompass();
  grant('granted');await flush();p.resources(1,0,0);
  p.loc.toggleCompass();grant('denied');await flush();
  assert.equal(p.view.compass,'denied');p.resources(1,0,0);
  p.loc.toggleCompass();grant('granted');await flush();p.resources(1,0,1);
  p.win.emit('deviceorientation',{webkitCompassHeading:55,webkitCompassAccuracy:3});
  assert.equal(p.view.track.headingSource,'compass');
  p.hide(true);p.resources(0);p.advance(4000);p.hide(false);p.resources(1,0,1);
  assert.equal(p.view.track.heading,null);
  p.loc.toggleCompass();p.resources(1,0,0);
  p.loc.toggleCompass();p.loc.stop();grant('granted');await flush();p.resources(0);
  assert(!p.view.on && !p.view.orientation);
  assert.deepEqual(new Set(p.prompts),new Set(['orientation']));
});
test('旧回调、粗定位和不合理速度不产生行进箭头，航向过期及挂起不残留旧箭头',async t=>{
  const p=phone(t);
  p.loc.begin(route);await flush();
  const fix=(accuracy=4,speed=1,lag=0)=>{
    const value=p.position(5,accuracy,p.now()-lag);
    Object.assign(value.coords,{speed,heading:55});
    p.watches.at(-1).success(value);
  };
  p.advance(8300);fix(4,1,8000);assert.equal(p.view.track.heading,null);
  p.advance(500);fix(4,55);assert.equal(p.view.track.heading,null);
  p.advance(500);fix();assert.equal(p.view.track.headingSource,'course');
  p.advance(500);fix(30);assert.equal(p.view.track.heading,null);
  p.advance(500);fix();assert.equal(p.view.track.headingSource,'course');
  p.advance(5500);assert.equal(p.view.track.heading,null);
  p.advance(1000);fix();assert.equal(p.view.track.headingSource,'course');
  p.hide(true);p.advance(4500);p.hide(false);assert.equal(p.view.track.heading,null);
  p.advance(2000);p.fix(8);assert.equal(p.view.track.heading,null);
  p.loc.stop();p.resources(0);
});

test('系统没有速度时，连续静止的重力样本抑制漂移，真实步行和明确速度能恢复',async t=>{
  const p=phone(t);
  p.loc.begin(route);await flush();p.fix(0);
  const still=()=>{
    for(let i=0;i<150;i++){
      p.advance(20);
      p.win.emit('devicemotion',{accelerationIncludingGravity:{x:0,y:0,z:9.80665+.02*Math.sin(i)}});
    }
  };
  still();p.fix(0,6);
  for(const x of [4,8,7]){
    still();p.fix(x,6);
    assert.equal(p.view.track.headingSource,null);
    assert(p.view.track.progress<.01,'stationary phone appeared to walk');
  }
  still();const moving=p.position(7,5);
  Object.assign(moving.coords,{speed:1.4,heading:58.86});
  p.watches.at(-1).success(moving);
  assert.equal(p.view.track.headingSource,'course');
  assert(Math.abs(p.view.track.progress-7)<.01);
  p.walk();assert(p.view.track.progress>9);
  p.loc.stop();p.resources(0);
});

test('真实控制器在步行中识别半圈掉头，转前航向不能压住新方向，不靠新位置继续估算',async t=>{
  for(const userAgent of [iphone,android]){
    for(const dwell of [0,15000]){
      const p=phone(t,{userAgent});
      const ios=userAgent===iphone, geo=p.win.CPGeo;
      p.loc.begin(route);await flush();
      const origin=35;
      p.fix(origin);
      const heading=(geo.toTrue(90)-geo.declination+360)%360;
      let before,lowest=Infinity,usedReverse=false;
      const turningAt=p.now()+4000+dwell;
      for(let ms=-4000-dwell;ms<=7600;ms+=20){
        const stamp=p.now()-start;
        const walking=ms< -dwell || ms>=0;
        if(ms<0){
          p.win.emit(ios?'deviceorientation':'deviceorientationabsolute',{
            timeStamp:stamp,beta:0,gamma:0,...(ios?{webkitCompassHeading:heading,webkitCompassAccuracy:4}:
              {alpha:360-heading,absolute:true})
          });
        }
        if(ms<=0 && ms>=-1000 && ms%500===0){
          const result=p.position(origin+4);
          if(!dwell)Object.assign(result.coords,{heading:geo.toTrue(90),speed:1.2});
          else Object.assign(result.coords,{heading:null,speed:0});
          p.watches.at(-1).success(result);
        }
        const acceleration=walking?1.35*Math.sin(4*Math.PI*ms/1000):0;
        p.win.emit('devicemotion',{
          timeStamp:stamp,acceleration:{x:0,y:0,z:acceleration},
          accelerationIncludingGravity:{x:0,y:0,z:(ios?-1:1)*9.80665+acceleration},
          rotationRate:{alpha:0,beta:0,gamma:ms>=0&&ms<1500?120:0}
        });
        const state=p.view.track;
        if(ms===0)before=state.progress;
        if(ms>=2500)lowest=Math.min(lowest,state.progress);
        if(ms>1800&&state.reason==='reverse')usedReverse=true;
        assert(!state.caution);
        p.advance(20);
      }
      const state=p.view.track;
      const label=JSON.stringify({ios,dwell,before,lowest,end:state.progress,usedReverse});
      assert(usedReverse && lowest<before-1.5,label);
      assert(state.holding&&!state.paused,label);
      assert.equal(state.heading,null);
      assert.equal(state.lastFix.at,turningAt);
      p.fix(origin-4);
      assert(!state.holding&&!state.paused);
      assert(Math.abs(state.progress-(origin-4))<.05);
      p.loc.stop();p.resources(0);
    }
  }
});

test('心愿路线等待新起点时不显示缓存，迟到、弱定位和首笔飞点不能变成进场路线', async t => {
  for (const userAgent of [iphone,android]) {
    const p=phone(t,{userAgent});
    const goal=map.index['贰A01'];
    assert.ok(p.loc.begin());
    p.fix(0);
    p.loc.stop({quiet:true});
    p.advance(1000);
    assert.ok(p.loc.begin(null,{place:goal,preference:1}));
    await flush();
    const original=p.watches[0],live=p.watches[1];
    p.resources(1);
    const empty=()=>{
      assert.equal(p.view.track.route,null);
      assert.equal(p.view.track.p,null);
      assert.equal(p.view.track.lastFix,null);
      assert.equal(p.win.CPNavUI.marker({loc:p.view}),null);
      assert.equal(p.writes.length,1);
    };
    empty();
    original.success(p.position(0));
    live.success(p.position(3,4,start+900));
    empty();
    p.fix(8,20);empty();
    p.advance(300);
    const [x,y]=goal.at;
    const far=p.position(x,4,p.now(),y);far.coords.speed=0;
    live.success(far);
    empty();
    assert.equal(p.view.signal,'weak');
    p.advance(1000);p.fix(0);
    const state=p.view.track;
    assert.equal(p.view.signal,'normal');
    assert.equal(state.route.from.k,'position');
    assert.equal(state.route.to,goal);
    assert.equal(state.route.preference,1);
    assert.ok(Math.hypot(...state.route.from.at)<.01);
    assert.ok(!state.near&&!state.arrived&&state.confirmStops);
    assert.equal(p.writes.length,2);
    p.loc.stop({forget:true});
    p.resources(0);
    live.success(p.position(80));assert.equal(p.view.track,null);
    assert.equal(p.cache.size,0);
  }
});

test('心愿首站与当前位置重合后可确认，未切换前反复更新也不自动结束', t=>{
  const p=phone(t);
  assert.ok(p.loc.begin(null,{place:map.hub,preference:0}));
  p.fix(0);
  assert.equal(p.view.track.near,true);
  assert.ok(p.view.track.route.dist<.01);
  p.advance(3000);p.fix(0);
  assert.equal(p.view.track.arrived,false);
  p.loc.replan(map.nav.route('hub','court3'));
  assert.equal(p.view.track.confirmStops,true);
  assert.equal(p.view.track.near,false);
  assert.equal(p.view.track.route.to,map.index.court3);
  assert.equal(p.watches.length,1);
  p.loc.stop({forget:true});p.resources(0);
});

test('心愿导航挂起或重新请求时仍须核对首站新读数的采集时间', async t=>{
  const p=phone(t);
  assert.ok(p.loc.begin(null,{place:map.index.cos,preference:0}));
  await flush();
  const stale=p.watches[0];
  p.hide(true);p.advance(13000);p.hide(false);
  stale.success(p.position(5));p.fix(8,3,p.now()-2000);
  assert.equal(p.view.track.p,null);
  assert.equal(p.view.track.route,null);
  p.advance(100);p.fix(10);
  assert.equal(p.view.track.route.from.k,'position');
  assert.ok(Math.abs(p.view.track.route.dist-233)<.1);
  p.loc.stop({forget:true});p.resources(0);
});
