// A route uses a snapshot of catalog IDs. Selecting a stop does not edit a
// wish, its visit flag or its notes. Only CPLocation owns the live approach.
(function(W){
 'use strict';
 const PAGE=40;
 const EVENT=W.CPEvent?.id??'CP33';
 const nav=W.CPNavUI;
 function create(M,s,ui){
  const {btn,ico,esc,wrap,head,bar,section,preferences,steps,wishes,locating,
         notify,push,resetPage,render,back,overview,frameRoute,showSpot}=ui;
  const loc=locating.view;
  const buttons=html=>'<div class="btnrow">'+html+'</div>';
  const all=()=>wishes.points().filter(p=>p.k!=='external' && p.at);
  const label=h=>h===-1?'全部':h?M.hallname(h):'公共区';
  const warning=t=>t.message?'<p class="tripWarning" role="status">'+esc(t.message)+'</p>':'';
  const current=()=>s.trip;
  const hallOf=p=>p.h||0;
  let pending=null;

  function cancel(){
   pending?.abort();pending=null;
  }
  function dispose(){
   cancel();
   if(!s.trip)return;
   if(loc.on||loc.arrival)locating.stop({quiet:true,forget:true});
   s.trip=null;s.from=s.to=s.route=null;
  }
  function items(t){
   const list=all();
   if(t.transferred){
    // The HTTP and HTTPS wish stores stay independent. This one plan is
    // usable without adding its stops to the receiving user's wish list.
    const ids=new Set(list.map(p=>p.id));
    for(const p of t.transferred)if(!ids.has(p.id))list.push(p);
   }
   return list;
  }
  function reconcile(t){
   const list=items(t),ids=new Set(list.map(p=>p.id));
   for(const id of t.ids)if(!ids.has(id))t.ids.delete(id);
   if(!t.ids.has(t.start))t.start=null;
   if(t.hall!==-1&&!list.some(p=>hallOf(p)===t.hall))t.hall=-1;
   return list;
  }
  function scope(t,list){
   return t.hall===-1?list:list.filter(p=>hallOf(p)===t.hall);
  }
  function open(transferred=null,auto=!transferred){
   if(s.trip)return;
   const places=transferred||all();
   if(!places.length){notify('请先收藏本场的地点。');return}
   push();resetPage('plan');
   s.from=s.to=null;
   s.trip={ids:new Set(places.map(p=>p.id)),start:auto?null:places[0].id,
    transferred,keepOrder:!!transferred,hall:-1,index:0,plan:null,mode:'choose',
    message:'',focus:null,fallback:null,sorting:false};
   compute();
  }
  function choose(message=''){
   const t=current();
   cancel();
   if(loc.on||loc.arrival)locating.stop({quiet:true,forget:true});
   s.from=s.to=s.route=null;
   s.systemOpen=null;s.page=1;s.sheetHeight=0;
   t.fallback=null;t.sorting=false;t.plan=null;t.focus=null;t.mode='choose';t.message=message;
   reconcile(t);render();overview(false);
  }
  function preview(message=''){
   const t=current();
   cancel();
   if(loc.on||loc.arrival)locating.stop({quiet:true,forget:true});
   t.fallback=null;t.sorting=false;
   s.route=t.plan;s.from=t.plan.from;s.to=t.plan.to;
   wishes.rememberTrip(t.plan,!t.start);
   t.mode='preview';t.index=0;t.focus=null;t.message=message;
   s.sheetHeight=0;s.systemOpen=null;s.page=1;
   render();frameRoute(false);
  }
  function abortPlan(){
   const t=current();
   if(t.plan && t.plan.closed===W.HallKit.westFlow.closed()){
    s.preference=t.plan.preference;preview();
   }else choose();
  }
  function goBack(){
   const t=current();
   if(!t)return false;
   if(t.mode==='busy'){abortPlan();return true}
   if(t.mode==='share'){
    t.mode='preview';
    if(t.plan.closed!==W.HallKit.westFlow.closed())compute(true);
    else{render();frameRoute(false)}
    return true;
   }
   if(t.mode==='guide'){preview();return true}
   return false;
  }
  async function compute(ordered=false,origin=null){
   const t=current();
   if(!t)return;
   cancel();
   if(!t.plan)reconcile(t);
   // A shared itinerary keeps the sender's order across gate and preference
   // changes. Editing the actual stops opts back into automatic ordering.
   ordered=ordered||(!origin&&t.keepOrder);
   const places=ordered && t.plan?t.plan.order:Array.from(t.ids,id=>M.index[id]);
   if(!places.length){choose('请选择要去的地点。');return}
   const controller=pending=new AbortController();
   const {signal}=controller,active=loc.guiding;
   if(!active){
    t.mode='busy';t.message='';t.focus=null;s.page=1;s.sheetHeight=0;render();
   }
   try{
    const result=await W.CPTripPlanner.plan(M,places,ordered?places[0].id:t.start,s.preference,{
     ordered,origin,signal,progress(done,total){
      const el=document.getElementById('tripProgress');
      if(el && !signal.aborted)el.textContent=Math.round(done*100/total)+'%';
     }
    });
    if(signal.aborted||t!==current())return;
    pending=null;
    t.sorting=false;
    t.plan=s.route=result;
    if(active && loc.guiding){
     if(origin){
      if(loc.denied||!loc.track?.p){preview('定位已中断，路线已保留。');return}
      const approach=M.nav.route(origin,result.from,s.preference);
      if(!approach){
       preview(M.nav.restricted(origin,result.from)?'当前位置无法进入 '+M.hallname(result.from.h)+'，请调整地点。':'当前位置暂时无法到达首站。');
       return;
      }
      s.from=s.to=result.from;t.fallback=null;
      locating.replan(approach);
      return;
     }
     // Keep the current stop and the live position when time-based access
     // changes. Future legs now all follow the same updated gate rules.
     const live=loc.track.route;
     if(live){
      const leg=M.nav.route(live.from,result.order[t.index],s.preference);
      if(!leg){preview('通行规则已变化，请重新选择地点。');return}
      locating.replan(leg);
     }else update('quality');
    }else preview();
   }catch(error){
    if(signal.aborted||t!==current())return;
    pending=null;
    if(error.code==='restricted'){
     const halls=new Set(places.filter(p=>M.nav.isExitOnly(p.h)).map(p=>p.h));
     choose(halls.size>1?'所选地点涉及多个只出不进的馆，请分开规划。':
      M.hallname(error.hall)+'仅可出馆，请将馆内地点设为起点。');
    }else choose(error.code==='unreachable'?'所选地点之间暂时无法通行，请调整起点或地点。':'路线暂时无法生成，请重新选择。');
   }
  }
  function refresh(){
   const t=current();
   if(!t || t.mode==='choose'||t.mode==='complete'||t.mode==='share'||t.sorting)return;
   compute(t.mode==='guide'||t.mode==='busy'&&!!t.transferred);
  }
  function changed(){
   const t=current();if(!t)return;
   // A planned journey is a snapshot. Only an open selection editor follows
   // changes in another tab. Editing again always uses current saved places.
   if(t.mode==='choose'||(t.mode==='busy'&&!t.plan)){
    const count=t.ids.size;reconcile(t);
    if(t.ids.size!==count){choose('心愿单已更新，请核对所选地点。');return}
    if(t.mode==='choose')render(true);
   }
  }
  function start(){
   const t=current();
   if(!t?.plan||t.mode!=='preview'||!canStart())return;
   if(t.plan.closed!==W.HallKit.westFlow.closed()){compute();return}
   if(loc.upgrade){
    // Transfer fixed IDs only. A URL can open a preview, never start sensors.
    const u=new URL('./',location.href);u.protocol='https:';
    const code=wishes.codec().encodeRoute({kind:t.start?'trip':'auto',ids:t.plan.order.map(p=>p.id),preference:s.preference});
    u.hash='trip='+[s.preference,loc.mode,code].join('&');
    location.assign(u.href);return;
   }
   s.systemOpen=false;s.to=t.plan.from;t.index=0;t.mode='guide';t.focus=null;t.message='';
   const onOrigin=t.start?null:origin=>{
    if(current()!==t||!loc.guiding)return;
    t.fallback=null;t.sorting=true;
    compute(false,origin);
   };
   if(!locating.begin(null,{place:s.to,preference:s.preference,onOrigin}))
    preview('暂时无法定位，路线已保留。');
  }
  function canStart(){return loc.canGuide||loc.mobile&&loc.secure&&loc.geoMissing}
  function restoreLink(){
   if(!loc.secure||!location.hash.startsWith('#trip='))return false;
   try{
    const [pref,mode,code,...rest]=location.hash.slice(6).split('&');
    if(!/^[0-3]$/.test(pref)||!['auto','ios','android'].includes(mode)||rest.length||!code?.startsWith(EVENT+'.'))throw Error();
    // v1.6 links used a list of public IDs. Preserve those fixed first stops.
    const old=code.startsWith(EVENT+'.W1.');
    const entries=old?wishes.codec().decode(code):null;
    if(old&&(!entries.length||entries.some(item=>item.note)))throw Error();
    const route=old?{kind:'trip',ids:entries.map(p=>p.id),preference:Number(pref)}:wishes.codec().decodeRoute(code);
    if(route.kind==='walk'||route.preference!==Number(pref))throw Error();
    if(mode!=='auto')locating.selectSystem(mode,{temporary:true});
    s.preference=Number(pref);
    open(route.ids.map(id=>M.index[id]),route.kind==='auto');
   }catch(_){notify('无法读取心愿路线。')}
   finally{try{W.history.replaceState(null,'',location.pathname+location.search)}catch(_){}}
   return true;
  }
  function reached(){
   const t=current(),track=loc.track;
   if(!t?.plan||!loc.guiding||!track?.near||track.paused||track.holding||pending)return;
   if(t.index+1===t.plan.order.length){locating.arrive();return}
   if(t.plan.closed!==W.HallKit.westFlow.closed()){refresh();return}
   const leg=t.plan.legs[t.index++];
   t.focus=null;
   s.to=leg.to;loc.follow=true;s.page=1;s.sheetHeight=0;
   locating.replan(leg);
  }
  function update(change){
   const t=current();if(!t)return false;
   if(change==='stop'||(loc.guiding&&loc.denied&&(loc.track?.route||t.sorting))){
    preview(loc.denied?'未获定位权限，路线已保留。请在浏览器中允许定位。':'');
    return true;
   }
   if(change==='arrive'){
    t.mode='complete';s.page=1;s.sheetHeight=0;
    render();frameRoute(true);return true;
   }
   if(loc.guiding&&!loc.track?.route){
    const reason=loc.track?.reason;
    if(reason==='restricted'||reason==='unroutable'){
     preview(reason==='restricted'?'当前位置无法进入 '+M.hallname(t.plan.from.h)+'，请调整首站。':'当前位置暂时无法到达起点。');
     return true;
    }
    // The plaza is a map reference only. Never feed a fabricated position
    // into the tracker, the estimated range or the user's position cache.
    const usePlaza=!t.sorting&&(loc.geoMissing||!loc.waiting);
    const changed=usePlaza?t.fallback?.plan!==t.plan:!!t.fallback;
    if(changed)t.fallback=usePlaza?{plan:t.plan,route:M.nav.route(M.hub,t.plan.from,s.preference)}:null;
    if(change!=='heading')render(change!=='begin'&&!changed);
    if(changed)frameRoute(false);
    return true;
   }
   if(t.fallback&&loc.track?.route)t.fallback=null;
   return false;
  }
  function action(act,id){
   if(act==='tripOpen'){open();return}
   const t=current();
   if(!t)return;
   if(act==='tripSpot' && t.plan){
    const point=t.plan.order.find(p=>p.id===id);
    if(!point)return;
    t.focus=id;showSpot(point);
    document.querySelectorAll('.tripStop').forEach(el=>el.classList.toggle('pointed',el.dataset.id===id));
    return;
   }
   if(act==='tripCancel'){back();return}
   if(act==='tripFinish'&&t.mode==='complete'){back();return}
   if(act==='tripEdit'&&t.mode==='preview'){choose();return}
   if(act==='tripShare'&&t.mode==='preview'){
    wishes.rememberTrip(t.plan,!t.start);
    t.mode='share';s.sheetHeight=0;render();return;
   }
   if(act==='tripRetry'&&t.mode==='guide'){locating.retry();return}
   if(t.mode!=='choose')return;
   const list=reconcile(t),visible=scope(t,list);
   if(act==='tripPlan'){compute();return}
   t.message='';
   if(act==='tripHall'){
    t.hall=Number(id);s.page=1;render();return;
   }
   t.keepOrder=false;
   if(act==='tripHere')t.start=null;
   else if(act==='tripClear')t.ids.clear();
   else if(act==='tripAll'){
    const remove=visible.every(p=>t.ids.has(p.id));
    for(const p of visible)remove?t.ids.delete(p.id):t.ids.add(p.id);
   }else if(list.some(p=>p.id===id)){
    if(act==='tripFirst'){t.start=t.start===id?null:id;t.ids.add(id)}
    else if(act==='tripToggle')t.ids.has(id)?t.ids.delete(id):t.ids.add(id);
   }
   if(!t.ids.has(t.start))t.start=null;
   render(true);
  }

  function placeText(p,showNote=false){
   const [name,sub]=wishes.label(p);
   const note=showNote?s.notes[p.id]:'';
   return '<span class="tripName"><b>'+esc(name)+'</b><small>'+esc(sub||label(hallOf(p)))+'</small>'+
    (note?'<em>'+esc(note)+'</em>':'')+'</span>';
  }
  function selectPage(t){
   const list=reconcile(t),visible=scope(t,list),count=t.ids.size;
   const halls=Array.from(new Set(list.map(hallOf))).sort((a,b)=>a-b);
   const tabs=halls.length>1?bar([-1,...halls].map(h=>[String(h),label(h)]),'tripHall',t.hall):'';
   const checked=visible.length&&visible.every(p=>t.ids.has(p.id));
   const selectAll=list.length?btn('tripAll',t.hall===-1?(checked?'取消全选':'全选'):(checked?'取消本区':'全选本区'),'mini'):'';
   const top=head('选择心愿',selectAll);
   s.featured=list.filter(p=>t.ids.has(p.id)).slice(0,80);
   const lead=t.start?'起点 · '+(M.index[t.start].code||M.nav.title(M.index[t.start])):'自动选首站';
   const summary='<div class="tripHint"><b>已选 '+count+' 站</b><span role="status">'+esc(lead)+'</span>'+
    '<button class="mini tripHere" data-act="tripHere" aria-pressed="'+(!t.start)+'" aria-label="以当前位置为起点">'+
    ico(t.start?'center':'check')+(t.start?'用当前位置':'当前位置')+'</button></div>';
   let content='',limit=PAGE*s.page;
   for(const done of [false,true]){
    const group=visible.filter(p=>(s.done[p.id]===true)===done);
    if(!group.length||limit<=0)continue;
    content+=section((done?'已逛':'待逛')+' · '+group.length);
    for(const point of group.slice(0,limit)){
     const id=point.id, on=t.ids.has(id), first=t.start===id, name=M.nav.title(point);
     content+='<div class="tripChoice'+(first?' origin':'')+'">'+
      '<button data-act="tripToggle" data-id="'+esc(id)+'" role="checkbox" aria-checked="'+on+'" aria-label="选择 '+esc(name)+'">'+
        '<span class="tripCheck">'+(on?ico('check'):'')+'</span>'+placeText(point,true)+'</button>'+
      btn('tripFirst',first?'<i></i>起点':'设起点','tripFirst',id,(first?'当前起点，':'设为起点，')+name)+'</div>';
    }
    limit-=group.length;
   }
   if(!list.length)content='<p class="subtitle">本场还没有可规划的心愿。</p>';
   if(visible.length>PAGE*s.page)content+=btn('more','查看更多'+ico('right'),'action');
   return top+tabs+wrap(summary+warning(t)+content)+buttons(
    btn('tripClear','清空选择','gray')+
    '<button class="accent" data-act="tripPlan"'+(!count?' disabled':'')+'>'+ico('path')+'生成路线'+(count?' · '+count+' 站':'')+'</button>');
  }
  function stations(t,begin=0){
   const {order,legs}=t.plan;
   const end=Math.min(order.length,begin+PAGE*s.page);
   let html='<div class="tripList">';
   for(let i=begin;i<end;i++){
    const p=order[i],start=i===0,last=i===order.length-1;
    const desc=start?(t.start?'起点':'首站'):Math.round(legs[i-1].dist)+' 米';
    html+=btn('tripSpot','<span class="tripNum">'+(i+1)+'</span>'+placeText(p)+
     '<small>'+desc+'</small>'+ico('right'),'tripStop'+(start?' origin':last?' destination':'')+
     (t.focus===p.id?' pointed':''),p.id,'第 '+(i+1)+' 站，'+M.nav.title(p)+'，'+desc);
   }
   return html+'</div>'+(end<order.length?btn('more','查看更多'+ico('right'),'action'):'');
  }
  function guidance(t,top,picker){
   const track=loc.track,goal=t.plan.order[t.index],last=t.index===t.plan.order.length-1;
   const badge=t.index===0?(t.start?'起点':'首站'):last?'终点':'第 '+(t.index+1)+' 站';
   const dest='<div class="tripTarget"><span>'+badge+'</span><b>'+esc(M.nav.title(goal))+
    '</b><small>'+(t.index+1)+' / '+t.plan.order.length+' 站</small></div>';
   let content=dest;
   if(track?.route){
    content+='<div class="summary"><small>本站剩余</small><strong>—</strong><small>米</small><span></span>'+
     btn('navForce',ico('refresh')+'强制校准','mini navForce')+'</div>'+
     '<div class="navNextLine"><div id="navNext"></div><div id="navCaution" role="status" hidden>'+ico('info')+
     '定位不稳，请留意路标</div>'+btn('navArrive',last?'确认到达':'到站，去下一站','mini')+'</div>'+
     steps(track.route);
    if(!last)content+=section('后续站点')+stations(t,t.index+1);
   }else if(t.fallback){
    const r=t.fallback.route;
    const reason=loc.denied?'未获定位权限':loc.geoMissing?'浏览器未提供定位':track?.reason==='outside'?'位置在场馆外':'暂时无法定位';
    const plaza=M.hallname(0);
    const hint=r?reason+'，默认从'+plaza+'出发。':M.nav.restricted(M.hub,t.plan.from)?
     plaza+'无法逆行进入 '+M.hallname(t.plan.from.h)+'，请核对首站。':'从'+plaza+'暂时无法到达首站。';
    content+='<div class="tripWaiting tripFallback" role="status"><span>'+esc(hint)+'</span>'+
     btn('tripRetry','重新定位','mini')+'</div>';
    if(r)content+='<div class="summary"><small>参考距离</small><strong>'+Math.round(r.dist)+
     '</strong><small>米</small><span>约 '+r.minutes+' 分钟</span></div>'+steps(r);
    if(!last)content+=section('后续站点')+stations(t,1);
   }else{
    const status=t.sorting?'正在按当前位置安排首站':t.start?'正在定位，将先前往起点':'正在获取当前位置';
    if(!t.start)content='';
    content+='<div class="tripWaiting" role="status">'+status+'</div>';
    if(t.start&&!last)content+=stations(t,1);
   }
   const actions=t.fallback?btn('overview','全程','gray')+btn('navStop','结束导航','accent'):nav.footer(s,btn,ico);
   return top+wrap(picker+content)+buttons(actions);
  }
  function page(){
   const t=current();
   if(t.mode==='share')return wishes.routePage();
   if(t.mode==='choose')return selectPage(t);
   if(t.mode==='busy')return head('心愿路线')+wrap('<div class="tripBusy" role="status">'+ico('path')+
    '<b>正在规划 '+t.ids.size+' 个地点</b><span id="tripProgress">0%</span></div>')+buttons(btn('tripCancel','取消','gray'));
   const plan=t.plan,count=plan.order.length;
   if(t.mode==='complete'){
    return head('心愿路线')+wrap('<div class="navArrived" role="status">已完成 '+count+' 站心愿路线</div>'+stations(t))+
     buttons(btn('overview','全程','gray')+btn('tripFinish','完成','accent'));
   }
   const expanded=s.systemOpen??!loc.mobile;
   const state=loc.guiding?'<span id="navState" role="status" data-signal="'+loc.signal+'">'+nav.signalName(loc)+'</span>':'';
   const top=head(loc.guiding?'正在导航':'心愿路线 · '+count+' 站',
    (loc.guiding?state:wishes.routeKey())+nav.systemButton(loc,expanded,ico));
   const picker=nav.systemPicker(loc,expanded);
   if(loc.guiding)return guidance(t,top,picker);
   const summary=count===1?'':'<div class="summary"><strong>'+Math.round(plan.dist)+'</strong><small>米</small>'+
    '<span>约 '+plan.minutes+' 分钟</span></div>';
   const hint=count===1?'开始导航后，从当前位置前往所选地点。':t.start?'预览只计站间距离，开始导航后先去指定起点。':
    '从当前位置出发，开始导航时自动安排首站。';
   const startButton=canStart()?btn('navStart',ico('go')+(loc.upgrade?'用 HTTPS 导航':'开始导航'),'accent'):'';
   return top+wrap(picker+summary+preferences(s)+warning(t)+'<p class="tripNote">'+hint+'</p>'+stations(t))+
    buttons(btn('tripEdit','调整地点','gray')+btn('overview','全程','gray')+startButton);
  }
  return {action,update,changed,restoreLink,goBack,dispose,start,reached,refresh,page,preview,open};
 }
 W.CPTrip={create};
})(window);
