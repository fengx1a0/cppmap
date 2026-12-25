// CPMAP_URL=http://127.0.0.1:8787/cpmap/ node tests/wall-mobile.cjs
// Synthetic geolocation only. No motion or compass permission is granted.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const pw=require('playwright-core'),phone=require('./phones.cjs');
const out=path.resolve(__dirname,'..','test-results','wall-mobile');

function sensors(){
  const watches=new Map(),requests=[];
  let seq=0;
  Object.defineProperty(navigator,'geolocation',{value:{
    watchPosition(ok){watches.set(++seq,ok);return seq},
    clearWatch(id){watches.delete(id)},
    getCurrentPosition(ok,fail,options){requests.push({ok,options})}
  }});
  Object.defineProperty(navigator,'permissions',{value:{query:async()=>({state:'granted'})}});
  Object.defineProperty(window,'Accelerometer',{value:undefined});
  for(const key of ['DeviceMotionEvent','DeviceOrientationEvent']){
    if(!window[key])window[key]=function(){};
    Object.defineProperty(window[key],'requestPermission',{configurable:true,value:async()=>'denied'});
  }
  window.wall={
    counts:()=>[watches.size,requests.length],
    fix(point,force){
      if(watches.size!==1)throw Error('Expected one location watch');
      const [latitude,longitude]=CPGeo.unproject(...point);
      const ok=force?requests.at(-1).ok:watches.values().next().value;
      ok({timestamp:Date.now(),coords:{latitude,longitude,accuracy:4,speed:null,heading:null}});
      if(force)return requests.at(-1).options;
    }
  };
}

function observe(){
  const M=MapCP,hall=x=>M.world(1,x,9.54).slice(0,2);
  const a=hall(179.4),b=hall(180.6),inside=hall(180.01);
  const point=at=>({k:'position',name:'位置',h:1,p:at,at});
  const detour=M.nav.route(point(a),point(b))?.dist;
  if(!(Math.abs(M.distance(a,b)-1.2)<.001&&detour>40&&detour<42&&
       M.nav.clear(a,.35)&&M.nav.clear(b,.35)&&!M.nav.clear(inside,.18)&&!M.nav.straight(a,b,.18)))
    throw Error('Check the 1.1 hall partition on this edition of the map');

  // A snapped wall fix can change the route without changing rounded metres.
  // Compare the displayed route by identity and sample the actual marker ink.
  const draw=CPNavUI.draw;
  let route,revision=0;
  CPNavUI.draw=function(ctx,v,loc,state){
    const marker=CPNavUI.marker(state);
    wall.frame=null;
    if(!marker||!loc.guiding)return draw.apply(this,arguments);
    const t=loc.track,[x,y]=v.at(marker.point),scale=ctx.getTransform().a;
    const pixels=()=>ctx.getImageData((x-20)*scale,(y-20)*scale,40*scale,40*scale).data;
    const before=pixels();
    draw.apply(this,arguments);
    const after=pixels();
    let ink=0;
    for(let i=0;i<after.length;i+=4){
      const r=after[i],g=after[i+1],b=after[i+2];
      if(Math.abs(r-before[i])+Math.abs(g-before[i+1])+Math.abs(b-before[i+2])<12)continue;
      if(marker.uncertain?r-b>100&&r-g>45:b-r>100&&g-r>35)ink++;
    }
    if(route!==t.route){route=t.route;revision++}
    wall.frame={point:marker.point,fix:t.lastFix,revision,progress:t.progress,uncertain:marker.uncertain,
      painted:ink>30*scale**2&&document.elementFromPoint(x,y)===ctx.canvas,zoom:v.k,
      centered:Math.hypot(x-v.cx,y-v.cy)<1};
  };
  return {a,b,inside,hallMove:hall(174.6),goal:M.index.cos.at.slice(0,2)};
}

function readCard(){
  const el=q=>document.querySelector(q);
  const visible=node=>!!node?.getClientRects().length;
  const state=el('#navState'),controls=['navForce','overview','navCenter','navStop'];
  const blocked=controls.filter(act=>{
    const button=el('[data-act="'+act+'"]');
    if(!visible(button)||button.disabled)return true;
    const r=button.getBoundingClientRect();
    return !button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  });
  return {
    frame:wall.frame,blocked,signal:state?.dataset.signal,label:state?.innerText,
    color:state&&getComputedStyle(state).color,
    range:visible(el('#navRange'))?el('#navRange').innerText:'',
    left:el('.summary strong')?.innerText,next:visible(el('#navNext'))?el('#navNext').innerText:'',
    toast:visible(el('#toaster'))?el('#toaster').innerText:'',
    unexpected:[...document.querySelectorAll('#navCaution,[data-act="navArrive"],.navArrived,dialog,[role="dialog"]')]
      .filter(visible).map(node=>node.innerText)
  };
}

async function exercise(browser,engine,url){
  const ctx=await browser.newContext({...phone(engine),serviceWorkers:'block'});
  await ctx.addInitScript(sensors);
  const p=await ctx.newPage(),errors=[];
  let stage='plan';
  p.setDefaultTimeout(6500);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('dialog',async d=>{errors.push(d.message());await d.dismiss()});
  const button=act=>p.locator('[data-act="'+act+'"]');
  const tap=act=>button(act).tap();
  const shot=name=>p.screenshot({path:path.join(out,engine+'-'+name+'.png'),scale:'css'});
  const counts=()=>p.evaluate(()=>wall.counts());
  const fix=async(point,force=false)=>{
    const options=await p.evaluate(args=>wall.fix(...args),[point,force]);
    await p.clock.runFor(64);
    return options;
  };
  async function calibrate(point){
    const requests=(await counts())[1];
    await tap('navForce');
    assert(await button('navForce').isDisabled());
    assert.deepEqual(await counts(),[1,requests+1]);
    const opts=await fix(point,true);
    assert(opts.enableHighAccuracy&&opts.maximumAge===0);
  }
  async function check(signal,point,expected,toast='',tolerance=.01){
    const card=await p.evaluate(readCard),{frame}=card;
    assert.deepEqual(card.blocked,[]);
    assert.deepEqual(card.unexpected,[]);
    assert.equal(card.toast,toast);
    assert.equal(card.signal,signal);
    assert.equal(card.label,signal==='normal'?'信号正常':'信号弱');
    assert.equal(card.color,signal==='normal'?'rgb(8, 116, 88)':'rgb(148, 80, 8)');
    assert.match(card.range,/预估范围/);
    assert.equal(card.range.includes('上次位置'),signal==='weak');
    assert.match(card.next,/米后/);
    assert(Number(card.left)>0);
    assert(frame?.painted,'missing or covered position marker');
    assert(frame.centered,'lost map follow');
    assert.equal(frame.uncertain,signal!=='normal');
    assert(Math.hypot(frame.point[0]-point[0],frame.point[1]-point[1])<tolerance,'wrong marker '+frame.point);
    if(expected){
      assert.equal(frame.revision,expected.frame.revision,'replaced route');
      assert.equal(frame.progress,expected.frame.progress);
      assert.deepEqual(frame.fix,expected.frame.fix,'renewed or replaced a trusted fix');
      assert.equal(card.left,expected.left);
      assert.equal(card.next,expected.next);
    }
    return card;
  }
  try{
    const start=Date.parse('2026-12-26T10:00:00+08:00');
    await p.clock.install({time:start});
    await p.clock.pauseAt(start+10000);
    await p.goto(url,{timeout:20000});
    await p.clock.runFor(400);
    await tap('plan');
    for(const [act,text,id] of [['from','中央广场','hub'],['to','COS 入口','cos']]){
      await tap(act);
      await p.locator('#search').fill(text);
      await p.locator('[data-act="choose"][data-id="'+id+'"]').first().tap();
    }
    await button('navStart').waitFor();
    assert.deepEqual(await counts(),[0,0]);
    const {a,b,inside,hallMove,goal}=await p.evaluate(observe);
    const release=await p.locator('meta[name="cpmap-release"]').getAttribute('content');
    console.log(engine,browser.version(),p.viewportSize(),'release',release);
    for(const [name,origin,jump,move] of [
      ['across-wall',a,b,hallMove],['inside-wall',a,inside,hallMove],
      ['open-area',[20,0],[100,0],[24.8,0]],['false-arrival',[20,0],goal,[24.8,0]]
    ]){
      stage=name+'-start';
      await tap('navStart');
      await p.locator('#navState[data-signal="finding"]').waitFor();
      await fix(origin);
      const initial=await check('normal',origin);
      if(name==='across-wall')await shot('start');

      // Seven independent callbacks at 1 Hz span six full seconds. Run the
      // app's timers too, including refreshes while the signal is weak.
      for(let i=1;i<=7;i++){
        stage=name+'-'+i+'s';
        await p.clock.fastForward(1000-64);
        await fix(jump);
        await check('weak',origin,initial);
      }
      await shot(name);
      stage=name+'-force';
      await calibrate(jump);
      await check('weak',origin,initial,'校准失败');
      if(name==='across-wall')await shot('blocked-calibration');
      await tap('overview');await p.clock.runFor(320);
      assert((await p.evaluate(readCard)).frame.zoom<initial.frame.zoom);
      await tap('navCenter');await p.clock.runFor(320);
      await check('weak',origin,initial,'校准失败');

      stage=name+'-recovery';
      // The very first plausible return should restore the signal, whether
      // delivered by the watch or by retrying the failed calibration.
      const retry=name==='inside-wall'||name==='false-arrival';
      if(retry)await calibrate(origin);
      else await fix(origin);
      const back=await check('normal',origin,null,retry?'校准成功':'校准失败');
      assert(back.frame.fix.at>initial.frame.fix.at);
      assert.equal(back.left,initial.left);
      assert.equal(back.next,initial.next);
      if(name==='inside-wall')await shot('restored-calibration');
      await p.clock.fastForward(3000);
      await fix(move);
      // Allow the normal sub-metre projection onto the planned aisle.
      const resumed=await check('normal',move,null,'',.6);
      assert.equal(resumed.frame.revision,initial.frame.revision);
      assert(Number(initial.left)-Number(resumed.left)>=4,'did not resume on the original route');
      if(name==='across-wall'||name==='open-area')await shot(name+'-recovered');
      await tap('navStop');
      await button('navStart').waitFor();
      assert.equal((await counts())[0],0);
      console.log(engine,name,'PASS, remaining metres',initial.left,'→',resumed.left);
    }
    assert.deepEqual(errors,[]);
  }catch(e){
    console.error(engine,stage,errors,await p.evaluate(readCard).catch(()=>null));
    await shot(stage+'-failed').catch(()=>{});
    throw e;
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
