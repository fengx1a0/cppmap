// node tests/trip-mobile.cjs — isolated phone profiles and simulated positions.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const pw=require('playwright-core'),phone=require('./phones.cjs');
const out=path.resolve(__dirname,'..','test-results','trip-mobile');
const order=['贰A01','壹A01','壹C05'],other='贰C20';

function setup(ids){
  localStorage.setItem('necc.cp33.toy.fav',JSON.stringify({
    v:3,ids,notes:{'壹C05':'取预售'},done:{'壹A01':true}
  }));
  let now=Date.parse('2026-12-26T10:00:00+08:00'),requests=0,permissions=0,retired;
  Date.now=()=>now;
  // A recent fix from a previous walk must not appear in this itinerary.
  sessionStorage.setItem('cpmap.cp33.lastfix.1',JSON.stringify({p:[243,0],at:now-1000,accuracy:4}));
  const watches=new Map();
  Object.defineProperty(navigator,'geolocation',{value:{
    watchPosition(ok,fail){watches.set(++requests,{ok,fail});return requests},
    clearWatch(id){retired=watches.get(id);watches.delete(id)},
    getCurrentPosition(){requests++}
  }});
  Object.defineProperty(navigator,'permissions',{value:{query:async()=>({state:'prompt'})}});
  Object.defineProperty(window,'Accelerometer',{value:undefined});
  for(const key of ['DeviceMotionEvent','DeviceOrientationEvent']){
    if(!window[key])window[key]=function(){};
    Object.defineProperty(window[key],'requestPermission',{configurable:true,
      value:async()=>{permissions++;return 'denied'}});
  }
  function current(){
    if(watches.size!==1)throw Error('Expected one active location watch');
    return watches.values().next().value;
  }
  window.walk={
    counts:()=>({requests,permissions,watches:watches.size}),
    deny(){current().fail({code:1})},
    fix(id,seconds=1,late=false){
      const [latitude,longitude]=CPGeo.unproject(...MapCP.index[id].at);
      now+=seconds*1000;
      (late?retired:current()).ok({timestamp:now,coords:{latitude,longitude,accuracy:4,heading:null,speed:null}});
    }
  };
}

// Observe the same frame used to draw the map. Sample the arrow tip before
// and after the overlay pass so a blue route alone cannot satisfy the check.
function observe(){
  const draw=CPNavUI.draw;
  CPNavUI.draw=function(ctx,v,loc,state){
    const t=state.trip,plan=t?.plan,live=loc.track?.route,marker=CPNavUI.marker(state);
    const frame=walk.frame={
      mode:t?.mode,index:t?.index,marker,on:loc.on,
      plan:plan&&{order:plan.order.map(p=>p.id),legs:plan.legs.map(r=>[r.from.id,r.to.id,r.dist]),
        dist:plan.dist,preference:plan.preference},
      live:live&&{from:live.from.id||live.from.k,to:live.to.id,dist:live.dist,
        origin:live.points[0],preference:live.preference}
    };
    if(!live||t?.index!==0||marker?.kind!=='route')return draw.apply(this,arguments);
    const [a,b]=live.points,angle=Math.atan2(b[0]-a[0],a[1]-b[1])+v.r;
    const [x,y]=v.at(marker.point),dpr=ctx.getTransform().a;
    const u=x+16*Math.sin(angle),w=y-16*Math.cos(angle);
    const pixels=()=>ctx.getImageData((u-4)*dpr,(w-4)*dpr,8*dpr,8*dpr).data;
    const before=pixels();
    draw.apply(this,arguments);
    const after=pixels();
    let ink=0;
    for(let i=0;i<after.length;i+=4){
      const r=after[i],g=after[i+1],b=after[i+2];
      if(b-r>100&&g-r>35&&Math.abs(r-before[i])+Math.abs(g-before[i+1])+Math.abs(b-before[i+2])>12)ink++;
    }
    frame.arrow=ink>2*dpr*dpr&&document.elementFromPoint(u,w)===ctx.canvas;
  };
}

async function exercise(browser,engine,url){
  const ctx=await browser.newContext({...phone(engine),serviceWorkers:'block'});
  await ctx.addInitScript(setup,[...order,other]);
  const errors=[],origin=new URL(url).origin;
  await ctx.route('**/*',route=>{
    const req=route.request(),target=new URL(req.url());
    if(target.origin===origin&&req.method()==='GET'&&!target.pathname.includes('/api/'))
      return route.continue();
    errors.push('Unexpected request '+target.pathname);
    return route.abort();
  });
  const p=await ctx.newPage();
  p.setDefaultTimeout(7000);
  p.on('pageerror',e=>errors.push(e.message));
  const button=(act,id)=>p.locator('[data-act="'+act+'"]'+(id==null?'':'[data-id="'+id+'"]'));
  const tap=(act,id)=>button(act,id).tap();
  const ids=act=>button(act).evaluateAll(els=>els.map(el=>el.dataset.id));
  const counts=()=>p.evaluate(()=>walk.counts());
  const frame=()=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>
    requestAnimationFrame(()=>resolve(window.walk?.frame)))));
  const shot=name=>p.screenshot({path:path.join(out,engine+'-'+name+'.png'),scale:'css'});
  const store=()=>p.evaluate(()=>Object.entries(localStorage).sort());
  const [first,second,last]=order;
  let stage='open';

  async function selection(stops,origin=null){
    assert.equal(await button('tripHere').getAttribute('aria-pressed'),String(!origin));
    const checked=await button('tripToggle').evaluateAll(els=>els
      .filter(el=>el.getAttribute('aria-checked')==='true').map(el=>el.dataset.id));
    assert.deepEqual(checked.sort(),[...stops].sort());
    const choices=await button('tripFirst').evaluateAll(els=>els.map(el=>[el.dataset.id,el.innerText.trim()]));
    assert.equal(choices.length,order.length+1);
    for(const [id,text] of choices)if(id!==origin)assert.equal(text,'设起点');
    if(origin)assert.match(await button('tripFirst',origin).getAttribute('aria-label'),/当前起点/);
  }
  async function preview(stops,preference=0){
    await button('navStart').waitFor();
    const f=await frame();
    assert.equal(f.mode,'preview');
    assert.equal(f.index,0);
    assert(!f.on&&!f.live&&!f.marker,'position in preview');
    assert.equal((await counts()).watches,0);
    assert.deepEqual(await ids('tripSpot'),stops);
    assert.deepEqual(f.plan.order,stops);
    assert.equal(f.plan.preference,preference);
    const legs=await p.evaluate(({stops,preference})=>stops.slice(1).map((to,i)=>{
      const from=stops[i];
      return [from,to,MapCP.nav.route(from,to,preference).dist];
    }),{stops,preference});
    assert.deepEqual(f.plan.legs,legs);
    assert.equal(f.plan.dist,legs.reduce((sum,leg)=>sum+leg[2],0));
    assert.equal(await p.locator('#page .summary strong').innerText(),String(Math.round(f.plan.dist)));
    return f.plan;
  }
  async function start(action='navStart',automatic=false){
    await tap(action);
    await p.locator('.tripFallback').waitFor({state:'hidden'});
    await p.locator('.tripWaiting').waitFor();
    assert.equal((await counts()).watches,1);
    const f=await frame();
    assert.equal(f.mode,'guide');
    assert(!f.live&&!f.marker,'reused an earlier position while waiting');
    if(automatic)assert.equal(await p.locator('.tripTarget').count(),0);
    else assert.equal(await p.locator('.tripTarget b').innerText(),first);
  }
  async function approach(action){
    await start(action);
    await p.evaluate(()=>walk.fix('hub'));
    await p.locator('#navState[data-signal="normal"]').waitFor();
    const f=await frame();
    assert.equal(f.live.from,'position');
    assert.equal(f.live.to,first);
    assert(Math.hypot(...f.live.origin)<.01);
    assert.equal(f.marker.kind,'route');
    assert(Math.hypot(...f.marker.point)<.01);
    assert(f.arrow,'missing or covered arrow on approach to '+first);
    assert.equal(await button('navArrive').isVisible(),false);
    const meters=await p.evaluate(to=>MapCP.nav.route(MapCP.hub,MapCP.index[to],1).dist,first);
    assert(Math.abs(f.live.dist-meters)<.01);
    assert.equal(await p.locator('#page .summary strong').innerText(),String(Math.round(meters)));
  }
  async function confirmStop(i,plan){
    const id=order[i],f=await frame();
    assert.equal(f.index,i);
    assert.deepEqual(f.plan,plan);
    assert.equal(f.live.to,id);
    assert.equal(f.live.preference,1);
    if(i)assert.deepEqual([f.live.from,id,f.live.dist],plan.legs[i-1]);
    assert.deepEqual(await ids('tripSpot'),order.slice(i+1));
    assert.equal(await p.locator('.tripTarget b').innerText(),id);
    assert.equal(await button('navArrive').isVisible(),false);
    // Allow walking time at 1.2 m/s, then repeat the fix while standing
    // at the booth. Neither observation may advance the itinerary.
    await p.evaluate(({id,meters})=>{
      walk.fix(id,Math.ceil(meters/1.2));
      walk.fix(id,2);
    },{id,meters:f.live.dist});
    await button('navArrive').waitFor();
    assert.equal((await frame()).index,i);
    assert.equal(await p.locator('.tripTarget b').innerText(),id);
    if(!i)await shot('confirm');
    await tap('navArrive');
  }
  try{
    await p.goto(url,{timeout:20000});
    await tap('tab','save');
    await button('tripOpen').waitFor();
    const initial=await store();
    await p.evaluate(observe);
    await ctx.setOffline(true);
    assert.equal(await p.evaluate(()=>navigator.onLine),false);
    // Even when the visible list is filtered, plan every saved venue stop,
    // including the one already visited. Editing is a separate action.
    stage='all';
    await tap('wishHall','1');
    assert.deepEqual((await ids('wishDone')).sort(),[second,last]);
    await tap('tripOpen');
    await button('tripEdit').waitFor();
    const all=await ids('tripSpot');
    assert.deepEqual([...all].sort(),[...order,other].sort());
    await preview(all);
    await shot('all');
    stage='selection';
    await tap('tripEdit');
    await tap('tripHall','-1');
    await selection(all);
    await tap('tripClear');
    assert(await button('tripPlan').isDisabled());
    await tap('tripHall','1');
    assert.deepEqual((await ids('tripToggle')).sort(),[second,last]);
    await tap('tripAll');
    await tap('tripHall','2');
    await tap('tripToggle',first);
    await tap('tripHall','-1');
    // Both ways back to the current position must preserve the selected set.
    await selection(order);
    await tap('tripFirst',last);
    await selection(order,last);
    await tap('tripFirst',last);
    await selection(order);
    await tap('tripFirst',second);
    await selection(order,second);
    await tap('tripHere');
    await selection(order);
    await shot('automatic-selection');
    await tap('tripFirst',last);
    await tap('tripPlan');
    await preview([last,second,first]);
    await tap('tripEdit');
    await selection(order,last);
    await tap('tripFirst',first);
    await shot('selection');
    stage='preview';
    await tap('tripPlan');
    await preview(order);
    await tap('prefer','1');
    const plan=await preview(order,1);
    assert.deepEqual(await counts(),{requests:0,permissions:0,watches:0});
    await shot('preview');

    stage='denied';
    await start();
    await p.evaluate(()=>walk.deny());
    await p.locator('.tripFallback',{hasText:'中央广场'}).waitFor();
    const reference=await frame();
    assert.deepEqual(reference.plan,plan);
    assert.equal(reference.index,0);
    assert(!reference.live&&!reference.marker,'central plaza shown as a real fix');
    assert.equal((await counts()).watches,0);
    assert.equal(await p.locator('.tripTarget b').innerText(),first);
    assert.equal(await button('navArrive').isVisible(),false);
    await button('navStop').waitFor();
    await shot('denied');
    stage='approach';
    await approach('tripRetry');
    await shot('approach');
    stage='stop-midway';
    await confirmStop(0,plan);
    assert.equal((await frame()).live.to,second);
    await shot('second');
    await tap('navStop');
    await p.evaluate(()=>walk.fix('cos',1,true));
    assert.deepEqual(await preview(order,1),plan);
    assert.equal(await p.evaluate(()=>sessionStorage.getItem('cpmap.cp33.lastfix.1')),null);
    await shot('stopped');

    stage='restart';
    await approach();
    for(const i of order.keys()){
      stage='stop-'+(i+1);
      await confirmStop(i,plan);
    }
    stage='complete';
    await p.locator('.navArrived',{hasText:'已完成 3 站'}).waitFor();
    assert.equal((await counts()).watches,0);
    assert.equal((await frame()).marker,null);
    await shot('complete');
    await tap('tripFinish');
    await button('tripOpen').waitFor();
    assert.match(await p.locator('.wishHead').innerText(),/已逛 1 \/ 4/);
    stage='single-stop';
    await tap('tripOpen');
    await tap('tripEdit');
    await tap('tripClear');
    await tap('tripFirst',last);
    await tap('tripPlan');
    await button('navStart').waitFor();
    const one=await frame();
    assert.deepEqual(one.plan.order,[last]);
    assert.deepEqual(one.plan.legs,[]);
    assert.equal(one.plan.dist,0);
    assert(!one.live&&!one.marker&&!one.on);
    assert.equal(await p.locator('#page .summary').count(),0);
    await tap('navStart');
    await p.locator('.tripWaiting').waitFor();
    await p.evaluate(id=>walk.fix(id),last);
    await button('navArrive').waitFor();
    assert.equal((await frame()).live.to,last);
    await tap('navArrive');
    await p.locator('.navArrived',{hasText:'已完成 1 站'}).waitFor();
    await tap('tripFinish');
    await button('tripOpen').waitFor();
    stage='automatic-start';
    await tap('tripOpen');
    await tap('tripEdit');
    await tap('tripHall','-1');
    await tap('tripClear');
    await tap('tripToggle',first);
    await tap('tripToggle',second);
    await selection([first,second]);
    await tap('tripPlan');
    await button('navStart').waitFor();
    const pair=await ids('tripSpot');
    assert.deepEqual([...pair].sort(),[first,second].sort());
    await preview(pair,1);
    assert(await p.evaluate(([a,b])=>{
      const meters=(from,to)=>MapCP.nav.route(from,to,1).dist;
      return meters('hub',a)+meters(a,b)<=meters('hub',b)+meters(b,a);
    },pair),'preview should minimize the walk from the central plaza');
    // The first precise reading lands at the other hall's booth. Wait for
    // both the asynchronous plan and the live route to use that booth.
    const [later,here]=pair;
    await start('navStart',true);
    await p.evaluate(id=>walk.fix(id),here);
    await p.waitForFunction(id=>walk.frame?.plan?.order[0]===id&&walk.frame?.live?.to===id,here);
    await button('navArrive').waitFor();
    const moved=await frame();
    assert.equal(moved.index,0);
    assert.deepEqual(moved.plan.order,[here,later]);
    assert.equal(moved.plan.preference,1);
    assert.equal(moved.live.from,'position');
    assert(moved.live.dist<.01);
    assert.equal(await p.locator('.tripTarget b').innerText(),here);
    assert.deepEqual(await ids('tripSpot'),[later]);
    await shot('automatic-start');
    await tap('navArrive');
    await p.waitForFunction(id=>walk.frame?.live?.to===id,later);
    const next=await frame();
    assert.equal(next.index,1);
    assert.deepEqual(next.plan,moved.plan);
    assert.deepEqual([next.live.from,next.live.to,next.live.dist],moved.plan.legs[0]);
    await tap('navStop');
    await button('tripEdit').waitFor();
    assert.equal((await counts()).watches,0);
    // Safari can suspend the page between the first fix and a completed
    // multi-stop calculation. A resumed watch must see a real guidance card.
    stage='resume-while-ordering';
    await start('navStart',true);
    await p.evaluate(async id=>{
      const plan=CPTripPlanner.plan;
      let ready;
      const finished=new Promise(resolve=>{ready=resolve});
      CPTripPlanner.plan=async(...args)=>{
        const result=await plan(...args);
        CPTripPlanner.plan=plan;
        setTimeout(ready,0);
        return result;
      };
      walk.fix(id);
      window.dispatchEvent(new Event('pagehide'));
      await finished;
      window.dispatchEvent(new Event('pageshow'));
    },here);
    await button('navForce').waitFor();
    assert.equal((await counts()).watches,1);
    await p.evaluate(id=>walk.fix(id),here);
    await p.locator('#navState[data-signal="normal"]').waitFor();
    assert.equal((await frame()).live.to,here);
    await tap('navStop');
    await button('tripEdit').waitFor();
    assert.equal((await counts()).watches,0);
    assert.deepEqual(await store(),initial,'trip changed saved wishes or persisted another record');
    assert.deepEqual(errors,[]);
    console.log(engine,browser.version(),p.viewportSize(),'offline wish itinerary, permissions, arrow, stop and confirmation passed');
  }catch(error){
    console.error(engine,stage,errors,await frame().catch(()=>null));
    await shot(stage+'-failed').catch(()=>{});
    throw error;
  }finally{await ctx.close()}
}

require('./with-map.cjs')(async url=>{
  fs.mkdirSync(out,{recursive:true});
  for(const engine of (process.env.CPMAP_ENGINES||'webkit,chromium,firefox').split(',')){
    assert(['webkit','chromium','firefox'].includes(engine));
    const browser=await pw[engine].launch(engine==='chromium'?{channel:process.env.CPMAP_CHROME||'chrome'}:{});
    try{await exercise(browser,engine,url)}finally{await browser.close()}
  }
}).catch(e=>{console.error(e.stack);process.exitCode=1});
