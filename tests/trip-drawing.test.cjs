'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');

const outside={p:[3000,3000],id:'outside'};
const M={
  hallAt:()=>0,distance:(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]),
  hub:outside,H:Array(9).fill({poi:outside}),colors:[],tints:[],labels:[],
  index:{north:outside,west:outside,south:outside,cos:outside}
};
const window={MapCP:M};
Function('window',readFileSync(require.resolve('../drawing.js'),'utf8'))(window);
const v=Object.assign(new M.MapView(),{w:400,h:600,vw:400,vh:320,cx:200,cy:170});
const position={id:'position',k:'position',name:'当前位置',at:[-120,0]};
const points=[[-110,-85],[-40,70],[50,0],[110,-80]];
function leg(from,to){
  return {from,to,points:[from.at,to.at],lens:[0,M.distance(from.at,to.at)],stops:[]};
}
function plan(points){
  const order=points.map((at,i)=>({id:'p'+i,k:'booth',code:'壹A'+i,at,p:[at[0]+12,at[1]]}));
  return {order,points,legs:order.slice(1).map((p,i)=>leg(order[i],p))};
}
function render(route,loc={},index=0,focus=null){
  const strokes=[],texts=[],fills=[];
  let path,markers=0;
  const c={
    beginPath(){path=[]},moveTo(x,y){path.push([x,y])},lineTo(x,y){path.push([x,y])},
    stroke(){strokes.push({color:this.strokeStyle,path})},
    quadraticCurveTo(){},closePath(){},arc(){},fill(){fills.push(this.fillStyle)},
    fillText(text,x,y){texts.push({text,x,y})},measureText(text){return {width:text.length*10}}
  };
  window.CPNavUI={marker(){markers++;return loc.track?.p?{point:loc.track.p}:null}};
  const state={mobile:true,mode:'plan',mapBottom:330,loc,route:loc.track?.route||route,
    to:route.to||route.order?.at(-1),trip:route.order?{plan:route,index,focus}:null};
  const hits=M.decorate(c,v,state);
  const spots=hits.filter(q=>q[5]==='tripSpot');
  const line=color=>strokes.filter(s=>s.color===color).map(s=>s.path);
  return {hits,spots,texts,markers,line,fills};
}

test('预览只画所选站间的路线，序号和站名均响应同一站的点选',()=>{
  const r=plan(points),track={route:leg(position,r.order[0]),p:position.at};
  const {spots,hits,markers,line,texts}=render(r,{on:true,track});
  assert.equal(markers,0);
  assert.deepEqual(line('#1775ed'),[points.map(p=>v.at(p))]);
  assert.equal(spots.length,r.order.length);
  assert.deepEqual(hits,spots);
  for(const [i,p] of r.order.entries()){
    const [l,t,r,b]=spots.find(q=>q[4]===p);
    const contains=([x,y])=>x>=l&&x<=r&&y>=t&&y<=b;
    assert.ok(contains(v.at(p.at)));
    assert.ok(texts.some(q=>q.text===String(i+1)&&contains([q.x,q.y])));
    for(const q of texts.filter(q=>q.text===p.code))assert.ok(contains([q.x,q.y]));
  }
  assert.ok(texts.some(q=>r.order.some(p=>p.code===q.text)));
});

test('站名和底图标签让出沿途通道',()=>{
  const r=plan([[-100,0],[80,0]]);
  M.hub={id:'center',p:[0,0]};
  try{
    const {hits,spots}=render(r);
    assert.deepEqual(hits,spots);
    const a=spots.find(q=>q[4]===r.order[0]),b=spots.find(q=>q[4]===r.order[1]);
    assert.ok(a[2]<=v.at(r.order[0].at)[0]+15);
    assert.ok(b[0]>=v.at(r.order[1].at)[0]-15);
  }finally{M.hub=outside}
});

test('导航等待定位时保留原路线，有定位后仅突出到首站或当前站的实时路段',()=>{
  const r=plan(points),loc={guiding:true,track:{route:null}};
  const full=points.map(p=>v.at(p));
  assert.deepEqual(render(r,loc).line('#1775ed'),[full]);
  for(const i of [0,1,2,3]){
    const route=leg(position,r.order[i]);
    loc.track={route,p:[-115,-10],progress:11};
    const {line,markers,spots}=render(r,loc,i);
    assert.equal(markers,1);
    assert.deepEqual(line('#1775ed'),[route.points.map(p=>v.at(p))]);
    assert.deepEqual(line('#77a1ad'),[[v.at(position.at),v.at(loc.track.p)]]);
    assert.deepEqual(line('#74adf3'),i<r.legs.length?[full.slice(i)]:[]);
    assert.ok(spots.some(q=>q[4]===r.order[i]));
    loc.track.reason='restricted';
    assert.deepEqual(render(r,loc,i).line('#1775ed'),[]);
  }
});

test('定位与目标重合时挪开目标序号，给箭头留出位置',()=>{
  const r=plan([[0,0]]),track={route:leg(position,r.order[0]),p:[0,0],progress:120};
  const {spots}=render(r,{guiding:true,track});
  const [l,t,rgt,b]=spots[0],[x,y]=v.at(track.p);
  assert.ok(l>x+21||rgt<x-21||t>y+21||b<y-21);
});

test('单站不补画当前位置连线，完成后无残留路线或普通终点标签',()=>{
  const single=render(plan([[0,0]]));
  assert.equal(single.spots.length,1);
  assert.deepEqual(single.line('#1775ed'),[]);
  const {line,hits,spots,texts}=render(plan(points),{arrival:true});
  assert.deepEqual(line('#1775ed'),[]);
  assert.deepEqual(line('#74adf3'),[]);
  assert.deepEqual(hits,spots);
  assert.ok(texts.some(q=>q.text==='到达 · 壹A3'));
});

test('密集站点错开序号，长清单优先显示首尾并限制重叠标注',()=>{
  for(const n of [5,1000]){
    const r=plan(Array(n).fill([0,0])),{spots,texts}=render(r);
    assert.ok(spots.some(q=>q[4]===r.order[0]));
    assert.ok(spots.some(q=>q[4]===r.order.at(-1)));
    if(n===5)assert.equal(spots.length,n);
    assert.ok(texts.length<20);
    for(const [i,[l,t,r,b]] of spots.entries()){
      for(const q of spots.slice(i+1))assert.ok(r<q[0]||b<q[1]||l>q[2]||t>q[3]);
    }
  }
});

test('从长清单点选密集区的一站时，优先显示其序号和选中描边',()=>{
  const r=plan(Array(50).fill([0,0])),selected=r.order[34];
  const {spots,texts,fills}=render(r,{},0,selected.id);
  assert.ok(spots.some(q=>q[4]===selected));
  assert.ok(texts.some(q=>q.text==='35'));
  assert.ok(fills.includes('#ffd248'));
});

test('普通两点路线仍显示起终点图钉并保留方向与路网',()=>{
  const route=plan(points).legs[0];
  const {line,hits}=render(route);
  assert.deepEqual(hits.map(q=>q[5]),['from','to']);
  assert.deepEqual(line('#1775ed'),[route.points.map(p=>v.at(p))]);
  assert.ok(line('#fff').some(path=>path.length===3));
});
