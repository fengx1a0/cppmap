(function(window){
'use strict';

const EVENT = window.CPEvent?.id ?? 'CP33';
const BRAND = window.CPEvent?.brand || EVENT;
const PREFIX = EVENT + '.W1.', MAX_CODE = 32768, MAX_NOTE = 60, PAGE = 30;
const ROUTE_PREFIX = EVENT + '.R1.', MAX_ROUTE_PASTE = 65536;
const incompleteRoute = '请粘贴完整的 ' + BRAND + ' 路线码。';
const incompleteWish = '请粘贴完整的 ' + BRAND + ' 心愿分享码。';
const foreignCode = '这份分享码不属于 ' + BRAND + '，请核对场次并复制完整的分享码。';
const invalidRoute = '路线码校验失败，请核对地图版本或重新复制。';
// Chat apps may wrap anywhere in the event ID or version. Match a whole
// header so the first bytes of a W1 payload cannot be mistaken for R1.
const headers = () => /[A-Z](?:\s*[A-Z0-9_-]){1,23}\s*\.\s*([A-Z])\s*\d[\d\s]*\.?/g;
const eventMarker = new RegExp([...EVENT].join('\\s*') + '\\s*\\.(?=\\s*[A-Z])');
const own = (obj,key) => Object.prototype.hasOwnProperty.call(obj,key);
const text = value => typeof value === 'string' ? value : '';
const trimNote = value => Array.from(text(value).slice(0,MAX_NOTE * 2).replace(/\0/g,'�')).slice(0,MAX_NOTE).join('');
const invalidCode = '分享码有误或与本场地图不匹配，请重新复制。';
const tooLong = '分享码过长，请关闭「附上备注」或分馆分享。';

// W1 uses the event's sorted ID dictionary. Each big-endian 16-bit word is an ID
// index. A set high bit adds a byte count followed by the note in UTF-8.
// CRC-32 covers both the transmitted text and the resolved IDs so a change
// in the dictionary cannot silently redirect a wish to a different booth.
function checksum(body,ids,prefix = PREFIX){
 const bytes = new TextEncoder().encode(prefix + body + '\n' + ids.join('\n'));
 let crc = -1;
 for(const byte of bytes){
  crc ^= byte;
  for(let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
 }
 return ((~crc) >>> 0).toString(16).padStart(8,'0');
}
function base64url(binary){
 return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function dictionary(index){
 const ids = Object.keys(index).filter(id => index[id] && index[id].id === id).sort();
 const positions = new Map(ids.map((id,i) => [id,i]));
 function encode(items,includeNotes){
  const encoder = new TextEncoder();
  let bytes = '';
  for(const item of items){
   const i = positions.get(item.id);
   if(i == null || i >= 32768) throw Error(invalidCode);
   const note = includeNotes && item.note;
   bytes += String.fromCharCode((i >> 8) | (note ? 128 : 0),i & 255);
   if(note){
    const data = encoder.encode(note);
    bytes += String.fromCharCode(data.length,...data);
   }
   if(bytes.length > MAX_CODE * 3 / 4) throw Error(tooLong);
  }
  const body = base64url(bytes);
  const code = PREFIX + body + '.' + checksum(body,items.map(item => item.id));
  if(code.length > MAX_CODE) throw Error(tooLong);
  return code;
 }
 function decode(value){
  if(typeof value !== 'string') throw Error(incompleteWish);
  if(value.length > MAX_CODE) throw Error('分享码过长，请确认只粘贴了一份分享码。');
  const code = value.replace(/\s/g,'');
  if(!/^[A-Z][A-Z0-9_-]{1,23}\./.test(code)) throw Error(incompleteWish);
  if(!code.startsWith(EVENT + '.')) throw Error(foreignCode);
  if(!code.startsWith(PREFIX)) throw Error('暂不支持这个版本的分享码。');
  const parts = code.slice(PREFIX.length).split('.');
  const body = parts[0];
  if(parts.length !== 2 || !/^[a-zA-Z0-9_-]+$/.test(body) || !/^[a-f0-9]{8}$/.test(parts[1])) throw Error(invalidCode);
  const entries = [], seen = new Set();
  try{
   const bytes = atob(body.replace(/-/g,'+').replace(/_/g,'/'));
   if(base64url(bytes) !== body) throw Error();
   const decoder = new TextDecoder('utf-8',{fatal:true});
   for(let pos = 0; pos < bytes.length;){
    if(pos + 2 > bytes.length) throw Error();
    const high = bytes.charCodeAt(pos++);
    const id = ids[(high & 127) * 256 + bytes.charCodeAt(pos++)];
    if(!id || seen.has(id)) throw Error();
    seen.add(id);
    let note = '';
    if(high & 128){
     const size = bytes.charCodeAt(pos++);
     if(!size || size > MAX_NOTE * 4 || pos + size > bytes.length) throw Error();
     const data = Uint8Array.from(bytes.slice(pos,pos + size),c => c.charCodeAt(0));
     pos += size;
     note = decoder.decode(data);
     if(!note.trim() || note.includes('\0') || Array.from(note).length > MAX_NOTE) throw Error();
    }
    entries.push({id,note,keep:true});
   }
   if(checksum(body,Array.from(seen)) !== parts[1]) throw Error();
  }catch(_){throw Error(invalidCode)}
  return entries;
 }

 // R1 starts with the preference in bits 0–1 and a route kind above it.
 // Each stop is a 16-bit index. Trips fix the first stop. Auto trips let
 // the recipient order stops from their live location. A one-point walk
 // also uses the recipient's location and carries only its destination.
 const routeKinds = ['trip','walk','auto'];
 function encodeRoute(route){
  if(!route || typeof route !== 'object' ||
     Object.keys(route).some(key => !['kind','ids','preference'].includes(key)))
   throw Error('路线码只能包含路线类型、地点和偏好。');
  const {kind,ids:stops,preference} = route;
  const type = routeKinds.indexOf(kind);
  if(type < 0 || !Number.isInteger(preference) || preference < 0 || preference > 3)
   throw Error('请检查路线类型和偏好。');
  if(!Array.isArray(stops) || !stops.length || (kind === 'walk' && stops.length > 2))
   throw Error('请检查路线的起点和终点。');
  if(stops.length > ids.length || new Set(stops).size !== stops.length)
   throw Error('路线中有重复或无效的地点。');
  let bytes = String.fromCharCode((type << 2) | preference);
  for(const id of stops){
   const i = positions.get(id);
   if(!id || i == null || i > 65535 || index[id]?.id !== id ||
      index[id].k === 'position' || index[id].k === 'external')
    throw Error('路线码只能分享本场地图上的固定地点。');
   bytes += String.fromCharCode(i >> 8,i & 255);
  }
  const body = base64url(bytes);
  // Bind the ordered payload to the event and its complete sorted dictionary.
  const code = ROUTE_PREFIX + body + '.' + checksum(body,ids,ROUTE_PREFIX);
  if(code.length > MAX_CODE) throw Error('路线码过长，请减少站点。');
  return code;
 }
 function decodeRoute(value){
  if(typeof value !== 'string') throw Error(incompleteRoute);
  if(value.length > MAX_ROUTE_PASTE) throw Error('文字过长，请只粘贴一份路线码。');
  // Find a single header before removing whitespace so chat text can flank
  // a wrapped code without silently accepting a valid prefix of a longer one.
  const pattern = headers();
  const header = pattern.exec(value);
  if(!header) throw Error(incompleteRoute);
  if(pattern.exec(value)) throw Error('请一次只粘贴一份路线码。');
  if(!header[0].endsWith('.')) throw Error(incompleteRoute);
  // An uppercase chat label ("ROUTE ...") can look like part of a
  // wrapped event ID. Only discard it at a whitespace boundary.
  const marker = eventMarker.exec(header[0]);
  if(!marker || marker.index && !/\s/.test(header[0][marker.index - 1])) throw Error(foreignCode);
  if(!marker.index && header.index && /[\w+=/-]/.test(value[header.index - 1])) throw Error(incompleteRoute);
  const prefix = header[0].slice(marker.index).replace(/\s/g,'');
  if(header[1] === 'W') throw Error('这是心愿分享码，请在心愿单中导入。');
  if(prefix !== ROUTE_PREFIX) throw Error('暂不支持这个版本的路线码。');
  const tail = value.slice(header.index + header[0].length);
  const end = tail.indexOf('.');
  if(end < 1) throw Error(incompleteRoute);
  const body = tail.slice(0,end).replace(/\s/g,'');
  const sum = /^(?:\s*[a-f0-9]){8}(?![\w+=/-]|\.[\w-])/.exec(tail.slice(end + 1));
  if(!sum || !/^[A-Za-z0-9_-]+$/.test(body)) throw Error(incompleteRoute);
  const code = ROUTE_PREFIX + body + '.' + sum[0].replace(/\s/g,'');
  if(code.length > MAX_CODE) throw Error('路线码过长，请检查复制的内容。');
  try{
   const bytes = atob(body.replace(/-/g,'+').replace(/_/g,'/'));
   const flags = bytes.charCodeAt(0);
   const kind = routeKinds[flags >> 2];
   if(!kind || bytes.length % 2 !== 1) throw Error();
   const route = {kind,ids:[],preference:flags & 3};
   for(let i = 1; i < bytes.length; i += 2)
    route.ids.push(ids[bytes.charCodeAt(i) * 256 + bytes.charCodeAt(i + 1)]);
   // Re-encoding checks the route constraints, canonical base64url and CRC.
   if(encodeRoute(route) !== code) throw Error();
   return route;
  }catch(_){throw Error(invalidRoute)}
 }
 return {encode,decode,encodeRoute,decodeRoute};
}

function create(M,s,ui){
 const {btn,ico,esc,wrap,head,bar,section,intro,quick,notify,push,resetPage,render,back,overview,goTo,store} = ui;
 const $ = id => document.getElementById(id);
 const favorite = id => Array.isArray(s.fav) && s.fav.includes(id);
 const memo = id => trimNote(s.notes[id]).trim();
 const limit = () => PAGE * Math.max(1,s.page || 1);
 let catalog;
 const codec = () => catalog || (catalog = dictionary(M.index));
 // Only public IDs survive a return to the wish list. This is a page-local
 // shortcut, separate from favorites, their journal and the backup service.
 let recentRoute=null;
 function rememberWalk(){
  const a=s.from,b=s.to;
  if(!b)return;
  recentRoute=null;
  if(b.k==='position'||M.index[b.id]!==b)return;
  const fixed=a&&a.k!=='position';
  if(fixed&&(!s.route||M.index[a.id]!==a||a===b))return;
  recentRoute={kind:'walk',ids:fixed?[a.id,b.id]:[b.id],preference:s.preference};
 }
 function rememberTrip(plan,auto){
  recentRoute={kind:auto?'auto':'trip',ids:plan.order.map(p=>p.id),preference:plan.preference};
 }

 function point(id){
  if(typeof id !== 'string' || !id) return null;
  if(own(M.index,id)){
   const p = M.index[id];
   return p && p.id === id ? p : null;
  }
  if(!id.startsWith('cpp:')) return null;
  const data = s.cpp[id];
  if(!data || !text(data.event) || !text(data.code) || !Array.isArray(data.products) ||
     !data.products.some(prod => prod && text(prod.title))) return null;
  return {id,k:'external',code:data.code,name:data.event,h:-2};
 }
 function points(){
  if(!Array.isArray(s.fav)) return [];
  return Array.from(new Set(s.fav)).map(point).filter(Boolean);
 }
 // Old product details are local, read-only attachments.
 function products(data,compact){
  if(!data || !Array.isArray(data.products)) return '';
  const list = data.products.filter(prod => prod && text(prod.title));
  if(!list.length) return '';
  if(compact) return '<span class="cppShort">' + esc(list[0].title) + (list.length > 1 ? ' 等 ' + list.length + ' 件' : '') + '</span>';
  const event = text(data.event);
  return '<div class="cppProducts"><small>' + (event ? '原记录场次 ' + esc(event) + ' · ' : '') +
   list.length + ' 件展品</small>' + list.map(prod => {
   const details = [prod.club,prod.original,prod.kind,prod.state].map(text).filter(Boolean);
   if(text(prod.heat)) details.push('热度 ' + prod.heat);
   return '<div><b>' + esc(prod.title) + '</b><small>' + esc(details.join(' · ')) + '</small></div>';
  }).join('') + '</div>';
 }
 function label(p){
  if(p.k === 'external') return [p.code,p.name];
  const name = p.name || p.sub || p.id;
  if(p.k === 'hall') return [M.hallname(p.h),name];
  if(p.k === 'wc') return [name,(p.h ? M.hallname(p.h) + ' · ' : '') + p.sub];
  if(p.k === 'help' || p.k === 'bag' || p.k === 'dress') return [name,p.h ? M.hallname(p.h) : p.sub];
  return [p.code || name,(p.h ? M.hallname(p.h) + ' · ' : '') + (p.code && p.code !== name ? name : M.category(p.k))];
 }
 function check(act,id,on,title,caption='',extra=''){
  return '<button type="button" data-act="' + act + '" data-id="' + esc(id) + '" role="checkbox" aria-checked="' + on +
   '" aria-label="' + esc(title) + '" class="wishTick ' + extra + '"><span>' + (on ? '✓' : '') + '</span>' + caption + '</button>';
 }
 function line(p){
  const id = p.id, [name,sub] = label(p), done = s.done[id] === true, note = memo(id), old = p.k === 'external';
  const place = [name,sub].filter(Boolean).join('，');
  const contents = '<b>' + esc(name) + '</b><small>' + esc(sub) + '</small>' + products(s.cpp[id],true) +
   (note ? '<em>' + esc(note) + '</em>' : '');
  return '<div class="wishLine' + (done ? ' visited' : '') + '">' +
   check('wishDone',id,done,'已逛 ' + place) +
   btn(old ? 'wishNote' : 'choose',contents,'wishText',id) +
   (old ? btn('wishNote','编辑记录','wishGo',id,'编辑记录 ' + place) :
    btn('wishNote',ico('editWish'),'wishEditKey',id,'编辑心愿 ' + place) +
    btn('wishGo',ico('go') + '去这里','wishGo',id,'去这里，' + place)) + '</div>';
 }

 const cloudLabel = {
  off:'云备份未开启',syncing:'正在备份',saved:'云端已备份',pending:'等待备份',error:'云备份失败',unavailable:'当前环境无法使用云备份'
 };
 function storageNote(){
  const {local,cloud,damaged,skipped,badDevice,backupIssue} = store.status();
  const status = badDevice ? '备份凭证无法读取，已保留原值' :
   backupIssue === 'rejected' ? '备份凭证未通过验证，已暂停同步' :
   backupIssue ? '备份身份已变化，已暂停同步' :
   cloud === 'pending' && navigator.onLine === false ? '等待联网重试' : cloudLabel[cloud];
  const warning = damaged ? '部分心愿无法读取' + (skipped ? '（跳过 ' + skipped + ' 条）' : '') + '，已保留原数据。' : '';
  return warning + (local ? (damaged ? '可继续在本机保存' : '保存在此浏览器') : '本地保存失败，更改仅本页有效') + ' · ' + status;
 }
 function storagePanel(){
  const {local,cloud,damaged,badDevice,backupIssue} = store.status();
  const retry = !local || damaged || badDevice || cloud === 'pending' || cloud === 'error';
  const available = cloud !== 'unavailable';
  const renew = local && backupIssue;
  let info = '仅备份本场地点、进度和备注，绑定此浏览器的随机标识。暂停后保留云端副本，清除站点数据后将无法访问。';
  if(renew) info = '已保留本机心愿。新建备份会更换凭证，仅备份本场地点、进度和备注。此浏览器将无法访问旧副本。';
  else if(!available) info = window.location.protocol === 'http:' ?
   'HTTP 页面仅在本地保存。如需云备份，可复制分享码到 HTTPS 页面导入本场地点，备注可选，进度不随码转移。' : '可复制分享码，在其他浏览器导入本场地点。';
  return '<div class="wishStorage' + (retry || renew ? ' warning' : '') + '">' +
   '<div><strong role="status">' + storageNote() + '</strong>' +
   (retry ? btn('wishRetry','重试','mini') : '') +
   (renew ? btn('wishCloud','新建云备份','mini','on') :
    available ? btn('wishCloud',cloud === 'off' ? '开启云备份' : '暂停云备份','mini',cloud === 'off' ? 'on' : 'off') : '') +
   '</div><p>' + info + '</p></div>';
 }
 function more(total){
  return total > limit() ? btn('more','查看更多（余 ' + (total - limit()) + ' 项）' + ico('right'),'action') : '';
 }
 function hallLabel(h){
  return h === -2 ? '其他场次' : h === -1 ? '全部' : h ? M.hallname(h) : '公共区';
 }
 function inScope(p){
  return s.wishHall === -1 || (p.h || 0) === s.wishHall;
 }
 function list(){
  const all = points(), current = all.filter(p => p.k !== 'external');
  const done = current.filter(p => s.done[p.id] === true).length;
  const halls = Array.from(new Set(current.map(p => p.h || 0))).sort((a,b) => a - b);
  if(current.length < all.length) halls.push(-2);
  if(!halls.includes(s.wishHall)) s.wishHall = -1;
  const h = s.wishHall, scope = all.filter(inScope);
  const todo = [], past = [], history = [];
  for(const p of scope) (p.k === 'external' ? history : s.done[p.id] === true ? past : todo).push(p);
  s.featured = todo;
  const nav = [-1].concat(halls).map(n => [String(n),hallLabel(n)]);
  const progress = '<small>已逛 ' + done + ' / ' + current.length +
   '</small><span class="wishTrack"><i style="width:' + (current.length ? Math.round(done * 100 / current.length) : 0) + '%"></i></span>';
  const start = current.length ? btn('tripOpen','<strong>规划全部'+ico('right')+'</strong>'+progress,
   'wishPlan',null,'规划全部路线，含已逛地点，共 '+current.length+' 站') : '<div><strong>心愿单</strong>'+progress+'</div>';
  const top = '<div class="wishHead">'+start+
   (todo.length + past.length || recentRoute ? btn('wishShare',ico('go') + '分享','wishSend',null,
    todo.length+past.length ? (h === -1 ? '分享心愿单' : '分享当前分区心愿') : '分享最近路线') : '') +
   btn('wishImport',ico('importWish') + '粘贴分享码','accent') + '</div>';
  let body = '';
  if(!all.length) body = '<div class="wishEmpty">' + ico('save') + '<b>把想去的地方放在一起</b>在地点详情点星标，再点「规划全部」。<br>也可粘贴朋友的心愿分享码或路线码。</div>';
  let remaining = limit();
  for(const [group,title] of [[todo,'待逛'],[past,'已逛'],[history,'其他场次 · 仅本机']]){
   if(remaining <= 0 || !group.length) continue;
   body += section(title + ' · ' + group.length) + group.slice(0,remaining).map(line).join('');
   remaining -= group.length;
  }
  const {local,cloud,damaged,badDevice,backupIssue} = store.status();
  // A normal write also waits briefly before syncing. Keep the rows still.
  const warn = !local || damaged || badDevice || backupIssue || cloud === 'error' || (cloud === 'pending' && navigator.onLine === false);
  return wrap(top + (halls.length > 1 ? bar(nav,'wishHall',h) : '') + (warn ? storagePanel() : '') +
   body + more(scope.length) + (warn ? '' : storagePanel()));
 }

 const tags = ['买制品','领无料','集章','取预售','打卡'];
 const row = buttons => '<div class="btnrow">' + buttons + '</div>';
 const warning = message => '<div class="wishWarn" role="alert">' + esc(message) + '</div>';
 const codeAttrs = ' spellcheck="false" autocapitalize="none" autocorrect="off" autocomplete="off" dir="ltr"';
 const routeKey = () => btn('routeShare',ico('exportRoute')+'导出<span>路线</span>','mini routeKey',null,'导出路线');
 function routePage(){
  const trip=recentRoute.kind!=='walk',ids=recentRoute.ids;
  const title=id=>M.nav.title(M.index[id]);
  const auto=recentRoute.kind==='auto'||!trip&&ids.length===1;
  const from=auto?'对方的当前位置':title(ids[0]),to=title(ids[ids.length-1]);
  const label=trip?'心愿路线 · '+ids.length+' 站':'步行路线';
  const stops=ids.slice(0,3).map(id=>M.index[id].code||title(id)).join('、');
  const ends=recentRoute.kind==='auto'?stops+(ids.length>3?' 等':'')+' · 从对方的当前位置出发':
    trip&&ids.length===1?from:from+' → '+to;
  const preference=['默认路线','大路优先','大门优先','大路优先 · 大门优先'][recentRoute.preference];
  let code;
  try{code=codec().encodeRoute(recentRoute)}
  catch(_){return head('导出路线')+wrap(warning('暂时无法生成路线码，请重新规划路线。'))}
  return head('导出路线')+wrap('<div class="wishForm"><b>'+esc(label)+'</b><p>'+esc(ends)+' · '+preference+'</p>'+
   '<label for="routeCode">'+esc(BRAND)+' 路线码</label><textarea id="routeCode" readonly'+codeAttrs+'>'+code+'</textarea>'+
   '<p id="routeCopyHint" role="status">在「心愿单」点「粘贴分享码」即可打开。仅分享地点顺序和偏好，不含定位、备注和已逛进度。</p></div>')+
   row(btn('routeSelect','全选','gray')+btn('routeCopy','复制路线码','accent'));
 }
 const conflicts = {
  removed:'这条心愿已在其他页面移除。',
  replaced:'这条心愿已被移除后重新加入。',
  note:'这条心愿的备注已更新。',
  done:'这条心愿的已逛状态已更新。',
  products:'这条心愿的展品记录已更新。'
 };
 function noteDraft(id){
  return {kind:'note',id,text:memo(id),remove:false,expected:store.version(id)};
 }
 function editNote(w){
  const p = point(w.id);
  if(!p || !favorite(w.id)) w.conflict = 'removed';
  if(w.conflict){
   const hint = conflicts[w.conflict] + (w.remove ? '本次移除未执行。' : '本次备注未保存。');
   const draft = w.text ? '<label for="wishDraft">本页草稿，可长按复制</label><textarea id="wishDraft" readonly>' +
    esc(w.text) + '</textarea>' : '';
   return head('心愿已变更') + wrap('<div class="wishForm">' + warning(hint) + draft + '</div>') +
    row(btn('back','返回','gray') + (w.conflict === 'removed' ? '' : btn('wishLatest','查看最新心愿','accent',w.id)));
  }
  const [name,sub] = label(p), old = p.k === 'external';
  const data = s.cpp[p.id];
  const details = '<b>' + esc(name) + '</b><p>' + esc(sub) + '</p>' +
   (old ? '<p>历史心愿 · ' + (s.done[p.id] ? '已逛' : '待逛') + '。仅保存在本机，不计入本场进度。</p>' : '');
  let form = '', buttons = '';
  if(w.remove){
   form = warning('确定移除「' + name + '」及其备注' + (data ? '和 ' + data.products.length + ' 件展品的记录' : '') + '吗？');
   buttons = btn('wishCancel','取消','gray') + btn('wishDelete','确认移除','wishDanger',p.id);
  }else{
   form = '<label for="wishMemo">想做什么<small id="wishCount">' + Array.from(w.text).length + ' / ' + MAX_NOTE + '</small></label>' +
    '<textarea id="wishMemo" maxlength="' + (MAX_NOTE * 2) + '" placeholder="例如，帮朋友带一本新刊">' + esc(w.text) + '</textarea>' +
    quick(tags,t => btn('wishTag',t,'',t));
   buttons = btn('wishDelete','移出心愿单','gray',p.id) + btn('wishWrite','保存备注','accent',p.id);
  }
  return head(old ? '历史心愿' : '编辑心愿') + wrap('<div class="wishForm">' + details + form + products(data,false) + '</div>') + row(buttons);
 }
 function share(w){
  const count = w.items.filter(item => item.note).length;
  const caption = '附上备注（' + count + ' 条）';
  const option = count ? check('wishInclude','notes',w.include,caption,caption,'wishOption') : '';
  let code = '', error = '';
  try{code = codec().encode(w.items,w.include)}
  catch(e){error = e.message === tooLong ? tooLong : '无法生成分享码，请更新浏览器再试。'}
  const help = w.include ? '收到分享码的人可以看到本场地点和备注。分享码不含进度和展品。' : '仅分享本场地点，不含备注、进度和展品。';
  return head('分享心愿单',recentRoute?routeKey():'') + wrap('<div class="wishForm"><b>' + esc(BRAND) + ' · ' + esc(w.scope) + ' · ' + w.items.length + ' 个地点</b>' + option +
   '<p>' + help + '</p>' +
   (code ? '<label for="wishCode">心愿分享码</label><textarea id="wishCode" readonly' + codeAttrs + '>' + code + '</textarea>' +
    '<p id="wishCopyHint" role="status">请朋友在心愿单点「粘贴分享码」，预览后确认加入。离线也可使用。</p>' : warning(error)) + '</div>') +
   (code ? row(btn('wishSelect','全选','gray') + btn('wishCopy','复制分享码','accent')) : '');
 }
 function paste(w){
  return head('粘贴分享码') + wrap('<div class="wishForm"><label for="wishPaste">' + esc(BRAND) + ' 心愿分享码或路线码</label>' +
   '<textarea id="wishPaste" maxlength="' + (MAX_ROUTE_PASTE + 1) + '" placeholder="长按粘贴朋友发来的整段文字"' + codeAttrs + '>' + esc(w.text) + '</textarea>' +
   (w.error ? warning(w.error) : '') + '<p>路线码直接打开路线，不改动心愿单。心愿分享码先预览，再选择要加入的地点。</p></div>') +
   row(btn('wishScan','预览','accent'));
 }
 function preview(w){
  const fresh = w.fresh, count = fresh.filter(x => x.keep).length;
  const hidden = fresh.slice(limit()).filter(x => x.keep).length;
  const notes = fresh.filter(x => x.keep && x.note).length;
  const summary = '<div class="wishReport">' + esc(BRAND) + ' · 新地点 ' + fresh.length + ' 个 · 已有 ' + w.duplicates + ' 个' +
   (fresh.length ? '<br>已选 ' + count + ' 个' + (notes ? '，含 ' + notes + ' 条备注' : '') +
    (limit() < fresh.length ? ' · 当前显示 ' + limit() + ' 个' : '') +
    (hidden ? '<br>未展开的 ' + hidden + ' 个已选地点也会加入。' : '') : '') + '</div>';
  const hint = fresh.length ? '新增地点均为待逛。已有地点保留原备注和进度。' : '这些地点都在你的心愿单里，备注和进度保持不变。';
  const controls = fresh.length ? '<div class="wishSelection">' +
   btn('wishAll',count === fresh.length ? '取消全选' : '全选','mini') +
   (limit() < fresh.length ? btn('wishVisible','仅选已显示','mini') : '') + '</div>' : '';
  const lines = fresh.slice(0,limit()).map(item => {
   const [name,sub] = label(point(item.id));
   const title = [name,sub,item.note].filter(Boolean).join('，');
   const body = '<span class="wishText"><b>' + esc(name) + '</b><small>' + esc(sub) + '</small>' + (item.note ? '<em>' + esc(item.note) + '</em>' : '') + '</span>';
   return '<div class="wishLine">' + check('wishKeep',item.id,item.keep,'加入 ' + title,body,'wishPreview') + '</div>';
  }).join('');
  const buttons = btn('wishRevise','重新粘贴','gray') + (count ? btn('wishMerge','加入心愿单 · ' + count,'accent') : btn('back','返回心愿单','accent'));
  return head('预览心愿','','wishRevise') + wrap(summary + intro(hint) + controls + lines + more(fresh.length)) + row(buttons);
 }
 function editor(){
  const w = s.editWish;
  if(!w) return head('心愿单');
  if(w.kind === 'note') return editNote(w);
  if(w.kind === 'route') return routePage();
  if(w.kind === 'share') return share(w);
  return w.fresh ? preview(w) : paste(w);
 }

 function open(w){
  push();resetPage('wishEdit');s.editWish = w;render();
 }
 function changed(ops,message,onConflict){
  const count = store.apply(ops,onConflict);
  if(count){
   const result = typeof message === 'function' ? message(count) : message;
   notify(result + (store.status().local ? '' : ' · 仅本次打开有效'));
  }
  return count;
 }
 function save(p){
  if(!p || !point(p.id) || p.k === 'external') return;
  if(favorite(p.id)) return action('wishNote',p.id);
  changed([{type:'add',id:p.id}],'已加入心愿单');
  s.wishHall = -1;render(true);
 }
 function updateDraft(e){
  const w = s.editWish, field = e.target;
  if(s.mode !== 'wishEdit' || !w) return;
  if(field.id === 'wishPaste' && w.kind === 'paste'){
   w.text = field.value;
   w.error = '';
   const alert = field.parentNode.querySelector('.wishWarn');
   if(alert) alert.remove();
  }
  if(field.id === 'wishMemo' && w.kind === 'note'){
   w.text = field.value;
   if(e.isComposing) return;
   const note = trimNote(w.text);
   if(note !== w.text){
    w.text = field.value = note;
    notify('备注最多 ' + MAX_NOTE + ' 个字，已保留前 ' + MAX_NOTE + ' 个字');
   }
   if($('wishCount')) $('wishCount').textContent = Array.from(note).length + ' / ' + MAX_NOTE;
  }
 }
 document.addEventListener('input',updateDraft);
 document.addEventListener('compositionend',updateDraft);
 function selectCode(field,route=false){
  const label = route ? '路线码' : '分享码';
  let hint = '请长按'+label+'，选择「全选」后复制。';
  try{
   field.focus();
   field.select();
   field.setSelectionRange(0,field.value.length);
   if(field.selectionStart === 0 && field.selectionEnd === field.value.length) hint = '已全选，请长按'+label+'并点「复制」。';
  }catch(_){}
  const status = $(route?'routeCopyHint':'wishCopyHint');
  if(status) status.textContent = hint;
  const panel = field.closest('.scroller');
  if(panel) panel.scrollTop = panel.scrollHeight;
  notify(hint);
 }
 async function copyCode(field,route=false){
  const id = route?'routeCode':'wishCode';
  try{
   await navigator.clipboard.writeText(field.value);
   if($(id) === field) notify(route?'路线码已复制':'分享码已复制');
  }catch(_){
   if($(id) === field) selectCode(field,route);
  }
 }
 function scan(w){
  w.text = $('wishPaste').value;
  try{
   if(headers().exec(w.text)?.[1] === 'R'){
    const route=codec().decodeRoute(w.text);
    const places=route.ids.map(id=>M.index[id]);
    const blocked=places.find((p,i)=>i>0&&M.nav.restricted(places[i-1],p));
    if(blocked) throw Error('路线包含逆行进入 '+M.hallname(blocked.h)+'的路段，请调整起点。');
    return ui.importRoute(route,places);
   }
   const items = codec().decode(w.text);
   const existing = new Set(s.fav);
   w.fresh = items.filter(item => !existing.has(item.id));
   w.duplicates = items.length - w.fresh.length;
   w.error = '';
  }catch(e){w.error = e.message}
  s.page = 1;render();
 }
 function merge(w){
  const existing = new Set(s.fav);
  const additions = w.fresh.filter(item => item.keep && !existing.has(item.id))
   .map(item => ({type:'add',id:item.id,note:item.note,done:false}));
  if(!additions.length || !changed(additions,count => '已加入 ' + count + ' 个心愿')) notify('没有新的心愿可加入');
  back();
  s.wishHall = -1;s.page = 1;s.open = true;s.sheetHeight = 0;
  render();overview(true);
 }
 function action(act,id){
  const p = point(id), w = s.mode === 'wishEdit' ? s.editWish : null;
  switch(act){
   case 'wishHall':s.wishHall = Number(id);s.page = 1;render();return;
   case 'wishGo':
    if(!p || p.k === 'external' || !favorite(id)) return;
    goTo(p);return;
   case 'wishDone':{
    if(!p || !favorite(id)) return;
    const value = !s.done[id], expected = store.version(id);
    return store.edit(() => {
     changed([{type:'done',id,value,expected}],value ? '已标为逛过' : '已移回待逛',
      reason => notify(conflicts[reason] + '请核对后重试。'));
     if(s.mode !== 'wishEdit') render(true);
    });
   }
   case 'wishCloud':{
    const enable = id === 'on';
    const ok = store.setCloud(enable, !!store.status().backupIssue);
    notify(ok ? (enable ? '已开启云备份' : '已暂停备份，云端副本保留') : '无法更改云备份设置');
    render(true);return;
   }
   case 'wishRetry':store.retry();render(true);return;
   case 'wishImport':open({kind:'paste',text:''});return;
   case 'routeShare':
    if(w?.kind==='share'&&recentRoute){w.kind='route';render()}
    return;
   case 'routeSelect':case 'routeCopy':{
    const field=$('routeCode');
    if(field)return act==='routeSelect'?selectCode(field,true):copyCode(field,true);
    return;
   }
   case 'wishShare':{
    const items = points().filter(p => p.k !== 'external' && inScope(p)).map(p => ({id:p.id,note:memo(p.id)}));
    if(items.length) open({kind:'share',items,scope:hallLabel(s.wishHall),include:false});
    else if(recentRoute) open({kind:'route'});
    return;
   }
   case 'wishNote':
    if(p && favorite(id)) open(noteDraft(id));
    return;
  }
  if(!w) return;
  if(w.kind === 'note'){
   if(w.saving) return;
   if(w.conflict){
    if(act === 'wishLatest' && id === w.id){
     if(p && favorite(id)) s.editWish = noteDraft(id);
     render();
    }
    return;
   }
   if(act === 'wishCancel'){w.remove = false;render();return}
   if(act === 'wishTag' && tags.includes(id) && $('wishMemo')){
    const field = $('wishMemo');
    field.value = (field.value.trim() + ' ' + id).trim();
    updateDraft({target:field});return;
   }
   if(id !== w.id) return;
   if(act !== 'wishDelete' && (act !== 'wishWrite' || !$('wishMemo'))) return;
   if($('wishMemo')) w.text = $('wishMemo').value;
   if(act === 'wishDelete' && !w.remove){
    w.remove = true;render();return;
   }
   const op = w.remove ? {type:'remove',id} : {type:'note',id,value:trimNote(w.text).trim()};
   w.saving = true;
   return store.edit(() => {
    w.saving = false;
    if(s.editWish !== w || s.mode !== 'wishEdit') return;
    changed([{...op,expected:w.expected}],w.remove ? '已移出心愿单' : '心愿备注已保存',reason => {w.conflict = reason});
    if(w.conflict) render();
    else back();
   });
  }
  if(w.kind === 'share'){
   if(act === 'wishInclude'){w.include = !w.include;render(true);return}
   const field = $('wishCode');
   if(!field) return;
   if(act === 'wishCopy') return copyCode(field);
   if(act === 'wishSelect') selectCode(field);
   return;
  }
  if(act === 'wishScan' && $('wishPaste')) return scan(w);
  if(!w.fresh) return;
  switch(act){
   case 'wishRevise':w.fresh = null;s.page = 1;render();break;
   case 'wishKeep':{
    const item = w.fresh.find(item => item.id === id);
    if(item) item.keep = !item.keep;
    render(true);break;
   }
   case 'wishAll':{
    const include = w.fresh.some(item => !item.keep);
    w.fresh.forEach(item => {item.keep = include});render(true);break;
   }
   case 'wishVisible':w.fresh.forEach((item,i) => {item.keep = i < limit()});render(true);break;
   case 'wishMerge':merge(w);break;
  }
 }
 return {list,editor,action,save,products,point,points,label,storageNote,codec,rememberWalk,rememberTrip,routeKey,routePage};
}
window.CPWish = {create,dictionary};
})(window);
