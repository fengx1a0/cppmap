(function(M){
'use strict';
var root=document.getElementById('app'),wanted=false,active=false,physicalW=0;
var controls=document.querySelectorAll('.screenKey');
function point(x,y){return active?[y,physicalW-x]:[x,y]}
// The WebView may dispatch native scrolling along the device axis even
// inside a rotated panel. Remap only scrollable lists, leaving the canvases,
// text fields and other controls to their existing handlers.
var panel=root,swipe=null,coast=0;
function release(){
 swipe=null;
 if(coast)cancelAnimationFrame(coast);
 coast=0
}
panel.addEventListener('touchstart',function(e){
 release();
 if(!active||e.touches.length!==1||e.target.closest('input,textarea'))return;
 var el=e.target.closest('#panel .scroller,#panel .filterbar,.accessScroll');
 if(!el)return;
 var across=el.classList.contains('filterbar'),a=across?'clientY':'clientX';
 if(across?el.scrollWidth<=el.clientWidth:el.scrollHeight<=el.clientHeight)return;
 swipe={el:el,axis:a,dir:across?-1:1,field:across?'scrollLeft':'scrollTop',pos:e.touches[0][a],time:e.timeStamp,speed:0,moved:false}
},{passive:true});
panel.addEventListener('touchmove',function(e){
 if(!swipe||!active)return;
 if(e.touches.length!==1){release();return}
 var t=swipe,p=e.touches[0][t.axis],delta=(p-t.pos)*t.dir;
 if(!t.moved&&Math.abs(delta)<5)return;
 if(e.cancelable)e.preventDefault();
 t.el[t.field]+=delta;t.moved=true;
 t.speed=.38*t.speed+.62*delta/Math.max(12,e.timeStamp-t.time);
 t.time=e.timeStamp;t.pos=p
},{passive:false});
panel.addEventListener('touchend',function(e){
 var t=swipe;swipe=null;
 if(!t||!t.moved)return;
 if(e.cancelable)e.preventDefault();
 if(e.timeStamp-t.time>84||Math.abs(t.speed)<.11)return;
 var then=performance.now();
 function glide(now){
  coast=0;if(!active||!t.el.isConnected)return;
  var dt=Math.min(40,Math.max(1,now-then)),start=t.el[t.field];then=now;
  t.speed*=Math.exp(-dt/145);t.el[t.field]+=t.speed*dt;
  if(start!==t.el[t.field]&&Math.abs(t.speed)>.04)coast=requestAnimationFrame(glide)
 }
 coast=requestAnimationFrame(glide)
},{passive:false});
panel.addEventListener('touchcancel',release,{passive:true});
// Keep the canvas coordinate system independent of the keyboard. Its only
// floating dependency is the visible rectangle available to the active card.
let physicalH=0, lockUntil=0;
const probe=document.createElement('div');
probe.style.cssText='position:fixed;visibility:hidden;pointer-events:none;inset:0;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
document.body.appendChild(probe);
function editing(){
 const e=document.activeElement;
 return !!(e&&e.matches('input,textarea')&&!e.readOnly);
}
function sync(){
 const vw=window.visualViewport, w=Math.round(innerWidth), h=Math.round(innerHeight);
 const typing=editing(), lock=typing||Date.now()<lockUntil;
 const changedWidth=Math.abs(physicalW-w)>2;
 const resize=!physicalH||changedWidth||(!lock&&Math.abs(physicalH-h)>2);
 if(resize){
  if(physicalW&&changedWidth)wanted=false;
  physicalW=w;physicalH=h;
 }
 const tall=physicalH>physicalW,turn=wanted&&tall,changed=turn!==active||resize;
 if(changed){
  release();active=turn;
  root.classList.toggle('sideways',turn);
  root.style.width=(turn?physicalH:physicalW)+'px';
  root.style.height=(turn?physicalW:physicalH)+'px';
  for(const b of controls){
   const label=turn?'竖屏':'横屏';
   b.hidden=!tall;
   b.setAttribute('aria-label','切换到'+label);
   b.setAttribute('aria-pressed',String(turn));
   b.lastElementChild.textContent=label;
  }
 }
 const top=vw?Math.max(0,Math.round(vw.offsetTop)):0, left=vw?Math.max(0,Math.round(vw.offsetLeft)):0;
 const vh=Math.min(physicalH-top,h,Math.round(vw?vw.height:h));
 const wi=Math.min(physicalW-left,w,Math.round(vw?vw.width:w));
 const ime=Math.max(0,physicalH-top-vh);
 const keyboard=lock&&(physicalH-vh>60||physicalW-wi>60);
 root.classList.toggle('keyboard',keyboard);
 root.classList.toggle('compact',keyboard&&(turn?wi:vh)<315);
 const props={'ime':turn?left:ime,'ime-top':turn?physicalW-wi-left:top,'ime-left':turn?top:left,'usable':turn?wi:vh,'usable-width':turn?vh:wi};
 for(const k in props)root.style.setProperty('--'+k,props[k]+'px');
 if(typing&&keyboard){
  const field=document.activeElement,sc=field.closest('.scroller');
  if(sc){
   const a=field.getBoundingClientRect(),b=sc.getBoundingClientRect();
   const delta=turn?(a.left<b.left?b.left-a.left:a.right>b.right?b.right-a.right:0):(a.top<b.top?a.top-b.top:a.bottom>b.bottom?a.bottom-b.bottom:0);
   if(delta)sc.scrollTop+=delta;
  }
 }
 return changed;
}
function insets(){
 const styles=getComputedStyle(probe), pad=name=>parseFloat(styles['padding'+name])||0;
 const a={left:pad('Left'),right:pad('Right'),top:pad('Top'),bottom:pad('Bottom')};
 return active?{left:a.top,right:a.bottom,top:a.right,bottom:a.left}:a;
}
M.screen={point,sync,insets,editing,get rotation(){return active?90:0},toggle(){wanted=!active},lock(){lockUntil=Date.now()+530}};
})(window.MapCP);

(function(M,K){
'use strict';
const $=id=>document.getElementById(id),body=$('app'),panel=$('panel'),overlay=$('overlay'),ctx=overlay.getContext('2d'),search=$('search'),page=$('page'),ui=M.ui;
const pi=Math.PI,clamp=(n,l,h)=>Math.max(l,Math.min(h,n)),lerp=(a,b,k)=>a+(b-a)*k;
function reduceAngle(n){return Math.atan2(Math.sin(n),Math.cos(n))}
const v=new M.MapView(0,0,.98,0);
let loaded=false,frame=0,tween=null,labels=[],history=[],wantFit=true,dragging=false,normalDpr=1,tt=0;
let markerFrame=false,patch=null;
let bounds={top:0,bottom:0,left:0,right:0};
const s={mode:'home',tab:'halls',sel:null,query:'',choosing:'',filter:'entry',sealHall:0,expoHall:0,searchHall:0,searchKind:'',wcGender:'',wcAccess:false,featured:null,fav:[],from:null,to:null,route:null,originStatus:'',preference:0,mobile:false,open:false,page:1,fold:false,sheetHeight:0,wishHall:-1,done:Object.create(null),notes:Object.create(null),cpp:Object.create(null),
 // The plaza is a reference for a failed lookup only. Keep the actual
 // origin empty so a retry, a new destination or a live fix can replace it.
 get defaultOrigin(){
  return !this.trip&&!this.from&&this.to&&['denied','outside','weak','timeout','missing','unavailable'].includes(this.originStatus)?M.hub:null;
 }
};
function notify(msg,calibration=false){
 $('toaster').classList.toggle('calibration',calibration===true);
 clearTimeout(tt);$('toaster').textContent=msg;$('toaster').hidden=false;
 tt=setTimeout(()=>{$('toaster').hidden=true},2800);
}
function onChange({data}){
 // Do not replace a form or overwrite uncommitted text when a sync finishes.
 if(!loaded||s.mode==='wishEdit'||s.mode==='search')return;
 if(s.trip){if(data)trips.changed();return}
 if((s.mode==='home'&&s.tab==='save')||(data&&s.mode==='detail')||s.mode==='about')render(true);
}
const store=window.CPRecords.create(M,s,{notify,onChange});
const wishes=ui.createWishes(s,{notify,push,resetPage,render,back,overview,goTo,store,
 importRoute(route,places){
  // Return to the existing wish list before opening the preview. Neither
  // kind of code grants sensor permission or changes the recipient's wishes.
  back();
  s.preference=route.preference;
  if(route.kind!=='walk'){trips.open(places,route.kind==='auto');return}
  push();
  s.from=places.length===2?places[0]:null;
  s.to=places[places.length-1];
  plan();
 }});

// GPS and motion are opt-in. Never put their transient origin in history,
// the search index or the record store.
const locating=window.CPLocation.create(M,K,locationUpdate);
const loc=s.loc=locating.view;
const navUi=window.CPNavUI;
const trips=ui.createTrip(s,{locating,notify,push,resetPage,render,back,overview,frameRoute,
 focusSearch(){search.focus({preventScroll:true})},
 commitWalk(){
  // The accepted trip replaces the old walk. Back returns to its source.
  if(history[history.length-1]?.mode==='plan')history.pop();
 },
 showSpot(point){
  stopTween();
  setView(point.at[0],point.at[1],clamp(v.vw/30,5,18),0,true);
 }});
const north=window.CPGeo.bearing(0)*pi/180;
let followed=false,plazaShown=false;
const position=p=>p?.k==='position';
function activeRoute(){return loc.guiding&&(loc.track?.route||s.trip?.fallback?.route)||s.route}
function centerMarker(animate,forceZoom){
 const t=loc.track;
 if(!t?.p||!loc.on||!loc.follow||dragging)return;
 wantFit=false;
 const k=forceZoom?clamp(Math.min(v.vw/62,v.vh/48),2.5,8):v.k;
 setView(t.p[0],t.p[1],k,v.r,animate);
 followed=true;
}
function centerPlaza(reason){
 plazaShown=true;
 focus(M.hub,true);
 const why={denied:'未获定位权限',missing:'浏览器未提供定位',outside:'当前位置在场馆外',weak:'定位精度不足'};
 notify((why[reason]||'暂时无法定位')+'，地图已居中到中央广场。');
}
function locationControls(){
 const key=$('locate'),out=$('locateReadout'),label=$('locationText'),direction=$('navCompass');
 const active=loc.on&&!loc.guiding;
 const folded=s.fold||panel.classList.contains('gripOnly');
 key.hidden=!loc.mobile||!loc.secure||loc.guiding||loc.arrival||s.mode!=='home'||(s.open&&!active);
 key.classList.toggle('finding',active);
 key.setAttribute('aria-pressed',String(active));
 key.setAttribute('aria-label',active?'停止定位':'定位到我的位置');
 body.classList.toggle('locating',active);
 const range=$('navRange');
 const caption=loc.guiding&&!folded?navUi.rangeText(loc):'';
 range.hidden=!caption;
 if(range.textContent!==caption)range.textContent=caption;
 if(caption){
  const t=loc.track,heading=navUi.directionLabel(loc);
  range.classList.toggle('estimated',!loc.hasSignal||t.lost||!!t.holding);
  range.setAttribute('aria-label',caption+(heading?' · '+heading:''));
 }
 out.hidden=!active&&!(loc.guiding&&folded);
 if(loc.guiding&&folded)out.dataset.signal=loc.signal;
 else delete out.dataset.signal;
 direction.hidden=!active||!loc.canOrient||!loc.track?.p||loc.track.paused;
 if(!out.hidden){
  if(!direction.hidden){
   direction.setAttribute('aria-pressed',String(loc.compass==='on'));
   const text={off:'看朝向',asking:'取消',denied:'重试',on:'关闭朝向'}[loc.compass];
   if(direction.textContent!==text)direction.textContent=text;
  }
  const message=navUi.readout(loc);
  if(label.textContent!==message)label.textContent=message;
 }
}
function locationUpdate(change){
 if(!loaded)return;
 const t=loc.track;
 if(s.trip){
  if(change==='begin'||change==='stop'){
   followed=false;s.sheetHeight=0;
   $('toaster').hidden=true;
  }
  if(trips.update(change))return;
 }
 if(s.defaultOrigin&&loc.guiding){
  if(loc.denied||loc.geoMissing||['restricted','unroutable'].includes(t?.reason)){
   plan({status:loc.denied?'denied':loc.geoMissing?'missing':'unavailable'});
   return;
  }
  if(!t?.route){
   if(change==='begin'){followed=false;s.sheetHeight=0;$('toaster').hidden=true}
   if(change!=='heading')render(change!=='begin');
   return;
  }
  // The destination-only lookup produced its first reliable live route.
  // Preferences may have changed while the phone was finding a signal.
  s.from=t.route.from;s.route=t.route;s.originStatus='';
  if(t.route.preference!==s.preference){adjustRoute();return}
 }
 // Revoking permission must also discard any plan computed from that fix.
 if((change==='stop'||(loc.guiding&&loc.denied))&&s.mode==='plan'&&(position(s.from)||position(s.to))){
  if(loc.guiding)locating.stop({quiet:true,forget:true});
  if(position(s.from))s.from=null;
  if(position(s.to))s.to=null;
  followed=false;
  plan({status:loc.denied?'denied':'idle'});
  return;
 }
 if(change==='denied'||change==='missing'){
  locationControls();
  if(s.mode==='home')centerPlaza(change);
  invalidate();return;
 }
 if(change==='stop'||change==='arrive'){
  followed=false;
  s.sheetHeight=0;
  render();
  if(loc.arrival&&s.to)focus(s.to,true);
  else if(s.mode==='plan'&&s.route)frameRoute(true);
  return;
 }
 if(change==='begin'){
  followed=plazaShown=false;s.sheetHeight=0;
  $('toaster').hidden=true;
  if(loc.guiding)render();
 }else if(change==='route'&&loc.guiding)render(!s.trip);
 if(change!=='heading'){
  locationControls();
  if(s.mode==='home'&&loc.on&&loc.follow&&!loc.waiting&&!t?.p&&!followed&&!plazaShown&&!dragging)
   centerPlaza(t?.reason);
  if(loc.guiding&&t){
   const before=panel.offsetHeight;
   navUi.update(s);
   const origin=page.querySelector('[data-act="from"] b');
   if(origin&&t.p&&(!t.paused||t.holding)){
    const text=(t.holding?'上次位置 · ':'当前位置 · ')+M.nav.location(...t.p);
    if(origin.textContent!==text)origin.textContent=text;
   }
   if(before!==panel.offsetHeight)layout();
  }
  if(t?.p&&loc.follow&&(!t.paused||!followed)){
   if(change==='fix'||change==='step'||change==='route'||change==='begin'||change==='resume')
    centerMarker(!followed,!followed);
  }
 }
 invalidate(change==='heading');
}
function stopFollowing(){
 if(loc.on)loc.follow=false;
}
// Only public IDs may leave this page. The special value asks the HTTPS
// page to offer a fresh lookup, never to request permission on page load.
function upgradeRoute(){
 if(!loc.upgrade||s.mode!=='plan'||!s.to?.id||position(s.from))return;
 const u=new URL('./',window.location.href);
 u.protocol='https:';
 const fields=[s.from?.id||'@here',s.to.id,s.preference];
 if(loc.mode!=='auto')fields.push(loc.mode);
 u.hash='walk='+fields.map(encodeURIComponent).join('&');
 window.location.assign(u.href);
}
function startGuidance(){
 if(s.trip){trips.start();return}
 if(!loc.canGuide||s.mode!=='plan'||!s.route)return;
 if(loc.upgrade){upgradeRoute();return}
 s.systemOpen=false;
 // Never seed motion tracking with the fallback route or a cached point.
 if(s.defaultOrigin)locating.begin(null,{place:s.to,preference:s.preference,ordinary:true});
 else locating.begin(s.route);
}
function restorePlanLink(){
 if(trips.restoreLink())return;
 if(!loc.secure||!location.hash.startsWith('#walk='))return;
 try{
  const [a,b,p,mode]=location.hash.slice(6).split('&').map(decodeURIComponent);
  if((a==='@here'||M.index[a]?.id===a)&&b&&M.index[b]?.id===b&&/^[0-3]$/.test(p)){
   if((mode==='ios'||mode==='android')&&mode!==loc.mode)locating.selectSystem(mode,{temporary:true});
   push();s.from=a==='@here'?null:M.index[a];s.to=M.index[b];s.preference=Number(p);plan();
  }
 }catch(_){}finally{
  try{window.history.replaceState(null,'',location.pathname+location.search)}catch(_){}
 }
}
function changeSystem(id){
 if(s.mode!=='plan'&&s.mode!=='about')return;
 const guiding=loc.guiding;
 if(!locating.selectSystem(id))return;
 s.systemOpen=!loc.mobile;
 const stopped=guiding&&!loc.guiding;
 if(stopped&&s.trip){trips.preview('已停止导航，保留心愿路线。');return}
 if(stopped){followed=false;s.sheetHeight=0}
 render(s.mode==='about');
 if(stopped){frameRoute(false);notify('已停止导航，保留步行路线。')}
 else if(loc.temporary)notify('无法保存系统选择，仅本页生效。');
 else if(s.mode==='plan'&&!loc.guiding&&s.route)frameRoute(false);
}
function adjustRoute(){
 if(s.trip){trips.refresh();return}
 // Preference toggles during a pending lookup must not restart permissions.
 if(s.defaultOrigin){showPlan();return}
 if(!s.from){wishes.rememberWalk();render(true);return}
 if(!loc.guiding){plan();return}
 const route=M.nav.route(s.from,s.to,s.preference);
 if(!route){locating.stop({quiet:true});plan();return}
 s.route=route;wishes.rememberWalk();locating.replan(route);
}

function sheetLimit(h){
 var min=28+bounds.bottom;
 return clamp(Math.round(h),min,Math.max(min,body.clientHeight-bounds.top-72))
}
function refreshSheet(){
 layout();
 if(wantFit)overview(false);
 else invalidate()
}
function toggleSheet(){
 if(!s.mobile)return;
 if(s.mode==='home'){
  var closed=s.sheetHeight&&s.sheetHeight<=bounds.bottom+70;
  s.sheetHeight=0;s.open=!closed&&!s.open
 }else s.sheetHeight=panel.offsetHeight>bounds.bottom+70?sheetLimit(0):0;
 refreshSheet()
}
function bindSheet(grip,pt){
 var drag=null,frame=0,skipUntil=0;
 grip.setAttribute('aria-label','上下拖动调整面板高度，点击展开或收起');
 // After a resize, the same screen point may now be a different button.
 grip.addEventListener('touchend',function(e){if(e.cancelable)e.preventDefault()},{passive:false});
 function flush(){
  frame=0;
  if(!drag||drag.mode!==s.mode||!s.mobile)return;
  s.sheetHeight=sheetLimit(drag.height+drag.start-drag.y);
  refreshSheet()
 }
 function start(e,id,p){
  if(drag)return;
  skipUntil=0;
  if(!s.mobile||s.mode==='search'||s.mode==='wishEdit'||e.button>0||!e.target.closest('#grip,.pagehead,#tabs')||e.target.closest('.pagehead button,input,a'))return;
  var y=pt(p)[1];
  drag={id:id,start:y,y:y,height:panel.offsetHeight,mode:s.mode,moved:false,handle:grip.contains(e.target)};
  if(e.pointerId!=null&&e.target.setPointerCapture)e.target.setPointerCapture(id)
 }
 function move(e,id,p){
  if(!drag||id!==drag.id)return;
  drag.y=pt(p)[1];
  if(!drag.moved&&Math.abs(drag.start-drag.y)<5)return;
  drag.moved=true;
  if(e.cancelable)e.preventDefault();
  if(!frame)frame=requestAnimationFrame(flush)
 }
 function end(id,p){
  if(!drag||drag.id!==id)return;
  if(frame)cancelAnimationFrame(frame);
  if(drag.moved){
   if(p)drag.y=pt(p)[1];
   flush();skipUntil=Date.now()+450
  }else if(p&&drag.handle&&drag.mode===s.mode&&Math.abs(pt(p)[1]-drag.start)<5){
   // A touch immediately after a swipe may have no synthesized click.
   skipUntil=Date.now()+450;
   toggleSheet()
  }
  drag=null
 }
 panel.addEventListener('click',function(e){
  if(e.detail&&Date.now()<skipUntil){
   e.preventDefault();e.stopPropagation();skipUntil=0
  }
 },true);
 if(window.PointerEvent){
  panel.addEventListener('pointerdown',function(e){start(e,e.pointerId,e)});
  panel.addEventListener('pointermove',function(e){move(e,e.pointerId,e)});
  ['pointerup','pointercancel','lostpointercapture'].forEach(function(n){
   panel.addEventListener(n,function(e){end(e.pointerId,n==='pointerup'?e:null)})
  })
 }else{
  ['touchstart','touchmove','touchend','touchcancel'].forEach(function(n){
   panel.addEventListener(n,function(e){
    for(var i=0;i<e.changedTouches.length;i++){
     var p=e.changedTouches[i];
     if(n==='touchstart')start(e,p.identifier,p);
     else if(n==='touchmove')move(e,p.identifier,p);
     else end(p.identifier,n==='touchend'?p:null)
    }
   },{passive:false})
  })
 }
 window.addEventListener('blur',function(){if(drag)end(drag.id)})
}
function layout(){
 const resized=M.screen.sync();
 if(resized){
  if(locating.screenChanged()&&loc.guiding)navUi.update(s);
  touches=Object.create(null);gesture=null;dragging=false;overlay.classList.remove('panning','hot');
 }
 bounds=M.screen.insets();
 const w=body.clientWidth,h=body.clientHeight,m=w<=540||(w<=760&&h>=491);
 const typing=s.mode==='search'||s.mode==='wishEdit';
 const clean=body.classList.contains('clean');
 s.mobile=m;
 body.classList.toggle('phone',m);
 body.classList.toggle('landscape',!m);
 body.classList.toggle('shortWish',h<500&&s.tab==='save'&&s.mode==='home');
 body.classList.toggle('tinyWish',w<365);
 if(m)s.fold=false;
 const custom=m&&!!s.sheetHeight&&!typing;
 const height=custom?sheetLimit(s.sheetHeight):0;
 if(custom&&s.mode==='home')s.open=height>bounds.bottom+126;
 const style=body.style;
 for(const k in bounds)style.setProperty('--'+k,bounds[k]+'px');
 const shape=s.mode==='home'?(s.open?'extended':'peek'):s.mode==='search'?'query':s.mode==='detail'&&s.sel&&s.sel.k!=='hall'?'half':s.mode==='about'||s.mode==='wishEdit'?'extended':'slim';
 panel.className='card '+shape+(s.fold?' folded':'')+(s.mode==='plan'?' planning':'')+(s.mode==='wishEdit'?' editing':'');
 panel.classList.toggle('bottomSheet',m);
 panel.classList.toggle('navigating',loc.guiding);
 panel.classList.toggle('tripCard',!!s.trip);
 panel.classList.toggle('tripSelecting',s.trip?.mode==='choose');
 panel.classList.toggle('freeSheet',custom);
 panel.classList.toggle('gripOnly',custom&&height<=bounds.bottom+28);
 panel.style.height=custom?height+'px':'';
 body.classList.toggle('hideBrand',m&&typing);
 body.classList.toggle('hasJourney',s.mode==='plan'&&!!s.route);
 $('fold').setAttribute('aria-label',s.fold?'展开导航':'收起列表');
 $('tabs').hidden=s.mode!=='home';
 $('lookup').hidden=s.mode!=='home'&&s.mode!=='search';
 $('plan').hidden=s.mode==='search';
 $('floatInfo').hidden=!m||s.mode!=='home'||s.open;
 $('floatInfo').classList.toggle('pickSystem',!loc.mobile);
 $('floatInfo').setAttribute('aria-label',loc.mobile?'地图说明':'地图说明，选择手机系统');
 body.classList.toggle('unknownSystem',!loc.mobile);
 $('grip').hidden=typing;
 locationControls();
 let {left,right,top,bottom}=bounds,ph=panel.offsetHeight,offset=0,lift=0;
 if(!clean){
  if(!m){
   offset=s.fold?29:panel.offsetLeft+panel.offsetWidth-left+10;
   left+=offset;right+=62;top+=10;bottom+=h>490?54:18;
  }else{
   lift=ph;bottom=Math.max(bottom,lift);top+=h>440?60:5;
   if(h>560&&s.mode==='home'&&!s.open)bottom+=18;
  }
 }
 style.setProperty('--offset',offset+'px');style.setProperty('--lift',lift+'px');
 const room=h-(m?ph:bounds.bottom)-bounds.top;
 body.classList.toggle('opened',m&&!clean&&(typing||room<148||((custom||s.mode==='about'||s.mode==='home'&&s.open)&&room<246)));
 body.classList.toggle('tight',room<314);
 body.classList.toggle('brief',room<212);
 s.mapBottom=h-(m?ph:bounds.bottom);
 if(typing&&!resized&&v.w===w&&v.h===h&&
    (s.mode==='search'||M.screen.editing()||body.classList.contains('keyboard')))return;
 v.w=w;v.h=h;v.vw=Math.max(w-left-right,100);v.vh=Math.max(h-top-bottom,66);
 v.cx=left+v.vw/2;v.cy=top+v.vh/2;
 normalDpr=Math.min(window.devicePixelRatio||1,3,Math.sqrt(4200000/Math.max(w*h,1)));
 const bw=Math.round(w*normalDpr),bh=Math.round(h*normalDpr);
 if(overlay.width!==bw||overlay.height!==bh){overlay.width=bw;overlay.height=bh}
 v.rescale();
}
function fullK(){
 return Math.max(.15,Math.min((v.vw-(s.mobile?12:28))/724,(v.vh-(s.mobile?20:24))/723));
}
function resize(){
 const oldW=v.vw,oldH=v.vh;
 layout();if(!accessBox.hidden)accessFit();
 if(s.mode==='search'||s.mode==='wishEdit'){invalidate();return}

 // A delayed keyboard dismissal can arrive after a compass tap or a pinch.
 // Do not undo the chosen angle or zoom when the map area did not change.
 if(loc.on&&oldW===v.vw&&oldH===v.vh){invalidate();return}
 if(loc.on&&loc.follow&&loc.track?.p)centerMarker(false,false);
 else if(wantFit)overview(false);
 else if(s.mode==='plan'&&s.route)frameRoute(false);
 else if(s.mode==='detail'&&s.sel&&!dragging)focus(s.sel,false);
 else{v.k=clamp(v.k,fullK()*.67,77);v.rescale();invalidate()}
}
function invalidate(markerOnly=false){
 if(!loaded||document.hidden)return;
 if(!frame){markerFrame=markerOnly===true;frame=requestAnimationFrame(paint)}
 else if(markerOnly!==true)markerFrame=false;
}
function setView(x,y,k,r,anim){
 var kk=clamp(k,.17,77),rate=reduceAngle(r-v.r);
 if(!anim||!loaded||matchMedia('(prefers-reduced-motion: reduce)').matches){
  tween=null;v.x=x;v.y=y;v.k=kk;v.r=reduceAngle(r);v.rescale()
 }else tween={start:performance.now(),len:Math.abs(Math.log(kk/v.k))>1?466:335,x:v.x,y:v.y,k:v.k,r:v.r,X:x,Y:y,K:kk,R:v.r+rate};
 invalidate()
}
function overview(anim){
 wantFit=true;setView(0,0,fullK(),0,anim)
}
function fitPoints(arr,angle,gap,max,anim,rightInset=0){
 var lx=1e8,hx=-1e8,ly=1e8,hy=-1e8,c=Math.cos(angle),si=Math.sin(angle);
 arr.forEach(function(p){
  var x=p[0]*c-p[1]*si,y=p[0]*si+p[1]*c;lx=Math.min(lx,x);hx=Math.max(hx,x);ly=Math.min(ly,y);hy=Math.max(hy,y)
 });
 var w=Math.max(84,v.vw-gap-rightInset),h=Math.max(80,v.vh-gap);
 var k=Math.min(w/Math.max(1,hx-lx),h/Math.max(1,(hy-ly)),max||23);
 var u=(lx+hx)/2+rightInset/(2*k),t=(hy+ly)/2;
 wantFit=false;setView(u*c+t*si,-u*si+t*c,k,angle,anim)
}
function focus(p,anim){
 var o=M.H[p.h],x=p.p[0],y=p.p[1],wide=v.vw>=v.vh*1.05;
 var r=o?-o.a:0,sc=5.6;wantFit=false;
 if(p.k==='hall'){
  var list=o.poly.map(function(q){return M.world(p.h,q[0],q[1])});
  if(!wide)r-=pi/2;
  fitPoints(list,r,s.mobile?41:72,9,anim);return
 }
 if(p.members){
  fitPoints(p.members.map(function(q){return q.p}),r,s.mobile?94:120,21,anim);return
 }
 if(p.k==='booth')sc=clamp(Math.min(v.vw/20,v.vh/14),16,32);
 else if(p.k==='creator')sc=16;
 else if(p.w)sc=clamp(Math.min(v.vw/(p.w*2.4+10),v.vh/(p.d*2+12)),5.3,17);
 else if(p.k==='center'){sc=clamp(Math.min(v.vw/215,v.vh/175),1.82,6)}
 else if(p.k==='entry'||p.k==='leave'||p.k==='road'||p.k==='medical'){sc=clamp(Math.min(v.vw/136,v.vh/115),2.02,4.5);r=0}
 setView(x,y,sc,r,anim)
}
function frameRoute(anim){
 const route=activeRoute();
 if(!route)return;
 if(s.trip?.plan){
  const {plan,index}=s.trip;
  let points=plan.points;
  if(loc.guiding && (loc.track?.route||s.trip.fallback?.route)){
   points=route.points.slice();
   for(const leg of plan.legs.slice(index))for(const p of leg.points)points.push(p);
  }
  if(points.length===1){wantFit=false;setView(...points[0].slice(0,2),9,0,anim);return}
  fitPoints(points,0,s.mobile?102:178,14,anim,s.mobile?18:0);
  return;
 }
 // A portrait route needs room for the pin radius beyond the zoom rail.
 // Leave vertical scale and the original left margin unchanged.
 fitPoints(route.points,0,s.mobile?100:178,14,anim,s.mobile?18:0)
}
function stopTween(){tween=null;wantFit=false;stopFollowing()}
function zoom(t,x,y){
 stopTween();var p=v.ground(x,y);
 v.k=clamp(v.k*t,Math.max(.15,fullK()*.68),77);
 var q=v.ground(x,y);v.x+=p[0]-q[0];v.y+=p[1]-q[1];limit();invalidate()
}
function limit(){v.x=clamp(v.x,-405,405);v.y=clamp(v.y,-402,402);v.r=reduceAngle(v.r);v.rescale()}
function animate(ts){
 if(!tween)return;
 var t=tween,u=clamp((ts-t.start)/t.len,0,1),z=1-Math.pow(1-u,3);
 v.x=lerp(t.x,t.X,z);v.y=lerp(t.y,t.Y,z);v.k=t.k*Math.pow(t.K/t.k,z);v.r=lerp(t.r,t.R,z);
 if(u>=1){tween=null;v.r=reduceAngle(v.r)}
 v.rescale()
}
function stat(){
 $('compass').firstElementChild.style.transform='rotate('+(v.r+north)+'rad)';
 var n=[.5,1,2,5,10,20,25,50,100,200,500],m=1;
 n.forEach(function(f){if(f*v.k<=(s.mobile?70:90))m=f});
 $('scale').firstElementChild.textContent=m+' m';$('scale').lastElementChild.style.width=Math.round(m*v.k)+'px'
}
// Compass updates can arrive much faster than footsteps. Keep just the
// background under the arrow so a turn need not redraw the venue and labels.
function saveMarkerArea(){
 const t=loc.track;
 if(!loc.on||!loc.orientation||!t?.p||t.paused||tween||!v.visible(t.p,28)){
  patch=null;return;
 }
 const [x,y]=v.at(t.p),size=Math.ceil(64*normalDpr);
 if(!patch||patch.tile.width!==size){
  const tile=document.createElement('canvas');
  tile.width=tile.height=size;
  const background=tile.getContext('2d');
  if(!background){patch=null;return}
  patch={tile,background};
 }
 const l=patch.x=Math.round(normalDpr*x-size/2),u=patch.y=Math.round(normalDpr*y-size/2);
 patch.background.clearRect(0,0,size,size);
 patch.background.drawImage(overlay,l,u,size,size,0,0,size,size);
}
function paint(ts){
 frame=0;if(document.hidden||!loaded)return;
 if(markerFrame&&patch&&!tween){
  const {x,y,tile}=patch;
  ctx.save();ctx.setTransform(1,0,0,1,0,0);
  ctx.beginPath();ctx.rect(x,y,tile.width,tile.height);ctx.clip();
  ctx.clearRect(x,y,tile.width,tile.height);ctx.drawImage(tile,x,y);
  ctx.setTransform(normalDpr,0,0,normalDpr,0,0);
  navUi.draw(ctx,v,loc,s);ctx.restore();return;
 }
 if(tween)animate(ts);
 ctx.setTransform(normalDpr,0,0,normalDpr,0,0);ctx.clearRect(0,0,v.w,v.h);
 M.plane(ctx,v);
 labels=M.decorate(ctx,v,s);
 saveMarkerArea();
 navUi.draw(ctx,v,loc,s);stat();
 if(tween)invalidate()
}
function render(keep){
 var old=page.querySelector('.scroller'),scrollTop=old?old.scrollTop:0,sc=page.querySelector('.filterbar'),sx=sc?sc.scrollLeft:0;
 $('tabs').innerHTML=ui.menu(s);page.innerHTML=ui.page(s);
 if(loc.guiding)navUi.update(s);
 if(s.mode!=='search')search.blur();
 if(search.value!==s.query)search.value=s.query;
 $('clear').hidden=!s.query;
 search.placeholder=s.choosing==='trip'?'搜索要添加的地点':s.choosing==='from'?'搜索起点':s.choosing==='to'?'搜索终点':'搜索摊号、街道、展商';
 search.setAttribute('aria-label',s.choosing?search.placeholder:search.placeholder+'或服务');
 layout();
 if(s.mode==='wishEdit'&&wantFit&&!M.screen.editing())overview(false);
 var c=page.querySelector('.scroller');if(c&&keep)c.scrollTop=scrollTop;
 var bar=page.querySelector('.filterbar');
 if(bar){
  var active=bar.querySelector('.chosen');bar.scrollLeft=sx;
  if(active&&active.offsetLeft+active.offsetWidth>bar.scrollLeft+bar.clientWidth-10)bar.scrollLeft=active.offsetLeft-30;
  else if(active&&active.offsetLeft<bar.scrollLeft+12)bar.scrollLeft=active.offsetLeft-12
 }
 invalidate()
}
function snapshot(){
 var sc=page.querySelector('.scroller');
 const from=position(s.from)?null:s.from,to=position(s.to)?null:s.to;
 const route=from&&to?s.route:null;
 return {mode:s.mode,sel:s.sel,tab:s.tab,choosing:s.choosing,query:s.query,open:s.open,sheetHeight:s.sheetHeight,page:s.page,from,to,route,originStatus:s.originStatus==='locating'?'idle':s.originStatus,filter:s.filter,sealHall:s.sealHall,searchHall:s.searchHall,searchKind:s.searchKind,scroll:sc?sc.scrollTop:0,x:v.x,y:v.y,k:v.k,r:v.r,fit:wantFit}
}
function push(){
 history.push(snapshot());if(history.length>22)history.shift()
}
function resetPage(mode){
 locating.cancelOrigin();
 if(s.trip)trips.dispose();
 s.originStatus='';
 if(mode!=='plan'&&mode!=='search'){
  if(position(s.from))s.from=null;
  if(position(s.to))s.to=null;
 }
 if(loc.on||loc.arrival)locating.stop({quiet:true});
 s.systemOpen=null;
 if(mode!==s.mode&&s.mode!=='wishEdit')$('toaster').hidden=true;
 if(mode!=='wishEdit')s.editWish=null;
 s.mode=mode;s.sheetHeight=0;s.page=1;s.open=false;s.fold=false;s.featured=null;s.choosing='';s.sel=null;s.query='';s.route=null
}
function home(animate){

 history=[];resetPage('home');s.tab='halls';s.from=s.to=null;
 render();overview(animate)
}
function back(){
 if(s.trip&&trips.goBack())return;
 if(!history.length){home(true);return}
 var p=history.pop();
 const walk=s.trip?.walk;
 if(p.mode==='plan'&&walk&&(position(walk.from)||position(walk.to))){
  p.from=walk.from;p.to=walk.to;p.originStatus='';
  p.route=M.nav.route(p.from,p.to,s.preference);
 }
 // Retain a live endpoint only within the current route editor. A history
 // snapshot never contains the measured point or the route derived from it.
 if(p.mode==='plan'&&s.mode==='search'&&s.choosing){
  if(position(s.from))p.from=s.from;
  if(position(s.to))p.to=s.to;
  if((position(p.from)||position(p.to))&&p.from&&p.to)p.route=M.nav.route(p.from,p.to,s.preference);
 }
 resetPage(p.mode);
 ['mode','sel','tab','choosing','query','open','sheetHeight','page','from','to','route','originStatus','filter','sealHall','searchHall','searchKind'].forEach(function(k){s[k]=p[k]});
 if(s.mode==='plan'&&!s.from&&s.to&&!s.originStatus)s.originStatus='idle';
 if(s.defaultOrigin||s.route&&(s.route.preference!==s.preference||s.route.closed!==K.westFlow.closed()))s.route=walkingRoute();
 render();
 var sc=page.querySelector('.scroller');if(sc)sc.scrollTop=p.scroll;
 if(p.fit)overview(true);
 else setView(p.x,p.y,p.k,p.r,true)
}
function query(where,txt,focusInput){
 if(s.mode!=='search'){push();resetPage('search');s.choosing=where||''}
 if(!s.query||s.query!==txt){s.searchHall=0;s.searchKind=''}
 s.fold=false;s.query=txt||'';s.page=1;render();
 if(focusInput&&document.activeElement!==search)search.focus({preventScroll:true})
}
function pick(p){
 if(!p)return;
 if(s.choosing==='trip'){trips.action('tripPick',p.id);return}
 if(s.mode==='search'&&s.choosing){
  var side=s.choosing;
  if(history.length&&history[history.length-1].mode==='plan')history.pop();
  if(side==='to'){
   s.to=p;
   if(position(s.from))s.from=null;
  }else s.from=p;
  plan({locate:side==='to'});return
 }
 if(s.mode==='plan'&&!s.to){s.to=p;plan({locate:true});return}
 if(p===s.sel){focus(p,true);return}
 push();resetPage('detail');s.sel=p;
 render();focus(p,true)
}
function goTo(target){
 push();
 s.from=null;
 s.to=target;
 plan({locate:!!target});
}
function useCurrent(){
 if(s.mode==='search'&&s.choosing==='from'){
  if(history[history.length-1]?.mode==='plan')history.pop();
 }else if(s.mode!=='plan')return;
 s.from=null;
 plan({locate:true,refresh:true});
}
function walkingRoute(){
 const from=s.from||s.defaultOrigin;
 return from&&s.to?M.nav.route(from,s.to,s.preference):null;
}
function showPlan(){
 s.route=walkingRoute();
 wishes.rememberWalk();
 render();
 if(s.route)frameRoute(true);
 else if(s.to)focus(s.to,true);
 else overview(true);
}
function plan({locate=false,refresh=false,status='idle'}={}){
 resetPage('plan');
 if(s.from||!s.to){showPlan();return}
 s.originStatus=loc.upgrade?'upgrade':locate?'locating':status;
 showPlan();
 if(s.originStatus!=='locating')return;
 const target=s.to;
 locating.findOrigin((point,reason)=>{
  if(s.mode!=='plan'||s.originStatus!=='locating'||s.to!==target||s.from)return;
  s.originStatus=reason||'';
  s.from=point;
  showPlan();
 },{refresh});
}
function swapEndpoints(){
 if(!s.to){notify('先选一个终点。');return}
 const [a,b]=[s.from||s.defaultOrigin,s.to];
 if(!a){notify('请等定位完成，或先手选起点。');return}
 // The return leg ends at a fixed marker, never at a moving destination.
 s.from=position(b)?null:b;
 s.to=position(a)?{...a,name:'原定位点 · '+M.nav.location(...a.at)}:a;
 plan({locate:!s.from});
}
function switchTab(key){
 var active=s.mode==='home'&&s.tab===key&&s.open;
 var same=s.mode==='home'&&s.tab===key;
 var kept=s.mobile&&s.open&&!active?s.sheetHeight:0;
 history=[];resetPage('home');s.from=s.to=null;s.tab=key;s.open=!active;s.sheetHeight=kept;
 render();if(!same||wantFit)overview(!same)
}

// The perimeter is a schematic of the supplied CP33 plan, separate from indoor routing.
var accessBox=$('cpAccess'),accessId='normal',accessStart='west',accessBack=null,accessPark=false;
const {accessTypes,accessStops}=window.CPEvent;
function accessPlan(){
 var k=accessId,origin=accessStart;
 var west=[[103,183],[103,174],[65,136],[65,128],[105,88]];
 var north=[[122,29],[166,34],[162,58]];
 var sw=[[64,240],[135,311],[149,314],[166,303],[240,303],[258,315]];
 var turns={vip:[[232,63],[258,50],[282,51],[305,72],[292,85]],nh33:[[201,63],[201,83]],pro33:[[232,63],[261,49],[254,59]]};
 if(k==='normal'||k==='cos'){
  if(origin==='drop20')return [];
  var lead=origin==='drop5'?[[82,210]]:[[103,183],[103,192]];
  return lead.concat([[64,228]],sw,k==='cos'?[[269,315],[338,246],[338,233],[317,209],[317,183],[293,183]]:[[262,310],[239,287]])
 }
 if(k==='ex33')return west.concat([[113,96]]);
 return (origin==='north'?north:west.concat([[142,51],[162,58]])).concat([[177,63]],turns[k])
}
function accessMap(){
 var k=accessId,ink=accessTypes[k][2],park=accessPark,pts=park?[]:accessPlan();
 var svg='<svg class="accessMap" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 402 345" role="img" aria-label="'+(park?'停车场与上下车点':accessTypes[k][0]+'入场示意 · '+accessTypes[k][1])+'">';
 function path(d,col,w){svg+='<path d="'+d+'" fill="none" stroke="'+col+'" stroke-width="'+w+'" stroke-linecap="round" stroke-linejoin="round"/>'}
 function dot(x,y,r,f,b,w){svg+='<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+f+'" stroke="'+(b||'none')+'" stroke-width="'+(w||0)+'"/>'}
 function text(x,y,str,color,size,weight){svg+='<text text-anchor="middle" x="'+x+'" y="'+y+'" fill="'+color+'" font-size="'+size+'" font-weight="'+(weight||700)+'">'+str+'</text>'}
 function badge(x,y,title,w,c,fg){
  svg+='<rect x="'+(x-w/2)+'" y="'+(y-10)+'" width="'+w+'" height="20" rx="6" fill="'+c+'"/>';
  text(x,y+4,title,fg||'white',11.8)
 }
 var road='M58 40V324M345 74V315M78 322H345M49 21L166 34L162 58M201 34V320M14 183H380M103 183L103 173L63 134L63 126L140 49L175 62H232L259 48L281 49L339 107V135L307 168V199L340 234V246L270 316L257 317L239 304H167L148 316L133 313L62 242V228L103 191Z';
 path(road,'#d9e3e4',10);path(road,'#ffffff',8);
 path('M93 75L304 286M93 286L304 75','#fff',10);
 dot(201,183,38,'white','#e1e8e7',1.5);
 dot(201,183,28,'#e2efeb','#d3e6df',1);
 text(201,187,'中央广场','#447368',11);
 var labels=['4.1','3.1','1.1','2.1','5.1','6.1','8.1','7.1'];
 var targets={normal:['7.1'],vip:['1.1','2.1'],pro33:['2.1'],ex33:['3.1','4.1'],cos:[],nh33:[]};
 for(var i=0;i<4;i++){
  var dx=i%2?-1:1,dy=i>=2?-1:1;
  for(var j=0;j<2;j++){
   var label=labels[2*i+j],active=!park&&targets[k].indexOf(label)>=0;
   var poly=j?'M114 90L145 59L193 107V143L181 156Z':'M77 126L107 96L174 163L163 174H125Z';
   var x=201+(j?-40:-78)*dx,y=183+(j?-78:-41)*dy;
   svg+='<path d="'+poly+'" transform="translate('+(dx<0?402:0)+' '+(dy<0?366:0)+') scale('+dx+' '+dy+')" stroke-linejoin="round" stroke-width="1.6" stroke="'+(active?ink:'#b9cdcf')+'" fill="'+(active?ink:'#d5e3e4')+'"/>';
   text(x,y+4,label,active?'#fff':'#3f5a68',16,800)
  }
 }
 text(201,282,'南广场','#58717d',11);
 if(!park)text(201,49,'北广场','#58717d',11);
 if(!park&&accessStart==='north'){
  badge(188,19,'10 号门',51,'#51697a');
  text(90,49,'地下通道','#6a7984',10);
 }
 text(376,29,'N','#364f5f',11);path('M376 47V35L371 42M376 35L381 42','#364f5f',1.8);
 if(park){
  badge(201,43,'P  北广场停车场',106,'#ffe391','#493a15');
  badge(31,121,'P2',37,'#ffe391','#493a15');text(31,146,'接驳车','#364f5f',11);
  badge(42,198,'天桥 · 6',63,'#51697a');
  badge(358,183,'虹桥枢纽 →',81,'#51697a');
  badge(337,290,'室外停车场',82,'#ffe391','#493a15');
  dot(309,328,5,'#b44443');text(351,332,'20 号门','#963537',12);
  dot(60,223,5,'#b44443');text(34,227,'5 号门','#963537',12);
  [[4,53,276],[7,53,155],[8,53,103],[9,53,71],[10,181,24],[11,274,25],[13,347,88],[14,347,139],[16,347,221],[17,347,259],[19,384,309],[1,201,324],[2,144,327],[3,105,323]].forEach(function(q){
   dot(q[1],q[2],8,'#46647b');text(q[1],q[2]+3.4,q[0],'white',9.5)
  })
 }else{
  if(pts.length){
   var d='M'+pts.join('L');path(d,'white',8.5);path(d,ink,5);
   var run=20;
   pts.forEach(function(p,i){
    if(!i)return;
    var a=pts[i-1],dx=p[0]-a[0],dy=p[1]-a[1],dist=Math.hypot(dx,dy);
    for(;run<dist-2;run+=34){
     if(run<4||dist-run<5||i===pts.length-1&&dist-run<12)continue;
     var x=a[0]+dx*run/dist,y=a[1]+dy*run/dist;
     svg+='<path transform="translate('+x+' '+y+') rotate('+(Math.atan2(dy,dx)*180/Math.PI)+')" d="M-3 -3.8 L2 0 L-3 3.8" stroke="'+ink+'" stroke-width="5" fill="none"/>';
     svg+='<path transform="translate('+x+' '+y+') rotate('+(Math.atan2(dy,dx)*180/Math.PI)+')" d="M-3 -3.8 L2 0 L-3 3.8" stroke="white" stroke-width="2.1" fill="none"/>'
    }
    run-=dist
   });
   dot(pts[0][0],pts[0][1],6,ink,'white',2);
  }else{dot(303,326,6,ink,'white',2);badge(351,326,'20 号门',69,ink)}
  var end={normal:[239,287,296,269,'普票入口',67],cos:[293,183,306,164,'东登录厅',72],vip:[292,85,334,65,'VIP 入口',68],ex33:[113,96,65,76,'展商入口',70],nh33:[201,83,201,103,'北登录厅 NH',89],pro33:[254,59,294,31,'2.1 馆货区',81]}[k];
  dot(end[0],end[1],10,ink,'white',2);dot(end[0],end[1],3.6,'white');
  badge(end[2],end[3],end[4],end[5],ink);
  if(accessStart==='drop5')badge(41,207,'5 号门',56,ink);
  if(k==='cos')text(367,223,'16 号门','#68407c',11)
 }
 if(park||accessStart==='west')badge(52,181,'2号线 · 5号口',89,'#20855e');
 if(park||accessStart==='north')badge(62,park?16:27,'17号线 · 15号口',107,'#984343');
 return svg+'</svg>'
}
function accessFit(){
 var wide=accessBox.clientWidth>=625&&accessBox.clientWidth>accessBox.clientHeight*1.13;
 accessBox.classList.toggle('accessWide',wide);
 accessBox.classList.toggle('accessShort',accessBox.clientHeight<(wide?455:785))
}
function accessDraw(){
 var k=accessId,item=accessTypes[k],park=accessPark,c=park?'#265568':item[2],btn=ui.btn;
 function tab(id,t,act,on){return btn(act,t,on?'active':'',id)}
 var title='<div class="accessTop"><div><strong>CP33</strong><b>入场指引</b><small>'+window.CPEvent.fullDate+'</small></div>'+btn('accessClose',ui.icon('x'),'','', '关闭入场指引')+'</div>';
 var tabs='<div class="accessSwitch">'+tab('route','入场路线','accessView',!park)+tab('park','停车与接驳','accessView',park)+'</div>';
 var options='<div class="accessOptions">'+Object.keys(accessTypes).map(function(id){return tab(id,accessTypes[id][0],'accessType',id===k)}).join('')+'</div>';
 var starts='<div class="accessStarts">'+item[3].map(function(id){return tab(id,accessStops[id],'accessOrigin',id===accessStart)}).join('')+'</div>';
 const steps=window.CPEvent.directions(k,accessStart);
 var info='<div class="accessSteps"><h3>'+item[1]+'</h3><p>'+steps+'</p></div>';
 const notes='<p class="accessNote">'+ui.esc(window.CPEvent.notes(k))+'</p>';
 const parking=window.CPEvent.parking;
 var foot=park?btn('accessView','返回入场路线','accent','route'):
  btn('accessPlan',s.mode==='plan'&&s.to?'改用此起点':'从这里规划路线','accent');
 accessBox.style.setProperty('--ac',c);
 accessBox.innerHTML='<div class="accessCard">'+title+'<div class="accessBody"><div class="accessScene">'+accessMap()+'</div><div class="accessPanel">'+tabs+
 '<div class="accessScroll">'+(park?parking:options+starts+info+notes)+'</div><div class="accessFoot">'+(park?'':'<small>CP33 双日场地图 · 场外路线为示意</small>')+'<div>'+foot+'</div></div></div></div></div>';
 accessFit()
}
function accessDismiss(restore){
 accessBox.hidden=true;accessBox.innerHTML='';
 if(restore&&accessBack&&accessBack.isConnected)accessBack.focus();
 accessBack=null
}
function accessAction(act,id){
 if(act==='access'){
  accessBack=document.activeElement;
  search.blur();accessBox.hidden=false;accessPark=id==='transport';
  if(accessTypes[id]){accessId=id;accessStart=accessTypes[id][3][0]}
  accessDraw();accessBox.querySelector('[data-act="accessClose"]').focus();return
 }
 if(accessBox.hidden)return;
 if(act==='accessClose'){accessDismiss(true);return}
 if(act==='accessView')accessPark=id==='park';
 if(act==='accessType'){
  accessId=id;
  if(accessTypes[id][3].indexOf(accessStart)<0)accessStart=accessTypes[id][3][0]
 }
 if(act==='accessOrigin')accessStart=id;
 if(act==='accessPlan'){
  var entry=M.index[accessId],to=s.mode==='plan'?s.to:null;
  accessDismiss(false);
  push();s.from=entry;s.to=to;plan();return
 }
 accessDraw()
}
window.addEventListener('keydown',function(e){
 if(accessBox.hidden)return;
 e.stopImmediatePropagation();
 if(e.key==='Escape'){e.preventDefault();accessDismiss(true)}
 if(e.key==='Tab'){
  var all=accessBox.querySelectorAll('button'),i=Array.prototype.indexOf.call(all,document.activeElement);
  e.preventDefault();all[(i+(e.shiftKey?-1:1)+all.length)%all.length].focus()
 }
},true);


function onClick(act,id){
 if(act==='routeShare'&&s.trip){trips.action('tripShare');return}
 if(act==='routeShare'||act==='routeSelect'||act==='routeCopy'){wishes.action(act,id);return}
 if(act.startsWith('trip')){trips.action(act,id);return}
 if(act.startsWith('wish')){wishes.action(act,id);return}
 if(act.startsWith('access')){accessAction(act,id);return}
 const p=M.index[id];
 switch(act){
 case 'clean':{
  const on=body.classList.toggle('clean');
  $('clean').setAttribute('aria-pressed',String(on));
  $('clean').title=on?'恢复界面':'全屏隐藏界面';
  $('clean').setAttribute('aria-label',$('clean').title);
  resize();break;
 }
 case 'screen':search.blur();M.screen.toggle();s.sheetHeight=0;resize();break;
 case 'home':home(true);break;
 case 'locate':
  if(loc.on)locating.stop({forget:true});
  else if(!locating.begin(null)&&loc.geoMissing)centerPlaza('missing');
  break;
 case 'navReadout':
  if(loc.guiding){s.sheetHeight=0;s.fold=false;layout();invalidate()}
  else locating.stop({forget:true});
  break;
 case 'navStart':startGuidance();break;
 case 'navCompass':locating.toggleCompass();break;
 case 'navSystem':
  s.systemOpen=!(s.systemOpen??!loc.mobile);
  if(s.systemOpen)s.sheetHeight=0;
  render();break;
 case 'chooseSystem':changeSystem(id);break;
 case 'navStop':locating.stop({forget:true});break;
 case 'navCenter':
  loc.follow=true;
  if(loc.track?.p)centerMarker(true,true);
  else if(s.defaultOrigin)locating.retry();
  else notify('暂无位置');
  break;
 case 'navForce':
  if(!loc.guiding||loc.calibrating)break;
  $('toaster').hidden=true;
  locating.forceCalibrate(ok=>{
   if(ok&&loc.guiding)centerMarker(true,true);
   notify(ok?'校准成功':'校准失败',true);
  });
  break;
 case 'navArrive':if(s.trip)trips.reached();else locating.arrive();break;
 case 'prefer':
  if(s.mode==='plan'){s.preference^=Number(id);adjustRoute()}break;
 case 'fit':stopFollowing();if(s.mode==='detail')home(true);else overview(true);break;
 case 'back':back();break;
 case 'readSize':
  s.largeText=!s.largeText;body.classList.toggle('largeText',s.largeText);
  try{localStorage.setItem('cpmap.textSize',s.largeText?'large':'default')}catch(_){}
  render(true);break;
 case 'info':push();resetPage('about');render();break;
 case 'search':query(s.choosing,s.query,true);break;
 case 'term':query(s.choosing,id,false);break;
 case 'clear':query(s.choosing,'',true);break;
 case 'tab':switchTab(id);break;
 case 'searchHall':s.searchHall=Number(id);s.page=1;render();break;
 case 'searchKind':s.searchKind=id;s.page=1;render();break;
 case 'wcGender':s.wcGender=id;s.page=1;render();break;
 case 'wcAccess':s.wcAccess=!s.wcAccess;s.page=1;render();break;
 case 'filter':s.filter=id;s.page=1;render();if(wantFit)overview(false);break;
 case 'expoHall':s.expoHall=Number(id);s.page=1;render();if(s.expoHall)focus(M.H[s.expoHall].poi,true);else overview(true);break;
 case 'sealhall':s.sealHall=Number(id);s.page=1;render();if(s.sealHall)focus(M.H[s.sealHall].poi,true);else overview(true);break;
 case 'choose':pick(p);break;
 case 'more':s.page++;render(true);break;
 case 'plan':goTo(null);break;
 case 'dest':if(p)goTo(p);break;
 case 'originHere':case 'originRetry':
  if(s.defaultOrigin&&loc.guiding)locating.retry();
  else useCurrent();
  break;
 case 'originUpgrade':upgradeRoute();break;
 case 'originEntry':if(s.mode==='plan'&&!s.from){s.from=M.entry;plan()}break;
 case 'originChoose':query('from','',true);break;
 case 'origin':push();s.from=p;s.to=null;plan();break;
 case 'from':case 'to':query(act,'',true);break;
 case 'swap':swapEndpoints();break;
 case 'step':
  if(s.route){
   var r=activeRoute().stops[Number(id)];if(!r)break;stopTween();setView(r.p[0],r.p[1],clamp(v.vw/66,4,14),0,true)
  }break;
 case 'overview':stopFollowing();frameRoute(true);break;

 case 'save':wishes.save(p);break;
 case 'fold':s.fold=!s.fold;layout();if(wantFit)overview(false);invalidate();break;
 case 'grip':toggleSheet();break;
 case 'north':
  wantFit=false;setView(v.x,v.y,v.k,-north,true);break;
 case 'plus':case 'minus':zoom(act==='plus'?1.48:1/1.48,v.cx,v.cy);break;
 }
}

function hit(x,y){
 for(var i=0;i<labels.length;i++){
  var a=labels[i],pad=s.mobile?4:2;
  if(x<a[0]-pad||x>a[2]+pad||y<a[1]-pad||y>a[3]+pad||!a[4]||!a[4].id)continue;
  return {act:a[5]==='tripSpot'?'tripSpot':'choose',id:a[4].id}
 }
 var p=v.ground(x,y),h=M.hallAt(p[0],p[1]);
 if(h){
  var o=M.H[h],q=M.uv(h,p),cx=q[0],cy=q[1];
  if(v.k>1.65){
   var closest=null,best=1e9;
   for(var i=0;i<o.stands.length;i++){
    var it=o.stands[i],b=q;
    var x1=Math.abs(b[0]-it.u),y1=Math.abs(b[1]-it.v);
    if(x1<it.w/2+.65&&y1<it.d/2+.65&&x1+y1<best){best=x1+y1;closest=it}
   }
   if(closest)return {act:'choose',id:closest.id};
   var front=q,val=Infinity,choice=null;
   o.racks.forEach(function(r){
    var du=Math.abs(r.hor?r.y-front[1]:r.x-front[0]);
    if(du>Math.max(1.35,6/v.k)||Math.abs(r.hor?front[0]-r.x:front[1]-r.y)>r.d*.5+.76)return;
    r.items.forEach(function(t){
     var d=du*du+Math.pow(r.hor?t.u-front[0]:t.v-front[1],2);
     if(d<val){val=d;choice=t}
    })
   });
   if(choice){
    if(v.k>=11)return {act:'choose',id:choice.id};
    var lane=o.lanes.find(function(r){return r.members.indexOf(choice)!==-1});
    return {act:'choose',id:lane.id}
   }
  }
  if(v.k<3.2)return {act:'choose',id:o.poi.id}
 }else if(Math.hypot(p[0],p[1])<71)return {act:'choose',id:'hub'};
 return null
}
function clickMap(x,y){
 if(body.classList.contains("clean"))return;
 if(loc.guiding){
  if(loc.track?.p&&M.distance(v.at(loc.track.p),[x,y])<28)onClick('navCenter');
  return;
 }
 if(s.mode==='wishEdit'){if(document.activeElement)document.activeElement.blur();return}
 var m=hit(x,y);
 if(s.trip){
  if(m&&s.choosing==='trip')trips.action('tripPick',m.id);
  else if(m?.act==='tripSpot')trips.action(m.act,m.id);
  return;
 }
 if(m){onClick(m.act,m.id);return}
 if(s.mode==='search'||s.mode==='about'){back();return}
 if(s.mode==='home'&&s.open&&s.mobile){s.sheetHeight=0;s.open=false;refreshSheet()}
}
var touches=Object.create(null),gesture=null;
function coords(){
 var a=Object.keys(touches).map(function(t){return touches[t]});
 if(a.length>1)return {x:(a[0].x+a[1].x)*.5,y:(a[0].y+a[1].y)*.5,angle:Math.atan2(a[1].y-a[0].y,a[1].x-a[0].x),distance:Math.max(9,Math.hypot(a[1].y-a[0].y,a[1].x-a[0].x)),n:2};
 if(a.length)return {x:a[0].x,y:a[0].y,n:1};
 return null
}
function remember(rotate,moved){
 var p=coords();if(!p)return;
 gesture={anchor:v.ground(p.x,p.y),p:p,r:v.r,k:v.k,rotate:rotate,drag:moved||p.n>1}
}
function down(id,x,y,rot){
 touches[id]={x:x,y:y};remember(rot,false);overlay.classList.add('panning')
}
function move(id,x,y){
 if(!touches[id]){overlay.classList.toggle('hot',labels.some(function(b){return x>=b[0]&&x<=b[2]&&y>=b[1]&&y<=b[3]}));return}
 touches[id]={x:x,y:y};
 var g=gesture;if(!g)return;
 var a=coords(),dx=a.x-g.p.x,dy=a.y-g.p.y;
 if(!g.drag&&Math.abs(dx)+Math.abs(dy)<4)return;
 g.drag=true;dragging=true;stopTween();
 if(a.n===2){
  v.r=g.r+reduceAngle(a.angle-g.p.angle);
  v.k=clamp(g.k*a.distance/g.p.distance,Math.max(.15,fullK()*.68),77);v.rescale()
 }else if(g.rotate)v.r=g.r+dx*.006;
 if(!g.rotate){
  var old=v.ground(a.x,a.y);v.x+=g.anchor[0]-old[0];v.y+=g.anchor[1]-old[1]
 }
 limit();invalidate()
}
function up(id,x,y,cancel){
 if(!touches[id])return;
 delete touches[id];
 if(coords()){remember(false,true);return}
 var g=gesture;gesture=null;dragging=false;overlay.classList.remove('panning');
 if(!cancel&&g&&!g.drag&&!g.rotate)clickMap(x,y)
}

function bind(){
 const event=window.CPEvent;
 try{s.largeText=localStorage.getItem('cpmap.textSize')==='large'}catch(_){}
 body.classList.toggle('largeText',!!s.largeText);
 document.querySelector('.venue').appendChild(document.createTextNode(event.shortDate));
 document.querySelector('.brand').setAttribute('aria-label',event.id+' 平面地图 '+event.venue+' '+event.shortDate+'，回到全馆地图');
 Array.prototype.forEach.call(document.querySelectorAll('[data-icon]'),function(x){x.innerHTML=ui.icon(x.getAttribute('data-icon'))});
 body.addEventListener('click',function(e){
  var node=e.target.closest('[data-act]');if(!node||node.disabled)return;
  var act=node.getAttribute('data-act');

  onClick(act,node.getAttribute('data-id'))
 });
 var grip=$('grip'),pt=function(e){return M.screen.point(e.clientX,e.clientY)};
 bindSheet(grip,pt);
 if(window.PointerEvent){
  overlay.addEventListener('pointerdown',function(e){e.preventDefault();if(overlay.setPointerCapture)overlay.setPointerCapture(e.pointerId);var p=pt(e);down(e.pointerId,p[0],p[1],e.button===2||e.shiftKey)});
  overlay.addEventListener('pointermove',function(e){var p=pt(e);move(e.pointerId,p[0],p[1])});
  ['pointerup','pointercancel','lostpointercapture'].forEach(function(n){
   overlay.addEventListener(n,function(e){var p=pt(e);up(e.pointerId,p[0],p[1],n!=='pointerup')})
  })
 }else{
  ['touchstart','touchmove','touchend','touchcancel'].forEach(function(n){
   overlay.addEventListener(n,function(e){
    e.preventDefault();for(var i=0;i<e.changedTouches.length;i++){
     var q=e.changedTouches[i],p=pt(q);(n==='touchstart'?down:n==='touchmove'?move:up)(q.identifier,p[0],p[1],n==='touchcancel')
    }
   },{passive:false})
  });
  overlay.addEventListener('mousedown',function(e){var p=pt(e);down(1,p[0],p[1],e.shiftKey||e.button===2)});
  window.addEventListener('mousemove',function(e){var p=pt(e);move(1,p[0],p[1])});
  window.addEventListener('mouseup',function(e){var p=pt(e);up(1,p[0],p[1])})
 }
 overlay.addEventListener('contextmenu',function(e){e.preventDefault()});
 overlay.addEventListener('wheel',function(e){e.preventDefault();var p=pt(e);zoom(Math.exp(-clamp(e.deltaY*(e.deltaMode?24:1),-320,320)*.0016),p[0],p[1])},{passive:false});
 search.addEventListener('focus',function(){if(s.mode!=='search')query('',search.value,false)});

 let composing=false;
 search.addEventListener('compositionstart',()=>{composing=true});
 search.addEventListener('compositionend',()=>{
  composing=false;
  if(s.mode==='search')query(s.choosing,search.value,false);
 });
 search.addEventListener('input',e=>{
  if(s.mode==='search'&&!composing&&!e.isComposing&&search.value!==s.query)query(s.choosing,search.value,false);
 });
 window.addEventListener('keydown',function(e){
  if(!loaded||e.altKey||e.metaKey||e.ctrlKey||e.isComposing)return;
  var code=e.key;
  if(e.target.tagName==='TEXTAREA'){if(code==='Escape')e.target.blur();return}
  if(code==='Escape'){if(body.classList.contains('clean')){onClick('clean');return}if(s.mode==='home'&&s.open){onClick('grip')}else back();return}
  if(e.target===search){
   if(code==='Enter'){
    const results=Array.from(page.querySelectorAll('.scroller [data-act="choose"],.scroller [data-act="tripPick"]')).filter(b=>!b.closest('.searchAlternative'));
    if(search.value.trim()&&results.length===1&&!results[0].disabled&&!page.querySelector('[data-act="access"],[data-act="more"]'))pick(M.index[results[0].dataset.id]);
    else search.blur()
   }
   return
  }
  if(e.target.tagName==='INPUT'||body.classList.contains('clean'))return;
  if(code==='+'||code==='=')onClick('plus');else if(code==='-')onClick('minus');
  else if(/^Arrow/.test(code)){
   e.preventDefault();stopTween();
   var pt=v.ground(v.cx+(code==='ArrowRight'?65:code==='ArrowLeft'?-65:0),v.cy+(code==='ArrowDown'?65:code==='ArrowUp'?-65:0));
   v.x=pt[0];v.y=pt[1];limit();invalidate()
  }
 });
 let pending=0,releaseTimer=0;
 function schedule(){
  if(!pending&&loaded)pending=requestAnimationFrame(()=>{
   pending=0;
   if(s.mode==='search'||s.mode==='wishEdit'){layout();invalidate()}
   else resize();
  });
 }
 document.addEventListener('focusin',e=>{if(e.target.matches('input,textarea'))schedule()});
 document.addEventListener('focusout',e=>{
  if(!e.target.matches('input,textarea'))return;
  M.screen.lock();clearTimeout(releaseTimer);
  releaseTimer=setTimeout(schedule,570);schedule();
 });
 window.addEventListener('resize',schedule);
 if(window.visualViewport){
  visualViewport.addEventListener('resize',schedule);
  visualViewport.addEventListener('scroll',schedule);
 }
 // Only the canvas accepts scale and rotation gestures. Scrollable cards
 // keep native one-finger scrolling and text selection.
 for(const event of ['gesturestart','gesturechange','gestureend']){
  body.addEventListener(event,e=>e.preventDefault(),{passive:false});
 }
 window.addEventListener('pageshow',()=>{if(loaded){refreshWest();schedule()}});
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden){
   patch=null;
   if(frame)cancelAnimationFrame(frame);
   frame=0;touches=Object.create(null);gesture=null;dragging=false;
  }else if(loaded){refreshWest();schedule();invalidate()}
 });
 overlay.addEventListener('contextrestored',invalidate);
}

var gateState=K.westFlow.closed(),gateTimer;
function refreshWest(){
 clearTimeout(gateTimer);
 var day=(Date.now()+28800000)%86400000,closed=K.westFlow.closed();
 gateTimer=setTimeout(refreshWest,Math.max(50,(closed?86400000:54000000)-day+12));
 if(closed===gateState)return;
 gateState=closed;
 if(!loaded)return;

 if(s.mode==='plan')adjustRoute();
 else invalidate();
}
M.offlineText='保持本页打开，断网后仍可使用。';
function offlineNotice(msg){
 M.offlineText=msg;
 if($('offlineState'))$('offlineState').textContent=msg;
}
async function cacheMap(){
 const build=document.querySelector('meta[name="cpmap-release"]');
 if(!build||!window.isSecureContext||!('serviceWorker' in navigator))return;
 try{
  const confirm=async()=>{
   const hit=await caches.match(new URL('./',location.href).href,{cacheName:'cpmap-'+build.content});
   if(hit)offlineNotice('本版已缓存。浏览器保留缓存期间，可断网重开此地址。');
   return !!hit;
  };
  const cached=await confirm();
  if(cached&&navigator.onLine===false)return;
  if(!cached)navigator.serviceWorker.addEventListener('controllerchange',()=>confirm().catch(()=>{}),{once:true});
  const registration=await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
  if(!cached){
   const worker=registration.installing;
   if(worker)worker.addEventListener('statechange',()=>{
    if(worker.state==='redundant')offlineNotice('未能保存重开缓存。断网时请保留本页。');
   });
   await navigator.serviceWorker.ready;
   await confirm();
  }
 }catch(_){offlineNotice('未能保存重开缓存。断网时请保留本页。')}
}
function progress(percent,text){
 $('readybar').style.width=percent+'%';
 $('ratio').textContent=percent+'%';
 $('loadtext').textContent=text;
 document.querySelectorAll('.progressSteps span').forEach((el,i)=>el.classList.toggle('done',percent>=(i+1)*20));
}
const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
async function start(){
 if(!ctx)throw Error('Canvas unavailable');
 progress(20,'正在准备摊位和服务');
 await nextFrame();
 let slice=performance.now();
 for(const value of M.nav.initialize()){
  progress(36+Math.round(54*value),'正在准备步行路线');
  if(performance.now()-slice>10){await nextFrame();slice=performance.now()}
 }
 bind();body.hidden=false;
 render();overview(false);
 loaded=true;paint(performance.now());refreshWest();
 progress(100,'地图已就绪');
 restorePlanLink();
 window.CPBoot.finish();
 cacheMap();
}
start().catch(err=>{
 console.error('地图启动失败',err);
 window.CPBoot.failed();
});
})(window.MapCP,window.HallKit);
