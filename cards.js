(function(M,D){
'use strict';
var icons={
 screen:'<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M17.5 11v2"/>',
 avenue:'<path d="m3 21 5-18m13 18L16 3M12 5V3m0 9V9m0 12v-5"/>',
 gate:'<path d="M3 21V4h18v17M7 21V9h10v12M2 21h6m8 0h6"/>',
 check:'<path d="m5 12 5 5L20 6"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5h.01"/>',
 left:'<path d="m15 5-7 7 7 7"/>',right:'<path d="m9 5 7 7-7 7"/>',x:'<path d="m6 6 12 12M6 18 18 6"/>',
 search:'<circle cx="10.5" cy="10.5" r="6.9"/><path d="m16 16 5 5"/>',
 path:'<path d="M3.2 10.7 10.7 3q1.3-1.3 2.6 0l7.5 7.7q1.2 1.3 0 2.6L13.3 21q-1.3 1.3-2.6 0l-7.5-7.7q-1.2-1.3 0-2.6ZM9 15v-3q0-1 1-1h6m-2.3-2.4 2.4 2.4-2.4 2.4"/>',
 plus:'<path d="M5 12h14M12 5v14"/>',minus:'<path d="M5 12h14"/>',
 fit:'<path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/><circle cx="12" cy="12" r="3.4"/>',
 halls:'<path d="m3 21 18 0M4 21V8l8-5 8 5v13M8 21v-7h8v7M9 10h6"/>',
 service:'<path d="M19.5 10c0 5.6-7.5 12-7.5 12S4.5 15.6 4.5 10a7.5 7.5 0 1 1 15 0Z"/><circle cx="12" cy="10" r="2.5"/>',
 seal:'<path d="M4 21h16M3.5 17v-2a3 3 0 0 1 3-3h2.2c3-2-1-4-1-6a4.3 4.3 0 0 1 8.6 0c0 2-4 4-1 6h2.2a3 3 0 0 1 3 3v2Z"/>',
 editWish:'<path d="M15 5l4 4M3 21l5-1L21 7l-4-4L4 16z"/>',
 importWish:'<path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/>',
 exportRoute:'<path d="M12 15V3m-5 5 5-5 5 5M4 15v5h16v-5"/>',
 save:'<path d="m12 2.5 3 6.1 6.7 1-4.8 4.7 1.1 6.6-6-3.1-6 3.1 1.1-6.6-4.8-4.7 6.7-1Z"/>',
 swap:'<path d="M7 20V4L3 8m14-4v16l4-4"/>',go:'<path d="m3 10 18-7-7 18-3-8-8-3Z"/>',
 food:'<path d="M4 3v5q0 3 3 3t3-3V3M7 3v18m12 0V3q-5 3-5 11h5"/>',
 bag:'<rect x="4" y="6" width="16" height="14" rx="3"/><path d="M9 6V3h6v3m-7 4v6m8-6v6M8 20v1m8-1v1"/>',
 wc:'<circle cx="6.5" cy="5" r="1.6"/><circle cx="17.5" cy="5" r="1.6"/><path d="M3 14v-3q0-2 2-2h3q2 0 2 2v3M6.5 10v11m11-5v5m0-12L14 17h7Z"/>',
 medical:'<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z"/>',
 leave:'<path d="M11 4H4v16h7M10 12h11m-4-4 4 4-4 4"/>',
 entry:'<path d="M13 4h7v16h-7M3 12h11m-4-4 4 4-4 4"/>',
 booth:'<path d="M4 20V10m16 10V10M3 20h18M5 4h14l2 6q-3 4-6 0-3 4-6 0-3 4-6 0ZM9 20v-5h6v5"/>',
 refresh:'<path d="M20 10a8.2 8.2 0 0 0-14-4L3.5 8.5M3.5 4v4.5H8M4 14a8.2 8.2 0 0 0 14 4l2.5-2.5M20.5 20v-4.5H16"/>',
 center:'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/>',
};
function ico(n){return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">'+(icons[n]||icons.service)+'</svg>'}
function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
function btn(a,body,cl,id,title){
 const pressed=['tab','filter','expoHall','sealhall','wishHall','tripHall','searchHall','searchKind','wcGender','wcAccess','accessView','accessType','accessOrigin'].includes(a)
  ?' aria-pressed="'+/\b(chosen|on|active)\b/.test(cl||'')+'"':'';
 return '<button'+pressed+' data-act="'+a+'" class="'+(cl||'')+'"'+(id!=null?' data-id="'+esc(id)+'"':'')+(title?' title="'+esc(title)+'" aria-label="'+esc(title)+'"':'')+'>'+body+'</button>'}
function head(txt,more,action){return '<div class="pagehead">'+btn(action||'back',ico('left'),'quiet',null,'返回')+'<h2>'+esc(txt)+'</h2>'+(more||'')+'</div>'}
function wrap(s){return '<div class="scroller">'+s+'</div>'}
function style(n){
 var q=M.kit.blend(M.tints[n],'#ffffff',.57).map(Math.round),a=M.kit.shade(M.colors[n],.715).map(Math.round);
 return 'style="--bg:rgb('+q.join(',')+');--fg:rgb('+a.join(',')+')"'
}
function num(p){
 var cl='',s;
 if(p.k==='hall')s=M.labels[p.h];
 else if(/^(area|row|booth|biz|show|creator)$/.test(p.k)){s=esc(p.k==='area'?p.row:p.code);cl=' text'}
 else{s=ico(p.k);cl=' sym'}
 return '<span class="number'+cl+'" '+style(p.h)+'>'+s+'</span>'
}
function hallLine(p){
 var title=D.hall[p.h][0];
 return btn('choose',num(p)+'<span class="label"><strong>'+title+'</strong><small>'+M.blurb[p.h]+'</small></span>'+ico('right'),'line',p.id)
}
function row(p,restricted){
 if(!p)return '';
 const warning=restricted===true?'<small class="searchBlocked">仅限从 7.1 馆内出发</small>':'';
 if(p.k==='hall'&&!warning)return hallLine(p);
 var main=p.k==='hall'?D.hall[p.h][0]:p.k==='row'?p.code+' 排':p.name,loc=p.h?M.hallname(p.h):'';
 var sec=p.k==='area'?p.code:p.k==='row'?p.sub:p.k==='booth'?(p.seal?'集章点':'同人摊'):p.sub||M.category(p.k);
 if(p.k==='food'||p.k==='store')loc=p.code;
 if(loc&&sec.indexOf(loc)!==0)sec=loc+' · '+sec;
 return btn('choose',num(p)+'<span class="label"><strong>'+esc(main)+'</strong><small>'+esc(sec)+'</small>'+warning+'</span>'+(p.seal?'<span class="badge">集章</span>':'')+ico('right'),p.k==='wc'?'line wcLine':'line',p.id)
}
function empty(i,title,note){return '<div class="empty">'+ico(i)+'<b>'+title+'</b>'+note+'</div>'}
var keys=[['halls','展馆'],['expo','企业'],['service','服务'],['seal','集章'],['save','心愿单']];
var filters=[['entry','入场'],['leave','离场'],['wc','卫生间'],['medical','医疗'],['bag','寄存'],['help','咨询与回收'],['dress','更衣'],['food','餐饮与商铺'],['road','通道']];
function bar(items,act,sel){
 return '<div class="filterbar">'+items.map(function(q){return btn(act,esc(q[1]),String(sel)===String(q[0])?'chosen':'',q[0])}).join('')+'</div>'
}
function menu(s){
 return keys.map(function(q){return btn('tab',ico(q[0]==='expo'?'booth':q[0])+q[1],s.tab===q[0]?'on':'',q[0])}).join('')
}
function quick(a,fn){return '<div class="chips">'+a.map(fn||function(z){return btn('term',esc(z),'',z)}).join('')+'</div>'}
function action(t,id,n){return btn('choose','<span>'+ico(n||'service')+esc(t)+'</span>'+ico('right'),'action',id)}
function intro(t){return '<div class="subtitle">'+t+'</div>'}
function section(t){return '<div class="sectiontitle">'+t+'</div>'}
function list(arr,s,hint){
 var limit=50*(s.page||1);
 return wrap((hint||'')+arr.slice(0,limit).map(row).join('')+(arr.length>limit?btn('more','查看更多（余 '+(arr.length-limit)+' 项）'+ico('right'),'action'):''))
}

let wishes,trips;
function accessLink(id){
 return btn('access','<span><b>CP33</b> 入场指引</span><small>路线与停车 '+ico('right')+'</small>','accessLink',id)
}
function browse(s){
 s.featured=null;
 if(s.tab==='expo'){
  var eh=s.expoHall||0;
  s.featured=M.compact.filter(function(p){return /^CP[ABCSG][0-9]+$/.test(p.id)&&(!eh||p.h===eh)}).sort(function(a,b){return [6,5,4,8].indexOf(a.h)-[6,5,4,8].indexOf(b.h)||(b.id[2]==='S')-(a.id[2]==='S')||a.id.localeCompare(b.id)});
  var total=s.featured.length-(eh===5||!eh?1:0);
  return bar([[0,'全部'],[6,'6.1 馆'],[5,'5.1 馆'],[4,'4.1 馆'],[8,'8.1 馆']],'expoHall',eh)+list(s.featured,s,intro('展商与活动 · '+total+' 个列名摊位'+(!eh||eh===5?'，另有 CPB85 待确认':'')+'。点展商查看位置或规划路线。'))
 }
 if(s.tab==='halls')return wrap(accessLink()+M.H.slice(1).map(function(o){return hallLine(o.poi)}).join('')+row(M.hub));
 if(s.tab==='save')return wishes.list();
 if(s.tab==='service'){
  var places=M.compact.filter(function(p){return p.k===s.filter||s.filter==='food'&&p.k==='store'});
  var info={entry:'先按票种查看场外路线，再从对应入口规划馆内路线。',leave:'路线指向展馆出口侧，出馆后请按现场分流前往地铁站。',food:'商铺沿用场馆底图，仅供认路。营业情况以现场为准。',wc:'按场馆底图标示。仅列出展区及商业回廊一层的参考位置。',bag:'6.1 馆可人工寄存，馆间自助柜位置仅作示意。',road:'馆间通道正对商铺。走到商业回廊后，向左或向右转，沿路找中央广场入口。'};
  if(s.filter==='entry')places.sort(function(a,b){return ['normal','cos','vip','nh33','ex33','pro33'].indexOf(a.id)-['normal','cos','vip','nh33','ex33','pro33'].indexOf(b.id)});
  let wcTools='';
  if(s.filter==='wc'){
   const gender=s.wcGender||'';
   places=M.search((s.wcAccess?'无障碍':'')+gender+'卫生间').sort((a,b)=>a.h-b.h);
   wcTools='<div class="chips wcOptions" role="group" aria-label="筛选卫生间">'+
     [['','全部'],['女','女厕'],['男','男厕'],['男女','男女共用']].map(([key,name])=>btn('wcGender',name,gender===key?'chosen':'',key)).join('')+
     btn('wcAccess','无障碍',s.wcAccess?'chosen':'')+'</div>';
   info.wc='共 '+places.length+' 处。无障碍指设施标注，沿途通行条件请现场确认。'+
      (gender==='男'||gender==='女'?'含回廊未注明性别的设施。':'')+
      (places.some(p=>p.h===7)?'7.1 馆仅限馆内出发。':'');
  }
  s.featured=places;
  return bar(filters,'filter',s.filter)+wcTools+list(places,s,(s.filter==='entry'||s.filter==='leave'?accessLink():'')+(info[s.filter]?intro(info[s.filter]):''))
 }
 if(s.tab==='seal'){
  var all=[['0','全部']];
  M.H.slice(1).forEach(function(h){if(M.stamps.some(function(p){return p.h===h.id}))all.push([String(h.id),M.hallname(h.id)])});
  s.featured=M.stamps.filter(function(p){return !s.sealHall||p.h===s.sealHall});
  return bar(all,'sealhall',s.sealHall)+list(s.featured,s,intro('场地图星标 · 已整理 '+s.featured.length+' 个相关摊号，连摊可能共用一枚章。')+action('CPP 特典票根领取处','CPB87','seal'))
 }
}
function search(s){
 const q=s.query.trim(),term=M.normalize(q),from=s.choosing==='from';
 const adding=s.choosing==='trip';
 const title=adding?'添加地点':from?'选择起点':s.choosing==='to'?'选择终点':'搜索地图';
 const restricted=p=>!adding&&(from?M.nav.restricted(p,s.to):M.nav.restricted(s.from,p));
 const result=p=>adding?trips.pickRow(p):row(p,restricted(p));
 if(!q){
  var recent=s.fav.filter(function(id){return M.index[id]&&!s.done[id]}).slice(0,4).map(function(id){return M.index[id]});
  const here=from?btn('originHere','<span>'+ico('center')+'使用当前位置</span>'+ico('right'),'action'):'';
  return head(title)+wrap(here+section('试试搜索')+quick(['贰T69','捌I31','CPS03','创摊','林塞街道','集章','卫生间','寄存','肯德基'])+(recent.length?section('我的心愿单')+recent.map(result).join(''):'')+section('常用地点')+['normal','cos','vip','hub','west','north','bag','med'].map(k=>result(M.index[k])).join('')+section('按馆浏览')+M.H.slice(1).map(h=>result(h.poi)).join(''))
 }
 const parking=!adding&&/^(停车|停车场|接驳|打车|网约车|p2|p16)$/.test(term);
 const access=parking||!adding&&/^(cp33|入场|进场|入场指引|地铁|交通|常服普票|票种|普票|cos|vip|邀请函|摊主|展商|专业观众)$/.test(term);
 const matches=M.search(q,0),hall=s.searchHall||0,kind=s.searchKind||'';
 const hallId=p=>p.h||-1,byHall=p=>!hall||hallId(p)===hall,byKind=p=>!kind||p.k===kind;
 const places=matches.filter(p=>byHall(p)&&byKind(p));
 const count=access?'交通 1'+(places.length?' · 地点 '+places.length:''):places.length+' 个结果';
 const top=head(title,'<span class="small">'+count+'</span>');
 if(!access&&!matches.length){
  if(q.includes('集章'))return top+wrap(empty('seal','没有匹配的集章点','试试完整摊号、街道名称，或查看全部集章点。')+quick(['集章']));
  return top+wrap(empty('search','暂未收录这个名称或编号','可以输入完整摊号，如「壹A01」或「1A01」。<br>同人摊以摊号和街道为主，未收录完整社团名。')+quick(['1A01','8.1 馆','CPS75','卫生间']))
 }
 let body='';
 if(parking)body=btn('access','<span><b>CP33</b> 停车与接驳</span><small>P2 · P16 '+ico('right')+'</small>','accessLink','transport');
 else if(access){
  const entry=matches.find(p=>p.k==='entry');
  body=accessLink(entry&&entry.id);
 }
 const kindLabel=k=>k==='booth'?'摊号':k==='area'?'主题':M.category(k);
 function choices(act,values,selected,label){
  if(values.length<2&&!selected)return '';
  const halls=act==='searchHall',all=halls?0:'',name=halls?'全馆':'全部类别';
  return '<div class="chips searchFilters" role="group" aria-label="'+name+'">'+[all,...values].map(v=>
   btn(act,v===all?name:esc(label(v)),v===selected?'chosen':'',String(v))).join('')+'</div>';
 }
 // Offer only combinations that have results. Public areas have no hall number.
 const halls=Array.from(new Set(matches.filter(byKind).map(hallId))).sort((a,b)=>a-b);
 const kinds=new Map();
 for(const p of matches)if(byHall(p))kinds.set(p.k,(kinds.get(p.k)||0)+1);
 if(matches.length>=5||matches.some(p=>p.k==='booth'||p.k==='row')||hall)
  body+=choices('searchHall',halls,hall,h=>h===-1?'公共区':M.labels[h]);
 body+=choices('searchKind',Array.from(kinds.keys()),kind,k=>kindLabel(k)+' '+kinds.get(k));

 const blocked=[],groups=new Map();
 for(const p of places){
  if(restricted(p)){blocked.push(p);continue}
  if(!groups.has(p.k))groups.set(p.k,[]);
  groups.get(p.k).push(p);
 }
 if(blocked.length){
  body+=intro(from?'终点在 7.1 馆内，需从馆内出发。':'7.1 馆单向通行，无法从所选起点逆行入馆。');
  if(!groups.size&&blocked.every(p=>p.k==='wc')){
   const other=from?s.to:s.from;
   const gender=(term.match(/男女|男|女/)||[''])[0];
   const wc=(term.includes('无障碍')?'无障碍':'')+gender+'卫生间';
   const alternatives=M.search(wc).filter(p=>p!==other&&!restricted(p)&&p.name.includes(gender))
    .sort((a,b)=>M.distance(a.at,other.at)-M.distance(b.at,other.at)).slice(0,2);
   if(alternatives.length)body+='<div class="searchAlternative">'+section('其他可选卫生间')+alternatives.map(row).join('')+'</div>';
  }
  groups.set('blocked',blocked);
 }
 const limit=50*(s.page||1);
 let remaining=limit;
 for(const [key,items] of groups){
  if(remaining<=0)break;
  if(access||groups.size>1||key==='blocked'&&items.length>1)body+=section((key==='blocked'?'单向限制':kindLabel(key))+' · '+items.length);
  body+=items.slice(0,remaining).map(result).join('');
  remaining-=items.length;
 }
 if(places.length>limit)body+=btn('more','查看更多（余 '+(places.length-limit)+' 项）'+ico('right'),'action');
 return top+wrap(body)
}
function buttons(p,s){
 var on=s.fav.indexOf(p.id)!==-1;
 return '<div class="btnrow">'+btn('save',ico('save')+(on?'已加入':'心愿'),'gray save'+(on?' on':''),p.id,on?'已加入，编辑心愿':'加入心愿单')+btn('origin','设起点','gray',p.id)+btn('dest',ico('go')+'去这里','accent',p.id)+'</div>'
}
function hallView(s,h){
 var o=M.H[h],title=h===7?'常服普票 · 入场缓冲区':D.hall[h][0],blurb=h===7?'经南广场绕至 7.1 馆外侧。导航起点在检票后。':h===6?'企业展区、明日方舟、寄包':h===5?'企业展区、游戏互动、更衣室':M.blurb[h];
 var top=head(M.hallname(h),btn('fit','全图','mini'));
 var lead='<div class="lead"><div class="headrow">'+num(o.poi)+'<h2>'+title+'</h2></div><p>'+blurb+'</p></div>';
 var body='';
 if(h===7)body=accessLink('normal')+intro('入场单向通行。检票后从靠中央广场的 01 门出馆。馆外路线不穿行 7.1 馆。')+action('常服普票入口 · 检票后','normal','entry');
 if(o.lanes.length){
  body=section('按摊排查找 · '+o.tables.length+' 个图示编号')+quick(o.lanes,function(p){return btn('choose',p.code,'',p.id)})+section('街道与专区')+o.zones.map(row).join('')
 }
 if(h===1)body=quick(['创摊','原创游戏'])+body;
 if(h===6)body=action('人工寄包处 · 6.1 馆','bag','bag');
 if(h===5||h===6)body+=section('展商与活动');

 if(h!==7)body=row(M.index['info'+h])+body+o.stands.filter(function(p){return p.k!=='help'&&p.k!=='creator'&&p.id!=='bag'}).map(row).join('');
 return top+wrap(lead+body)+buttons(o.poi,s)
}
function detail(s,p){
 if(p.k==='hall')return hallView(s,p.h);
 var tag=p.h?M.hallname(p.h)+' · '+M.category(p.k):M.category(p.k),title=p.name,sub=p.sub,extra='',body='';
 if(p.k==='booth'){
  title=p.code;sub=p.name;
  extra='<span class="small">按场地图编号推算</span>';
  body=section('同排邻号')+'<div class="quick">';
  var o=M.H[p.h],lane=o.lanes.find(function(q){return q.members.indexOf(p)>=0}),idx=lane.members.indexOf(p);
  var lo=Math.max(0,Math.min(lane.members.length-5,idx-2));
  body+=lane.members.slice(lo,lo+5).map(function(z){return btn('choose',z.code,p===z?'on':'',z.id)}).join('')+'</div>'+row(lane)
 }else if(p.k==='row'||p.k==='area'){
  title=p.k==='row'?p.code+' 排':p.name;
  sub=p.k==='row'?p.sub+' · '+p.name:p.code+' · 图示分区';
  body=section('选择摊号')+'<div class="quick">'+p.members.map(function(q){return btn('choose',q.code,q.seal?'marked':'',q.id)}).join('')+'</div>'
 }else if(p.k==='center'){
  body=section('广场四个出入口')+M.courtGates.map(row).join('')+row(M.index.south)+section('附近的餐饮与服务')+M.compact.filter(function(q){return !q.h&&/food|wc|store/.test(q.k)}).map(row).join('')
 }else if(p.k==='road'&&p.gates){
  var first=p.gates[0],second=p.gates[1];
  body=intro('沿馆间通道朝商业回廊走'+(p.opposite?'，正对'+p.opposite.name:'')+'。左转往中央广场'+first.code+'，右转往'+second.code+'。')+
   (p.opposite?row(p.opposite):'')+row(first)+row(second)
 }else if(p.k==='gate'&&p.axis!==undefined){
  body=section('广场和相邻通道')+row(M.hub)+M.compact.filter(function(q){return q.gates&&q.gates.indexOf(p)>=0}).map(row).join('')
 }else if(/biz|creator|show/.test(p.k)){
  sub=p.code+(p.sub?' · '+p.sub:'');if(p.id==='CPB85')body='<div class="alert">场地图有 CPB85，企业展商表未列名称。</div>'
 }else if(p.k==='food'||p.k==='store'){sub=p.code+' · '+sub;body=intro('来自场馆商业回廊底图，展期营业情况未核实。')}
 else if(p.k==='entry'||p.k==='leave')body=intro('展期动线示意，门禁与现场分流请以主办方安排为准。');
 if(p.k==='entry'||p.k==='leave'||p.id==='south')body=accessLink(p.k==='entry'?p.id:null)+body;
 var lead='<div class="lead"><h1>'+esc(title)+(p.seal?'<span class="stampmark">集章点</span>':'')+'</h1>'+(sub?'<p>'+esc(sub)+'</p>':'')+'</div>';
 if(p.h&&p.k!=='booth')body+=row(M.H[p.h].poi);
 var saved=s.fav.indexOf(p.id)>=0;
 var status=saved?'<div class="wishStatus">'+btn('wishDone',s.done[p.id]?'✓ 已逛过':'标为已逛','mini',p.id)+btn('wishNote',ico('editWish')+esc(s.notes[p.id]||'写心愿备注'),'wishText',p.id)+'</div>':'';
 return head(tag,extra)+wrap(lead+status+wishes.products(s.cpp[p.id],false)+body)+buttons(p,s)
}
function preferences(s){
 function option(bit,icon,text){
  var selected=!!(s.preference&bit);
  return '<button class="routeOption" data-act="prefer" data-id="'+bit+'" aria-pressed="'+selected+'">'+ico(icon)+text+'<i>'+(selected?ico('check'):'')+'</i></button>'
 }
 return '<div class="routePrefs" role="group" aria-label="路线偏好，可同时开启">'+option(1,'avenue','大路优先')+option(2,'gate','大门优先')+'</div>'
}
function originPrompt(s){
 const state=s.originStatus||'idle',waiting=state==='locating',upgrade=state==='upgrade';
 const messages={
  locating:['正在获取当前位置','允许精确定位后自动规划，无需手选起点。'],
  denied:['未获定位权限','请在系统和浏览器设置中允许定位，或手选起点。'],
  outside:['当前位置不在场馆地图内','请确认已到一层，或选一个起点提前看路线。'],
  weak:['定位精度不足','请到开阔处重试，或选身边的摊号、馆门。'],
  missing:['浏览器未提供定位','请用手机系统浏览器打开，或手选起点。'],
  timeout:['暂时没有定位信号','请检查定位服务，或选身边的摊号、馆门。'],
  unavailable:['暂时无法定位','请检查定位设置，或手选起点。'],
  upgrade:['使用当前位置需要 HTTPS','切换后会保留终点和路线偏好。'],
  hidden:['定位已暂停','回到页面后可重新定位，终点已保留。'],
  idle:['从当前位置出发','允许定位后，按你所在的位置规划路线。']
 };
 const [label,hint]=messages[state]||messages.unavailable;
 if(s.defaultOrigin){
  const live=s.loc?.guiding;
  const message=live?(s.loc.waiting?'正在定位':'暂未获取准确位置') :label;
  const actions=btn('originChoose','手选起点','mini')+btn('originEntry','普票入口','mini',null,'从常服普票入口出发')+
   (live&&s.loc.waiting?'':btn('originRetry','重新定位','mini'));
  return {box:'<div id="originStatus" data-state="'+esc(state)+'" class="originBox weak">'+
   '<div role="status">'+message+'，暂以中央广场为起点。</div><div class="originActions">'+actions+'</div></div>'};
 }
 const box='<div id="originStatus" data-state="'+esc(state)+'" class="originBox'+
   (waiting||upgrade||state==='idle'?'':' weak')+'"><div role="status"><b>'+label+'</b><p>'+hint+'</p></div>'+
   btn('originEntry','从常服普票入口出发','mini')+'</div>';
 const retry=upgrade?btn('originUpgrade',ico('center')+'用 HTTPS 定位','accent'):
   waiting||state==='missing'?'':btn('originRetry',ico('center')+(state==='idle'?'使用当前位置':'重新定位'),'accent');
 const buttons=btn('originChoose','手选起点',waiting||retry?'gray':'accent')+retry;
 return {box,footer:'<div class="btnrow">'+buttons+'</div>'};
}
function steps(r){
 return '<div class="steps">'+r.stops.map(function(q,n){
  var delta=n?Math.round(q.d-r.stops[n-1].d):0;
  var tag=q.hall?'<em class="doorKind'+(q.main?' primary':'')+'">'+(q.main?'主门':'普通门')+'</em>':'';
  var sign=btn('step','<i></i><b>'+esc(q.label)+tag+'</b><small>'+(n?delta+' 米':'出发')+'</small>','step',String(n));
  return '<div class="stop">'+sign+'</div>'
 }).join('')+'</div>';
}
function journey(s){
 if(s.trip)return trips.page();
 const loc=s.loc||{},tracking=!!loc.guiding,arrived=!!loc.arrival;
 const fallback=s.defaultOrigin,a=s.from||fallback,b=s.to,r=(tracking||arrived)&&loc.track?.route||s.route;
 const current=tracking&&loc.track?.p;
 const title=current?(loc.track.holding?'上次位置 · ':'当前位置 · ')+M.nav.location(...loc.track.p):
  fallback?M.nav.title(fallback)+' · 默认起点':a?M.nav.title(a):'当前位置';
 function endpoint(key,p,txt){return btn(key,'<i></i><span>'+txt+'</span><b>'+esc(key==='from'?title:p?M.nav.title(p):'选择地点或搜摊号')+'</b>','spot')}
 var pair='<div class="pair"><div>'+endpoint('from',a,'起')+endpoint('to',b,'终')+'</div>'+btn('swap',ico('swap'),'quiet',null,'互换起终点')+'</div>';
 const expanded=s.systemOpen??!loc.mobile;
 const controls=arrived?'<span class="small">已结束导航</span>':
   (tracking?'<span id="navState" role="status" data-signal="'+esc(loc.signal)+'">'+window.CPNavUI.signalName(loc)+'</span>':'')+window.CPNavUI.systemButton(loc,expanded,ico);
 const edit=trips?.canEditWalk()?btn('tripEdit',ico('editWish')+'调整地点','mini tripWalkEdit'):'';
 const top=head(tracking?'正在导航':'步行路线',edit+controls);
 const content=body=>top+wrap((arrived?'':window.CPNavUI.systemPicker(loc,expanded))+body);
 const prompt=fallback?originPrompt(s).box:'';
 var start=pair+prompt+preferences(s)+accessLink(a&&a.k==='entry'?a.id:null);
 if(!a&&b){
  const prompt=originPrompt(s);
  return content(pair+prompt.box+preferences(s)+accessLink())+prompt.footer;
 }
 if(M.nav.restricted(a,b))return content(start+'<div class="oneway"><strong>7.1 馆只作入场缓冲</strong><p>馆外不能逆行进入。若已在馆内，请把这里设为起点，从靠中央广场的 01 门出馆。</p>'+btn('swap',ico('swap')+'改为从这里出发','accent')+'</div>');
 if(!b)return content(start+intro(!a?'选好终点后自动定位。也可点起点，改从摊位、馆门或入口出发。':'默认绕开交界处斜门和西步道黄线。15:00 后黄线封闭，蓝线为固定隔墙。')+section('常用地点')+['hub','normal','cos','vip','nh33','ex33','pro33','bag','west','north','info2','med'].map(function(k){return row(M.index[k])}).join(''));
 if(!r)return content(start+intro('暂时找不到可通过的路径，请更换起点或终点。')+
  (a.k==='position'?btn('originRetry','重新定位','action') :''));
 if(!tracking&&!arrived&&(r.dist<1.3||a===b))return content(start+intro('起点和终点在同一位置附近。'));
 var notices=[];
 if(r.seam)notices.push('途经交界处侧门，请先确认开放');
 if(r.westSide)notices.push(r.closed?'西步道 15:00 已封闭，走侧道':r.westGate?'途经西步道，15:00 封闭':'已绕开西步道限时口');
 if(r.preference&2&&r.ordinary)notices.push('仍经 '+r.ordinary+' 处普通门');
 if(r.preference&1&&r.narrow)notices.push('约 '+r.narrow+' 米较窄');
 var detail=(r.exitsSeven?'7.1 馆仅从广场侧 01 门出馆。':'')+(notices.length?notices.join('，')+'，请留意分流。':'门禁、客流以现场为准。');
 const remain=arrived?0:Math.round(r.dist);
 const force=tracking&&!fallback?btn('navForce',ico('refresh')+'强制校准','mini navForce'):'';
 const prefix=fallback?'<small>参考全程</small>':tracking?'<small>剩余</small>':'';
 var sm='<div class="summary">'+prefix+'<strong>'+remain+'</strong><small>米</small><span>'+(arrived?'已到达附近':'约 '+r.minutes+' 分钟')+'</span>'+force+'</div>';
 var list=steps(r)+intro('点步骤可看地图位置。按每分钟 66 米估算，不含排队时间。');
 const footer=fallback&&loc.geoMissing?btn('overview','全程','accent'):window.CPNavUI.footer(s,btn,ico);
 const notice='<p class="routeNotice'+(notices.length?' warn':'')+'">'+esc(detail)+'</p>';
 let body=start+sm+notice+list;
 if(fallback){
  const consent=loc.mobile&&!tracking&&loc.canGuide&&!loc.geoMissing?
   '<p class="navConsent">开始导航会使用定位和运动数据。获取准确位置后，路线会从实际位置重新规划。</p>':'';
  body=pair+sm+prompt+preferences(s)+notice+consent+list+accessLink();
 }else if(tracking){
  const next='<div class="navNextLine"><div id="navNext"></div>'+
   '<div id="navCaution" role="status" hidden>'+ico('info')+'定位不稳，请留意路标</div>'+
   btn('navArrive','确认到达','mini')+'</div>';
  body=sm+next+pair+preferences(s)+notice+list+accessLink(a?.k==='entry'?a.id:null);
 }else if(arrived){
  body='<div class="navArrived" role="status">已到 '+esc(M.nav.title(b))+' 附近，请核对现场标识。</div>'+sm+pair+notice;
 }else if(loc.mobile){
  const consent=loc.upgrade?'实时定位需要 HTTPS。切换后保留这条路线。':
   !loc.secure?'当前环境不支持安全定位。请用系统浏览器打开 HTTPS 地图。':
   !loc.canGuide?'当前浏览器未开放定位和运动数据。可查看全程，或用系统浏览器打开。':
   loc.geoMissing?'当前浏览器未开放定位，仍可查看路线。':
   a.k==='position'?'预估范围 '+Math.ceil(Math.hypot(window.CPGeo.uncertainty,a.accuracy))+' 米。空心箭头指示出发方向。开始导航后持续定位，结合步数和朝向校正。':
   '开始导航会使用定位和可用的运动数据，仅在本机处理。';
  body=start+sm+notice+'<p class="navConsent">'+consent+'</p>'+list;
 }
 return content(body)+'<div class="btnrow">'+footer+'</div>'
}
function about(s){
 return head('地图说明')+wrap(window.CPNavUI.systemPicker(s.loc)+'<div class="explain"><strong>COMICUP 33 · 上海</strong><p>'+window.CPEvent.writtenDate+'，'+window.CPEvent.venue+'。非官方地图，按双日场地图、展商名录和入场路线图整理。摊位及路线为示意，门禁、分流和营业情况以现场为准。</p>'+
 '<div class="readSize"><button class="mini" data-act="readSize" aria-pressed="'+!!s.largeText+'">'+(s.largeText?'恢复卡片字号':'放大卡片文字')+'</button></div>'+
 '<strong>地图与路线</strong><p>双指缩放或旋转地图，点指南针恢复北向。搜摊号、街道或服务，选定起点、终点后查看蓝色路线和门号。点「去这里」后默认从当前位置规划。点起点可改选摊位或票种入口，也可切回「使用当前位置」。</p>'+
 (s.loc?.mobile?'<strong>手机定位</strong><p>'+(s.loc.android?
 '请用 HTTPS 打开，开启手机定位，并允许浏览器和本网站使用精确位置。若无法计步，请检查网站的运动传感器权限。应用内打不开定位时，可用 Chrome 打开。':
 '请在 HTTPS 页面允许 Safari 使用精确位置与运动数据。')+
 '蓝色表示系统定位，橙色表示上次位置或估算。圆圈半径是预估范围，无法精确区分相邻摊位或楼层。</p>'+
 '<p>实心箭头表示行进方向或手机朝向，空心箭头只指示路线。没有可靠方向和路线时显示圆点。在首页定位后可点「看朝向」开启罗盘。</p>'+
 '<p>请保持此页在前台，手机顶部朝行进方向。导航时约 3 秒没有新位置会尝试刷新。失去定位后按实测步数沿蓝线估算。点「强制校准」会重新获取手机位置。</p>'+
 '<p>仅在本标签页参考 15 分钟内的最近可靠馆内位置。结束导航后停止监听。应用不会把位置和运动数据写入心愿或发给服务器。</p>':'')+
 (s.loc?.ios&&s.loc.secure?'<p class="mapCredit"><a href="./check/" target="_blank" rel="noopener noreferrer">iPhone 定位自测</a> · 测步行距离和定位偏差</p>':'')+
 '<strong>逛展地图 · AisleMap</strong><p class="mapCredit">原版应用「小多web」由多不会（duobuhui）制作。本版由 fengx1a0 改编维护。</p>'+
 '<p class="mapCredit">场馆坐标参考 <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a></p>'+
 '<strong>离线使用</strong><p>地图、搜索、入场图和步行路线已经加载。请在入场前打开并保留页面。</p><p id="offlineState">'+esc(M.offlineText)+'</p>'+
 '<strong>心愿单</strong><p>点星标收藏地点，写备注或标记已逛。点「分享」生成心愿分享码，收到后用「粘贴分享码」导入。</p><p>'+esc(wishes.storageNote())+'。</p>'+
 '<strong>心愿路线</strong><p>点心愿单中的「规划全部」即可查看所有站点，含已逛地点。预览中点「添加地点」或红色减号可增删站点，点「调整地点」可多选、改起点。路线更新后可重新导出路线码。普通步行路线可从心愿单的「分享」导出。收到后在心愿单点「粘贴分享码」。路线码不含定位和备注，导入不会改动心愿单。</p></div>')
}
function page(s){
 s.featured=null;
 switch(s.mode){
 case 'wishEdit':return wishes.editor();
 case 'search':return search(s);
 case 'detail':return detail(s,s.sel);
 case 'plan':return journey(s);
 case 'about':return about(s)
 }
 return browse(s)
}

M.ui={icon:ico,btn,menu,page,esc,
 createTrip(s,tools){
  trips=window.CPTrip.create(M,s,Object.assign({btn,ico,esc,wrap,head,bar,section,preferences,steps,wishes},tools));
  return trips;
 },
 createWishes(s,tools){
  wishes=window.CPWish.create(M,s,Object.assign({btn,ico,esc,wrap,head,bar,section,intro,quick},tools));
  return wishes;
 }
};
})(window.MapCP,window.CPPlan);
