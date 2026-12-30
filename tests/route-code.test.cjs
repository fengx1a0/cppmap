'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {crc32} = require('node:zlib');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');

const window = {};
require('../tools/load-event.cjs').loadEvent(window);
for(const file of ['floor.js','map.js','routing.js','wishes.js'])
 Function('window',readFileSync(join(__dirname,'..',file),'utf8'))(window);
const {MapCP,CPWish:{dictionary}} = window;
const catalog = ids => Object.fromEntries(ids.map(id => [id,{id}]));
const ids = ['A','B','壹A01'];
const codec = dictionary(catalog(ids));
const trip = {kind:'trip',ids:['壹A01','A','B'],preference:2};
const walk = {kind:'walk',ids:['B','A'],preference:3};

// Independent wire fixtures, including checksums for deliberately invalid codes.
function wire(prefix,bytes,names){
 const payload = prefix + (typeof bytes === 'string' ? bytes : Buffer.from(bytes).toString('base64url'));
 return payload + '.' + crc32(payload + '\n' + names.join('\n')).toString(16).padStart(8,'0');
}
const routeCode = bytes => wire('CP33.R1.',bytes,ids);

test('R1 preserves route type, station order and all four preferences across dictionary insertion orders',() => {
 const other = dictionary(catalog([...ids].reverse()));
 const codes = new Set();
 for(const preference of [0,1,2,3]){
  for(const kind of ['trip','walk','auto']){
   for(const stops of [['A'],['A','B'],['B','A']]){
    const route = {kind,ids:stops,preference};
    const code = codec.encodeRoute(route);
    codes.add(code);
    assert.equal(code,other.encodeRoute(route));
    assert.deepEqual(other.decodeRoute(code),route);
   }
  }
 }
 assert.equal(codes.size,36);
 assert.equal(codec.encodeRoute(trip),routeCode([2,0,2,0,0,0,1]));
 assert.equal(codec.encodeRoute(walk),routeCode([7,0,1,0,0]));
});

test('an auto trip carries no origin and remains distinct from a fixed trip or a one-point walk',() => {
 for(const preference of [0,1,2,3]){
  const single = {kind:'auto',ids:['B'],preference};
  const code = codec.encodeRoute(single);
  assert.equal(code,routeCode([8 + preference,0,1]));
  assert.deepEqual(codec.decodeRoute(code),single);
  for(const kind of ['trip','walk']){
   const changed = codec.encodeRoute({...single,kind});
   assert.notEqual(changed,code);
   assert.throws(() => codec.decodeRoute(changed.slice(0,-8) + code.slice(-8)),/校验/);
  }
  const multi = {...single,ids:trip.ids};
  assert.equal(codec.encodeRoute(multi),routeCode([8 + preference,0,2,0,0,0,1]));
  assert.deepEqual(codec.decodeRoute(codec.encodeRoute(multi)),multi);
  assert.throws(() => codec.encodeRoute({...multi,start:'B'}),/路线/);
  assert.throws(() => codec.encodeRoute({...multi,origin:[1,2]}),/路线/);
 }
});

test('a walk from the receiving device encodes only its destination and the header',() => {
 const route = {kind:'walk',ids:['B'],preference:0};
 const code = codec.encodeRoute(route);
 assert.equal(code,routeCode([4,0,1]));
 assert.deepEqual(codec.decodeRoute(code),route);
 const privateIndex = catalog(ids);
 Object.assign(privateIndex.B,{at:[100,200],note:'私密',device:'手机',done:true});
 assert.equal(dictionary(privateIndex).encodeRoute(route),code);
});

test('the full 11,586-point CP33 map fits in one code and survives line wrapping and chat context',() => {
 const all = Object.keys(MapCP.index).reverse();
 assert.equal(all.length,11586);
 const mapCodec = dictionary(MapCP.index);
 for(const kind of ['trip','auto']){
  const route = {kind,ids:all,preference:3};
  const code = mapCodec.encodeRoute(route);
  assert.equal(code.length,30915);
  assert.match(code,/^CP33\.R1\.[\w-]+\.[\da-f]{8}$/);
  assert.deepEqual(mapCodec.decodeRoute('明天一起逛\n' + [...code].join('\n') + '\n场馆见。'),route);
 }
});

test('the encoder never truncates a route that would exceed the code length limit',() => {
 const long = Array.from({length:12282},(_,i) => 'p' + i);
 const bigger = dictionary(catalog(long));
 assert.throws(() => bigger.encodeRoute({...trip,ids:long}),/过长/);
 const route = {...trip,ids:long.slice(1)};
 const code = bigger.encodeRoute(route);
 assert.equal(code.length,32768);
 assert.deepEqual(bigger.decodeRoute(code),route);
});

test('chat labels, quotes and whitespace can flank or wrap one complete route',() => {
 const code = codec.encodeRoute(trip);
 for(const text of [
  '【我的路线】' + code + '，明天见！', '路线码：\n' + code + '\n请导入',
  'Here is the route: ' + code + ' See you!', '“' + code + '”',
  '\t' + [...code].join(' \r\n\u3000') + '\n', code.padEnd(65536,' ')
 ]) assert.deepEqual(codec.decodeRoute(text),trip);
 assert.throws(() => codec.decodeRoute(code.padEnd(65537,' ')),/过长/);
 assert.throws(() => codec.decodeRoute('CP33.R1.' + 'A'.repeat(32752) + '.01234567'),/过长/);
});

test('two codes, even if wrapped, malformed, from other events or mixed with wishes, are ambiguous',() => {
 const code = codec.encodeRoute(trip);
 for(const extra of [code,code.slice(0,7),code.slice(0,-8),[...code].join('\t'),code.replace('CP33','CP32'),
  code.replace('R1','R2'),codec.encode([{id:'A'}])]){
  assert.throws(() => codec.decodeRoute(code + extra),/一份/);
  assert.throws(() => codec.decodeRoute(extra + '\n另一个：' + code),/一份/);
 }
});

test('wrong event, version, incomplete paste and failed checksum have actionable errors',() => {
 const code = codec.encodeRoute(trip);
 assert.throws(() => codec.decodeRoute(code.replace('CP33','CP32')),/场次/);
 assert.throws(() => codec.decodeRoute(code.replace('R1','R2')),/版本/);
 assert.throws(() => codec.decodeRoute(code.replace(/.$/,c => c === '0' ? '1' : '0')),/校验/);
 for(const bad of [null,{},'','只有文字','x' + code,code + 'x',code + '.more',code + '=',
  code.replace('R1.','R1.:'),code.slice(1),code.slice(0,-10),code.slice(0,-1) + '。'])
  assert.throws(() => codec.decodeRoute(bad),/完整/);
 for(let n = 1; n < code.length; n++) assert.throws(() => codec.decodeRoute(code.slice(0,n)),/完整/);
});

test('the checksum covers the header, order and even unvisited points of the sorted map dictionary',() => {
 const code = codec.encodeRoute(walk);
 for(const changed of [{...walk,kind:'trip'},{...walk,preference:2},{...walk,ids:['A','B']}]){
  const tampered = codec.encodeRoute(changed).slice(0,-8) + code.slice(-8);
  assert.throws(() => codec.decodeRoute(tampered),/校验/);
 }
 const other = dictionary(catalog(['A','B','贰A01']));
 assert.throws(() => other.decodeRoute(code),/校验/);
 const changedEvent = wire('CP32.R1.',[7,0,1,0,0],ids).replace('CP32','CP33');
 assert.throws(() => codec.decodeRoute(changedEvent),/校验/);
});

test('route creation rejects private fields, non-public stops, invalid cardinality and preferences',() => {
 for(const route of [null,{},undefined,{...trip,kind:'unknown'},{...walk,ids:trip.ids},
  ...[-1,4,1.5,NaN,Infinity,null,'2',true].map(preference => ({...trip,preference})),
  ...[[],['A','A'],['B','B','A'],['A','X'],[null],['cpp:CP32|壹A01'],['__proto__'],
   [{id:'A'}],[[1,2]],'A',new Array(1)].map(ids => ({...trip,ids})),
  ...['at','origin','coordinates','note','device','done'].map(field => ({...walk,[field]:'私密'}))
 ]) assert.throws(() => codec.encodeRoute(route),/路线/);
 for(const k of ['external','position']){
  const local = dictionary({...catalog(ids),B:{id:'B',k}});
  assert.throws(() => local.encodeRoute(walk),/固定地点/);
  assert.throws(() => local.decodeRoute(codec.encodeRoute(walk)),/校验/);
 }
});

test('a matching CRC cannot admit reserved flags, invalid indices, duplicates, notes or noncanonical bytes',() => {
 for(let flags = 12; flags <= 255; flags++)
  assert.throws(() => codec.decodeRoute(routeCode([flags,0,1])),/校验/);
 for(const bytes of [[0],[4],[8],[8,0,0,0,0],[0,0,3],[0,0,1,0,1],[4,0,0,0,1,0,2],
  [1,0],[0,128,0,1,65],[0,0,0,1],[4,255,255],'A','BwABAAB'])
  assert.throws(() => codec.decodeRoute(routeCode(bytes)),/校验/);
});

test('W1 keeps the original with-note and note-free bytes and remains separate from R1',() => {
 const items = [{id:'B',note:'猫'},{id:'A',note:''}];
 for(const include of [false,true]){
  const bytes = include ? [128,1,3,...Buffer.from('猫'),0,0] : [0,1,0,0];
  const old = wire('CP33.W1.',bytes,['B','A']);
  assert.equal(codec.encode(items,include),old);
  assert.deepEqual(codec.decode(old),items.map(({id,note}) => ({id,note:include ? note : '',keep:true})));
  assert.throws(() => codec.decodeRoute('我的心愿：' + old),/心愿/);
  assert.throws(() => codec.decodeRoute(old.replace('W1','R1')),/校验/);
 }
 assert.throws(() => codec.decode(codec.encodeRoute(trip)),/版本/);
});
