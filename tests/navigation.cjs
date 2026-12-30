// Test-only device and route inputs. Nothing from this file is built or served.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process');
const {once}=require('node:events');
const pw=require('playwright-core');
const home=path.resolve(__dirname,'..');
process.chdir(home);
const phone=require('./phones.cjs');
const w={};
require('../tools/load-event.cjs').loadEvent(w);
for(const name of ['floor','map','routing','geo','tracker']){
  Function('window',fs.readFileSync(name+'.js','utf8'))(w);
}
const ll=(x,y,accuracy=4)=>{
  const [latitude,longitude]=w.CPGeo.unproject(x,y);
  return {latitude,longitude,accuracy};
};
async function exercise(engine,url){
const android=engine!=='webkit';
const label=android?'Android '+engine+' profile':'iPhone WebKit profile';
const out=path.resolve('test-results/navigation',android?engine:'.');
fs.mkdirSync(out,{recursive:true});
const shots=async(p,file)=>{
  await p.waitForTimeout(75);
  await p.screenshot({path:path.join(out,file+'.png'),scale:'css'});
};
const button=(p,act,id)=>p.locator('[data-act="'+act+'"]'+(id==null?'':'[data-id="'+id+'"]')).first();
const press=(p,a,id)=>button(p,a,id).tap();
const text=(p,css)=>p.locator(css).first().innerText();
const waitText=(p,css,s)=>p.locator(css).filter({hasText:s}).first().waitFor();
async function signal(p,level){
  const label={normal:'信号正常',weak:'信号弱',none:'无信号',finding:'定位中'}[level];
  const state=p.locator('#navState[data-signal="'+level+'"]');
  await state.waitFor();
  assert.equal(await state.innerText(),label);
}
async function range(p,walking=false,direction){
  const node=p.locator('#navRange');
  await node.waitFor();
  const value=await node.innerText();
  assert.match(value,/预估范围\s*[1-9]\d*\s*米/);
  assert.equal(value.includes('步行估算'),walking,value);
  if(direction)assert.match(await node.getAttribute('aria-label'),direction);
}
async function unlocated(p,level){
  await signal(p,level);
  assert.equal(await text(p,'.summary strong'),'—');
  assert.equal(await p.locator('#navRange').isVisible(),false);
  assert.equal(await button(p,'navArrive').isVisible(),false);
}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const options=(width,height)=>phone(engine,{width,height});
const errors=[];
async function open(ctx,url) {
  const p=await ctx.newPage();p.setDefaultTimeout(6500);
  p.on('pageerror',e=>errors.push(e.message.slice(0,180)));
  p.on('console',e=>{if(e.type()==='error')errors.push(e.text().slice(0,180))});
  await p.goto(url,{timeout:20000});
  await p.locator('#app').waitFor();
  return p;
}
async function enterRoute(p,url,a='hub',b='cos'){
  // Use the public route selector, not a pre-populated internal tracking state.
  await press(p,'plan');
  await press(p,'from');
  await p.locator('#search').fill(w.MapCP.index[a].k==='booth'?a:w.MapCP.index[a].name);
  await press(p,'choose',a);
  await press(p,'to');
  await p.locator('#search').fill(w.MapCP.index[b].k==='booth'?b:w.MapCP.index[b].name);
  await press(p,'choose',b);
  await button(p,'navStart').waitFor();
}
async function checkControls(page){
  const conflicts=await page.evaluate(()=>{
    const miss=[];
    for(const b of document.querySelectorAll('#panel button,#tools button,#locateReadout')){
      const r=b.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      if(!r.width||!r.height||getComputedStyle(b).visibility==='hidden')continue;
      const list=b.closest('.scroller');
      if(list){const box=list.getBoundingClientRect();if(y<box.top||y>box.bottom)continue}
      if(!b.contains(document.elementFromPoint(x,y)))miss.push(b.dataset.act);
    }
    return miss;
  });
  assert.deepEqual(conflicts,[]);
}
async function platformAPI(browser,url){
  // The browser's Geolocation implementation with test positions supplied by Playwright.
  const ctx=await browser.newContext({...options(402,874),geolocation:ll(0,0),permissions:['geolocation']});
  // Playwright Firefox 1589's juggler/content/main.js timestamps all supplied
  // coordinates 24 hours ahead. Align just this test context's wall clock,
  // leaving the production future/stale-fix rejection and API unchanged.
  if(engine==='firefox')await ctx.addInitScript(()=>{
    const now=Date.now;
    Date.now=()=>now()+86400000;
  });
  if(!android)await ctx.addInitScript(()=>{
    for(const key of ['DeviceMotionEvent','DeviceOrientationEvent']){
      if(!window[key])window[key]=function(){};
      Object.defineProperty(window[key],'requestPermission',{configurable:true,value:async()=>'denied'});
    }
  });
  const p=await open(ctx,url);
  try{
    await press(p,'locate');
    await waitText(p,'#locateReadout','系统定位');
    await shots(p,'location-only');
    await press(p,'grip');
    assert.equal(await p.locator('#locate').getAttribute('aria-label'),'停止定位');
    assert(await p.locator('#locate').isVisible());
    await checkControls(p);
    await press(p,'locate');
    await press(p,'grip');
    await enterRoute(p,url);
    if(android)assert.doesNotMatch(await text(p,'#page'),/Safari|iPhone/);
    await shots(p,'planned');
    await press(p,'navStart');
    await signal(p,'normal');await range(p);
    assert.equal(await text(p,'.summary strong'),'243');
    // Real browser providers can repeat the identical fix while stationary.
    await press(p,'navForce');
    await waitText(p,'#toaster',/^校准成功$/);
    assert.equal(await text(p,'.summary strong'),'243');
    await press(p,'navForce');
    await ctx.setGeolocation(ll(12,0));
    await waitText(p,'.summary strong','231');
    await waitText(p,'#toaster',/^校准成功$/);
    await shots(p,engine+'-position');
    await checkControls(p);
    await press(p,'overview');await press(p,'navCenter');await press(p,'navStop');
    assert.equal(await text(p,'.pagehead h2'),'步行路线');
    await ctx.setGeolocation(ll(16,0));await delay(150);
    assert.equal(await text(p,'.summary strong'),'243');
    const consent=await p.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.includes('lastfix')));
    assert.deepEqual(consent,[]);
    // A fresh lookup after search and the transition to live navigation use
    // the engine's own location API, with test coordinates from Playwright.
    await p.reload();await p.locator('#tabs').waitFor();
    await p.locator('#search').fill('COS 入口');await press(p,'choose','cos');
    await press(p,'dest');await button(p,'navStart').waitFor();
    assert.match(await button(p,'from').innerText(),/当前位置.*中央广场/);
    assert.equal(await text(p,'.summary strong'),'227');
    await checkControls(p);await shots(p,'current-origin');
    await press(p,'navStart');
    assert.equal(await button(p,'navForce').innerText(),'强制校准');
    await ctx.setGeolocation(ll(23,0));
    await waitText(p,'.summary strong','220');
    await signal(p,'normal');await range(p);
    await press(p,'navStop');
    assert.equal(await p.locator('.steps').count(),0);
    assert.equal((await button(p,'from').locator('b').innerText()),'当前位置');
    assert.deepEqual(await p.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.includes('lastfix'))),[]);
    console.log(label,'native Geolocation API: opt-in, current origin, moving fix, remaining distance, stop and session cleanup passed');
  }catch(e){await shots(p,'api-failed');throw e}
  finally{await ctx.close()}
}

// Synthetic event streams allow repeatable tests of loss, drift,
// delayed fixes, missing permissions and recovery, without using phone data.
function synthetic(missing=false){
  const android=/Android/.test(navigator.userAgent);
  const firefox=/Firefox/.test(navigator.userAgent);
  let time=Date.now(),seq=0,touches=0,retired;
  const listeners=new Map(),samples=[];
  Date.now=()=>time;
  let permission='granted';
  const fake={get count(){return listeners.size}, get prompts(){return touches},
    get samples(){return samples.length},
    sample(point,index=0){
      const {ok,options}=samples.splice(index,1)[0];
      ok({timestamp:++time,coords:point});
      return options;
    },
    late(point){retired({timestamp:++time,coords:point})},
    hidden(hidden){
      Object.defineProperty(document,'hidden',{configurable:true,value:hidden});
      Object.defineProperty(document,'visibilityState',{configurable:true,value:hidden?'hidden':'visible'});
      document.dispatchEvent(new Event('visibilitychange'));
    },
    permit(s){permission=s},
    good(point,ms=1000){
      time+=ms;
      for(const [fn] of [...listeners.values()])fn({timestamp:time,coords:{...point,heading:null,speed:null}});
    },
    bad(code=2){for(const [,fn] of [...listeners.values()])fn({code})},
    walk(seconds,h=null,z=1.5){
      const start=time;
      for(let i=1;i<=seconds*60;i++){
        const f=i/60;time=start+Math.round(f*1000);
        if(h!=null){
          const e=new Event(android&&!firefox?'deviceorientationabsolute':'deviceorientation');
          const angle=android?screen.orientation?.angle||0:Number.isFinite(window.orientation)?window.orientation:(innerWidth>innerHeight?90:0);
          if(android)Object.assign(e,{absolute:true,alpha:(angle-h+360)%360,beta:18,gamma:0});
          else Object.assign(e,{webkitCompassHeading:(h-angle+360)%360,webkitCompassAccuracy:4,beta:18,gamma:0});
          window.dispatchEvent(e);
          if(android)window.dispatchEvent(Object.assign(new Event('deviceorientation'),{alpha:7,absolute:false,beta:12,gamma:0}));
        }
        const m=new Event('devicemotion');
        Object.assign(m,{accelerationIncludingGravity:{x:0,y:0,z:9.80665+z*Math.sin(4*Math.PI*f)}});
        window.dispatchEvent(m);
      }
    }
  };
  window.sensors=fake;
  if(missing)delete Navigator.prototype.geolocation;
  else Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
    watchPosition(good,bad){listeners.set(++seq,[good,bad]);return seq},
    getCurrentPosition(ok,fail,options){samples.push({ok,fail,options})},
    clearWatch(id){retired=listeners.get(id)[0];listeners.delete(id)}
  }});
  for(const key of ['DeviceMotionEvent','DeviceOrientationEvent']){
    if(!window[key])window[key]=function(){};
    // Most Android browsers subscribe directly. The opt-in iOS branch has two
    // explicit permission methods. Denied mode is also exercised on Android.
    Object.defineProperty(window[key],'requestPermission',{configurable:true,
      get:()=>android&&permission==='granted'?undefined:()=>{touches++;return Promise.resolve(permission)}});
  }
}
async function replay(browser,url,width,height){
  const ctx=await browser.newContext(options(width,height));
  await ctx.addInitScript(synthetic);
  const p=await open(ctx,url),tag=width+'x'+height;
  const gps=(x,y,ms=1000,a=4)=>p.evaluate(([c,n])=>window.sensors.good(c,n),[ll(x,y,a),ms]);
  const loss=code=>p.evaluate(c=>window.sensors.bad(c),code);
  // Facing due east in the venue's local axes, with local magnetic variation.
  const move=(seconds,z=1.5)=>p.evaluate(([s,head,z])=>window.sensors.walk(s,head,z),[seconds,w.CPGeo.toTrue(90)-w.CPGeo.declination,z]);
  const left=async()=>Number(await text(p,'.summary strong'));
  const counts=()=>p.evaluate(()=>[sensors.count,sensors.prompts]);
  // An older periodic request can still be queued after revoking permission.
  // Identify the request issued by this gesture and deliver it independently.
  async function force(){
    const index=await p.evaluate(()=>sensors.samples);
    await press(p,'navForce');
    assert.equal(await p.evaluate(()=>sensors.samples),index+1);
    return (x,y)=>p.evaluate(([c,i])=>sensors.sample(c,i),[ll(x,y),index]);
  }
  try{
    assert.deepEqual(await counts(),[0,0]);
    await enterRoute(p,url);
    assert.deepEqual(await counts(),[0,0]);
    await press(p,'navStart');
    assert.deepEqual(await counts(),[1,android?0:2]);
    await unlocated(p,'finding');
    await checkControls(p);
    await loss(2);await unlocated(p,'none');await shots(p,'waiting-'+tag);
    await move(3);await unlocated(p,'none');
    await gps(0,0);await signal(p,'normal');await range(p);
    assert.equal(await left(),243);
    await loss(2);await signal(p,'none');await range(p);
    await move(3,0);assert.equal(await left(),243,'stationary phone moved');
    await ctx.setOffline(true);
    const calls=[];
    p.on('request',r=>calls.push(new URL(r.url()).pathname));
    await move(9);
    const estimate=await left();
    assert(estimate>=228&&estimate<=235,'unexpected estimate '+estimate);
    await signal(p,'none');await range(p,true,android?/手机朝向/:undefined);
    await shots(p,'steps-'+tag);
    await checkControls(p);
    await gps(18,0);
    await signal(p,'normal');await range(p);assert.equal(await left(),225);
    assert.notEqual(estimate,225,'test must exercise a real correction');
    await gps(20,0,1000,90);
    await signal(p,'weak');await range(p);
    assert.equal(await left(),225,'coarse fix moved precise location');
    await gps(21,0);assert.equal(await left(),222);
    await shots(p,'corrected-'+tag);
    await press(p,'prefer','1');await checkControls(p);
    assert.equal(await button(p,'prefer','1').getAttribute('aria-pressed'),'true');
    assert.equal(await left(),222);
    await press(p,'overview');await shots(p,'progress-'+tag);
    await press(p,'navCenter');await press(p,'navStop');
    assert.equal((await counts())[0],0);
    await press(p,'navStart');await loss(1);await shots(p,'denied-'+tag);
    await unlocated(p,'none');assert.equal((await counts())[0],0);
    const retry=await force();
    const opts=await retry(0,0);
    assert(opts.enableHighAccuracy&&opts.maximumAge===0);
    await waitText(p,'#toaster',/^校准成功$/);
    await signal(p,'normal');await range(p);
    assert.equal((await counts())[0],1);
    assert.equal(await button(p,'navArrive').isVisible(),false);
    await gps(243,0,110000);await button(p,'navArrive').waitFor();
    assert.equal(await text(p,'.pagehead h2'),'正在导航');
    await gps(243,0,2100);
    await p.locator('.navArrived').waitFor();
    assert.equal(await left(),0);
    assert.equal((await counts())[0],0);
    await shots(p,'arrived-'+tag);
    await press(p,'navStop');
    assert.deepEqual(calls,[],'offline navigation initiated a network request');
    await ctx.setOffline(false);
    await p.reload();await p.locator('#app').waitFor();
    await enterRoute(p,url,'normal','壹A01');
    await press(p,'navStart');await gps(71,70);
    assert.equal(await left(),281);
    const prompts=(await counts())[1];
    const interrupted=await force();
    await p.evaluate(()=>sensors.hidden(true));
    assert.deepEqual(await counts(),[0,prompts]);
    // Both replies lie further down the same path. Either would advance the
    // walk if delivered, even with the tracker's jump rejection enabled.
    await interrupted(71,65);
    await p.evaluate(()=>sensors.hidden(false));
    assert.deepEqual(await counts(),[1,prompts]);
    await p.evaluate(c=>sensors.late(c),ll(71,60));
    await signal(p,'finding');
    assert.equal(await left(),281,'a callback from before suspension changed progress');
    assert.equal(await p.locator('#toaster').isVisible(),false);
    // The next hall is 315 walking metres away. A flight in 18 seconds
    // cannot replace the route. Allow the same fix after a plausible walk.
    const [x,y]=w.MapCP.index['贰T69'].at;
    await gps(x,y,18000);await signal(p,'weak');
    assert.equal(await left(),281,'impossible jump changed progress');
    await gps(x,y,210000);await signal(p,'normal');
    assert.equal(await left(),201);
    assert.match(await button(p,'to').innerText(),/壹A01/);
    await shots(p,'reacquired-'+tag);
    await loss(1);await unlocated(p,'none');
    assert.deepEqual(await counts(),[0,prompts]);
    const abandoned=await force();
    await press(p,'back');await abandoned(0,0);
    assert.deepEqual(await counts(),[0,prompts]);
    assert.equal(await p.locator('#toaster').isVisible(),false);
    assert.equal(await p.evaluate(()=>sessionStorage.getItem('cpmap.cp33.lastfix.1')),null);
    console.log(label,tag, {estimate,corrected:225,arrival:0},'denied, stationary, recovery, offline, force calibration, resume and cleanup passed');
  }catch(e){await shots(p,'failed-'+tag);throw e}
  finally{await ctx.close()}
}
async function switchRoutes(browser,url){
  const ctx=await browser.newContext(options(390,844));
  await ctx.addInitScript(synthetic);
  const p=await open(ctx,url);
  const fire=(x,y,ms=1000,a=4)=>p.evaluate(([c,n])=>window.sensors.good(c,n),[ll(x,y,a),ms]);
  try{
    await enterRoute(p,url);
    await press(p,'navStart');
    await fire(0,0);
    await fire(400,400);
    await unlocated(p,'none');
    assert.equal(await p.locator('.steps').isVisible(),false);
    await fire(3,0);await signal(p,'normal');
    await fire(0,20,18000);
    await signal(p,'normal');
    const off=await text(p,'#page .steps');
    assert.match(off,/当前位置/);
    assert.equal(await p.locator('.spot b').last().innerText(),'COS 入口');
    await shots(p,'rerouted');
    await press(p,'overview');await press(p,'navCenter');
    await press(p,'grip');await waitText(p,'#locateReadout','信号正常');
    assert.equal(await p.locator('#navRange').isVisible(),false);
    await p.evaluate(()=>{sensors.bad(2);sensors.walk(4)});
    await waitText(p,'#locateReadout','无信号');await waitText(p,'#locateReadout','步行估算');
    await p.waitForFunction(()=>sensors.samples===1);
    const sampleOptions=await p.evaluate(c=>sensors.sample(c),ll(0,24));
    assert(sampleOptions.enableHighAccuracy&&sampleOptions.maximumAge===0&&sampleOptions.timeout<=3000);
    await waitText(p,'#locateReadout','信号正常');
    assert.doesNotMatch(await text(p,'#locateReadout'),/步行估算/);
    await press(p,'navReadout');
    await signal(p,'normal');await range(p);
    await press(p,'navStop');
    await press(p,'back');await p.reload();await p.locator('#tabs').waitFor();
    await enterRoute(p,url,'壹A01','壹A10');
    await press(p,'navStart');
    const [x,y]=w.MapCP.index['壹A01'].at;
    await fire(x,y);
    assert.equal(await button(p,'navArrive').isVisible(),false);
    await p.evaluate(()=>sensors.bad(2));
    await p.evaluate(()=>sensors.walk(5,null));
    await button(p,'navArrive').waitFor();
    assert.equal(await text(p,'.pagehead h2'),'正在导航');
    await signal(p,'none');await range(p,true);
    await press(p,'navArrive');await p.locator('.navArrived').waitFor();
    await press(p,'navStop');
    await p.reload();await p.locator('#app').waitFor();
    await p.evaluate(()=>sensors.permit('denied'));
    await enterRoute(p,url);
    await press(p,'navStart');await fire(0,0);
    await p.evaluate(()=>{sensors.bad(2);sensors.walk(5,null)});
    await signal(p,'none');await range(p);
    assert.equal(await text(p,'.summary strong'),'243');
    await press(p,'navStop');
    assert.equal(await p.evaluate(()=>sensors.count),0);
    console.log('Outside, reliable reacquisition, off-route replanning, collapsed card, estimates at adjacent booths and disabled sensors passed');
  }catch(err){await shots(p,'switch-failed');throw err}
  finally{await ctx.close()}
}

// A host app may omit sensor APIs, grant only coarse position or repeatedly
// report coordinates outside the venue. Only a live fix can start an estimate.
async function androidFallbacks(browser,url){
  const noAPI=await browser.newContext(options(360,740));
  await noAPI.addInitScript(()=>{
    delete Navigator.prototype.geolocation;
    for(const key of ['DeviceMotionEvent','ondevicemotion','Accelerometer'])delete window[key];
  });
  try{
    const p=await open(noAPI,url);
    await press(p,'locate');
    await waitText(p,'#toaster','中央广场');
    assert.equal(await p.locator('#locate').getAttribute('aria-pressed'),'false');
    assert.equal(await p.locator('#locateReadout').isVisible(),false);
    await p.locator('#search').tap();await p.locator('#search').fill('壹A01');
    await press(p,'choose','壹A01');await press(p,'dest');
    await p.locator('#originStatus[data-state="missing"]').waitFor();
    assert.match(await button(p,'from').innerText(),/中央广场 · 默认起点/);
    assert.equal(await p.locator('.steps,.summary').count(),2);
    assert.equal(await button(p,'navStart').count(),0);
    await press(p,'overview');
    await press(p,'originEntry');
    await waitText(p,'.navConsent','未开放');
    assert.equal(await button(p,'navStart').count(),0);
    await press(p,'overview');assert.equal(await text(p,'.summary strong'),'341');
  }finally{await noAPI.close()}
  const motionOnly=await browser.newContext(options(360,740));
  await motionOnly.addInitScript(synthetic,true);
  try{
    const p=await open(motionOnly,url);
    await enterRoute(p,url);await press(p,'navStart');
    await p.evaluate(()=>sensors.walk(4));
    await unlocated(p,'none');
    await press(p,'navForce');await waitText(p,'#toaster',/^校准失败$/);
    await unlocated(p,'none');
    await press(p,'navStop');
  }finally{await motionOnly.close()}
  const ctx=await browser.newContext(options(360,740));
  await ctx.addInitScript(synthetic);
  const p=await open(ctx,url);
  const fire=(x,a)=>p.evaluate(c=>window.sensors.good(c),ll(x,0,a));
  try{
    await p.locator('#floatInfo').tap();await waitText(p,'.explain','运动传感器');
    assert.doesNotMatch(await text(p,'.explain'),/Safari|iPhone/);await press(p,'back');
    await enterRoute(p,url);await press(p,'navStart');
    await fire(0,300);await unlocated(p,'weak');
    await shots(p,'approximate');
    // The plaza → COS route is horizontal. Measure the actual red pin on the
    // canvas against the zoom rail, including the pin's 10 px outer ring.
    const clearance=await p.evaluate(()=>{
      const canvas=document.querySelector('#overlay'),rect=canvas.getBoundingClientRect();
      const y=(document.querySelector('#panel').getBoundingClientRect().top+60)/2;
      const zoom=document.querySelector('#zoom').getBoundingClientRect();
      const pixels=canvas.getContext('2d').getImageData(0,Math.round(y*canvas.height/rect.height),canvas.width,1).data;
      const red=[];
      for(let x=Math.floor(canvas.width/2);x<canvas.width;x++){
        const i=x*4;
        if(Math.abs(pixels[i]-238)<5&&Math.abs(pixels[i+1]-89)<5&&Math.abs(pixels[i+2]-54)<5)red.push(x);
      }
      if(!red.length)return null;
      // A shorter navigation card can put the pin above the zoom rail.
      // Measure its nearest edge or corner with the same 10 px pin radius.
      const x=rect.left+(red[0]+red[red.length-1]+1)/2*rect.width/canvas.width;
      return Math.hypot(Math.max(zoom.left-x,x-zoom.right,0),Math.max(zoom.top-y,y-zoom.bottom,0))-10;
    });
    assert(clearance!==null&&clearance>=3,'unobscured red pin clearance: '+clearance);
    console.log(label,'360x740 endpoint clearance',clearance,'CSS px');
    await fire(840,8);await unlocated(p,'none');
    await fire(838,8);await unlocated(p,'none');
    await p.evaluate(()=>sensors.walk(5));
    await unlocated(p,'none');
    await fire(0,16);await signal(p,'weak');await range(p);
    await fire(0,15);await signal(p,'normal');await range(p);
    await p.evaluate(()=>{sensors.bad(2);sensors.walk(5)});
    await signal(p,'none');await range(p,true);
    assert(Number(await text(p,'.summary strong'))<242);
    await fire(12,5);await waitText(p,'.summary strong','231');
    await p.evaluate(()=>sensors.bad(1));
    await unlocated(p,'none');
    assert.equal(await p.evaluate(()=>sensors.count),0);
    await press(p,'navStop');
    console.log(label,'missing APIs, approximate permissions, repeated outside reports, step estimates, recovery and revocation passed');
  }catch(err){await shots(p,'fallback-failed');throw err}
  finally{await ctx.close()}
}

async function httpUpgrade(browser,url){
  const ctx=await browser.newContext(options(390,844));
  await ctx.addInitScript(synthetic);
  const source=new URL(url);source.protocol='http:';
  const p=await open(ctx,source.href);
  try{
    assert.equal(await p.locator('#locate').isVisible(),false);
    await enterRoute(p,url,'normal','贰T69');await press(p,'prefer',1);
    assert.match(await button(p,'navStart').innerText(),/HTTPS/);
    const loaded=p.waitForURL(u=>u.protocol==='https:',{timeout:12000});
    await press(p,'navStart');await loaded;
    await button(p,'navStart').waitFor();
    assert.match(await button(p,'to').innerText(),/贰T69/);
    assert.equal(await button(p,'prefer','1').getAttribute('aria-pressed'),'true');
    assert.equal(await p.evaluate(()=>sensors.count),0);
    assert.equal(new URL(p.url()).hash,'');
    assert.match(await button(p,'navSystem').innerText(),/自动/);
    // A user selection on HTTP should survive the jump to HTTPS without
    // allowing a link to overwrite the receiving browser's preference.
    await p.goto(source.href);
    await enterRoute(p,url,'normal','壹A01');
    await press(p,'navSystem');
    await press(p,'chooseSystem',android?'ios':'android');
    const transferred=p.waitForURL(u=>u.protocol==='https:',{timeout:12000});
    await press(p,'navStart');await transferred;
    await button(p,'navStart').waitFor();
    assert.match(await button(p,'navSystem').innerText(),android?/手动\s*·\s*iOS/:/手动\s*·\s*安卓/);
    assert.match(await button(p,'to').innerText(),/壹A01/);
    assert.equal(new URL(p.url()).hash,'');
    assert.deepEqual(await p.evaluate(()=>[sensors.count,sensors.prompts]),[0,0]);
    await p.reload();await press(p,'plan');
    assert.match(await button(p,'navSystem').innerText(),/自动/);
    // HTTP cannot access geolocation. Transfer the public target without
    // disclosing positions or letting a link initiate a sensor prompt.
    await p.goto(source.href);
    await p.locator('#search').fill('壹A01');await press(p,'choose','壹A01');
    await press(p,'dest');await press(p,'prefer','2');
    await p.locator('#originStatus[data-state="upgrade"]').waitFor();
    assert.equal(await p.evaluate(()=>sensors.count),0);
    const upgraded=p.waitForURL(u=>u.protocol==='https:',{timeout:12000});
    await press(p,'originUpgrade');await upgraded;
    await button(p,'originRetry').waitFor();
    assert.match(await button(p,'from').innerText(),/当前位置/);
    assert.match(await button(p,'to').innerText(),/壹A01/);
    assert.equal(await button(p,'prefer','2').getAttribute('aria-pressed'),'true');
    assert.equal(new URL(p.url()).hash,'');
    assert.deepEqual(await p.evaluate(()=>[sensors.count,sensors.prompts]),[0,0]);
    await press(p,'originRetry');
    await p.evaluate(c=>sensors.good(c),ll(0,0));
    await button(p,'navStart').waitFor();
    assert.match(await button(p,'from').innerText(),/当前位置.*中央广场/);
    assert.deepEqual(await p.evaluate(()=>[sensors.count,sensors.prompts]),[0,0]);
    console.log(label,'HTTP to HTTPS: current or manual origins, preference, temporary manual mode, no automatic GPS or stored override passed.');
  }finally{await ctx.close()}
}

  const browser=await pw[engine].launch(engine==='chromium'?{channel:process.env.CPMAP_CHROME||'chrome'}:{});
  try{
    console.log(label,browser.version());
    if(engine==='chromium')await require('./chrome-sensors.cjs')(browser,url,
      {options,ll,open,enterRoute,press,text,waitText,shots,signal,range});
    if(!process.env.SKIP_SYSTEM)await platformAPI(browser,url);
    if(android)await androidFallbacks(browser,url);
    for(const [width,height] of (android?[[360,800],[320,568],[720,280]]:[[402,874],[320,568],[844,390]]))
      await replay(browser,url,width,height);
    await switchRoutes(browser,url);
    if(process.env.CPMAP_URL&&url.startsWith('https://'))await httpUpgrade(browser,url);
    assert.deepEqual(errors,[]);
  }finally{
    if(errors.length)console.error(errors.slice(0,3));
    await browser.close();
  }
}

(async()=>{
  let server,url=process.env.CPMAP_URL;
  try{
    if(!url){
      execFileSync('python3',['tools/build.py'],{stdio:'inherit'});
      server=spawn('python3',['-B','tests/serve.py'],{stdio:['pipe','pipe','inherit']});
      const [line]=await once(server.stdout,'data');url=line.toString().trim();
    }
    for(const engine of (process.env.CPMAP_ENGINES||'chromium,firefox,webkit').split(','))await exercise(engine,url);
  }finally{
    if(server)server.stdin.end();
  }
})().catch(e=>{console.error(e.stack?.slice(0,900));process.exitCode=1});
