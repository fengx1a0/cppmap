'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {Script, createContext} = require('node:vm');
const {analyze} = require('../tools/walklab/stats.js');

// 与走测页相同的绑定方式。只替换浏览器接口和时钟，保留实际的计步、融合及定位控制器。
const source = name => readFileSync(require.resolve('../' + name + '.js'), 'utf8');
const scripts = ['direction', 'motion', 'tracker', 'location', 'tools/walklab/sensors'].map(name =>
  new Script(name === 'location' ? 'window.WalkBind = function(window){\n' + source(name) + '\n}' : source(name),
    {filename:name + '.js'}));
const settled = () => new Promise(resolve => setImmediate(resolve));
const epoch = Date.UTC(2026, 0, 1);
const latitude = 31.234567, longitude = 118.765432;

function target() {
  const listeners = new Map();
  return {
    addEventListener(type, callback) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(callback);
    },
    removeEventListener(type, callback) { listeners.get(type)?.delete(callback); },
    count(type) { return listeners.get(type)?.size ?? 0; },
    send(type, e = {}) { for (const fn of listeners.get(type) || []) fn(e); }
  };
}

function phone(t, {permission = () => 'granted', setup} = {}) {
  let now = epoch, next = 0;
  const timers = new Map(), active = new Set(), watches = [], polls = [], prompts = [], events = [];
  const leaks = [], leak = (...args) => leaks.push(args);
  const storage = {getItem:leak, setItem:leak, removeItem:leak};
  const sensor = name => ({requestPermission() { prompts.push(name); return permission(name); }});
  const win = {
    ...target(), document:{...target(), hidden:false}, screen:{orientation:{angle:0}}, isSecureContext:true,
    DeviceMotionEvent:sensor('motion'), DeviceOrientationEvent:sensor('orientation'),
    Date:{now:() => now},
    setInterval(fn, ms) { timers.set(++next, {fn, ms, at:now + ms}); return next; },
    setTimeout(fn, ms) {
      const id = win.setInterval(() => { timers.delete(id); fn(); }, ms);
      return id;
    },
    clearTimeout(id) { timers.delete(id); }, clearInterval(id) { timers.delete(id); },
    localStorage:storage, sessionStorage:storage, indexedDB:{open:leak}, caches:{open:leak},
    fetch:leak, XMLHttpRequest:leak, WebSocket:leak, history:{pushState:leak, replaceState:leak},
    navigator:{
      userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile Safari/604.1',
      sendBeacon:leak, serviceWorker:{controller:{postMessage:leak}},
      geolocation:{
        watchPosition(ok, fail, options) {
          const id = watches.push({ok, fail, options}) - 1; // 首个有效 ID 为 0。
          active.add(id);
          return id;
        },
        clearWatch(id) { active.delete(id); },
        getCurrentPosition(ok, fail, options) { polls.push({ok, fail, options}); }
      }
    }
  };
  win.window = win;
  setup?.(win);
  const context = createContext(win);
  for (const script of scripts) script.runInContext(context);
  const sensors = win.WalkSensors.create(e => events.push({t:now - epoch, ...e}));
  function idle() {
    assert.equal(active.size, 0);
    assert.equal(timers.size, 0);
    for (const key of ['online', 'devicemotion', 'deviceorientation', 'deviceorientationabsolute'])
      assert.equal(win.count(key), 0, key);
  }
  t.after(() => {
    sensors.stop(true);
    idle();
    assert.deepEqual(leaks, [], '不得访问浏览器存储、网络或历史记录');
    assert.doesNotMatch(JSON.stringify(events), /latitude|longitude|timestamp|31\.234567|118\.765432|\d{13}/);
    analyze({mode:'free', distance:null, duration:now - epoch, events}); // 导出字段白名单和范围。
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
  function position(coords = {}, timestamp = now) {
    return {timestamp, coords:{latitude, longitude, accuracy:4, altitude:123, ...coords}};
  }
  return {
    win, sensors, events, watches, polls, prompts, active, idle, advance, position,
    now:() => now, of:type => events.filter(e => e.type === type),
    errors:() => events.filter(e => e.type === 'error').map(e => e.code),
    begin:(fresh = true) => sensors.begin(fresh, 'auto'),
    fix(...args) { watches.at(-1).ok(position(...args)); },
    compass(deg) { win.send('deviceorientation', {webkitCompassHeading:deg, webkitCompassAccuracy:4}); },
    hide(hidden) {
      win.document.hidden = hidden;
      win.document.send('visibilitychange');
      win.send(hidden ? 'pagehide' : 'pageshow');
    }
  };
}

test('加载、非安全来源和隐藏页均不启动采集，点击开始才同时申请两项传感器权限', async t => {
  const p = phone(t);
  p.idle();
  assert.equal(p.sensors.detected, 'ios');
  assert.deepEqual([p.events.length, p.watches.length, p.prompts.length], [0, 0, 0]);
  const insecure = phone(t, {setup:w => { w.isSecureContext = false; }});
  assert.equal(insecure.begin(), false);
  insecure.idle();
  assert.equal(insecure.prompts.length, 0);
  p.hide(true);
  assert.equal(p.begin(), false);
  assert.equal(p.prompts.length, 0);
  p.idle();
  p.hide(false);
  assert.equal(p.begin(), true);
  assert.deepEqual(p.prompts.sort(), ['motion', 'orientation']);
  assert.equal(p.watches.length, 1);
  assert.deepEqual([...p.active], [0]);
  const {maximumAge, enableHighAccuracy} = p.watches[0].options;
  assert.deepEqual([maximumAge, enableHighAccuracy], [0, true]);
  await settled();
  assert.equal(p.win.count('devicemotion'), 1);
  assert.equal(p.win.count('deviceorientation'), 1);
});

test('权限拒绝或抛错时不重试，地理定位和运动、方向互不冒充', async t => {
  const p = phone(t, {permission:name => {
    if (name === 'motion') throw new Error('NotAllowedError');
    return 'denied';
  }});
  p.begin();
  await settled();
  p.fix();
  assert.equal(p.sensors.read().ready, true);
  p.watches[0].fail({code:1});
  p.advance(15000);
  const state = p.sensors.read();
  assert.deepEqual([state.denied, state.motionDenied, state.orientation, state.motion, state.signal],
    [true, true, false, false, 'none']);
  p.fix({longitude:longitude + .001});
  p.sensors.read();
  assert.deepEqual(p.errors().sort(), ['denied', 'motion', 'orientation']);
  assert.deepEqual([p.active.size, p.polls.length, p.watches.length, p.prompts.length], [0, 0, 1, 2]);
  assert.equal(p.of('fix').length, 1);
  assert.deepEqual([p.win.count('devicemotion'), p.win.count('deviceorientation')], [0, 0]);
});

test('没有定位接口时仍可用罗盘和运动帧，手动校准明确失败', async t => {
  const p = phone(t, {setup:w => { delete w.navigator.geolocation; }});
  assert.equal(p.begin(), true);
  await settled();
  p.win.send('devicemotion', {acceleration:{x:0,y:0,z:0}});
  p.compass(25);
  const state = p.sensors.read(), results = [];
  assert.deepEqual([state.signal, state.motion, state.kind, state.angle], ['none', true, 'compass', 25]);
  p.sensors.force(ok => results.push(ok));
  assert.deepEqual(results, [false]);
  assert.deepEqual(p.errors(), ['unavailable']);
  assert.equal(p.watches.length, 0);
});

test('静默定位超时只报一次，收到新读数后恢复，过期不再视作实时信号', async t => {
  const p = phone(t);
  p.begin();
  await settled();
  assert.equal(p.sensors.read().signal, 'finding');
  p.advance(12000);
  assert.equal(p.sensors.read().signal, 'none');
  assert.equal(p.sensors.read().motion, false);
  assert.equal(p.watches.length, 1);
  assert.equal(p.polls.length, 0);
  p.fix();
  assert.equal(p.sensors.read().signal, 'normal');
  p.advance(9000);
  assert.equal(p.sensors.read().ready, false);
  assert.equal(p.sensors.read().signal, 'none');
  assert.equal(p.errors().filter(e => e === 'timeout').length, 1);
  assert.ok(p.errors().includes('motion'));
});

test('两次心跳之间方向和位置分别到期，250 毫秒刷新不能继续输出旧方向或已就绪', async t => {
  const p = phone(t, {permission:name => name === 'orientation' ? 'denied' : 'granted'});
  p.begin();
  await settled();
  p.fix({heading:55, speed:1.2});
  p.advance(3750);
  const valid = p.sensors.read();
  assert.deepEqual([valid.kind, valid.angle, valid.ready], ['course', 55, true]);
  p.advance(250); // 方向有效期 3800 毫秒，下一次心跳在 4500 毫秒。
  assert.equal(p.sensors.read().angle, null);
  assert.equal(p.of('heading').length, 1);
  p.advance(4500);
  assert.equal(p.sensors.read().ready, true);
  p.advance(250); // 定位刚超过 8500 毫秒，下一次心跳在 9000 毫秒。
  const stale = p.sensors.read();
  assert.deepEqual([stale.signal, stale.ready], ['none', false]);
});

test('拒收上一段、过期、未来及重复观测，微秒时间戳还原为毫秒，坐标只输出相对米数', t => {
  const p = phone(t);
  p.begin();
  p.fix({latitude:50}, p.now() - 1);
  p.advance(9000);
  p.fix({latitude:40}, (p.now() - 8501) * 1000);
  p.fix({latitude:45}, p.now() + 1501);
  assert.equal(p.of('fix').length, 0);
  assert.equal(p.errors().filter(code => code === 'stale').length, 1);
  const at = p.now() - 123;
  p.fix({heading:110, speed:.2}, at * 1000);
  p.fix({longitude:longitude + .001}, at);
  p.fix({}, at - 1);
  p.advance(1000);
  p.fix({latitude:latitude + .0001, longitude:longitude + .0001, heading:42.125, speed:1.2});
  const fixes = p.of('fix');
  assert.equal(fixes.length, 2);
  assert.deepEqual(fixes[0], {type:'fix', t:9000, x:0, y:0, accuracy:4, age:123, speed:.2, course:null});
  assert.ok(Math.abs(fixes[1].x - 9.53) < .03 && Math.abs(fixes[1].y - 11.09) < .03);
  assert.deepEqual([fixes[1].age, fixes[1].course, fixes[1].speed], [0, 42.13, 1.2]);
});

test('无效的首个读数不能设置相对坐标原点或把正常读数误判为场外', t => {
  const p = phone(t);
  p.begin();
  for (const coords of [{latitude:91}, {longitude:NaN}, {accuracy:0}, {latitude:32, accuracy:1e6 + 1}]) {
    p.fix(coords);
    p.advance(100);
  }
  p.fix({speed:Infinity, heading:-1});
  assert.deepEqual(p.errors(), ['unavailable']);
  assert.deepEqual(p.of('fix'), [{type:'fix', t:400, x:0, y:0, accuracy:4, age:0, speed:null, course:null}]);
  assert.equal(p.sensors.read().signal, 'normal');
});

test('相对经度跨过日期变更线仍为短距离，弱定位保留自报精度但不冒充正常信号', t => {
  const p = phone(t);
  p.begin();
  p.fix({latitude:0, longitude:179.99999});
  p.advance(1000);
  p.fix({latitude:0, longitude:-179.99999, accuracy:55});
  const weak = p.of('fix').at(-1);
  assert.deepEqual([weak.x, weak.y, weak.accuracy], [2.23, 0, 55]);
  assert.equal(p.sensors.read().signal, 'weak');
  assert.equal(p.sensors.read().ready, false);
  p.advance(1000);
  p.fix({latitude:0, longitude:-179.99999});
  assert.deepEqual(p.of('signal').map(e => e.value), ['finding', 'normal', 'weak', 'normal']);
});

test('授权后只有相对 alpha 或无效罗盘帧，五秒提示一次，有效罗盘到达后可恢复', async t => {
  const p = phone(t);
  p.begin();
  await settled();
  p.win.send('deviceorientation', {alpha:45, absolute:false, beta:0, gamma:0});
  p.win.send('deviceorientation', {webkitCompassHeading:30, webkitCompassAccuracy:-1});
  p.advance(4750);
  assert.equal(p.sensors.read().angle, null);
  assert.deepEqual(p.errors(), []);
  p.advance(250);
  assert.equal(p.sensors.read().orientation, false);
  p.advance(250);
  p.sensors.read();
  assert.deepEqual(p.errors(), ['orientation']);
  p.compass(0);
  assert.equal(p.sensors.read().orientation, true);
  assert.equal(p.sensors.read().angle, 0);
  p.win.screen.orientation.angle = 90;
  p.compass(0);
  assert.equal(p.sensors.read().angle, 90);
  p.advance(2000);
  assert.equal(p.sensors.read().angle, null);
});

test('罗盘与行进方向跨北向融合，连续行进观测调整步伐方向，失效后不续写', async t => {
  const p = phone(t);
  p.begin();
  await settled();
  p.compass(350);
  assert.equal(p.sensors.read().kind, 'compass');
  p.fix({speed:1.3, heading:10});
  const first = p.sensors.read();
  assert.equal(first.kind, 'course');
  assert.ok(first.angle > 350 && first.angle < 360, '在 0° 附近沿短弧融合');
  p.win.send('devicemotion', {accelerationIncludingGravity:{x:0, y:0, z:0}});
  p.win.send('devicemotion', {acceleration:{x:0, y:NaN, z:0}});
  assert.equal(p.sensors.read().motion, false);
  for (let ms = 0; ms < 4000; ms += 10) {
    p.advance(10);
    const at = ms + 10;
    if (at % 100 === 0) p.compass(350);
    if (at % 20 === 0) {
      const z = 9.80665 + 1.5 * Math.sin(4 * Math.PI * at / 1000);
      p.win.send('devicemotion', {accelerationIncludingGravity:{x:0, y:0, z}});
    }
    if (at % 1000 === 0) p.fix({speed:1.3, heading:10, latitude:latitude + at / 1e8});
    if (at % 250 === 0) p.sensors.read();
    if (at % 1000 === 0) p.sensors.flush();
  }
  p.sensors.flush();
  assert.deepEqual(p.of('motion').map(e => e.frames), [50, 50, 50, 50]);
  const steps = p.of('step');
  assert.ok(steps.length >= 5 && steps.length <= 8);
  assert.ok(steps.every(e => e.meters > .4 && e.meters < 1 && e.confidence >= .52 && e.angle > 0 && e.angle < 10));
  assert.ok(p.sensors.read().motion);
  const count = p.of('heading').length;
  p.advance(6000);
  assert.equal(p.sensors.read().angle, null);
  assert.equal(p.of('heading').length, count);
});

test('校准只启动一次，静止复核和新样本不会重复记点，超时后忽略迟到回调', t => {
  const p = phone(t), results = [];
  const force = () => p.sensors.force(ok => results.push(ok));
  p.begin();
  const initial = p.position({speed:0});
  p.watches[0].ok(initial);
  p.advance(500);
  force();
  force();
  assert.equal(p.polls.length, 1);
  assert.equal(p.sensors.read().calibrating, true);
  p.polls[0].ok(initial);
  p.advance(250);
  assert.deepEqual(results, [true]);
  assert.equal(p.of('fix').length, 1);
  force();
  p.advance(250);
  p.polls[1].ok(p.position({speed:1.2}, p.now() * 1000));
  assert.deepEqual(results, [true, true]);
  assert.equal(p.of('fix').length, 2);
  force();
  p.advance(5000);
  assert.equal(p.sensors.read().calibrating, false);
  assert.deepEqual(results, [true, true, false]);
  p.polls[2].ok(p.position());
  p.polls[2].fail({code:1});
  assert.deepEqual(p.of('calibration').map(e => e.ok), results);
  assert.equal(p.of('fix').length, 2);
  assert.equal(p.sensors.read().denied, false);
});

test('后台收尾清空监听和校准，返回需主动恢复，旧轮询及旧监测都不能污染新段', async t => {
  const p = phone(t), results = [];
  p.begin();
  await settled();
  p.fix();
  p.advance(3000);
  assert.equal(p.polls.length, 1);
  assert.equal(p.polls[0].options.maximumAge, 0);
  p.sensors.force(ok => results.push(ok));
  assert.equal(p.polls.length, 2);
  p.compass(50);
  p.win.send('devicemotion', {acceleration:{x:0,y:0,z:1}});
  p.hide(true);
  p.sensors.stop(false);
  p.idle();
  assert.deepEqual(p.of('motion').map(e => e.frames), [1]);
  const count = p.events.length;
  p.advance(30000);
  p.hide(false);
  p.advance(1000);
  p.idle();
  assert.equal(p.events.length, count);
  assert.equal(p.watches.length, 1);
  assert.equal(p.prompts.length, 2);
  assert.equal(p.begin(false), true);
  await settled();
  assert.deepEqual([...p.active], [1]);
  assert.equal(p.win.count('devicemotion'), 1);
  assert.equal(p.win.count('deviceorientation'), 1);
  p.advance(100);
  for (const old of [p.watches[0], ...p.polls]) {
    old.ok(p.position({longitude:longitude - .001}));
    old.fail({code:1});
  }
  p.fix({longitude:longitude - .001}, p.now() - 101);
  assert.equal(p.of('fix').length, 1);
  assert.deepEqual(results, []);
  const state = p.sensors.read();
  assert.deepEqual([state.denied, state.calibrating, state.motion, state.angle, state.signal],
    [false, false, false, null, 'finding']);
  p.fix({longitude:longitude + .0001});
  assert.ok(p.of('fix').at(-1).x > 9, '前台恢复沿用原点');
  p.sensors.stop(true);
  p.idle();
  p.advance(1000);
  p.begin();
  p.fix({latitude:40, longitude:0});
  assert.equal(p.of('fix').length, 3);
  assert.equal(p.of('fix').at(-1).x, 0, '新一轮重新设置原点');
  assert.equal(p.of('fix').at(-1).y, 0);
});

test('晚到的授权不能覆盖新一轮拒绝，结束后读、校准及旧回调均无副作用', async t => {
  let grant, first = true;
  const pending = new Promise(resolve => { grant = resolve; });
  const p = phone(t, {permission:() => first ? pending : 'denied'});
  p.begin();
  p.sensors.stop(true);
  first = false;
  p.begin();
  grant('granted');
  await settled();
  assert.equal(p.sensors.read().motionDenied, true);
  assert.equal(p.win.count('devicemotion'), 0);
  assert.equal(p.win.count('deviceorientation'), 0);
  p.sensors.stop(true);
  const count = p.events.length;
  p.sensors.force(() => assert.fail('结束后不应校准'));
  for (const watch of p.watches) {
    watch.ok(p.position());
    watch.fail({code:1});
  }
  p.win.send('pageshow');
  p.advance(30000);
  p.sensors.flush();
  assert.deepEqual(Object.keys(p.sensors.read()), []);
  assert.equal(p.events.length, count);
  assert.equal(p.polls.length, 0);
  p.idle();
});
