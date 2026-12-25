// Phone profiles and synthetic venue positions only. No real permissions or cloud writes.
'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {spawn,execFileSync}=require('node:child_process');
const {once}=require('node:events');
const pw=require('playwright-core'),phone=require('./phones.cjs');
process.chdir(path.resolve(__dirname,'..'));

function simulate(mode){
  const blocked=()=>{throw new DOMException('Blocked','SecurityError')};
  if(mode!=='native'){
    const userAgent=mode==='spoofed'||mode==='conflict'?navigator.userAgent:'';
    const userAgentData=mode==='conflict'?{platform:/iPhone/.test(userAgent)?'Android':'iOS',mobile:true}:
      mode==='unavailable'?{mobile:true}:undefined;
    for(const [key,value] of Object.entries({userAgent,appVersion:'',platform:'',oscpu:'',vendor:'',maxTouchPoints:0,userAgentData})){
      Object.defineProperty(navigator,key,mode==='blocked'?{get:blocked}:{value});
    }
  }
  if(mode==='blocked'){
    for(const key of ['localStorage','sessionStorage'])Object.defineProperty(window,key,{get:blocked});
  }
  const watches=new Map(),listeners=new Map();
  let requests=0,subscriptions=0;
  window.sensorCounts=()=>({requests,subscriptions,watches:watches.size,
    active:[...listeners].flatMap(([type,set])=>Array(set.size).fill(type)).sort()});
  for(const method of ['addEventListener','removeEventListener']){
    const original=window[method];
    window[method]=function(type,fn,...args){
      if(/^device(motion|orientation|orientationabsolute)$/.test(type)){
        if(!listeners.has(type))listeners.set(type,new Set());
        if(method==='addEventListener'){subscriptions++;listeners.get(type).add(fn)}
        else listeners.get(type).delete(fn);
      }
      return original.call(this,type,fn,...args);
    };
  }
  delete window.Accelerometer;
  if(mode==='unavailable'){
    delete Navigator.prototype.geolocation;
    for(const key of ['DeviceMotionEvent','ondevicemotion'])delete window[key];
    return;
  }
  Object.defineProperty(navigator,'geolocation',{value:{
    watchPosition(ok){watches.set(++requests,ok);return requests},
    clearWatch(id){watches.delete(id)},
    getCurrentPosition(){requests++}
  }});
  window.sendPosition=(x,y)=>{
    const [latitude,longitude]=CPGeo.unproject(x,y);
    for(const ok of [...watches.values()])ok({timestamp:Date.now(),coords:{latitude,longitude,accuracy:4}});
  };
  for(const key of ['DeviceMotionEvent','DeviceOrientationEvent']){
    if(!window[key])window[key]=function(){};
    Object.defineProperty(window[key],'requestPermission',{value:async()=>{requests++;return 'granted'}});
  }
}

const button=(p,act,id)=>p.locator('[data-act="'+act+'"]'+(id?'[data-id="'+id+'"]':'')).first();
const tap=(p,act,id)=>button(p,act,id).tap();
const counts=p=>p.evaluate(()=>window.sensorCounts());
const idle={requests:0,subscriptions:0,watches:0,active:[]};
async function monitoring(p,system){
  const {watches,active}=await counts(p);
  assert.equal(watches,system?1:0);
  const expected=system?['devicemotion','deviceorientation']:[];
  if(system==='android')expected.push('deviceorientationabsolute');
  assert.deepEqual(active,expected);
}
const distance=async p=>Number(await p.locator('.summary strong').innerText());
async function locate(p){
  assert.equal(await p.locator('#navState').innerText(),'定位中');
  assert(Number.isNaN(await distance(p)),'the selected entrance was treated as a live fix');
  // The phone is already in the gallery beyond the first door of Hall 7.1.
  await p.evaluate(()=>sendPosition(71,70));
  assert.equal(await p.locator('#navState[data-signal="normal"]').innerText(),'信号正常');
  return distance(p);
}
const unknown=/选择系统|未识别/;
const label=async(p,expected)=>assert.match((await button(p,'navSystem').innerText()).replace(/\s/g,''),expected);
async function selected(p,choice){
  for(const id of ['auto','ios','android']){
    const option=button(p,'chooseSystem',id);
    await option.waitFor();
    assert.equal(await option.getAttribute('aria-pressed'),String(id===choice),id);
  }
}
async function choose(p,from,to){
  const before=await counts(p);
  if(!await button(p,'chooseSystem','auto').isVisible())await tap(p,'navSystem');
  await selected(p,from);
  await tap(p,'chooseSystem',to);
  const after=await counts(p);
  if(before.watches)assert.equal(after.requests,before.requests,'system change requested access again');
  else assert.deepEqual(after,before,'system choice started sensors');
}
async function destination(p){
  const from=button(p,'from').locator('b');
  assert.equal(await from.innerText(),'当前位置');
  assert.deepEqual(await counts(p),idle);
  await tap(p,'from');await tap(p,'choose','normal');
  assert.equal(await from.innerText(),'常服普票入口');
  await tap(p,'to');
  await p.locator('#search').fill('壹A01');
  await tap(p,'choose','壹A01');
  await p.locator('.steps').waitFor();
  assert.equal(await from.innerText(),'常服普票入口');
  assert.deepEqual(await counts(p),idle);
}
async function planningOnly(p){
  assert.equal(await p.locator('.pagehead h2').innerText(),'步行路线');
  assert.equal(await p.locator('[data-act="navStart"]:visible:enabled').count(),0);
  await monitoring(p);
  assert.match(await button(p,'to').innerText(),/壹A01/);
}
async function hidden(p,shot){
  assert.equal(await p.locator('#locate').isVisible(),false);
  assert.match(await p.locator('#floatInfo').getAttribute('aria-label'),/选择手机系统/);
  await shot('entry');
  await p.locator('#floatInfo').tap();
  await selected(p,'auto');
  assert.match(await p.locator('#systemPicker [role=status]').innerText(),/未识别/);
  await tap(p,'chooseSystem','ios');
  await selected(p,'ios');
  assert.match(await p.locator('#systemPicker [role=status]').innerText(),/手动\s*·\s*iOS/);
  await shot('settings');
  await tap(p,'back');
  await p.locator('#locate').waitFor();
  assert.equal(await p.locator('#floatInfo').getAttribute('aria-label'),'地图说明');
  assert.deepEqual(await counts(p),idle);
  await p.reload();
  await tap(p,'plan');await label(p,/手动·iOS/);
  await destination(p);await label(p,/手动·iOS/);
  await choose(p,'ios','auto');await label(p,unknown);
  await planningOnly(p);await shot('unknown');
  const total=await distance(p);
  await choose(p,'auto','android');await label(p,/手动·安卓/);
  assert.deepEqual(await counts(p),idle);
  await tap(p,'navStart');await label(p,/手动·安卓/);
  await monitoring(p,'android');
  const remaining=await locate(p);
  assert(remaining>0&&remaining<total,'the gallery fix did not advance the route');
  await choose(p,'android','ios');await label(p,/手动·iOS/);
  assert.equal(await p.locator('.pagehead h2').innerText(),'正在导航');
  assert.equal(await p.locator('#navState').innerText(),'信号正常');
  assert.equal(await distance(p),remaining);
  assert.match(await button(p,'to').innerText(),/壹A01/);
  await monitoring(p,'ios');
  await shot('switched');
  await tap(p,'navStop');
  await monitoring(p);
  await tap(p,'navStart');await choose(p,'ios','auto');
  await label(p,unknown);await planningOnly(p);
  assert.equal(await distance(p),total);
  await choose(p,'auto','android');await button(p,'navStart').waitFor();
  await choose(p,'android','auto');
  await p.reload();await tap(p,'plan');await label(p,unknown);
  assert.deepEqual(await counts(p),idle);
}
async function scenario(browser,engine,url,mode){
  const options=phone(engine,mode==='blocked'?{width:320,height:568}:undefined);
  if(mode==='spoofed')options.userAgent=phone(engine==='webkit'?'chromium':'webkit').userAgent;
  const context=await browser.newContext({...options,serviceWorkers:'block'});
  const errors=[];
  await context.route('**/*',route=>{
    if(route.request().method()==='GET')return route.continue();
    errors.push('unexpected '+route.request().method());
    return route.abort();
  });
  await context.addInitScript(simulate,mode);
  const p=await context.newPage();
  p.setDefaultTimeout(6500);
  p.on('pageerror',e=>errors.push(e.message));
  const shot=name=>p.screenshot({path:'test-results/system-mode/'+engine+'-'+name+'.png',scale:'css'});
  try{
    await p.goto(url,{timeout:20000});await p.locator('#app').waitFor();
    if(mode==='hidden')await hidden(p,shot);
    else if(mode==='native'||mode==='spoofed'){
      const ios=options.userAgent.includes('iPhone'),manual=ios?'android':'ios';
      const auto=ios?/自动·iOS/:/自动·安卓/;
      await tap(p,'plan');await label(p,auto);
      if(mode==='native')await shot('automatic');
      await choose(p,'auto',manual);await destination(p);
      await label(p,ios?/手动·安卓/:/手动·iOS/);
      await choose(p,manual,'auto');await label(p,auto);
      await button(p,'navStart').waitFor();
      assert.deepEqual(await counts(p),idle);
    }else{
      await tap(p,'plan');await label(p,unknown);await destination(p);
      await planningOnly(p);await choose(p,'auto','ios');await label(p,/手动·iOS/);
      assert.deepEqual(await counts(p),idle);
      if(mode==='unavailable'){
        await planningOnly(p);await tap(p,'overview');
        assert(await p.locator('.steps').isVisible()&&await distance(p)>0);
      }else{
        await tap(p,'navStart');assert(await locate(p)>0);
        await tap(p,'navStop');await label(p,/手动·iOS/);
        await p.reload();await tap(p,'plan');await label(p,mode==='blocked'?unknown:/手动·iOS/);
      }
    }
    assert.deepEqual(errors,[]);
    console.log(engine,mode,'passed');
  }catch(e){
    await shot(mode+'-failed');console.error(engine,mode,errors);throw e;
  }finally{await context.close()}
}

(async()=>{
  let server,url=process.env.CPMAP_URL;
  try{
    if(!url){
      execFileSync('python3',['tools/build.py'],{stdio:'inherit'});
      server=spawn('python3',['-B','tests/serve.py'],{stdio:['pipe','pipe','inherit']});
      const [line]=await once(server.stdout,'data');url=line.toString().trim();
    }
    for(const engine of (process.env.CPMAP_ENGINES||'chromium,firefox,webkit').split(',')){
      const browser=await pw[engine].launch(engine==='chromium'?{channel:process.env.CPMAP_CHROME||'chrome'}:{});
      try{
        for(const mode of ['hidden','blocked','native','spoofed','conflict','unavailable'])await scenario(browser,engine,url,mode);
      }finally{await browser.close()}
    }
  }finally{if(server)server.stdin.end()}
})().catch(e=>{console.error(e.stack?.slice(0,1200));process.exitCode=1});
