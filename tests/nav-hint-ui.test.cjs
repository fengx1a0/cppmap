'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');

const {mapFor,readEvent}=require('../tools/load-event.cjs');
const fixture=mapFor(readEvent());

function example(){
  const nav={...fixture.MapCP.nav,title:p=>p.name,location:()=>'中央广场',restricted:()=>false};
  const window={...fixture,MapCP:{...fixture.MapCP,nav}};
  const transitions=[];
  let hidden=true;
  const nodes={
    navState:{dataset:{}},navNext:{hidden:false},
    navCaution:{get hidden(){return hidden},set hidden(v){hidden=v;transitions.push(v)}},
    '[data-act="navForce"]':{setAttribute(){}},'[data-act="navArrive"]':{hidden:false},
    '#page .summary strong':{},'#page .summary span':{}
  };
  const document={getElementById:id=>nodes[id],querySelector:q=>nodes[q],querySelectorAll:()=>[]};
  for(const file of ['tracker','navigation-ui','cards'])
    Function('window','document',readFileSync(require.resolve('../'+file+'.js'),'utf8'))(window,document);
  const route={dist:80,points:[[0,0],[80,0]],lens:[0,80],minutes:2,
    stops:[{d:0,label:'起点'},{d:80,label:'南门'}]};
  const t={p:[5,0],progress:5,radius:11.4,route,source:'gps'};
  const loc={on:true,mobile:true,ios:true,mode:'auto',signal:'normal',guiding:true,hasSignal:true,track:t};
  const state={mode:'plan',from:{name:'起点'},to:{name:'南门'},route,loc};
  const ui=window.CPNavUI;
  return {ui,loc,t,state,nodes,transitions,update:()=>ui.update(state),card:()=>window.MapCP.ui.page(state)};
}

test('导航卡只在跟踪器确认后替换下一步，重复更新不重播提示，恢复时显示最新距离',()=>{
  const {loc,t,nodes,transitions,update,card}=example();
  assert.match(card(),/id="navCaution" role="status" hidden>.*定位不稳，请留意路标/);
  loc.signal='weak';
  update();
  assert.equal(nodes.navNext.textContent,'75 米后 · 南门');
  assert.equal(nodes.navCaution.hidden,true);
  t.caution=true;
  for(let i=0;i<10;i++){t.progress++;update()}
  assert.deepEqual(transitions,[false]);
  assert.equal(nodes.navNext.hidden,true);
  assert.equal(nodes.navState.textContent,'信号弱');
  assert.equal(nodes['[data-act="navForce"]'].disabled,false);
  t.paused=true;t.reason='direction';update();
  assert.equal(nodes.navCaution.hidden,false);
  t.caution=t.paused=false;update();
  assert.deepEqual(transitions,[false,true]);
  assert.equal(nodes.navNext.hidden,false);
  assert.equal(nodes.navNext.textContent,'65 米后 · 南门');
  loc.guiding=false;t.caution=true;
  assert.doesNotMatch(card(),/navCaution|定位不稳/);
});

test('保留上次位置时不触发提示、不报到达或精确距离，恢复后继续导航',()=>{
  const {ui,loc,t,nodes,update,card}=example();
  Object.assign(t,{holding:true,near:true,source:'steps',lost:true});
  update();
  assert.match(card(),/上次位置 · 中央广场/);
  assert.equal(nodes.navCaution.hidden,true);
  assert.equal(nodes.navNext.textContent,'前往 · 南门');
  assert.equal(nodes['#page .summary strong'].textContent,'—');
  assert.equal(nodes['#page .summary span'].textContent,'');
  assert.equal(nodes['[data-act="navArrive"]'].hidden,true);
  assert.equal(ui.rangeText(loc),'上次位置 · 预估范围 12 米');
  assert.equal(ui.readout(loc),'信号正常 · 上次位置 · 预估范围 12 米');
  Object.assign(t,{holding:false,progress:78,lost:false,source:'gps'});
  update();
  assert.equal(nodes['#page .summary strong'].textContent,'2');
  assert.equal(nodes['[data-act="navArrive"]'].hidden,false);
  assert.equal(nodes.navNext.textContent,'请核对目的地 · 南门');
});

test('保留位置时没有独立方向就画圆点，有行进方向或手机朝向时保留实测箭头',()=>{
  const {ui,loc,t,state}=example();
  assert.equal(ui.marker(state).kind,'route');
  t.holding=true;
  assert.deepEqual(ui.marker(state),{point:t.p,kind:'fixed',angle:null,uncertain:true});
  assert.equal(ui.directionLabel(loc),'');
  t.heading=35;
  assert.equal(ui.marker(state).kind,'fixed');
  for(const kind of ['course','compass']){
    t.headingSource=kind;
    assert.deepEqual(ui.marker(state),{point:t.p,kind,angle:35,uncertain:true});
  }
});

test('普通路线在定位失败后显示广场参考全程，导航等候期间不假设已有实测点',()=>{
  const {ui,loc,state,card}=example();
  const hub={k:'center',name:'中央广场',at:[0,0]};
  Object.assign(loc,{guiding:false,on:false,secure:true,canGuide:true,track:null});
  Object.assign(state,{from:null,defaultOrigin:hub,originStatus:'timeout'});
  state.route.from=hub;
  const preview=card();
  assert.match(preview,/中央广场 · 默认起点/);
  assert.match(preview,/参考全程.*<strong>80<\/strong>/);
  for(const action of ['originRetry','originChoose','navStart','overview'])assert.ok(preview.includes('data-act="'+action+'"'));
  assert.doesNotMatch(preview,/routeShare|routeImport|当前位置|已到达/);
  assert.equal(ui.marker(state),null);
  Object.assign(loc,{guiding:true,on:true,track:{p:null,route:null},waiting:true,signal:'finding'});
  const waiting=card();
  assert.match(waiting,/定位中/);
  assert.match(waiting,/参考全程/);
  assert.doesNotMatch(waiting,/剩余|navArrive|当前位置|navNext/);
  assert.equal(ui.marker(state),null);
});
