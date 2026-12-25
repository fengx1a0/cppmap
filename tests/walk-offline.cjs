// Browser-only network switch and synthetic phone readings. Run against a served build.
'use strict';
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs');
const pw=require('playwright-core'),phone=require('./phones.cjs');
const out=path.resolve(__dirname,'..','test-results','walk-offline');
fs.mkdirSync(out,{recursive:true});

function sensors(){
  const android=/Android/.test(navigator.userAgent);
  let time=Date.now(),sequence=0;
  Date.now=()=>time;
  const watchers=new Map();
  Object.defineProperty(navigator,'geolocation',{value:{
    watchPosition(ok,fail){watchers.set(++sequence,{ok,fail});return sequence},
    clearWatch(id){watchers.delete(id)},
    getCurrentPosition(){} // A silent provider gives no response to a fresh request either.
  }});
  for(const key of ['DeviceMotionEvent','DeviceOrientationEvent']){
    if(!window[key])window[key]=function(){};
    Object.defineProperty(window[key],'requestPermission',{configurable:true,value:android?undefined:async()=>'granted'});
  }
  window.walkTest={
    count:()=>watchers.size,
    fix(x,accuracy=4){
      const [latitude,longitude]=CPGeo.unproject(x,0);
      time+=3000;
      for(const w of [...watchers.values()])w.ok({timestamp:time,coords:{latitude,longitude,accuracy,heading:null,speed:null}});
    },
    unavailable(){for(const w of [...watchers.values()])w.fail({code:2})},
    silence(ms){time+=ms},
    move(seconds,strength){
      const start=time,heading=CPGeo.toTrue(90)-CPGeo.declination;
      for(let i=1;i<=seconds*60;i++){
        const t=i/60;time=start+Math.round(1000*t);
        const angle=android?screen.orientation?.angle||0:window.orientation||0;
        const orientation=new Event(android?'deviceorientationabsolute':'deviceorientation');
        Object.assign(orientation,{beta:18,gamma:0},android?{absolute:true,alpha:(angle-heading+360)%360}:
          {webkitCompassHeading:(heading-angle+360)%360,webkitCompassAccuracy:4});
        window.dispatchEvent(orientation);
        window.dispatchEvent(Object.assign(new Event('devicemotion'),{
          accelerationIncludingGravity:{x:0,y:0,z:9.80665+strength*Math.sin(4*Math.PI*t)}
        }));
      }
    }
  };
}

async function exercise(browser,engine,native,url){
  const ctx=await browser.newContext({...phone(engine),...(native?{permissions:['geolocation'],geolocation:{latitude:0,longitude:0,accuracy:4}}:{})});
  const log=(...args)=>console.log(engine,...args);
  if(!native)await ctx.addInitScript(sensors);
  else if(engine==='webkit')await ctx.addInitScript(()=>{
    for(const key of ['DeviceMotionEvent','DeviceOrientationEvent']){
      if(!window[key])window[key]=function(){};
      Object.defineProperty(window[key],'requestPermission',{configurable:true,value:async()=>'denied'});
    }
  });
  const p=await ctx.newPage(),errors=[],requests=[];
  p.setDefaultTimeout(6500);
  p.on('pageerror',e=>errors.push(e.message));
  const tap=(act,id)=>p.locator('[data-act="'+act+'"]'+(id?'[data-id="'+id+'"]':'')).first().tap();
  const shot=stage=>p.screenshot({path:path.join(out,engine+'-'+stage+'.png'),scale:'css'});
  async function check(stage,level,meters,walking=false){
    await p.locator('#navState[data-signal="'+level+'"]').waitFor();
    const state=await p.evaluate(()=>({
      online:navigator.onLine,signal:document.querySelector('#navState').innerText,
      distance:document.querySelector('.summary strong').innerText,range:document.querySelector('#navRange').innerText
    }));
    log(stage,JSON.stringify(state));
    assert.equal(state.online,stage==='online'||stage==='reconnected');
    assert.equal(state.range.includes('步行估算'),walking);
    if(meters!==null)assert.equal(state.distance,String(meters));
    return Number(state.distance);
  }
  const fix=(x,accuracy=4)=>p.evaluate(([x,a])=>walkTest.fix(x,a),[x,accuracy]);
  async function plan(){
    await tap('plan');
    for(const [act,name,id] of [['from','中央广场','hub'],['to','COS 入口','cos']]){
      await tap(act);
      await p.locator('#search').fill(name);
      await tap('choose',id);
    }
    await p.locator('[data-act="navStart"]').waitFor();
    assert.equal(await p.locator('.summary strong').innerText(),'243');
  }
  async function probe(online){
    const result=await p.evaluate(async()=>{
      const ok=await fetch('./sw.js?probe='+Math.random(),{cache:'no-store'}).then(r=>r.ok,()=>false);
      return [navigator.onLine,ok];
    });
    log('online flag and uncached GET',result);
    assert.deepEqual(result,[online,online]);
  }
  try{
    await p.goto(url,{timeout:20000});
    await p.locator('#app').waitFor();
    const release=await p.locator('meta[name="cpmap-release"]').getAttribute('content');
    log(browser.version(),p.viewportSize(),url,release,native?'browser geolocation':'sensor replay');
    // First installation fetches the whole map a second time. Give that
    // network transfer the same budget as the initial navigation.
    const installedAt=Date.now();
    await p.waitForFunction(()=>navigator.serviceWorker?.controller?.state==='activated',null,{timeout:20000});
    log('offline cache activation (ms)',Date.now()-installedAt);
    assert(await p.evaluate(async build=>!!await caches.match(new URL('./',location.href).href,{cacheName:'cpmap-'+build}),release));
    await probe(true);
    await plan();
    if(native){
      const point=x=>p.evaluate(x=>{
        const [latitude,longitude]=CPGeo.unproject(x,0);
        return {latitude,longitude,accuracy:4};
      },x);
      await ctx.setGeolocation(await point(0));
      await tap('navStart');await check('online','normal',243);
      await ctx.setOffline(true);await probe(false);
      for(const x of [7,14]){
        await ctx.setGeolocation(await point(x));
        await p.waitForFunction(m=>document.querySelector('.summary strong')?.innerText===String(m),243-x);
        await check('offline-browser-fix','normal',243-x);
      }
      await shot('browser-geolocation');await tap('navStop');
      assert.deepEqual(errors,[]);
      log('browser geolocation PASS');
      return;
    }
    await tap('navStart');
    await fix(0);await check('online','normal',243);
    await ctx.setOffline(true);await probe(false);
    const observe=r=>requests.push(r.method()+' '+new URL(r.url()).pathname);
    p.on('request',observe);
    await fix(4);await check('offline-fix-1','normal',239);
    await fix(8);await check('offline-fix-2','normal',235);
    await shot('offline-fix');
    await p.evaluate(()=>walkTest.silence(10500));
    await check('no-callback','none',235);
    await p.evaluate(()=>walkTest.move(3,0));
    await check('stationary','none',235);
    await p.evaluate(()=>walkTest.move(9,1.5));
    const estimate=await check('walking','none',null,true);
    assert(estimate>=220&&estimate<=227);
    await shot('walking');
    await fix(26);await check('restored','normal',217);
    await fix(29,90);await check('coarse','weak',217);
    await fix(29);await check('precise','normal',214);
    await p.evaluate(()=>walkTest.unavailable());
    await check('provider-error','none',214);
    await fix(32);await check('restored-again','normal',211);
    await shot('restored');
    await tap('overview');
    const scale=()=>p.locator('#scale').evaluate(el=>parseFloat(el.lastElementChild.style.width)/parseFloat(el.firstElementChild.textContent));
    await p.waitForTimeout(550); // Allow the route overview transition to finish.
    const before=await scale();
    await tap('plus');await p.waitForTimeout(120);
    const zoomed=await scale();
    await tap('minus');await p.waitForTimeout(120);
    const restored=await scale();
    log('map zoom pixels per meter',before,zoomed,restored);
    assert(zoomed>before*1.35&&Math.abs(restored-before)<.05);
    await tap('navCenter');
    await check('recenter','normal',211);
    await tap('navStop');assert.equal(await p.evaluate(()=>walkTest.count()),0);
    p.off('request',observe);log('navigation requests',requests);assert.deepEqual(requests,[]);
    const response=await p.reload();
    await p.locator('#app').waitFor();
    log('offline reload HTTP',response.status(),'fromServiceWorker',response.fromServiceWorker());
    assert(response.ok()&&response.fromServiceWorker());
    await probe(false);
    await plan();await tap('navStart');
    await p.evaluate(()=>walkTest.unavailable());
    await check('offline-start-no-fix','none','—');
    await p.evaluate(()=>walkTest.move(3,1.5));
    await check('no-anchor','none','—');
    await fix(0);await check('offline-first-fix','normal',243);
    await ctx.setOffline(false);await probe(true);
    await fix(4);await check('reconnected','normal',239);
    await tap('navStop');
    assert.deepEqual(errors,[]);
    log('PASS');
  }catch(e){
    await shot('failed').catch(()=>{});
    console.error(engine,e.stack,errors,requests);
    process.exitCode=1;
  }finally{await ctx.close()}
}

require('./with-map.cjs')(async url=>{
  for(const engine of ['webkit','chromium']){
    const browser=await pw[engine].launch(engine==='chromium'?{channel:process.env.CPMAP_CHROME||'chrome'}:{});
    try{
      await exercise(browser,engine,false,url);
      await exercise(browser,engine,true,url);
    }finally{await browser.close()}
  }
}).catch(e=>{console.error(e);process.exitCode=1});
