// Synthetic raw coordinates only. The input is never taken from route progress.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const window={};
for(const file of ['geo','direction','tracker','navigation-ui'])
  Function('window',readFileSync(require.resolve('../'+file+'.js'),'utf8'))(window);
const {CPGeo:geo, CPDirection, CPNavUI:ui}=window;
const clear={validLeg:()=>true,straight:()=>true};
const degrees=(a,b)=>Math.abs((a-b+540)%360-180);
const compass=angle=>({heading:(geo.toTrue(angle)-geo.declination+360)%360,confidence:.9});
function example(nav=clear){
  const dir=CPDirection.create(geo,nav);
  function input(at,x,y=0,{angle=null,accuracy=4,speed=null,lag=0}={}){
    const [latitude,longitude]=geo.unproject(x,y);
    dir.fix({timestamp:at,coords:{latitude,longitude,accuracy,speed,
      heading:angle===null?null:geo.toTrue(angle)}},at+lag);
  }
  return {dir,input,read:dir.read};
}
test('系统方向基于采集时刻过期，停步、低精度、超速或无速度不能给出航向',()=>{
  for(const row of [{speed:0},{speed:.3},{speed:55},{accuracy:25},{lag:8200},{speed:null}]){
    const {input,read}=example();
    input(0,0,0,{speed:1,angle:180,...row});
    assert.equal(read(row.lag||0),null);
  }
  const {input,read}=example();
  input(0,0,0,{speed:1,angle:60,lag:3000});
  assert.equal(read(3100).kind,'course');
  assert.equal(read(3900),null);
  input(4000,4,0,{speed:1,angle:90});
  input(4500,4,0,{angle:90,speed:0});
  assert.equal(read(4500),null);
  assert.equal(read(4500,compass(160)).kind,'compass');
});
test('相反来源不能合成垂直方向，单次航向不能盖过可靠罗盘，连续证据可纠偏',()=>{
  const {input,read,dir}=example();
  input(0,0,0,{speed:1.25,angle:90});
  assert(read(0).confidence<.52);
  assert.equal(read(150,compass(270)).kind,'compass');
  input(3000,4,0,{speed:1.25,angle:90});
  const facing=read(3200,compass(270));
  assert.equal(facing.kind,'course');
  assert(degrees(facing.angle,90)<.01&&facing.confidence>=.52);
  assert.equal(read(6900,compass(270)).kind,'compass');
  dir.reset();
  assert.equal(read(6600),null);
});
test('融合方位跨 0° 取短弧，掉头需复核，同一批高频回调只算一次',()=>{
  const {input,read}=example();
  input(0,0,0,{speed:1,angle:358});
  assert(degrees(read(0,compass(2)).angle,0)<1);
  input(3000,0,-3,{speed:1,angle:2});
  assert(degrees(read(3000).angle,0)<1);
  for(const time of [3300,3300,3301,3450,3600]){
    input(time,0,-2.8,{speed:1,angle:180});
    assert(degrees(read(time).angle,0)<1);
  }
  input(5000,0,-1,{speed:1,angle:180});
  assert(degrees(read(5000).angle,180)<1);
});
test('速度和航向为空时，从原始坐标多次位移恢复方向，不从计划路线或一个跳点倒推',()=>{
  for(const [x,y,angle] of [[1,0,90],[0,1,180],[-1,0,270],[0,-1,0],[.8,-.8,45]]){
    const {input,read}=example();
    for(let i=0;i<4;i++) {
      input(i*3000,3*i*x,3*i*y);
      if(i<3)assert.equal(read(i*3000),null);
    }
    const h=read(9000);
    assert(h.confidence>=.52&&degrees(h.angle,angle)<.01);
  }
  for(const [nav,accuracy,positions] of [
    [clear,4,[[1,0],[-1,0],[1,0],[0,-1]]],
    [clear,12,[[0,0],[4,0],[8,0],[12,0]]],
    [clear,4,[[0,0],[0,0],[0,0],[17,0]]],
    [clear,4,[[0,0],[4,0],[8,0],[8,5]]],
    [{...clear,validLeg:()=>false},3,[[0,0],[4,0],[8,0],[12,0]]],
    [{...clear,straight:()=>false},3,[[0,0],[4,0],[8,0],[12,0]]]
  ]){
    const {input,read}=example(nav);
    positions.forEach(([x,y],i)=>input(i*3000,x,y,{accuracy}));
    assert.equal(read(9000),null);
  }
  const afterTurn=example();
  [[0,0],[4,0],[4,4],[4,8]].forEach(([x,y],i)=>afterTurn.input(i*3000,x,y));
  assert(degrees(afterTurn.read(9000).angle,180)<.01);
});
test('仅在有可用路线时用空心箭头，实测方向、暂停、原定位点和停止各自独立',()=>{
  const from={k:'position',at:[0,0]},route={from,points:[[0,0],[3,0],[3,-8]],lens:[0,3,11],dist:11};
  const state={from,mode:'plan',route,loc:{}};
  assert.equal(ui.marker(state).angle,90);
  assert.equal(ui.marker({...state,from:route.to}),null);
  const t={p:[3,-1],progress:4,route,heading:null,source:'gps',radius:11};
  state.loc={on:true,guiding:true,hasSignal:true,track:t};
  assert.deepEqual(ui.marker(state),{point:t.p,kind:'route',angle:0,uncertain:false});
  assert.equal(t.heading,null);
  t.heading=240;t.headingSource='compass';
  assert.equal(ui.marker(state).angle,240);
  t.paused=true;
  assert.deepEqual(ui.marker(state),{point:t.p,kind:'fixed',angle:null,uncertain:true});
  t.paused=false;t.heading=null;t.progress=10.9;
  assert.equal(ui.marker(state).kind,'fixed');
  state.loc.arrival=true;
  assert.equal(ui.marker(state),null);
});

test('入弯时之前同向的手机和航向可分开，移步纠偏不用已过弯的旧方向',()=>{
  const dir=CPDirection.create(geo,clear);
  for(const ms of [0,3000]){
    const [latitude,longitude]=geo.unproject(0,-ms/1000);
    dir.fix({timestamp:ms,coords:{latitude,longitude,accuracy:3,speed:1,heading:geo.toTrue(0)}},ms,compass(0));
  }
  const newDirection=compass(90);
  assert.equal(dir.read(4400,newDirection).kind,'compass');
  const step={...newDirection,meters:.68,at:4400};
  assert.equal(dir.correctStep(step),step);
  const [latitude,longitude]=geo.unproject(3,-3);
  dir.fix({timestamp:6000,coords:{latitude,longitude,accuracy:3,speed:1,heading:geo.toTrue(90)}},6000,newDirection);
  assert.equal(dir.read(6000).kind,'course');
  assert(degrees(dir.read(6000).angle,90)<1);
});

test('连续方向冲突后缺一笔位置，不用刚被判定不符的罗盘带着步数倒退',()=>{
  const dir=CPDirection.create(geo,clear),phone=compass(270);
  for(const ms of [0,3000]){
    const [latitude,longitude]=geo.unproject(ms/1000,0);
    dir.fix({timestamp:ms,coords:{latitude,longitude,accuracy:3,speed:1,heading:geo.toTrue(90)}},ms,phone);
  }
  const step={...phone,meters:.7,at:4800};
  assert(degrees(geo.magneticBearing(dir.correctStep(step).heading),90)<.01);
  assert.equal(dir.read(7100,phone),null);
  assert.equal(dir.correctStep({...step,at:7100}).heading,null);
  dir.rotate();
  assert.equal(dir.read(7200,phone).kind,'compass');
});

test('只有转身后的有效航向才能覆盖反转，较新无航向定位不能让旧航向继续生效',()=>{
  const dir=window.CPDirection.create(geo,{validLeg:()=>true,straight:()=>true});
  const stamp=40000;
  function moved(t,angle) {
    const [latitude,longitude]=geo.unproject((t-stamp)/1000,0);
    dir.fix({timestamp:t,coords:{latitude,longitude,accuracy:4,speed:angle===null?null:1.2,
      heading:angle===null?null:geo.toTrue(angle)}},t,{heading:null,confidence:0});
  }
  const absent={heading:null,confidence:0};
  for(const i of [0,500,1000])moved(stamp+i,90);
  const old=dir.correctStep({...absent,at:stamp+1600});
  assert.equal(old.headingAt,stamp+1000);
  moved(stamp+2800,null);
  dir.turned(stamp+2480);
  assert.equal(dir.read(stamp+3080,absent),null);
  moved(stamp+3000,270);moved(stamp+3750,270);
  dir.turned(stamp+2480);
  assert(Math.abs(dir.read(stamp+3900,absent).angle-270)<.1);
});
