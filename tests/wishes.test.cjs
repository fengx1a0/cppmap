'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {webcrypto} = require('node:crypto');
const {crc32} = require('node:zlib');
const scripts = ['wishes.js','store.js'].map(file =>
 new vm.Script(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),{filename:file}));
const ids = ['壹A01','壹Q01','贰T69','捌I31','CPS03','创181','hub','h3'];
const esc = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

// Use the production store with a separate, offline browser origin for each session.
function session({catalog = ids, legacy, clipboard, blocked = false, memory = new Map(), secure = false} = {}){
 const elements = {}, handlers = {}, messages = [], history = [];
 if(legacy) memory.set('necc.cp33.toy.fav',JSON.stringify(legacy));
 const localStorage = {
  get length(){return memory.size},
  key(i){return Array.from(memory.keys())[i]},
  getItem(key){return memory.get(key) ?? null},
  setItem(key,value){if(blocked) throw Error('no storage');memory.set(key,value)},
  removeItem(key){memory.delete(key)}
 };
 const context = vm.createContext({
  TextEncoder, TextDecoder, atob, btoa, setTimeout, clearTimeout, localStorage, navigator:{clipboard,onLine:false}, addEventListener(){},
  location:{protocol:secure ? 'https:' : 'http:',hostname:'example.test'},
  crypto:webcrypto,AbortController,fetch(){throw Error('offline')},
  document:{addEventListener(type,fn){handlers[type] = fn},getElementById(id){return elements[id]}}
 });
 context.window = context;
 for(const script of scripts) script.runInContext(context);
 const M = {index:{},entry:{id:'normal'},hallname:h => h + ' 馆',category:() => '摊位'};
 for(const id of catalog){
  const h = ({壹:1,贰:2,捌:8,h:3,C:6,创:1})[id[0]] || 0;
  M.index[id] = {id,h,k:id === 'h3' ? 'hall' : 'booth',name:id + ' 地点',code:id};
 }
 const s = {mode:'home',tab:'save',page:1,fav:[],done:{},notes:{},cpp:{},wishHall:-1};
 const notify = msg => messages.push(msg);
 const store = context.CPRecords.create(M,s,{notify});
 const identity = value => value;
 const btn = (act,body,cls,id,title) => '<button data-act="' + act + '" data-id="' + esc(id || '') + '"' +
  (title ? ' aria-label="' + esc(title) + '"' : '') + '>' + body + '</button>';
 const api = context.CPWish.create(M,s,{
  btn,esc,ico:identity,wrap:identity,section:identity,intro:identity,head:identity,quick:(arr,fn) => arr.map(fn).join(''),
  bar:(items,act) => items.map(([id,name]) => btn(act,name,'',id)).join(''),
  push(){history.push(s.mode)}, resetPage(mode){s.mode = mode;s.page = 1}, back(){s.mode = history.pop();render()},
  overview(){},goTo(target){s.from = null;s.to = target;s.mode = 'plan'}, store, notify, render
 });
 let html = '';
 function render(){
  html = s.mode === 'wishEdit' ? api.editor() : api.list();
  for(const id of Object.keys(elements)) delete elements[id];
  for(const m of html.matchAll(/<textarea id="(\w+)"[^>]*>([\s\S]*?)<\/textarea>/g)){
   elements[m[1]] = {
    id:m[1],value:m[2].replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&'),
    parentNode:{querySelector(){return null}},focus(){},select(){},closest(){return null},setSelectionRange(a,b){this.range = [a,b]}
   };
  }
 }
 function input(id,value){
  elements[id].value = value;
  handlers.input({target:elements[id]});
 }
 const {action} = api;
 function share(notes){
  action('wishShare');
  if(notes) action('wishInclude');
  return elements.wishCode?.value;
 }
 function preview(code){
  action('wishImport');input('wishPaste',code);action('wishScan');
 }
 render();
 return {M,s,api,store,render,html:() => html,elements,messages,input,action,share,preview};
}

test('star, edit, mark, route through the common destination action, and confirm removal',() => {
 const {api,M,s,input,action,render,html,elements} = session();
 const p = M.index.壹A01;
 api.save(p);api.save(p);
 assert.deepEqual([...s.fav],[p.id]);
 input('wishMemo','朋友');action('wishTag','集章');render();
 assert.equal(elements.wishMemo.value,'朋友 集章');
 input('wishMemo','🎁'.repeat(61));render();
 assert.equal(elements.wishMemo.value,'🎁'.repeat(60));
 action('wishWrite',p.id);
 assert.equal(s.notes[p.id],'🎁'.repeat(60));
 action('wishDone',p.id);
 assert.match(html(),/已逛 1 \/ 1/);
 assert.match(html(),/aria-checked="true"/);
 assert.equal(s.featured.length,0);
 action('wishDone',p.id);
 assert.equal(s.featured[0],p);
 assert.match(html(),/aria-label="去这里，壹A01，1 馆/);
 action('wishGo',p.id);
 assert.equal(s.from,null);assert.equal(s.to,p);assert.equal(s.mode,'plan');
 action('wishNote',p.id);action('wishDelete',p.id);
 assert.match(html(),/确认移除/);assert.equal(s.fav.length,1);
 action('wishCancel');assert.equal(elements.wishMemo.value,s.notes[p.id]);
 action('wishDelete',p.id);action('wishDelete',p.id);
 assert.equal(s.fav.length,0);assert.equal(s.notes[p.id],undefined);
});

test('invalid records are skipped and historical notes and progress remain editable only on this browser',() => {
 const old = 'cpp:CP32|壹A01';
 const data = {event:'CP32',code:'壹A01',products:[{title:'<旧展品>',club:'<script>'},{title:'另一件'}]};
 const memory = new Map();
 const {api,s,action,html,render,input} = session({memory,legacy:{v:3,ids:[old,'壹A01'],cpp:{[old]:data}}});
 s.fav.push(null,'constructor','__proto__',{},'xx','壹A01','cpp:bad');
 s.cpp['cpp:bad'] = {code:'1',event:'旧',products:[null,{}]};
 s.notes.壹A01 = {bad:1};
 render();
 assert.match(html(),/其他场次/);assert.match(html(),/&lt;旧展品&gt;/);
 assert.equal(s.featured.length,1);
 assert.equal(api.point('constructor'),null);
 assert.equal(api.point('cpp:bad'),null);
 assert.equal(api.products({products:[null,123]}),'');
 action('wishDone',old);action('wishGo',old);assert.equal(s.mode,'home');assert.equal(s.done[old],true);
 assert.match(html(),/已逛 0 \/ 1/);
 action('wishHall','-2');assert.doesNotMatch(html(),/data-act="wishGo"|wishShare/);
 assert.match(html(),/其他场次 · 仅本机/);assert.match(html(),/wishDone/);assert.equal(s.featured.length,0);
 action('wishNote',old);
 assert.match(html(),/历史心愿/);assert.match(html(),/wishMemo/);assert.doesNotMatch(html(),/<script>/);
 input('wishMemo','朋友的旧清单');action('wishWrite',old);
 const reopened = session({memory});
 assert.equal(reopened.s.notes[old],'朋友的旧清单');assert.equal(reopened.s.done[old],true);
 assert.equal(reopened.share(true),session({legacy:['壹A01']}).share());
 action('wishDone',old);assert.equal(s.done[old],undefined);
 action('wishNote',old);action('wishDelete',old);
 assert.match(html(),/role="alert"[^>]*>[^<]*2 件展品/);
 action('wishCancel');assert.match(html(),/朋友的旧清单/);
 action('wishDelete',old);action('wishDelete',old);assert.equal(s.fav.includes(old),false);
 assert.equal(session({memory}).s.cpp[old],undefined);
});

test('W1 uses the same bytes regardless of insertion order, notes or progress by default',() => {
 const sender = session({catalog:['B','A'],legacy:{v:3,ids:['B','A'],notes:{B:'备注'},done:{A:true}}});
 const code = sender.share();
 const body = Buffer.from([0,1,0,0]).toString('base64url');
 const sum = crc32('CP33.W1.' + body + '\nB\nA').toString(16).padStart(8,'0');
 assert.equal(code,'CP33.W1.' + body + '.' + sum);
 assert.equal(code,session({catalog:['A','B'],legacy:['B','A']}).share());
 const receiver = session({catalog:['A','B']});
 receiver.preview('  ' + code.slice(0,10) + '\n' + code.slice(10));
 assert.equal(receiver.s.fav.length,0);
 receiver.action('wishMerge');
 assert.deepEqual([...receiver.s.fav],['B','A']);
 assert.deepEqual(Object.keys(receiver.s.notes),[]);assert.deepEqual(Object.keys(receiver.s.done),[]);
});

test('preview requires confirmation, escapes notes, and never overwrites existing or concurrent wishes',() => {
 const note = '<img src=x>\n🐈 买 A5 本';
 const sender = session({legacy:{v:3,ids:ids.slice(0,4),notes:{壹A01:'新备注',壹Q01:note,贰T69:'临时',捌I31:'🎉'.repeat(60)},done:{壹Q01:true}}});
 const code = sender.share(true);
 const recipient = session({legacy:{v:3,ids:['壹A01'],notes:{壹A01:'原备注'},done:{壹A01:true}}});
 const {action,s,store,html} = recipient;
 recipient.preview(code);
 assert.match(html(),/已选 3 个/);assert.match(html(),/已有 1 个/);
 assert.doesNotMatch(html(),/<img|新备注/);assert.match(html(),/&lt;img/);
 assert.deepEqual([...s.fav],['壹A01']);
 action('wishKeep','贰T69');assert.match(html(),/已选 2 个/);
 action('wishKeep','贰T69');
 store.apply([{type:'add',id:'贰T69',note:'另一标签页',done:true}]);
 action('wishMerge');
 assert.deepEqual([...s.fav],['壹Q01','捌I31','贰T69','壹A01']);
 assert.equal(s.notes.壹A01,'原备注');assert.equal(s.done.壹A01,true);
 assert.equal(s.notes.壹Q01,note);assert.equal(s.done.壹Q01,undefined);
 assert.equal(s.notes.贰T69,'另一标签页');assert.equal(s.done.贰T69,true);
 assert.equal(s.notes.捌I31,'🎉'.repeat(60));
 recipient.preview(code);assert.doesNotMatch(html(),/data-act="wishMerge"/);assert.match(html(),/已有 4 个/);
});

test('bad edition, version, checksum, IDs or UTF-8 reject the whole share before preview',() => {
 const code = session({catalog:['A','B'],legacy:['A','B']}).share();
 function malformed(bytes,names){
  const data = 'CP33.W1.' + Buffer.from(bytes).toString('base64url');
  return data + '.' + crc32(data + '\n' + names.join('\n')).toString(16).padStart(8,'0');
 }
 const cases = [
  '', '  ', '壹A01', 'A,B', 'A'.repeat(32769), code + 'x', code + code, code.slice(0,-1), code.replace('CP33','CP32'),
  code.replace('W1','W2'), code.replace('W1.','W1.A'), code.replace(/.$/,v => v === '1' ? '0' : '1'),
  malformed([0,0,0,2],['A','C']),malformed([0,0,0,0],['A','A']),malformed([0,0,0],['A']),
  malformed([128,0,1,255],['A']),malformed([128,0,0],['A']),malformed([128,0,2,65],['A']),
  malformed([128,0,61,...Buffer.from('x'.repeat(61))],['A'])
 ];
 for(const badCode of cases){
  const target = session({catalog:['A','B']});
  target.preview(badCode);
  assert.match(target.html(),/role="alert"/);assert.doesNotMatch(target.html(),/wishMerge/);
  target.action('wishMerge');assert.equal(target.s.fav.length,0);
 }
 const other = session({catalog:['A','C']});
 other.preview(code);
 assert.match(other.html(),/role="alert"/);
});

test('hall filters, pagination and selection apply before importing',() => {
 const sender = session({legacy:ids});
 sender.action('wishHall','1');
 assert.deepEqual(Array.from(sender.s.featured,p => p.id),['壹A01','壹Q01','创181']);
 const receiver = session();
 receiver.preview(sender.share());receiver.action('wishMerge');
 assert.deepEqual([...receiver.s.fav],['壹A01','壹Q01','创181']);
 const catalog = Array.from({length:34},(_,i) => 'item' + i);
 const source = session({catalog,legacy:catalog});
 assert.match(source.html(),/余 4 项/);
 source.s.page++;source.render();
 assert.doesNotMatch(source.html(),/查看更多/);
 const target = session({catalog});
 target.preview(source.share());
 assert.match(target.html(),/已选 34 个 · 当前显示 30 个/);
 assert.match(target.html(),/未展开的 4 个已选地点也会加入/);
 target.action('wishAll');assert.doesNotMatch(target.html(),/wishMerge/);
 assert.doesNotMatch(target.html(),/也会加入/);
 target.action('wishVisible');assert.doesNotMatch(target.html(),/也会加入/);
 target.action('wishKeep','item7');target.action('wishMerge');
 assert.equal(target.s.fav.length,29);
 assert.equal(target.s.fav.includes('item7'),false);
 assert.equal(target.s.fav.includes('item30'),false);
});

test('a full-sized catalog fits, oversized notes require a smaller scope',() => {
 const catalog = Array.from({length:11586},(_,i) => 'item' + i);
 const sender = session({catalog,legacy:catalog});
 const code = sender.share();
 assert.ok(code.length <= 32768);
 const target = session({catalog});
 target.preview(code);
 assert.match(target.html(),/已选 11586 个/);
 const subset = catalog.slice(0,130);
 const withNotes = session({catalog:subset,legacy:{v:3,ids:subset,notes:Object.fromEntries(subset.map(id => [id,'🗺'.repeat(60)]))}});
 assert.equal(withNotes.share(true),undefined);
 assert.match(withNotes.html(),/分享码过长/);
 withNotes.action('wishInclude');assert.match(withNotes.elements.wishCode.value,/^CP33\.W1\./);
});

test('copy is explicit, with a selectable fallback if unavailable or denied',async () => {
 let copied;
 const browser = session({legacy:ids,clipboard:{async writeText(code){copied = code}}});
 const code = browser.share();
 assert.equal(copied,undefined);
 await browser.action('wishCopy');
 assert.equal(copied,code);
 for(const clipboard of [undefined,{writeText:() => Promise.reject(Error('denied'))}]){
  const target = session({legacy:ids,clipboard});
  target.share();
  await target.action('wishCopy');
  assert.deepEqual(target.elements.wishCode.range,[0,code.length]);
  assert.match(target.messages.at(-1),/长按/);
 }
});

test('HTTP and blocked storage remain usable and the cloud control follows store state',() => {
 const blocked = session({blocked:true});
 blocked.api.save(blocked.M.index.hub);
 assert.match(blocked.html(),/本地保存失败/);
 assert.match(blocked.html(),/wishRetry/);assert.match(blocked.html(),/HTTPS/);
 assert.doesNotMatch(blocked.html(),/wishCloud/);
 assert.match(blocked.share(),/^CP33\.W1\./);
 const secure = session();
 let cloud = 'off';
 secure.store.status = () => ({local:true,cloud});
 secure.store.setCloud = on => {cloud = on ? 'pending' : 'off';return true};
 secure.store.retry = () => {cloud = 'saved'};
 secure.render();assert.match(secure.html(),/开启云备份/);
 secure.action('wishCloud','on');assert.match(secure.html(),/等待联网重试/);
 secure.action('wishRetry');assert.match(secure.html(),/云端已备份/);
 secure.action('wishCloud','off');assert.match(secure.html(),/云备份未开启/);
});

test('changed and unreadable identities explain local retention and require explicit new backup',() => {
 const key = 'cpmap.cp33.v4.device';
 for(const damage of ['missing','broken','rejected']){
  const memory = new Map(), secure = true;
  const a = session({secure,memory,legacy:['壹A01']});
  a.action('wishCloud','on');
  const previous = JSON.parse(memory.get(key));
  if(damage === 'missing') memory.delete(key);
  if(damage === 'broken') memory.set(key,'{bad');
  if(damage === 'rejected') memory.set('cpmap.cp33.v4.owner','rejected');
  const b = session({secure,memory});
  assert.match(b.html(),/已保留本机心愿/);
  assert.match(b.html(),damage === 'missing' ? /备份身份/ : damage === 'broken' ? /凭证无法读取/ : /未通过验证/);
  assert.ok(b.html().indexOf('新建云备份') < b.html().indexOf('wishLine'));
  assert.doesNotMatch(b.html(),/云端已备份|暂停云备份/);
  assert.deepEqual([...b.s.fav],['壹A01']);
  b.action('wishCloud','on');
  assert.match(b.html(),/等待联网重试/);
  assert.notEqual(JSON.parse(memory.get(key)).id, previous.id);
  assert.deepEqual([...b.s.fav],['壹A01']);
 }
});

test('damaged legacy data has a persistent warning and retry recovers it without replacing new records',() => {
 const key = 'necc.cp33.toy.fav', memory = new Map([[key,'{bad']]);
 const {action,api,M,html,render,s} = session({memory});
 assert.match(html(),/无法读取/);assert.match(html(),/wishRetry/);assert.doesNotMatch(html(),/保存在此浏览器/);
 api.save(M.index.hub);render();action('wishRetry');
 assert.equal(memory.get(key),'{bad');
 assert.ok(html().indexOf('wishRetry') < html().indexOf('wishLine'));
 assert.match(html(),/已保留原数据/);
 memory.set(key,JSON.stringify({v:3,ids:['壹Q01'],notes:{壹Q01:'原备注'}}));
 action('wishRetry');
 assert.deepEqual([...s.fav],['hub','壹Q01']);assert.match(html(),/原备注/);
 assert.doesNotMatch(html(),/无法读取|wishRetry/);assert.match(html(),/保存在此浏览器/);
});

test('stale drafts cannot revive, overwrite or remove an updated wish, even after a storage refresh',() => {
 const id = '壹Q01', draft = '我的草稿 <script>';
 for(const [ops,notice] of [
  [[{type:'remove',id}],/已在其他页面移除/],
  [[{type:'remove',id},{type:'add',id,note:'新备注'}],/重新加入/],
  [[{type:'note',id,value:'新备注'}],/备注已更新/]
 ]){
  for(const remove of [false,true]){
   const memory = new Map(), a = session({memory,legacy:[id]});
   const {action,s,store,input,html,elements} = session({memory});
   action('wishNote',id);input('wishMemo',draft);
   if(remove) action('wishDelete',id);
   a.store.apply(ops);store.retry();
   action(remove ? 'wishDelete' : 'wishWrite',id);
   assert.match(html(),notice);assert.match(html(),/role="alert"/);
   assert.doesNotMatch(html(),/wishWrite|wishDelete|<script>/);
   assert.equal(elements.wishDraft.value,draft);
   const live = a.s.fav.includes(id);
   assert.equal(s.fav.includes(id),live);assert.equal(session({memory}).s.notes[id],a.s.notes[id]);
   if(live){
    action('wishLatest',id);
    assert.equal(elements.wishMemo.value,'新备注');
    input('wishMemo','核对后修改');action('wishWrite',id);
    assert.equal(session({memory}).s.notes[id],'核对后修改');
   }
  }
 }
});

test('an intervening visit can merge with a draft but invalidates deletion confirmation',() => {
 const id = '壹A01';
 for(const remove of [false,true]){
  const memory = new Map(), a = session({memory,legacy:[id]});
  const {action,s,input,html} = session({memory});
  action('wishNote',id);input('wishMemo','买贴纸');
  if(remove) action('wishDelete',id);
  a.action('wishDone',id);
  action(remove ? 'wishDelete' : 'wishWrite',id);
  assert.equal(s.done[id],true);
  if(remove) assert.match(html(),/已逛状态已更新/);
  else assert.equal(session({memory}).s.notes[id],'买贴纸');
 }
});
