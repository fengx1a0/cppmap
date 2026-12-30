'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {Script} = require('node:vm');
const {checkAccess} = require('../tools/check-access.cjs');
const cp = require('../events/cp33/access.json');
const script = new Script(readFileSync(require.resolve('../access.js'), 'utf8'));

function setup(access, options = {}) {
  const box = {
    hidden:true, classList:{toggle() {}}, style:{setProperty() {}},
    setAttribute() {}, querySelector() { return {focus() {}, closest() {}}; }
  };
  const document = {activeElement:null};
  const window = {
    CPEvent:{brand:'纸上漫游', fullDate:'2027.5.1', access, ...options},
    addEventListener() {}, removeEventListener() {}
  };
  script.runInNewContext({window, document});
  const index = Object.fromEntries((access.tickets || []).map(t=>[t.entry, {k:'entry',id:t.entry,p:[-200,0,0]}]));
  const s = {mode:'plan', to:{id:'goal'}};
  const ui = {btn:(act,body)=>'<button data-act="'+act+'">'+body+'</button>', icon:()=>''};
  const {action} = window.CPAccess.create({
    M:{index},s,ui,$:()=>box,search:{blur() {}},
    push() { s.pushed = true; },plan() { s.planned = true; }
  });
  return {box,s,index,action,event:window.CPEvent};
}

test('按票种、出发点绘制指定折线，20 号门只标上下车点和入口', () => {
  const {action,box,event} = setup(cp);
  action('access');
  let lines = 0;
  for (const ticket of cp.tickets) {
    action('accessType', ticket.entry);
    for (const origin of ticket.origins) {
      action('accessOrigin', origin);
      const html = box.innerHTML;
      assert.ok(html.includes(event.directions(ticket.entry, origin)));
      assert.ok(html.includes(event.notes(ticket.entry)));
      for (const marker of cp.stops[origin].markers) if (marker.label) assert.ok(html.includes(marker.label));
      const {path} = ticket.routes[origin];
      if (path) {
        lines++;
        assert.ok(html.includes('d="M'+path.join('L')+'"'));
      } else {
        assert.equal(origin, 'drop20');
        assert.match(html, /现场普票指引/);
        assert.doesNotMatch(html, /stroke-width="8.5"/);
      }
    }
  }
  assert.equal(lines, 10);
  action('accessView','park');
  assert.match(box.innerHTML, /接驳车上车.*P2.*网约车上车.*P16/);
  action('accessView','route');
  assert.match(box.innerHTML, /邀请函 \/ 专业观众入场示意/);
});

test('新场次的入口使用实际坐标，选择其他票种保留路线终点', () => {
  const {action,box,s,index} = setup({
    tickets:[
      {entry:'east-gate',label:'东门入场',destination:'临时入口'},
      {entry:'vip',label:'嘉宾票',destination:'西门'}
    ]
  }, {defaultEntry:'vip'});
  action('access');
  assert.match(box.innerHTML, /嘉宾票入场示意 · 西门/);
  assert.match(box.innerHTML, /cx="129" cy="183" r="10"/);
  assert.doesNotMatch(box.innerHTML, /CP33|北广场停车场|出站|accessStarts|accessSwitch|VIP 入口/);
  delete index['east-gate'].p;
  action('accessType','east-gate');
  assert.match(box.innerHTML, /临时入口/);
  assert.doesNotMatch(box.innerHTML, /accessMap/);
  action('accessPlan');
  assert.strictEqual(s.from, index['east-gate']);
  assert.equal(s.to.id,'goal');
  assert.ok(s.planned && s.pushed && box.hidden);
});

test('空配置、独立停车说明、名为 transport 的入口互不干扰', () => {
  const empty = setup({});
  empty.action('access');
  assert.ok(empty.box.hidden);
  assert.equal(empty.event.parking,'');
  const parking = {items:[{label:'接驳',text:'西侧大门'}]};
  const only = setup({parking});
  only.action('access','transport');
  assert.match(only.box.innerHTML, /接驳.*西侧大门/);
  assert.doesNotMatch(only.box.innerHTML, /accessPlan|accessSwitch|accessMap/);
  const both = setup({parking,tickets:[{entry:'transport',label:'接待票',destination:'东侧大厅'}]});
  both.action('access','transport');
  assert.match(both.box.innerHTML, /接待票入场示意/);
  both.action('accessParking','transport');
  assert.match(both.box.innerHTML, /西侧大门/);
});

test('票种、停车说明和 SVG 标记中的文本均转义，颜色只接受十六进制', () => {
  const label = '<b>票</b>';
  const unsafe = {
    tickets:[{
      entry:'door',label,destination:label,note:label,directions:label,color:'" onload="bad',
      diagram:{markers:[{at:[201,60],label,color:'url(bad)'}]}
    }],
    parking:{items:[{label,text:label}]}
  };
  const {action,box,event} = setup(unsafe);
  action('access');
  assert.match(box.innerHTML, /&lt;b&gt;票&lt;\/b&gt;/);
  assert.match(event.parking, /&lt;b&gt;票&lt;\/b&gt;/);
  assert.doesNotMatch(box.innerHTML+event.parking, /<b>票|onload|url\(bad\)/);
});

test('构建前拒绝缺少入口、重复票口、错误的出发点以及越界示意图', () => {
  const entryIds = new Set(cp.tickets.map(t=>t.entry));
  const check = data=>checkAccess(data,{entryIds});
  check({});
  check(cp);
  const vip = {entry:'vip',label:'VIP',destination:'东门'};
  check({tickets:[vip]});
  assert.throws(()=>check({tickets:[{...vip,entry:'missing'}]}), /tickets\[0\].entry.*missing/);
  assert.throws(()=>check({tickets:[vip,vip]}), /重复/);
  assert.throws(()=>check({tickets:[{...vip,origins:['west']}]}), /origins.*west/);
  assert.throws(()=>check({tickets:[{...vip,routes:{west:{}}}]}), /routes.west/);
  assert.throws(()=>check({tickets:[{...vip,diagram:{end:[405,2]}}]}), /diagram.end/);
  assert.throws(()=>check({tickets:[{...vip,color:'red'}]}), /color/);
  assert.throws(()=>check({parking:{items:[{label:'下车',text:'<span>东门<\/span>'}]}}), /纯文本/);
  assert.throws(()=>check({html:'<b>入口</b>'}), /html/);
});
