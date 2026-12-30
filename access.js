// Admission and parking are event data. The concourse drawing is a schematic
// of NECC, independent of the indoor graph used by the walking planner.
(function(W, event) {
'use strict';
const access=event.access||{}, ticketList=access.tickets||[];
const tickets=new Map(ticketList.map(t=>[t.entry,t]));
const stops=new Map(Object.entries(access.stops||{}));
const accessTypes=Object.create(null), accessStops=Object.create(null);
const esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const color=(s,fallback)=>typeof s==='string'&&/^#[a-f\d]{6}$/i.test(s)?s:fallback;
for(const [id,stop] of stops)accessStops[id]=stop.label;
for(const t of ticketList){
 accessTypes[t.entry]=[t.label,t.destination,color(t.color,'#086fb3'),t.origins||[],t.directions||''];
}
function directions(id,origin){
 const t=tickets.get(id);
 if(!t)return '';
 return t.routes?.[origin]?.directions||((stops.get(origin)?.directions||'')+(t.directions||''));
}
function notes(id){return tickets.get(id)?.note||''}
function parkingText(p){
 if(!p?.items?.length)return '';
 const rows=p.items.map(item=>'<p><b>'+esc(item.label)+'</b>'+esc(item.text)+'</p>').join('');
 return '<div class="accessStops"><h3>'+esc(p.title||'到馆与返程')+'</h3>'+rows+
   (p.note?'<small>'+esc(p.note)+'</small>':'')+'</div>';
}
const parking=parkingText(access.parking);
W.CPEvent=Object.freeze({...event,accessTypes,accessStops,directions,notes,parking});

function inBounds(p){
 return Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=0&&p[0]<=402&&p[1]>=0&&p[1]<=345;
}
// Project the actual indoor start onto the diagram if no outdoor queue is
// supplied. Do not infer a path between the station and the entry.
function entryPoint(entry){
 const p=entry?.p;
 if(!Number.isFinite(p?.[0])||!Number.isFinite(p[1]))return null;
 return [201+p[0]*.36,183+p[1]*.36];
}
function accessMap(ticket,origin,park,entry,ink){
 const diagram=park?{}:ticket.diagram||{};
 const route=park?null:ticket.routes?.[origin]?.path;
 const points=Array.isArray(route)&&route.length>=2&&route.every(inBounds)?route:[];
 const end=points[points.length-1]||diagram.end||entryPoint(entry);
 if(park ? !access.parking.markers?.length : !inBounds(end))return '';
 const title=park?'停车场与上下车点':ticket.label+'入场示意 · '+ticket.destination;
 let svg='<svg class="accessMap" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 402 345" role="img" aria-label="'+esc(title)+'">';
 function path(d,col,w){svg+='<path d="'+d+'" fill="none" stroke="'+col+'" stroke-width="'+w+'" stroke-linecap="round" stroke-linejoin="round"/>'}
 function dot(x,y,r,f,b,w){svg+='<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+f+'" stroke="'+(b||'none')+'" stroke-width="'+(w||0)+'"/>'}
 function text(x,y,str,col,size,weight=700,limit=402){
  // Bound long labels to the marker or hall. Space and separators take
  // significantly less room than Chinese characters in transit labels.
  let shown='',width=0;
  for(const ch of String(str)){
   width+=size*(/[ ·.]/.test(ch) ? .3 : ch.charCodeAt(0)<128 ? .6 : 1);
   if(width>limit){shown=Array.from(shown).slice(0,-1).join('')+'…';break}
   shown+=ch;
  }
  svg+='<text text-anchor="middle" x="'+x+'" y="'+y+'" fill="'+col+'" font-size="'+size+'" font-weight="'+weight+'">'+esc(shown)+'</text>';
 }
 function marker(m){
  if(!inBounds(m.at))return;
  const [x,y]=m.at,t=m.type,label=m.label||'';
  if(t==='dot')return dot(x,y,6,color(m.color,ink),'white',2);
  if(t==='gate'){
   dot(x,y,8,color(m.color,'#46647b'));
   return text(x,y+3.4,label,'white',9.5,700,15);
  }
  if(t==='text')return text(x,y,label,color(m.color,'#364f5f'),11,700,Math.min(x,402-x)*2);
  const w=Number.isFinite(m.width)?Math.max(16,Math.min(402,m.width)):Math.min(160,Math.max(36,Array.from(label).length*12+14));
  const cx=Math.max(w/2,Math.min(402-w/2,x)),cy=Math.max(10,Math.min(335,y));
  const fill=color(m.color,t==='parking'?'#ffe391':ink);
  svg+='<rect x="'+(cx-w/2)+'" y="'+(cy-10)+'" width="'+w+'" height="20" rx="6" fill="'+fill+'"/>';
  text(cx,cy+4,label,t==='parking'?'#493a15':'white',11.8,700,w-6);
 }
 const road='M58 40V324M345 74V315M78 322H345M49 21L166 34L162 58M201 34V320M14 183H380M103 183L103 173L63 134L63 126L140 49L175 62H232L259 48L281 49L339 107V135L307 168V199L340 234V246L270 316L257 317L239 304H167L148 316L133 313L62 242V228L103 191Z';
 path(road,'#d9e3e4',10);path(road,'#ffffff',8);
 path('M93 75L304 286M93 286L304 75','#fff',10);
 dot(201,183,38,'white','#e1e8e7',1.5);
 dot(201,183,28,'#e2efeb','#d3e6df',1);
 text(201,187,'中央广场','#447368',11);
 const halls=[4,3,1,2,5,6,8,7];
 for(let i=0;i<4;i++){
  const dx=i%2?-1:1,dy=i>=2?-1:1;
  for(let j=0;j<2;j++){
   const n=halls[2*i+j],hall=event.halls?.[n];
   const active=diagram.halls?.includes(n),closed=hall?.active===false;
   const poly=j?'M114 90L145 59L193 107V143L181 156Z':'M77 126L107 96L174 163L163 174H125Z';
   const x=201+(j?-40:-78)*dx,y=183+(j?-78:-41)*dy;
   const fill=active?ink:closed?'#edf1f2':'#d5e3e4';
   svg+='<path d="'+poly+'" transform="translate('+(dx<0?402:0)+' '+(dy<0?366:0)+') scale('+dx+' '+dy+')" stroke-linejoin="round" stroke-width="1.6" stroke="'+(active?ink:'#b9cdcf')+'" fill="'+fill+'"/>';
   // A projected entrance may be in the middle of a hall. Keep the hall
   // number legible by moving it along the long axis away from the pin.
   const near=!park&&Math.abs(end[0]-x)<25&&Math.abs(end[1]-y)<18;
   const shift=near?((end[0]-x)*dx+(end[1]-y)*dy>0?-17:17):0;
   text(x+dx*shift,y+dy*shift+4,hall?.label||n+'.1',active?'#fff':closed?'#899aa1':'#3f5a68',16,800,50);
  }
 }
 text(201,282,'南广场','#58717d',11);
 if(!park)text(201,49,'北广场','#58717d',11);
 text(376,29,'N','#364f5f',11);path('M376 47V35L371 42M376 35L381 42','#364f5f',1.8);
 if(park){
  access.parking.markers.forEach(marker);
 }else{
  if(points.length){
   const d='M'+points.join('L');path(d,'white',8.5);path(d,ink,5);
   let run=20;
   points.forEach((p,i)=>{
    if(!i)return;
    const a=points[i-1],dx=p[0]-a[0],dy=p[1]-a[1],dist=Math.hypot(dx,dy);
    for(;run<dist-2;run+=34){
     if(run<4||dist-run<5||i===points.length-1&&dist-run<12)continue;
     const x=a[0]+dx*run/dist,y=a[1]+dy*run/dist;
     const arrow='<path transform="translate('+x+' '+y+') rotate('+(Math.atan2(dy,dx)*180/Math.PI)+')" d="M-3 -3.8 L2 0 L-3 3.8" fill="none" ';
     svg+=arrow+'stroke="'+ink+'" stroke-width="5"/>'+arrow+'stroke="white" stroke-width="2.1"/>';
    }
    run-=dist;
   });
   dot(points[0][0],points[0][1],6,ink,'white',2);
  }
  dot(end[0],end[1],10,ink,'white',2);dot(end[0],end[1],3.6,'white');
  diagram.markers?.forEach(marker);
  stops.get(origin)?.markers?.forEach(marker);
 }
 return svg+'</svg>';
}

function create({M,ui,s,$,search,push,plan}){
 const box=$('cpAccess'),btn=ui.btn;
 const available=ticketList.filter(t=>M.index[t.entry]?.k==='entry');
 const first=available.find(t=>t.entry===event.defaultEntry)||available[0];
 let ticket=first,origin=first?.origins?.[0],park=false,back=null;
 function fit(){
  const wide=box.clientWidth>=480&&box.clientWidth>box.clientHeight*1.13;
  box.classList.toggle('accessWide',wide);
  box.classList.toggle('accessShort',box.clientHeight<(wide?455:785));
 }
 function tab(id,label,act,on){return btn(act,esc(label),on?'active':'',id)}
 function choices(cls,items,selected,title){
  if(!items.length)return '';
  const long=items.some(([,label])=>label.length>10);
  const list='<div class="'+cls+(long?' accessLong':'')+'">'+
   items.map(([id,label,act])=>tab(id,label,act,id===selected)).join('')+'</div>';
  if(items.length<=8&&items.reduce((n,item)=>n+item[1].length,0)<=64)return list;
  const current=items.find(([id])=>id===selected);
  return '<details class="accessChoices"><summary><b>'+title+'</b>'+esc(current[1])+'</summary>'+list+'</details>';
 }
 function guide(){
  const id=ticket.entry,steps=directions(id,origin),note=notes(id);
  const options=available.map(t=>[t.entry,t.label,'accessType']);
  const starts=(ticket.origins||[]).map(key=>[key,accessStops[key],'accessOrigin']);
  return choices('accessOptions',options,id,'票种')+choices('accessStarts',starts,origin,'出发点')+
   '<div class="accessSteps"><h3>'+esc(ticket.destination)+'</h3>'+(steps?'<p>'+esc(steps)+'</p>':'')+'</div>'+
   (note?'<p class="accessNote">'+esc(note)+'</p>':'');
 }
 function draw(){
  const name=event.brand||event.id||'',brand=esc(name),heading=first?'入场指引':'停车与接驳';
  const extended=name.length>5||/[^\x00-\x7f]/.test(name)||event.fullDate?.length>16;
  const title='<div class="accessTop'+(extended?' accessExtended':'')+'"><div><strong>'+brand+'</strong><b>'+heading+'</b>'+
    '<small>'+esc(event.fullDate)+'</small></div>'+btn('accessClose',ui.icon('x'),'','', '关闭'+heading)+'</div>';
  const tabs=first&&parking?'<div class="accessSwitch">'+tab('route','入场路线','accessView',!park)+
    tab('park','停车与接驳','accessView',park)+'</div>':'';
  const foot=park?(first?btn('accessView','返回入场路线','accent','route'):btn('accessClose','完成','accent')):
    btn('accessPlan',s.mode==='plan'&&s.to?'改用此起点':'从这里规划路线','accent');
  const ink=park?'#265568':accessTypes[ticket.entry][2];
  const svg=accessMap(ticket,origin,park,M.index[ticket?.entry],ink);
  const caption=!park&&svg?access.caption||'入口位置示意 · 请以现场指引为准':'';
  box.style.setProperty('--ac',ink);
  box.setAttribute('aria-label',name+' '+heading);
  box.innerHTML='<div class="accessCard'+(svg?'':' accessText')+'">'+title+'<div class="accessBody">'+
    (svg?'<div class="accessScene">'+svg+'</div>':'')+'<div class="accessPanel">'+tabs+
    '<div class="accessScroll">'+(park?parking:guide())+
    (caption.length>24?'<p class="accessNote">'+esc(caption)+'</p>':'')+'</div><div class="accessFoot">'+
    (caption&&caption.length<=24?'<small>'+esc(caption)+'</small>':'')+'<div>'+foot+'</div></div></div></div></div>';
  fit();
 }
 function dismiss(restore){
  W.removeEventListener('keydown',keyDown,true);
  box.hidden=true;box.innerHTML='';
  if(restore&&back?.isConnected)back.focus();
  back=null;
 }
 function keyDown(e){
  e.stopImmediatePropagation();
  if(e.key==='Escape'){e.preventDefault();dismiss(true)}
  if(e.key==='Tab'){
   const all=Array.from(box.querySelectorAll('button,summary')).filter(el=>el.getClientRects().length);
   const i=all.indexOf(document.activeElement);
   e.preventDefault();all[(i+(e.shiftKey?-1:1)+all.length)%all.length].focus();
  }
 }
 function action(act,id){
  if(act==='access'||act==='accessParking'){
   if(!first&&!parking)return;
   const target=available.find(t=>t.entry===id);
   park=!!parking&&(!first||act==='accessParking'||(id==='transport'&&!target));
   if(!park&&target){ticket=target;origin=ticket.origins?.[0]}
   back=document.activeElement;
   search.blur();box.hidden=false;
   draw();
   W.addEventListener('keydown',keyDown,true);
   box.querySelector('[data-act="accessClose"]').focus();
   return;
  }
  if(box.hidden)return;
  if(act==='accessClose'){dismiss(true);return}
  if(act==='accessView'&&first&&parking){
   park=id==='park';
  }else if(act==='accessType'&&!park){
   const target=available.find(t=>t.entry===id);
   if(!target)return;
   ticket=target;
   if(!ticket.origins?.includes(origin))origin=ticket.origins?.[0];
  }else if(act==='accessOrigin'&&!park&&ticket.origins?.includes(id)){
   origin=id;
  }else if(act==='accessPlan'&&!park){
   const entry=M.index[ticket.entry],to=s.mode==='plan'?s.to:null;
   dismiss(false);
   push();s.from=entry;s.to=to;plan();return;
  }else return;
  draw();
  // Preserve keyboard focus and the selected button in long lists.
  const active=box.querySelector('[data-act="'+act+'"].active');
  (active?.closest('details')?.querySelector('summary')||active)?.focus();
 }
 return {box,fit,action};
}
W.CPAccess=Object.freeze({create});
})(window,window.CPEvent);
