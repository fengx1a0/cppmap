'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const {join} = require('node:path');
const {stress,trial} = require('../tools/walklab/stress.cjs');

const mark = (id,t) => ({type:'mark',id,t});
function walk() {
  const events = [mark('start',0)];
  for (let t=0; t<30000; t+=500) {
    events.push({type:'fix',x:t/1000,y:0,t,age:0,speed:1,course:90,accuracy:3});
    events.push({type:'step',t:t+250,angle:90,confidence:.8,meters:.6});
  }
  events.push(mark('end',30000));
  return {mode:'straight',distance:null,duration:30000,events};
}
const runGap = events => trial(events,6000,16000);
const samples = () => walk().events.slice(1,-1);

test('重叠窗口分别统计，保留方向组每秒推算 1.2 米，无方向组最多按整步估算 22 米', () => {
  const run = walk(), copy = structuredClone(run);
  const [{windows}] = stress(run);
  assert.deepEqual(windows.map(w => w.valid),[8,6,4,2]);
  for (const w of windows) {
    const accepted = Math.min(2*w.seconds,Math.floor(22/.6));
    const d = +(accepted*.6-w.seconds).toFixed(2);
    assert.deepEqual(w.retained.separationM,[w.seconds/5,w.seconds/5]);
    assert.deepEqual(w.stripped.separationM,[d,d]);
    assert.equal(w.stripped.uncertainSteps,accepted*w.valid);
    assert.equal(w.stripped.heldSteps,(2*w.seconds-accepted)*w.valid);
    assert.equal(w.stripped.missedSteps,0);
    assert.equal(w.retained.uncertainSteps,0);
    assert.equal(w.stripped.lostAtEnd,w.seconds < 8.5 ? 0 : w.valid);
  }
  assert.deepEqual(run,copy);
});

test('改变未来轨迹不会重新定向已结束的窗口。改变屏蔽期读数仅影响对照组', () => {
  const events = samples(), base = runGap(events);
  for (const e of events) if (e.t > 16000 && e.type === 'fix') Object.assign(e,{x:0,y:100});
  assert.deepEqual(runGap(events),base);
  for (const e of events) if (e.t >= 6000 && e.t < 16000 && e.type === 'fix') e.x += 1;
  const result = runGap(events);
  assert.equal(result.stripped.displacementM,base.stripped.displacementM);
  assert.notEqual(result.stripped.separationM,base.stripped.separationM);
});

test('伪造反向融合角只改变保留方向组的推算，去方向组仍仅按路线和步长前进', () => {
  const events = samples(), base = runGap(events);
  for (const e of events) if (e.type === 'step' && e.t >= 6000 && e.t < 16000) e.angle=270;
  const {retained,stripped} = runGap(events);
  assert.equal(retained.steps,18);
  assert.equal(stripped.steps,20);
  assert.equal(stripped.displacementM,base.stripped.displacementM);
  assert.notEqual(retained.displacementM,base.retained.displacementM);
});

test('恢复只计算新鲜且被采纳的点，未恢复保留空值', () => {
  const events = samples();
  for (const e of events) if (e.type === 'fix') {
    if (e.t===16000) e.age=25;
    if (e.t===16500) e.accuracy=90;
  }
  assert.equal(runGap(events).stripped.recoveryMs,1000);
  assert.equal(runGap(events.filter(e => e.t < 17000)).stripped.recoveryMs,null);
});

test('回程独立预热并避开转身停留，时间不足不输出位置差', () => {
  const run = walk();
  run.mode='return';
  run.duration=65000;
  run.events.at(-1).id='turn';
  for (const e of samples().filter(e => e.t<20000))
    run.events.push(e.type==='fix' ? {...e,t:e.t+45000,x:30-e.x,course:270} : {...e,t:e.t+45000,angle:270});
  run.events.push(mark('end',65000));
  const [out,back] = stress(run);
  assert.equal(out.windows[3].valid,2);
  assert.equal(back.windows[0].valid,4);
  assert.deepEqual(back.windows[2],{seconds:15,valid:0,skipped:{insufficientTime:true}});
  run.events.push({type:'hide',t:47000},{type:'show',t:48000});
  assert.deepEqual(stress(run),[out,{id:'back',skip:'interrupted'}]);
});

test('缺少预热位移、断步、无定位对照及自由行走均不作为有效窗口', () => {
  const events = samples();
  assert.equal(runGap(events.map(e => e.type==='fix' && e.t<6000 ? {...e,x:0} : e)).skip,'insufficientAlignment');
  for (const [type,reason] of [['step','interruptedSteps'],['fix','noAcceptedControlFix']])
    assert.equal(runGap(events.filter(e => e.type!==type || e.t<6000 || e.t>=16000)).skip,reason);
  assert.equal(stress({...walk(),mode:'free'}).skip,'missingStraightLeg');
});

test('命令行仅输出复算结果，忽略自带摘要，解析错误不打印输入', () => {
  const cli = input => spawnSync(process.execPath,[join(__dirname,'../tools/walklab/stress.cjs')],{input,encoding:'utf8'});
  const run = walk();
  const res = cli(JSON.stringify({schema:'aislemap.walklab.v1',run,stats:{},replay:{text:'untrusted'}}));
  assert.equal(res.status,0,res.stderr);
  assert.deepEqual(JSON.parse(res.stdout).legs,stress(run));
  assert.doesNotMatch(res.stdout,/untrusted|events/);
  const bad = cli('untrusted');
  assert.equal(bad.status,1);
  assert.doesNotMatch(bad.stderr,/untrusted/);
});

test('长停掉头时，正式跟踪器不再沿错误方向外推，和单独在输入侧保留位置的对照一致',()=>{
  const {turnStress}=require('../tools/walklab/stress.cjs');
  const run=walk();
  run.mode='return';
  run.duration=71000;
  run.events.at(-1).id='turn';
  for(let t=0;t<30000;t+=500)run.events.push({type:'heading',t,angle:90,kind:'course'});
  for(let t=30000;t<45000;t+=500)run.events.push(
    {type:'fix',x:30,y:0,t,age:0,speed:0,course:null,accuracy:3},
    {type:'heading',t,angle:90,kind:'compass'});
  for (const e of samples().filter(e=>e.t<26000)) {
    run.events.push(e.type==='fix'?{...e,t:e.t+45000,x:30-e.x,course:270}:{...e,t:e.t+45000,angle:270});
    if(e.type==='step')run.events.push({type:'heading',t:e.t+45000,angle:270,kind:'course'});
  }
  run.events.push(mark('end',run.duration));
  const before=structuredClone(run);
  const result=turnStress(run);
  assert.deepEqual(run,before);
  assert.equal(result.from,42250);
  assert.equal(result.windows.length,3);
  for(const w of result.windows){
    assert(w.controlProgressM<0);
    assert.equal(w.stripped.progressM,0);
    assert.equal(w.stripped.heldSteps,w.steps);
    assert.equal(w.stripped.steps,0);
    assert(w.stripped.recoveryMs!==null);
    assert(w.retained.progressM<0);
    assert.equal(w.guarded.progressM,0);
    assert.equal(w.guarded.heldSteps,w.steps);
    assert.equal(w.guarded.steps,0);
    assert.equal(w.guarded.separationM,w.stripped.separationM);
    assert(w.guarded.separationM<w.steps*.6-w.controlProgressM);
    assert(w.guarded.recoveryMs!==null);
  }
  run.events.push({type:'hide',t:44400},{type:'show',t:44700});
  assert.equal(turnStress(run).skip,'noObservedTurn');
});

test('持续直行时长停保护不改变无方向估算，也不从直行中推断折返',()=>{
  const {turnStress}=require('../tools/walklab/stress.cjs');
  assert.equal(turnStress(walk()).skip,'noObservedTurn');
  for(const w of stress(walk())[0].windows){
    assert.deepEqual(w.guarded,w.stripped);
    assert.equal(w.guarded.heldSteps,w.seconds===20?8:0);
  }
});

test('停下后继续直行也是可能的，失去方向时暂停会牺牲这段的距离估算',()=>{
  const events=samples().filter(e=>e.type!=='step'||e.t<10000||e.t>15000)
    .map(e=>e.type==='fix'?{...e,x:e.t<10000?e.x:Math.max(10,e.x-5)}:e);
  const result=trial(events,12500,22500,true);
  assert(result.controlProgressM>0);
  assert(result.guarded.heldSteps>0);
  assert.equal(result.guarded.separationM,result.stripped.separationM);
  assert.equal(result.stripped.progressM,0);
  assert(result.stripped.separationM>Math.abs(result.controlProgressM-result.steps*.6));
});
