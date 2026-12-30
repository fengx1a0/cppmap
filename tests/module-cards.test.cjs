'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {mapFor} = require('../tools/load-event.cjs');
const venue = require('../venues/necc.json');

function cards({event, layout, access, ui} = {}) {
  const w = mapFor({
    event: {id:'FEST', name:'展会 <冬>', brand:'A&B', venue:'necc', dates:['2028-01-02'],
      halls:[{id:4, name:'展览馆'}], ...event},
    layout: {places:[], ...layout}, venue, access, ui
  });
  for (const file of ['drawing', 'navigation-ui', 'cards']) {
    Function('window', readFileSync(require.resolve('../' + file + '.js'), 'utf8'))(w);
  }
  const M = w.MapCP;
  w.CPWish = {create: () => ({products: () => '', storageNote: () => '本机'})};
  M.ui.createWishes({}, {});
  const render = state => M.ui.page({fav:[], done:{}, notes:{}, cpp:{}, loc:{}, ...state});
  return {M, render, detail:id => render({mode:'detail', sel:M.index[id]}),
    search:(query,state={}) => render({mode:'search', query, ...state})};
}
function ids(html, action = 'choose') {
  return Array.from(html.matchAll(new RegExp('data-act="'+action+'"[^>]+data-id="([^"]+)"','g')), m => m[1]);
}

test('只有一个开放馆时保留场馆服务，隐藏空分类、票种入口和旧场次示例', () => {
  const {M, render, search} = cards();
  assert.deepEqual(ids(M.ui.menu({}), 'tab'), ['halls','service','save']);
  assert.deepEqual(ids(render({tab:'halls'})), ['h4','hub']);
  assert.deepEqual(ids(render({tab:'service', filter:'entry'}), 'filter'), ['wc','bag','food','road']);
  for (const html of [search(''), search('未知地点'), search('票种'), render({tab:'halls'}),
    render({mode:'plan', to:M.hub}), render({mode:'plan', from:M.hub})]) {
    assert.doesNotMatch(html, /CP33|CPS03|贰T69|15:00|originEntry|accessLink|单向|undefined/);
  }
  const about = render({mode:'about'});
  assert.match(about, /展会 &lt;冬&gt;/);
  assert.match(about, /地图图例.*展览馆.*未开放/);
  assert.doesNotMatch(about, /入场指引|集章点/);
});

test('混合馆里的自定义展商、独立摊位、摊排、公共区集章均可浏览，文字按原文显示', () => {
  const {M, render, detail, search} = cards({
    event:{halls:[{id:2,name:'活动馆'},{id:7,name:'混合 <七> 馆',blurb:'A&B'}]},
    layout:{
      rows:[{hall:7,key:'Z',segments:[{x:145,y:60,dir:1,count:2,step:1}],zones:[{end:2,name:'自制摊位'}]}],
      places:[
        {id:'exhibition',kind:'biz',hall:7,x:100,y:25,width:4,depth:5,name:'展商 <甲>',code:'EX-1',stamp:'纪念章'},
        {id:'performance',kind:'show',hall:2,x:110,y:30,width:8,depth:4,name:'舞台',code:'Z10'},
        {id:'single',kind:'booth',hall:7,x:120,y:30,width:3,depth:3,name:'美食 & 饮料',code:'B<01>'},
        {id:'outdoors',kind:'stamp',hall:0,x:0,y:32,name:'公共纪念章'},
        {id:'door',kind:'entry',hall:2,x:38,y:77,name:'优先通道',stamp:'票根纪念章'}
      ]
    },
    ui:{expoOrder:[7], hallDetails:{7:{terms:['自制 "摊位"']}}}
  });
  const expo = render({tab:'expo'});
  assert.deepEqual(ids(expo,'expoHall'), ['0','7','2']);
  assert.deepEqual(ids(expo), ['exhibition','performance']);
  assert.deepEqual(ids(render({tab:'expo',expoHall:7})), ['exhibition']);
  const hall = detail('h7');
  assert.match(hall, /混合 &lt;七&gt; 馆.*A&amp;B.*自制 &quot;摊位&quot;/);
  assert.match(hall, /按摊排查找.*街道与专区.*展商 &lt;甲&gt;.*B&lt;01&gt;.*美食 &amp; 饮料/);
  assert.match(detail('single'), /美食 &amp; 饮料.*B&lt;01&gt;/);
  assert.doesNotMatch(detail('single'), /同排邻号|推算/);
  assert.match(detail(M.H[7].tables[0].id), /同排邻号/);
  assert.deepEqual(ids(search('美食')), ['single']);
  assert.deepEqual(ids(render({tab:'seal'}),'sealhall'), ['0','2','7','-1']);
  assert.deepEqual(ids(render({tab:'seal',sealHall:-1})), ['outdoors']);
  assert.match(detail('outdoors'), /集章点/);
  assert.match(detail('door'), /集章点.*票根纪念章/);
  assert.match(render({mode:'plan',to:M.hub}), /从优先通道出发/);
  assert.doesNotMatch(detail('door'), /accessLink/);
});

test('新票种和自定义停车关键词独立生效，单向警告使用目的馆和配置门号', () => {
  const {M, render, detail, search} = cards({
    event:{halls:[{id:2,name:'接待区'}],flow:{oneWay:[{hall:2,door:3}],westClose:'12:45'}},
    layout:{places:[{id:'guest',kind:'entry',hall:2,x:40,y:75,name:'来宾入口'}]},
    access:{
      tickets:[{entry:'guest',label:'接待证',destination:'接待区'}],
      parking:{items:[{label:'停车场',text:'P99'}]}
    },
    ui:{parkingTerms:['P99'],parkingLabel:'车位 <99>'}
  });
  assert.match(search('接待证'), /data-id="guest".*A&amp;B.*入场指引/);
  assert.match(search('Ｐ９９'), /停车与接驳.*车位 &lt;99&gt;/);
  for (const term of ['CP33','VIP','P2']) assert.doesNotMatch(search(term), /accessLink/);
  assert.match(detail('h2'), /单向通行.*03 门/);
  assert.match(search('2.1馆',{from:M.hub}), /2\.1 馆单向通行.*仅限从 2\.1 馆内出发/);
  assert.match(render({mode:'plan',from:M.hub,to:M.entry}), /2\.1 馆单向通行.*03 门/);
  assert.match(render({mode:'plan',from:M.entry}), /12:45 后黄线封闭/);
});

test('只有停车信息也能查看，票口 ID 与停车捷径同名时各自可达', () => {
  const parking = {items:[{label:'停车场',text:'南侧'}]};
  const only = cards({access:{parking}});
  assert.match(only.render({tab:'halls'}), /停车与接驳/);
  assert.doesNotMatch(only.search('入场'), /accessLink/);
  const both = cards({
    layout:{places:[{id:'transport',kind:'entry',hall:0,x:12,y:8,name:'西侧入口'}]},
    access:{tickets:[{entry:'transport',label:'西侧通行证',destination:'展览馆'}],parking}
  });
  assert.deepEqual(ids(both.search('停车'), 'accessParking'), ['transport']);
  assert.deepEqual(ids(both.search('西侧通行证'), 'access'), ['transport']);
});
