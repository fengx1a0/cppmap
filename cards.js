(function(M,E){
'use strict';
// Build the available controls from this edition's published points. All
// ordering and suggested searches are optional hints, never a second index.
const config=E.ui||{},halls=M.activeHalls,stamps=new Set(M.stamps);
const markName=config.stampLabel||'集章';
const markPoint=markName.endsWith('点')?markName:markName+'点';
const entries=M.compact.filter(p=>p.k==='entry');
const tickets=Object.keys(E.accessTypes).filter(id=>M.index[id]?.k==='entry');
const ticketNames=new Map(tickets.map(id=>[M.normalize(E.accessTypes[id][0]),id]));
const hasGuide=tickets.length>0,hasParking=!!E.parking;
const firstTable=halls.find(h=>h.tables.length)?.tables[0],hasRows=!!firstTable;
const hasStalls=hasRows||M.compact.some(p=>p.k==='booth'||p.k==='creator');
const expos=M.compact.filter(p=>p.k==='biz'||p.k==='show');
const hasBiz=expos.some(p=>p.k==='biz'),expoName=hasBiz?'展商':'活动';
const defaultPlaceholder=hasRows&&expos.length?'搜索摊号、街道、'+expoName:
 hasStalls?'搜索摊号、展馆或服务':expos.length?'搜索'+expoName+'、展馆或服务':'搜索展馆、地点或服务';
const placeholder=config.placeholder||defaultPlaceholder;
const searchLabel=config.searchLabel||(!config.placeholder&&hasRows&&expos.length?placeholder+'或服务':placeholder);
const hallOrder=[...new Set([...(config.expoOrder||[]),...halls.map(h=>h.id),0])];
const priority=p=>(config.expoPriority||[]).some(prefix=>p.code.startsWith(prefix));
expos.sort((a,b)=>hallOrder.indexOf(a.h)-hallOrder.indexOf(b.h)||priority(b)-priority(a)||
 (a.code||a.name).localeCompare(b.code||b.name,'zh-CN',{numeric:true}));
const accessTerms=new Set([E.id,E.brand,E.name,'入场','进场','入场指引','地铁','交通','票种',
 ...(config.accessTerms||[])].filter(Boolean).map(M.normalize));
const parkingTerms=new Set(['停车','停车场','接驳','打车','网约车',...(config.parkingTerms||[])].map(M.normalize));
const recycling=M.compact.some(p=>p.k==='help'&&p.name.includes('回收'));
const services=[
 ['entry','入场'],['leave','离场'],['wc','卫生间'],['medical','医疗'],['bag','寄存'],
 ['help',recycling?'咨询与回收':'咨询'],['dress','更衣'],['food','餐饮与商铺'],['road','通道'],['metro','交通']
];
const serviceKind=p=>p.k==='store'?'food':p.k;
const filters=services.filter(([k])=>M.compact.some(p=>serviceKind(p)===k));
const keys=[['halls','展馆'],expos.length&&['expo',config.expoLabel||(hasBiz?'企业':'活动')],filters.length&&['service','服务'],
 stamps.size&&['seal',markName],['save','心愿单']].filter(Boolean);
const hallTitle=h=>E.halls[h].name||M.hallname(h);
const stamp=p=>stamps.has(p)||p.k==='stamp';
const doorName=h=>M.number(M.nav.exitDoor(h).id)+' 门';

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
function ico(n){return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">'+(icons[n==='stamp'?'seal':n]||icons.service)+'</svg>'}
function esc(s){return String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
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
 if(p.k==='hall')s=esc(M.labels[p.h]);
 else if(p.code&&/^(area|row|booth|biz|show|creator)$/.test(p.k)){s=esc(p.k==='area'?p.row:p.code);cl=' text'}
 else{s=ico(p.k);cl=' sym'}
 return '<span class="number'+cl+'" '+style(p.h)+'>'+s+'</span>'
}
function row(p,blockedHall){
 if(!p)return '';
 const warning=blockedHall?'<small class="searchBlocked">仅限从 '+esc(M.hallname(blockedHall))+'内出发</small>':'';
 var main=p.k==='hall'?hallTitle(p.h):p.k==='row'?p.code+' 排':p.name,loc=p.h&&p.k!=='hall'?M.hallname(p.h):'';
 var sec=p.k==='hall'?E.halls[p.h].blurb:p.k==='area'?p.code:p.k==='booth'&&p.row?(stamp(p)?markPoint:M.category(p.k)):p.sub||M.category(p.k);
 if((p.k==='food'||p.k==='store')&&!p.h)loc=p.code;
 if(loc&&sec.indexOf(loc)!==0)sec=loc+' · '+sec;
 return btn('choose',num(p)+'<span class="label"><strong>'+esc(main)+'</strong>'+(sec?'<small>'+esc(sec)+'</small>':'')+warning+'</span>'+(stamp(p)?'<span class="badge">'+esc(markName)+'</span>':'')+ico('right'),p.k==='wc'?'line wcLine':'line',p.id)
}
const rows=items=>items.map(p=>row(p)).join('');
function empty(i,title,note){return '<div class="empty">'+ico(i)+'<b>'+esc(title)+'</b>'+esc(note)+'</div>'}
function bar(items,act,sel){
 return '<div class="filterbar">'+items.map(function(q){return btn(act,esc(q[1]),String(sel)===String(q[0])?'chosen':'',q[0])}).join('')+'</div>'
}
function menu(s){
 return keys.map(function(q){return btn('tab',ico(q[0]==='expo'?'booth':q[0])+esc(q[1]),s.tab===q[0]?'on':'',q[0])}).join('')
}
function quick(a,fn){return a?.length?'<div class="chips">'+a.map(fn||function(z){return btn('term',esc(z),'',z)}).join('')+'</div>':''}
function action(t,id,n){return btn('choose','<span>'+ico(n||'service')+esc(t)+'</span>'+ico('right'),'action',id)}
function intro(t){return '<div class="subtitle">'+esc(t)+'</div>'}
function section(t){return '<div class="sectiontitle">'+esc(t)+'</div>'}
function list(arr,s,hint){
 var limit=50*(s.page||1);
 return wrap((hint||'')+rows(arr.slice(0,limit))+(arr.length>limit?btn('more','查看更多（余 '+(arr.length-limit)+' 项）'+ico('right'),'action'):''))
}

let wishes,trips;
function accessLink(id,parking=false){
 if(!hasGuide&&!hasParking)return '';
 if(id&&hasGuide&&!tickets.includes(id))return '';
 parking=parking||!hasGuide;
 const title=parking?'停车与接驳':'入场指引';
 const label=parking?config.parkingLabel||'到馆与返程':hasParking?'路线与停车':'入场路线';
 const act=parking&&tickets.includes('transport')?'accessParking':'access';
 return btn(act,'<span><b>'+esc(E.brand||E.id)+'</b> '+title+'</span><small>'+esc(label)+ico('right')+'</small>','accessLink',parking?'transport':id)
}
const hallId=p=>p.h||-1;
function catalog(s,expo){
 const items=expo?expos:M.stamps,field=expo?'expoHall':'sealHall';
 const available=new Set(items.map(hallId));
 const order=expo?hallOrder:[...halls.map(h=>h.id),0];
 const choices=order.map(h=>h||-1).filter(h=>available.has(h)).map(h=>[h,h===-1?'公共区':M.hallname(h)]);
 if(!available.has(s[field]))s[field]=0;
 const selected=s[field];
 s.featured=items.filter(p=>!selected||hallId(p)===selected);
 const count=s.featured.length;
 if(!count)return wrap(empty(expo?'booth':'seal',expo?'本场暂无展商':'本场暂无'+markPoint,'请查看其他分类。'));
 const tabs=choices.length>1?bar([[0,'全部'],...choices],expo?'expoHall':'sealhall',selected):'';
 let hint;
 if(expo){
  const pending=s.featured.find(p=>p.id===config.pendingExpo);
  hint=intro('展商与活动 · '+(pending?count-1:count)+' 个列名摊位'+
   (pending?'，另有 '+(pending.code||pending.name)+' 待确认':'')+'。点展商查看位置或规划路线。');
 }else{
  const target=config.stampTarget&&M.index[config.stampTarget];
  const onlyStalls=items.every(p=>['booth','biz','show','creator'].includes(p.k));
  const label=onlyStalls?'个相关摊号':'个'+markPoint;
  hint=intro('已整理 '+count+' '+label+(config.stampNote?'，'+config.stampNote:'。'))+
   (target?action(target.name,target.id,'seal'):'');
 }
 return tabs+list(s.featured,s,hint)
}
function browse(s){
 s.featured=null;
 if(s.tab==='expo'||s.tab==='seal')return catalog(s,s.tab==='expo');
 if(s.tab==='save')return wishes.list();
 if(s.tab==='service'&&filters.length){
  if(!filters.some(([k])=>k===s.filter))s.filter=filters[0][0];
  let places=M.compact.filter(p=>serviceKind(p)===s.filter);
  const info={
   entry:hasGuide?'先按票种查看场外路线，再从对应入口规划馆内路线。':'选择入口，规划馆内路线。',
   leave:'路线指向展馆出口侧，出馆后请按现场分流前往地铁站。',
   food:'商铺沿用场馆底图，仅供认路。营业情况以现场为准。',
   bag:config.bagNote,
   road:'馆间通道正对商铺。走到商业回廊后，向左或向右转，沿路找中央广场入口。'
  };
  if(s.filter==='entry'){
   const order=[...tickets,...entries.map(p=>p.id)];
   places.sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id));
  }
  let wcTools='';
  if(s.filter==='wc'){
   const gender=s.wcGender||'';
   places=M.search((s.wcAccess?'无障碍':'')+gender+'卫生间').sort((a,b)=>a.h-b.h);
   wcTools='<div class="chips wcOptions" role="group" aria-label="筛选卫生间">'+
     [['','全部'],['女','女厕'],['男','男厕'],['男女','男女共用']].map(([key,name])=>btn('wcGender',name,gender===key?'chosen':'',key)).join('')+
     btn('wcAccess','无障碍',s.wcAccess?'chosen':'')+'</div>';
   const restricted=halls.filter(h=>M.nav.isExitOnly(h.id)&&places.some(p=>p.h===h.id));
   info.wc='共 '+places.length+' 处。无障碍指设施标注，沿途通行条件请现场确认。'+
      (gender==='男'||gender==='女'?'含回廊未注明性别的设施。':'')+
      restricted.map(h=>M.hallname(h.id)+'仅限馆内出发。').join('');
  }
  s.featured=places;
  const guide=s.filter==='entry'||s.filter==='leave'?accessLink():'';
  return bar(filters,'filter',s.filter)+wcTools+list(places,s,guide+(info[s.filter]?intro(info[s.filter]):''))
 }
 return wrap(accessLink()+rows(halls.map(h=>h.poi))+row(M.hub))
}
function commonPlaces(ids){
 if(ids)return ids.map(id=>M.index[id]).filter(Boolean);
 return [M.hub,...entries,...M.compact.filter(p=>['leave','medical','bag'].includes(p.k))].slice(0,12);
}
function terms(custom){
 if(custom)return custom;
 const stall=M.compact.find(p=>p.k==='creator'||p.k==='booth');
 const choices=[firstTable?.code,expos[0]?.code,stall?.code,stamps.size?markName:'',...filters.map(([kind])=>
  kind==='food'?'餐饮':kind==='help'?'服务':M.category(kind))];
 return [...new Set(choices.filter(Boolean))].slice(0,8);
}
function search(s){
 const q=s.query.trim(),term=M.normalize(q),from=s.choosing==='from';
 const adding=s.choosing==='trip';
 const title=adding?'添加地点':from?'选择起点':s.choosing==='to'?'选择终点':'搜索地图';
 const restricted=p=>!adding&&(from?M.nav.restricted(p,s.to):M.nav.restricted(s.from,p));
 const blockedHall=p=>M.nav.exitHall(from?s.to:p);
 const result=p=>adding?trips.pickRow(p):row(p,restricted(p)&&blockedHall(p));
 if(!q){
  const recent=s.fav.filter(id=>M.index[id]&&!s.done[id]).slice(0,4).map(id=>M.index[id]);
  const here=from?btn('originHere','<span>'+ico('center')+'使用当前位置</span>'+ico('right'),'action'):'';
  const group=(label,places)=>places.length?section(label)+places.map(result).join(''):'';
  const suggestions=terms(config.searchTerms);
  return head(title)+wrap(here+(suggestions.length?section('试试搜索')+quick(suggestions):'')+
   group('我的心愿单',recent)+group('常用地点',commonPlaces(config.commonPlaces))+group('按馆浏览',halls.map(h=>h.poi)))
 }
 const parking=!adding&&hasParking&&parkingTerms.has(term);
 const access=!adding&&(parking||ticketNames.has(term)||hasGuide&&accessTerms.has(term));
 const matches=M.search(q,0),hall=s.searchHall||0,kind=s.searchKind||'';
 const byHall=p=>!hall||hallId(p)===hall,byKind=p=>!kind||p.k===kind;
 const places=matches.filter(p=>byHall(p)&&byKind(p));
 const count=access?'交通 1'+(places.length?' · 地点 '+places.length:''):places.length+' 个结果';
 const top=head(title,'<span class="small">'+count+'</span>');
 if(!access&&!matches.length){
  if(M.stampQuery(q)&&stamps.size)return top+wrap(empty('seal','没有匹配的'+markPoint,'试试地点名称，或查看全部'+markPoint+'。')+quick([markName]));
  const hint=hasRows?'试试完整摊号，如「'+firstTable.code+'」，或搜索街道名称。':hasStalls||expos.length?'试试摊号、名称或馆号。':'试试馆号、地点或服务名称。';
  return top+wrap(empty('search','暂未收录这个名称或编号',hint)+quick(terms(config.emptyTerms)))
 }
 let body='';
 if(parking)body=accessLink(null,true);
 else if(access){
  const entry=matches.find(p=>p.k==='entry'&&tickets.includes(p.id));
  body=accessLink(ticketNames.get(term)||entry?.id);
 }
 const kindLabel=k=>k==='booth'?'摊号':k==='area'?'主题':M.category(k);
 function choices(act,values,selected,label){
  if(values.length<2&&!selected)return '';
  const halls=act==='searchHall',all=halls?0:'',name=halls?'全馆':'全部类别';
  return '<div class="chips searchFilters" role="group" aria-label="'+name+'">'+[all,...values].map(v=>
   btn(act,v===all?name:esc(label(v)),v===selected?'chosen':'',String(v))).join('')+'</div>';
 }
 // Offer only combinations that have results. Public areas have no hall number.
 const matchingHalls=Array.from(new Set(matches.filter(byKind).map(hallId))).sort((a,b)=>a-b);
 const kinds=new Map();
 for(const p of matches)if(byHall(p))kinds.set(p.k,(kinds.get(p.k)||0)+1);
 if(matches.length>=5||matches.some(p=>p.k==='booth'||p.k==='row')||hall)
  body+=choices('searchHall',matchingHalls,hall,h=>h===-1?'公共区':M.labels[h]);
 body+=choices('searchKind',Array.from(kinds.keys()),kind,k=>kindLabel(k)+' '+kinds.get(k));

 const blocked=[],groups=new Map();
 for(const p of places){
  if(restricted(p)){blocked.push(p);continue}
  if(!groups.has(p.k))groups.set(p.k,[]);
  groups.get(p.k).push(p);
 }
 if(blocked.length){
  const names=[...new Set(blocked.map(blockedHall).filter(Boolean))].map(M.hallname).join('、');
  body+=intro(!names?'所选地点未开放，请更换起点或终点。':
   from?'终点在 '+names+'内，需从馆内出发。':names+'单向通行，无法从所选起点逆行入馆。');
  if(!groups.size&&blocked.every(p=>p.k==='wc')){
   const other=from?s.to:s.from;
   const gender=(term.match(/男女|男|女/)||[''])[0];
   const wc=(term.includes('无障碍')?'无障碍':'')+gender+'卫生间';
   const alternatives=M.search(wc).filter(p=>p!==other&&!restricted(p)&&p.name.includes(gender))
    .sort((a,b)=>M.distance(a.at,other.at)-M.distance(b.at,other.at)).slice(0,2);
   if(alternatives.length)body+='<div class="searchAlternative">'+section('其他可选卫生间')+rows(alternatives)+'</div>';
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
 const o=M.H[h],detail=config.hallDetails?.[h]||{};
 const title=detail.title||hallTitle(h),blurb=detail.blurb||E.halls[h].blurb;
 const top=head(M.hallname(h),btn('fit','全图','mini'));
 const lead='<div class="lead"><div class="headrow">'+num(o.poi)+'<h2>'+esc(title)+'</h2></div>'+
  (blurb?'<p>'+esc(blurb)+'</p>':'')+'</div>';
 const places=M.compact.filter(p=>p.h===h);
 const localEntries=places.filter(p=>p.k==='entry');
 const guide=localEntries.find(p=>tickets.includes(p.id));
 // Named groups already have a search chip. Avoid duplicating hundreds of
 // identical labels in the same hall, but keep every ungrouped stall.
 const groups=(detail.terms||[]).map(t=>M.groups[M.normalize(t)]).filter(Boolean);
 const stalls=places.filter(p=>['biz','show','booth','creator','stamp'].includes(p.k)&&
  !groups.some(g=>g.kind===p.k&&g.name===p.name));
 const services=places.filter(p=>['help','dress','bag','medical','leave','gate','store','food'].includes(p.k));
 let body=guide?accessLink(guide.id):'';
 if(M.nav.isExitOnly(h))body+=intro('单向通行。请从 '+doorName(h)+' 出馆，馆外路线不穿行 '+M.hallname(h)+'。');
 for(const p of localEntries)body+=action(p.name,p.id,p.k);
 body+=rows(services.filter(p=>p.k==='help'));
 for(const p of services)if(p.k==='bag')body+=action(p.name+' · '+M.hallname(h),p.id,p.k);
 body+=quick(detail.terms);
 if(o.lanes.length){
  body+=section('按摊排查找 · '+o.tables.length+' 个图示编号')+
   quick(o.lanes,p=>btn('choose',esc(p.code),'',p.id));
 }
 if(o.zones.length)body+=section('街道与专区')+rows(o.zones);
 if(stalls.length){
  if(!o.lanes.length)body+=section(stalls.some(p=>p.k==='biz'||p.k==='show')?'展商与活动':'摊位与活动');
  body+=rows(stalls);
 }
 body+=rows(services.filter(p=>p.k!=='help'&&p.k!=='bag'));
 return top+wrap(lead+body)+buttons(o.poi,s)
}
function detail(s,p){
 if(p.k==='hall')return hallView(s,p.h);
 var tag=p.h?M.hallname(p.h)+' · '+M.category(p.k):M.category(p.k),title=p.name,sub=p.sub,extra='',body='';
 const lane=p.k==='booth'&&p.row&&M.H[p.h]?.lanes.find(q=>q.members.includes(p));
 if(lane){
  title=p.code;sub=p.name;
  extra='<span class="small">按场地图编号推算</span>';
  const idx=lane.members.indexOf(p),lo=Math.max(0,Math.min(lane.members.length-5,idx-2));
  body=section('同排邻号')+'<div class="quick">'+lane.members.slice(lo,lo+5).map(z=>
   btn('choose',esc(z.code),p===z?'on':'',z.id)).join('')+'</div>'+row(lane)
 }else if(p.k==='row'||p.k==='area'){
  title=p.k==='row'?p.code+' 排':p.name;
  sub=p.k==='row'?p.sub+' · '+p.name:p.code+' · 图示分区';
  body=section('选择摊号')+'<div class="quick">'+p.members.map(q=>
   btn('choose',esc(q.code),stamp(q)?'marked':'',q.id)).join('')+'</div>'
 }else if(p.k==='center'){
  const publicPlaces=M.compact.filter(q=>!q.h);
  body=section('广场出入口')+rows(M.courtGates)+rows(publicPlaces.filter(q=>q.k==='gate'&&!M.courtGates.includes(q)));
  const nearby=publicPlaces.filter(q=>['food','wc','store','stamp','biz','show','creator','booth'].includes(q.k));
  if(nearby.length)body+=section('附近的地点与服务')+rows(nearby)
 }else if(p.k==='road'&&p.gates?.length>=2){
  var first=p.gates[0],second=p.gates[1];
  body=intro('沿馆间通道朝商业回廊走'+(p.opposite?'，正对'+p.opposite.name:'')+'。左转往中央广场'+first.code+'，右转往'+second.code+'。')+
   (p.opposite?row(p.opposite):'')+row(first)+row(second)
 }else if(p.k==='gate'&&p.axis!==undefined){
  body=section('广场和相邻通道')+row(M.hub)+rows(M.compact.filter(q=>q.gates?.includes(p)))
 }else if(['biz','creator','show','booth','stamp'].includes(p.k)){
  sub=[p.code,sub].filter(Boolean).join(' · ');
  if(p.id===config.pendingExpo&&config.pendingNote)body='<div class="alert">'+esc(config.pendingNote)+'</div>'
 }else if(p.k==='food'||p.k==='store'){sub=[p.code,sub].filter(Boolean).join(' · ');body=intro('展期营业情况以现场为准。')}
 else if(p.k==='entry'||p.k==='leave')body=intro('展期动线示意，门禁与现场分流请以主办方安排为准。');
 if(p.k==='entry'||p.k==='leave'||p.k==='gate'&&p.axis===undefined)body=accessLink(p.k==='entry'?p.id:null)+body;
 const stampInfo=p.seal&&p.seal!==p.name&&p.seal!==p.sub?'<p>'+esc(markName)+' · '+esc(p.seal)+'</p>':'';
 var lead='<div class="lead"><h1>'+esc(title)+(stamp(p)?'<span class="stampmark">'+esc(markPoint)+'</span>':'')+'</h1>'+(sub?'<p>'+esc(sub)+'</p>':'')+stampInfo+'</div>';
 if(p.h&&!lane)body+=row(M.H[p.h].poi);
 var saved=s.fav.indexOf(p.id)>=0;
 var status=saved?'<div class="wishStatus">'+btn('wishDone',s.done[p.id]?'✓ 已逛过':'标为已逛','mini',p.id)+btn('wishNote',ico('editWish')+esc(s.notes[p.id]||'写心愿备注'),'wishText',p.id)+'</div>':'';
 return head(tag,extra)+wrap(lead+status+(wishes?.products(s.cpp?.[p.id],false)||'')+body)+buttons(p,s)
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
 const entry=M.entry?.k==='entry'?M.entry:null;
 const fromEntry=entry?'从'+entry.name+'出发':'';
 const entryButton=entry?btn('originEntry',esc(s.defaultOrigin?entry.name:fromEntry),'mini',null,fromEntry):'';
 if(s.defaultOrigin){
  const live=s.loc?.guiding;
  const message=live?(s.loc.waiting?'正在定位':'暂未获取准确位置') :label;
  const actions=btn('originChoose','手选起点','mini')+entryButton+
   (live&&s.loc.waiting?'':btn('originRetry','重新定位','mini'));
  return {box:'<div id="originStatus" data-state="'+esc(state)+'" class="originBox weak">'+
   '<div role="status">'+message+'，暂以'+esc(M.nav.title(s.defaultOrigin))+'为起点。</div><div class="originActions">'+actions+'</div></div>'};
 }
 const box='<div id="originStatus" data-state="'+esc(state)+'" class="originBox'+
   (waiting||upgrade||state==='idle'?'':' weak')+'"><div role="status"><b>'+label+'</b><p>'+hint+'</p></div>'+
   entryButton+'</div>';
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
 const choose=hasStalls||expos.length?'选择地点或搜摊号':'选择地点';
 function endpoint(key,p,txt){return btn(key,'<i></i><span>'+txt+'</span><b>'+esc(key==='from'?title:p?M.nav.title(p):choose)+'</b>','spot')}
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
 const westClose=E.flow.westClose;
 if(M.nav.restricted(a,b)){
  const h=M.nav.exitHall(b);
  if(!h)return content(start+intro('所选地点未开放，请更换起点或终点。'));
  const reverse=M.nav.restricted(b,a)?'':btn('swap',ico('swap')+'改为从这里出发','accent');
  return content(start+'<div class="oneway"><strong>'+esc(M.hallname(h))+'单向通行</strong><p>馆外不能逆行进入。若已在馆内，请从 '+esc(doorName(h))+' 出馆。</p>'+reverse+'</div>');
 }
 if(!b){
  const hint=!a?'选好终点后自动定位。也可点起点，选择其他出发地点。':
   westClose?'默认绕开交界处斜门和西步道黄线。'+westClose+' 后黄线封闭，蓝线为固定隔墙。':'默认绕开交界处斜门。蓝线为固定隔墙。';
  const places=commonPlaces(config.routePlaces);
  return content(start+intro(hint)+(places.length?section('常用地点')+rows(places):''));
 }
 if(!r)return content(start+intro('暂时找不到可通过的路径，请更换起点或终点。')+
  (a.k==='position'?btn('originRetry','重新定位','action') :''));
 if(!tracking&&!arrived&&(r.dist<1.3||a===b))return content(start+intro('起点和终点在同一位置附近。'));
 var notices=[];
 if(r.seam)notices.push('途经交界处侧门，请先确认开放');
 if(westClose&&r.westSide)notices.push(r.closed?'西步道 '+westClose+' 已封闭，走侧道':r.westGate?'途经西步道，'+westClose+' 封闭':'已绕开西步道限时口');
 if(r.preference&2&&r.ordinary)notices.push('仍经 '+r.ordinary+' 处普通门');
 if(r.preference&1&&r.narrow)notices.push('约 '+r.narrow+' 米较窄');
 var detail=(r.exitHall?M.hallname(r.exitHall)+'仅从 '+doorName(r.exitHall)+' 出馆。':'')+(notices.length?notices.join('，')+'，请留意分流。':'门禁、客流以现场为准。');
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
function legend(){
 const items=halls.map(h=>'<li>'+num(h.poi)+'<span>'+esc(hallTitle(h.id))+'</span></li>');
 if(stamps.size)items.push('<li><span class="badge">'+esc(markName)+'</span><span>'+esc(markPoint)+'</span></li>');
 if(M.H.slice(1).some(h=>!h.active))items.push('<li><span class="number unavailable"></span><span>未开放</span></li>');
 return items.length?'<strong>地图图例</strong><ul class="mapLegend">'+items.join('')+'</ul>':''
}
function about(s){
 const introText=[E.writtenDate,E.venue].filter(Boolean).join('，')+'。'+(config.about||'非官方地图。');
 return head('地图说明')+wrap(window.CPNavUI.systemPicker(s.loc)+'<div class="explain"><strong>'+esc(E.name)+'</strong><p>'+esc(introText)+'摊位及路线为示意，门禁、分流和营业情况以现场为准。</p>'+
 '<div class="readSize"><button class="mini" data-act="readSize" aria-pressed="'+!!s.largeText+'">'+(s.largeText?'恢复卡片字号':'放大卡片文字')+'</button></div>'+
 '<strong>地图与路线</strong><p>双指缩放或旋转地图，点指南针恢复北向。搜地点或服务，选定起点、终点后查看蓝色路线和门号。点「去这里」后默认从当前位置规划。点起点可改选出发地点，也可切回「使用当前位置」。</p>'+legend()+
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
 '<strong>离线使用</strong><p>地图、搜索'+(hasGuide?'、入场指引':'')+'和步行路线已经加载。请在入场前打开并保留页面。</p><p id="offlineState">'+esc(M.offlineText)+'</p>'+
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

M.ui={icon:ico,btn,menu,page,esc,placeholder,searchLabel,
 createTrip(s,tools){
  trips=window.CPTrip.create(M,s,Object.assign({btn,ico,esc,wrap,head,bar,section,preferences,steps,wishes},tools));
  return trips;
 },
 createWishes(s,tools){
  wishes=window.CPWish.create(M,s,Object.assign({btn,ico,esc,wrap,head,bar,section,intro,quick},tools));
  return wishes;
 }
};
})(window.MapCP,window.CPEvent);
