const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
global.window=global;
require('../tools/load-event.cjs').loadEvent(window);
for(const source of ['floor','map','routing','drawing','cards'])require('../'+source+'.js');
const M=MapCP;
test('CP33.W1 的 11,586 项分享字典保持兼容，所有导航终点标题可区分',()=>{
  const ids=Object.keys(M.index).sort();
  assert.equal(ids.length,11586);
  assert.equal(createHash('sha256').update(ids.join('\n')).digest('hex'),
    '7df6e4c6956121e827b26900bbf8fa95f426ddf0b785ae78e3bc8ea29a140a7c',
    'Change the version of the sharing code before changing its point dictionary');
  assert.equal(new Set(ids.map(k=>M.nav.title(M.index[k]))).size,ids.length);
});
test('场次和票种按同一来源生成，各起点都可在本场找到',()=>{
  assert.equal(CPEvent.id,'CP33');assert.equal(CPEvent.fullDate,'2026.12.26 – 27');
  assert.equal(CPEvent.writtenDate,'2026 年 12 月 26–27 日');
  assert.equal(Object.keys(CPEvent.accessTypes).length,6);
  let count=0;
  for(const [k,item] of Object.entries(CPEvent.accessTypes)){
    assert.equal(M.index[k].k,'entry');
    for(const origin of item[3]){
      assert.ok(CPEvent.accessStops[origin]);assert.ok(CPEvent.directions(k,origin));count++;
    }
  }
  assert.equal(count,11);
});
test('五栏、服务筛选、入口和状态名称',()=>{
  const s={mode:'home',tab:'service',filter:'wc',fav:[],wcAccess:true,page:2};
  const html=M.ui.page(s);
  assert.equal(s.featured.length,50);
  assert.match(html,/沿途通行条件/);
  assert.match(html,/7.1 馆仅限馆内/);
  assert.match(html,/aria-pressed="true" data-act="wcAccess"/);
  assert.ok(html.indexOf('data-id="medical"')<html.indexOf('data-id="bag"'));
  for(const gender of ['女','男','男女']){
    s.wcGender=gender;M.ui.page(s);
    assert.deepEqual(s.featured.map(p=>p.id).sort(),M.search('无障碍'+gender+'卫生间').map(p=>p.id).sort());
  }
  assert.equal((M.ui.menu(s).match(/aria-pressed=/g)||[]).length,5);
  s.mode='detail';s.sel=M.hub;s.fav=[M.hub.id];s.done={};s.notes={};s.cpp={};global.CPWish={create:()=>({products:()=>''})};M.ui.createWishes(s,{});
  const detail=M.ui.page(s);
  assert.match(detail,/data-id="south"/);assert.match(detail,/aria-label="已加入，编辑心愿"/);
});
