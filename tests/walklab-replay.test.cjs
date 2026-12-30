'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');

// 与采集页共用场馆路网和导航实现，测试不需要浏览器、定位权限或计时器。
const window = {};
for (const file of ['floor', 'map', 'geo', 'tracker', 'tools/walklab/replay']) {
  Function('window', readFileSync(join(__dirname, '..', file + '.js'), 'utf8'))(window);
}
const {MapCP, CPTracker, CPGeo, WalkReplay:{compare}} = window;
MapCP.nav.init();
const near = (a, b, tolerance = 1e-5) => assert.ok(Math.abs(a - b) < tolerance, a + ' ≈ ' + b);
const mark = (id, t) => ({type:'mark', id, t});
const inGap = e => e.t >= 5000 && e.t < 15000;

function walk() {
  // 有意让 GPS 位移（1 米/秒）与实测步长合计（1.2 米/秒）不同。
  const events = [mark('start', 0)];
  for (let t = 0; t <= 20000; t += 1000)
    events.push({type:'fix', t, x:t/1000, y:0, accuracy:3, speed:1, course:90, age:0});
  for (let t = 250; t < 20000; t += 500)
    events.push({type:'step', t, meters:.6, angle:90, confidence:.8});
  events.push(mark('end', 20000));
  return {mode:'straight', duration:20000, distance:20, events};
}

test('只屏蔽中段位置，起点 t=0 可用，正常组与断讯组各自处理相同步伐', () => {
  const run = walk(), original = structuredClone(run);
  const result = compare(run);
  assert.equal(result.ok, true);
  assert.deepEqual([result.from, result.to, result.masked], [5000, 15000, 10]);
  assert.deepEqual([result.steps, result.normalSteps, result.gapSteps], [20, 20, 20]);
  near(result.normalMeters, 10, .01);
  near(result.gapMeters, 12);
  near(result.separation, 2, .01);
  assert.equal(result.recoveryMs, 0);
  assert.match(result.text, /估计差异.*精度/);
  assert.deepEqual(compare({...run, distance:200}), result);
  assert.deepEqual(compare({...run, distance:null}), result);
  assert.deepEqual(run, original);
});

test('北向异地坐标只平移旋转，横向偏移、时间差、真北航向及步伐磁北角均保留', t => {
  const run = walk(), calls = [], create = CPTracker.create;
  for (const e of run.events) {
    if (e.type === 'fix') Object.assign(e, {x:e.t === 8000 ? 13 : 10, y:100 + e.x, course:0, age:e.t ? 120 : 0});
    if (e.type === 'step') e.angle = 0;
  }
  t.mock.method(CPTracker, 'create', (...args) => {
    const tr = create(...args), recorded = {fixes:[], steps:[]};
    calls.push(recorded);
    const {fix, step} = tr;
    tr.fix = (reading, now) => {
      const {latitude, longitude, heading} = reading.coords;
      recorded.fixes.push({p:CPGeo.project(latitude, longitude), age:now-reading.timestamp, heading});
      return fix(reading, now);
    };
    tr.step = e => { recorded.steps.push(e); return step(e); };
    return tr;
  });
  const result = compare(run);
  assert.equal(result.ok, true);
  assert.equal(calls.length, 2);
  const [normal, gap] = calls;
  assert.deepEqual(gap.steps, normal.steps);
  assert.equal(gap.steps.length, 40);
  assert.equal(normal.fixes.length - gap.fixes.length, 10);
  near(normal.fixes[8].p[0] - normal.fixes[0].p[0], 8);
  near(normal.fixes[8].p[1] - normal.fixes[0].p[1], 3);
  near(CPGeo.bearing(normal.fixes[8].heading), 90);
  near(CPGeo.magneticBearing(gap.steps[0].heading), 90);
  assert.equal(normal.fixes[8].age, 120);
  assert.equal(result.recoveryMs, 1000);
});

test('静置预热的近期定位可用，起步前的步伐及上次前台的迟到定位不混入对照', () => {
  const run = walk();
  run.duration += 17000;
  run.events = run.events.filter(e => e.type !== 'fix' || e.t >= 5000)
    .map(e => ({...e, t:e.t + 17000}));
  const warm = {type:'fix', t:16500, x:0, y:0, accuracy:3, speed:0, course:null, age:0};
  run.events.push({type:'hide', t:12000}, {type:'show', t:16000}, warm);
  const result = compare(run);
  assert.equal(result.ok, true);
  assert.deepEqual([result.from, result.to, result.masked], [22000, 32000, 10]);
  run.events.push({type:'step', t:16900, meters:.8, angle:90, confidence:.9});
  assert.deepEqual(compare(run), result);
  warm.age = 1000;
  assert.match(compare(run).text, /断讯前/);
});

test('去程单独比较，折返、后台和随后收到的位置不会改变去程结论', () => {
  const run = walk();
  run.mode = 'return';
  run.events.at(-1).id = 'turn';
  const earlier = compare(run);
  assert.ok(earlier.ok);
  assert.match(earlier.text, /去程/);
  run.duration = 40000;
  run.events.push({type:'hide', t:21000}, {type:'show', t:22000},
    {type:'fix', t:39000, x:-60, y:13, age:0, accuracy:3}, mark('end', 40000));
  assert.deepEqual(compare(run), earlier);
  run.events.push({type:'hide', t:9000}, {type:'show', t:9999});
  assert.match(compare(run).text, /后台/);
  assert.equal(compare(run).ok, false);
  run.events = run.events.filter(e => e.id !== 'turn');
  assert.match(compare(run).text, /后台/);
});

test('恢复计时等到有效新定位，弱定位、旧回调与未获采纳的定位不能冒充恢复', () => {
  const run = walk();
  for (const e of run.events.filter(e => e.type === 'fix')) {
    if (e.t === 15000) e.accuracy = 65;
    if (e.t === 16000) e.age = 10000;
  }
  assert.equal(compare(run).recoveryMs, 2000);
  for (const e of run.events.filter(e => e.type === 'fix' && e.t >= 17000)) e.accuracy = 25;
  const result = compare(run);
  assert.equal(result.ok, true);
  assert.equal(result.recoveryMs, null);
  assert.match(result.text, /未重新采纳/);
});

test('没有步伐不补步，缺少可靠方向按原逻辑推算，连续横向步伐触发暂停', () => {
  const run = walk();
  const noSteps = compare({...run, events:run.events.filter(e => e.type !== 'step')});
  assert.equal(noSteps.gapSteps, 0);
  assert.equal(noSteps.gapMeters, 0);
  assert.match(noSteps.text, /没有确认步伐/);
  assert.match(noSteps.text, /保留上次位置/);
  run.events.push({type:'heading', t:5000, angle:180, kind:'compass'});
  const steps = run.events.filter(e => e.type === 'step' && inGap(e));
  for (const e of steps) e.angle = null;
  assert.match(compare(run).text, /20 步缺少可靠朝向/);
  for (const e of steps) e.angle = 160;
  const sideways = compare(run);
  assert.equal(sideways.gapSteps, 1);
  assert.equal(sideways.gapMeters, null);
  assert.equal(sideways.separation, null);
  assert.match(sideways.text, /暂停/);
});

test('记录不足、原本就没有可用对照或没有直线标记时，不给出精度与恢复数字', () => {
  const run = walk();
  const except = remove => ({...run, events:run.events.filter(e => e.type !== 'fix' || !remove(e))});
  for (const [input, reason] of [
    [null, /没有/], [{events:[]}, /没有/], [{...run, mode:'free'}, /自由/],
    [{...run, mode:'return'}, /标记/], [{...run, events:[mark('start', 0), mark('end', 9999)]}, /不足/],
    [except(() => true), /定位/], [except(e => e.t < 5000), /断讯前/],
    [except(e => e.t >= 15000), /断讯后/], [except(inGap), /本来就没有定位/],
    [{...run, events:run.events.map(e => e.type === 'fix' && inGap(e) ? {...e, accuracy:80} : e)}, /没有采纳/],
    [{...run, events:run.events.map(e => e.type === 'fix' ? {...e, x:0} : e)}, /直行方向/]
  ]) {
    const result = compare(input);
    assert.equal(result.ok, false);
    assert.match(result.text, reason);
    assert.equal(result.separation, undefined);
    assert.equal(result.recoveryMs, undefined);
  }
});

test('命令行从采集事件重新运行双组对照，忽略文件中自带的回放结果', () => {
  const {spawnSync}=require('node:child_process');
  const run=walk();
  const file={schema:'aislemap.walklab.v1',version:'1.4.0',run,stats:{},replay:{text:'stale'}};
  const result=spawnSync(process.execPath,[join(__dirname,'../tools/walklab/analyze.cjs'),'--replay','--json'],
    {input:JSON.stringify(file),encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  const data=JSON.parse(result.stdout);
  assert.deepEqual(data.replay,compare(run));
  assert(data.replay.ok);
  assert.equal(data.stats.complete,true);
});
