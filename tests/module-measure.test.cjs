'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const {readEvent, mapFor, root} = require('../tools/load-event.cjs');
const {drawing, build} = require('../tools/measure/build.cjs');
const {measure, validate, contains, row} = require('../tools/measure/model.js');

const pack = readEvent('demo26');
const plan = drawing(pack);
const [hall2, hall3, hall7, plaza] = plan.halls;
const ids = new Set(plan.ids);
const booth = {id:'new_1',kind:'booth',name:'纸,"墨"',code:'001'};

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'cpmap-measure-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  return dir;
}

test('空白模板的馆号只显示一次，自定义馆名保留位置和标题', () => {
  const blank = readEvent('demo26');
  blank.event.halls[0].name = '2.1 馆';
  const [plain, named] = drawing(blank).halls;
  assert.equal(plain.label, '2.1 馆');
  assert.equal(named.label, '3.1 馆 · 装置与工作坊馆');
});

test('只选开放馆，保留镜像缺角、门柱、隔断、展位和实际摊排足迹', () => {
  assert.deepEqual(plan.halls.map(h => h.id), [2,3,7,0]);
  assert.equal(hall2.portals[0][2],106);
  assert.equal(hall3.portals[0][2],0);
  assert.ok(hall2.cols.length);
  assert.deepEqual(hall3.partitions, [[143,48,1.2,32]]);
  assert.ok(hall2.stands.some(s => s.join() === '79,37,10,6,BOOK-02'));
  const [l,t,w,d] = hall7.stands.find(s => s[4] === '南H');
  assert.ok(Math.abs(l+w/2 - 113.75)<1e-8 && Math.abs(t+d/2 - 35.9)<1e-8);
  assert.equal(w,30);
  const M = mapFor(pack).MapCP;
  for (const hall of plan.halls.slice(0,-1)) {
    const h = M.H[hall.id];
    const world = plaza.halls[hall.id-1].poly;
    for (let i=0; i<h.poly.length; i++) {
      const [x,y] = M.uv(h.id,world[i]);
      assert.ok(Math.hypot(x-h.poly[i][0],y-h.poly[i][1]) < 1e-8);
      assert.ok(contains(hall.poly,x,y));
    }
    for (let x=0; x<=269; x+=3) for (let y=0; y<=106; y+=3) {
      assert.equal(contains(hall.poly,x,y), M.inside(h.id,x,y));
    }
  }
  assert.ok(hall3.points.some(([x,y]) => Math.hypot(x-153,y-63)<1e-8));
});

test('点选和任意方向两角量取保留中心与宽深，拒绝缺角、越界、零宽和广场尺寸', () => {
  const expected = {x:93.005,y:40,width:4.01,depth:6};
  assert.deepEqual(measure(hall2,[95.01,43],[91,37]),expected);
  assert.deepEqual(measure(hall2,[91,43],[95.01,37]),expected);
  assert.deepEqual(measure(plaza,[-359,359]),{x:-359,y:359});
  assert.throws(() => measure(plaza,[0,0],[1,1]),/广场/);
  assert.throws(() => measure(plaza,[360,0]),/359/);
  assert.throws(() => measure(hall2,[1,1]),/馆界/);
  assert.throws(() => measure(hall3,[1,104]),/馆界/);
  assert.throws(() => measure(hall2,[10,70],[95,10]),/馆界/);
  assert.throws(() => measure(hall2,[91,40],[91,45]),/对角/);
  assert.throws(() => validate(hall3,{x:268,y:40,width:3,depth:4}),/馆界/);
  assert.throws(() => validate(hall3,{x:20,y:25,width:4}),/宽和深/);
  assert.throws(() => row(hall3,{x:20,y:25},booth,ids),/类型/);
  assert.throws(() => row(hall2,expected,{...booth,id:'studio'},ids),/ID/);
});

test('按模板逐行交给 places.py 回读，含手填尺寸、前导零、引号和广场负坐标', t => {
  const file = path.join(scratch(t), 'places.csv');
  const header = fs.readFileSync(path.join(root,'events/demo26/places.csv'),'utf8').split(/\r?\n/)[0];
  const stand = {...measure(hall2,[90,42],[95,38]),width:2.4,depth:1.5};
  const help = {id:'ask',kind:'help',name:'咨询台'};
  const place = measure(plaza,[-298,0]);
  fs.writeFileSync(file,[header,row(hall2,stand,booth,ids),row(plaza,place,help,ids)].join('\n'));
  const json = execFileSync(process.env.CPMAP_PYTHON || 'python3', ['-B','tools/places.py',file], {cwd:root});
  assert.deepEqual(JSON.parse(json),[{...booth,hall:2,...stand},{...help,hall:0,...place}]);
});

test('CLI 输出独立 HTML，允许更新同一量点页，保留其他文件', t => {
  const dir = scratch(t), file = path.join(dir,'measure.html');
  execFileSync(process.execPath,['tools/measure/build.cjs','demo26','--out',file],{cwd:root});
  const html = fs.readFileSync(file,'utf8');
  assert.match(html,/纸上漫游/);
  assert.match(html,/connect-src 'none'/);
  assert.doesNotMatch(html,/<script src=|<link rel="stylesheet"|\bfetch\(/);
  const script = html.match(/<script>([\s\S]+)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(script));
  assert.ok(html.includes('sha256-' + createHash('sha256').update(script).digest('base64')));
  build(undefined,file);
  assert.match(fs.readFileSync(file,'utf8'),/CP33/);
  fs.writeFileSync(file,'已有页面');
  assert.throws(() => build('demo26',file),/不会覆盖/);
  assert.equal(fs.readFileSync(file,'utf8'),'已有页面');
  assert.throws(() => build('demo26',path.join(dir,'source.js')),/html/);
  assert.deepEqual(fs.readdirSync(dir),['measure.html']);
});
