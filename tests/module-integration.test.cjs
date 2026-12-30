'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {readEvent,mapFor,loadEvent,bootSource,eventSource}=require('../tools/load-event.cjs');
const {validate}=require('../tools/check-event.cjs');
const demo=()=>readEvent('demo26');
const check=pack=>validate(pack,'demo26');

test('原版 1.7.0 的公开分享码、白名单及地图位置保持兼容',()=>{
  const {W,ids}=validate(readEvent(),'cp33');
  Function('window',fs.readFileSync(require.resolve('../wishes.js'),'utf8'))(W);
  const codec=W.CPWish.dictionary(W.MapCP.index);
  const stops=['hub','h2','h3','h4'];
  assert.deepEqual(codec.decode('CP33.W1.A2wDZQNmA2c.317fc11e').map(p=>p.id),stops);
  assert.deepEqual(codec.decodeRoute('CP33.R1.AANsA2UDZgNn.b26d7b4a'),{ids:stops,kind:'trip',preference:0});
  assert.equal(ids.join('\n')+'\n',fs.readFileSync(require.resolve('../server/points.txt'),'utf8').replaceAll('\r\n','\n'));
  assert.equal(W.MapCP.stamps.length,171);
});

test('同场更换 VIP 位置和展位大小，实际占地、命中、停靠与路线使用一套坐标',()=>{
  const pack=demo(),{W,stats}=check(pack),M=W.MapCP;
  assert.deepEqual(stats.halls,[2,3,7]);
  assert.equal(M.entry.id,'star-vip');
  assert.equal(M.index.h1,undefined);
  assert.deepEqual(M.search('1.1馆'),[]);
  assert.ok(M.nav.route('star-vip','南H08',0));
  assert.ok(M.nav.route('南H08','北区A03',0));
  assert.deepEqual(M.search('打卡点'),M.stamps);
  assert.deepEqual(M.search('集章'),M.stamps);
  assert.deepEqual(M.search('旅程印记').map(x=>x.id),['北区A03']);
  assert.deepEqual(M.search('手作印记').map(x=>x.id),['南H12']);
  assert.ok(!M.nav.clear(M.world(3,143,48)));
  const press=M.index.press;
  assert.equal(M.hitExhibit(M.H[3],[press.u+17,press.v+9],5).id,'press');
  assert.equal(M.hitExhibit(M.H[7],[111,66],20).id,'small-desk');
  assert.ok(!M.nav.clear(press.p));
  assert.ok(M.nav.clear(press.at));
  const target=pack.layout.places.find(p=>p.id==='press');
  target.width=12;target.depth=4;
  pack.layout.places.find(p=>p.id==='star-vip').x=-231;
  const next=check(pack).W.MapCP;
  assert.ok(next.nav.clear(next.world(3,131,57)));
  assert.equal(next.hitExhibit(next.H[3],[131,57],5),null);
  assert.notDeepEqual(next.entry.p,M.entry.p);
  assert.notDeepEqual(next.index.press.at,press.at);
});

test('相向摊排按正面位置选择，同号跨馆先按馆筛选，编码保留数字中间的零',()=>{
  const pack=demo();
  pack.layout.rows.push({hall:2,key:'Q',segments:[
    {x:119,y:52,dir:-1,step:2,count:3},{x:120.5,y:56,dir:1,step:-2,count:3}
  ],zones:[{end:6,name:'印刷区'}]});
  pack.layout.places.push(
    {id:'paper',kind:'booth',name:'装订',hall:3,x:54,y:70,width:3,depth:2,code:'A-01'},
    {id:'print',kind:'biz',name:'墨纸图',hall:2,x:53,y:72,width:3,depth:2,code:'ART-101'},
    {id:'feather',kind:'booth',name:'飞羽',hall:2,x:65,y:72,width:3,depth:2,code:'Z-03'},
    {id:'ladies',kind:'wc',name:'女卫生间',hall:2,x:61,y:54}
  );
  pack.event.codeAliases={北:'北区A'};
  pack.event.groups={'ART 画摊':{kind:'biz',name:'活字印刷工坊'}};
  const M=check(pack).W.MapCP;
  const ids=q=>M.search(q).map(p=>p.id);
  for (const p of M.index.row2Q.members)assert.equal(M.hitExhibit(M.H[2],[p.u,p.v],20).id,p.id);
  assert.deepEqual(ids('ART-11'),[]);assert.deepEqual(ids('ART-011'),[]);
  assert.deepEqual(ids('ART-101'),['print']);assert.deepEqual(ids('北03'),['北区A03']);
  assert.deepEqual(ids('ART 画摊'),['press']);
  for(const text of ['2馆A01','2.1馆A01','2馆A1'])assert.deepEqual(ids(text),['北区A01']);
  assert.deepEqual(new Set(ids('A-01')),new Set(['北区A01','paper']));
  const route=M.nav.route('small-desk','feather',0);
  assert.match(route.stops[0].label,/7.1 馆.*Z-03/);
  assert.match(route.stops.at(-1).label,/2.1 馆.*Z-03/);
  assert.ok(ids('女厕').includes('ladies'));
});

test('错误的入口、重叠占地、切角和展馆外落点在发布前被拒绝',()=>{
  for(const [change,pattern] of [
    [p=>{p.event.defaultEntry='missing'},/入口/],
    [p=>{p.layout.stamps['未收录']='章'},/集章点不存在/],
    [p=>{p.ui.commonPlaces=['不存在']},/commonPlaces/],
    [p=>{p.layout.approaches={press:[275,50]}},/停靠点|坐标/],
    [p=>{p.layout.places.find(x=>x.id==='press').x=177},/占地重叠/],
    [p=>{p.layout.places.find(x=>x.id==='studio').x=5},/切角|所属馆/],
    [p=>{p.layout.rows.push({hall:2,key:'R',segments:[{x:119,y:105.6,step:1.5,count:3,horizontal:true,dir:1}],zones:[{end:3,name:'临时排'}]})},/停靠点超出/],
    [p=>{p.event.flow.oneWay=[{hall:2,door:1}];p.layout.barriers.push({hall:2,x:159,y:53,width:1.2,depth:106});
      p.layout.places.push({id:'away',kind:'help',name:'服务台',hall:2,x:178,y:55})},/无法从指定出口/]
  ]){const p=demo();change(p);assert.throws(()=>check(p),pattern)}
});

test('场馆内置点可设为馆定位锚点，入口列表和展商可完全省略',()=>{
  const {venue}=demo();
  const pack={event:{id:'BLANK',venue:'necc',dates:['2028-02-29'],brand:'新展',name:'新展会',
    halls:[{id:7,name:'作品馆',anchor:'WC-7.1-0-1'}]},venue};
  const M=validate(pack,'blank').W.MapCP;
  assert.equal(M.entry.id,'hub');
  assert.deepEqual(M.index.h7.at,M.index['WC-7.1-0-1'].at);
  assert.ok(M.nav.route('hub','h7',0));
  assert.equal(M.stamps.length,0);
});

test('新场次的文本、日期和首屏简版不引用旧场次，原始文字无法截断脚本',()=>{
  const pack=demo();pack.event.name='纸艺 </script> & 新展';
  const E=loadEvent({},'demo26',pack);
  assert.equal(E.fullDate,'2027.4.30、2027.5.1');
  assert.doesNotMatch(bootSource(E),/常服普票|7\.1 馆单向|西步道 15:00/);
  assert.doesNotMatch(eventSource('demo26',pack),/<\/script>/i);
  assert.throws(()=>readEvent(''),/目录名/);
  assert.throws(()=>readEvent('../cp33'),/目录名/);
});
