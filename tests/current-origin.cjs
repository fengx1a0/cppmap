// node tests/current-origin.cjs — phone browser profiles and synthetic fixes only.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {spawn,execFileSync}=require('node:child_process');
const {once}=require('node:events');
const pw=require('playwright-core'),phone=require('./phones.cjs');
const root=path.resolve(__dirname,'..'),booth='壹A01';

// Keep callbacks after clearWatch so tests can deliver queued, obsolete results.
function installSensors({single,blocked,missing}){
  const calls=[],watches=new Set();
  const api={
    getCurrentPosition(ok,fail){calls.push({ok,fail})},
    watchPosition(ok,fail){
      const id=calls.push({ok,fail});
      watches.add(id);return id;
    },
    clearWatch(id){watches.delete(id)}
  };
  if(single)delete api.watchPosition;
  if(missing)delete Navigator.prototype.geolocation;
  else Object.defineProperty(navigator,'geolocation',{value:api});
  if(blocked)for(const key of ['localStorage','sessionStorage']){
    Object.defineProperty(window,key,{get(){throw new DOMException('Blocked','SecurityError')}});
  }
  let prompts=0,subscriptions=0;
  for(const key of ['DeviceMotionEvent','DeviceOrientationEvent']){
    if(!window[key])window[key]=function(){};
    Object.defineProperty(window[key],'requestPermission',{configurable:true,
      value:/Android/.test(navigator.userAgent)?undefined:async()=>{prompts++;return 'granted'}});
  }
  // Android can subscribe without showing a prompt. Count these registrations too.
  const events=new Map(['devicemotion','deviceorientation','deviceorientationabsolute'].map(k=>[k,new Set()]));
  for(const method of ['addEventListener','removeEventListener']){
    const original=window[method].bind(window);
    window[method]=(key,fn,...rest)=>{
      const listeners=events.get(key);
      if(!listeners)return original(key,fn,...rest);
      if(method==='addEventListener'){subscriptions++;listeners.add(fn)}
      else listeners.delete(fn);
    };
  }
  window.sensors={
    counts(){return {requests:calls.length,watches:watches.size,prompts,subscriptions,
      listeners:[...events.values()].reduce((n,s)=>n+s.size,0)}},
    reply({id,x=0,y=0,accuracy=4,error}){
      const request=calls[id-1];
      if(error)return request.fail({code:error});
      const [latitude,longitude]=CPGeo.unproject(x,y);
      request.ok({timestamp:Date.now(),coords:{latitude,longitude,accuracy,heading:null,speed:null}});
    },
    hidden(hidden){
      Object.defineProperty(document,'hidden',{configurable:true,value:hidden});
      Object.defineProperty(document,'visibilityState',{configurable:true,value:hidden?'hidden':'visible'});
      document.dispatchEvent(new Event('visibilitychange'));
    }
  };
}

const button=(p,act,id)=>p.locator('[data-act="'+act+'"]'+(id?'[data-id="'+id+'"]':'')).first();
const press=(p,act,id)=>button(p,act,id).tap();
const endpoint=(p,act)=>button(p,act).locator('b').innerText();
const counts=p=>p.evaluate(()=>sensors.counts());
const reply=(p,id,opts={})=>p.evaluate(data=>sensors.reply(data),{id,...opts});
const status=(p,state)=>p.locator('#originStatus[data-state="'+state+'"]').waitFor();
async function idle(p,requests=0){
  assert.deepEqual(await counts(p),{requests,watches:0,prompts:0,subscriptions:0,listeners:0});
}
async function detail(p){
  await p.locator('#search').tap();
  await p.locator('#search').fill(booth);
  await press(p,'choose',booth);
  await button(p,'dest',booth).waitFor();
  await idle(p);
}
async function choose(p,side,id,query=id){
  await press(p,side);
  await p.locator('#search').fill(query);
  await press(p,'choose',id);
}
async function noRoute(p,to=booth){
  const label=await endpoint(p,'from');
  assert.match(label,/当前位置/);
  assert.doesNotMatch(label,/普票|7\.1/);
  assert.equal(await endpoint(p,'to'),to);
  assert.equal(await p.locator('.steps:visible,.summary:visible,[data-act="navStart"]:visible').count(),0);
}
async function locating(p,id=1,to=booth){
  await status(p,'locating');
  await noRoute(p,to);
  const s=await counts(p);
  assert.equal(s.requests,id);
  assert.equal(s.prompts+s.subscriptions,0);
}
async function plazaRoute(p,state,preference=0){
  await status(p,state);
  assert.equal(await endpoint(p,'from'),'中央广场 · 默认起点');
  assert.equal(await endpoint(p,'to'),booth);
  await p.locator('.steps').waitFor();
  const meters=await p.evaluate(([id,pref])=>Math.round(MapCP.nav.route(MapCP.hub,MapCP.index[id],pref).dist),[booth,preference]);
  assert.equal(await p.locator('.summary strong').innerText(),String(meters));
  assert.match(await p.locator('.summary').innerText(),/参考全程/);
  assert.equal(await p.locator('#navRange').isVisible(),false);
  assert.equal(await p.locator('[data-act="navArrive"],.stop.passed,.stop.nextStop').count(),0);
  assert.equal(await p.evaluate(()=>sessionStorage.getItem('cpmap.cp33.lastfix.1')),null);
  await p.waitForFunction(pref=>window.walkFrame?.plaza&&walkFrame.preference===pref&&!walkFrame.marker,preference);
}
async function route(p,from='hub',current=true){
  await button(p,'navStart').waitFor();
  await p.locator('.steps').waitFor();
  const expected=await p.evaluate(([from,to])=>{
    const M=window.MapCP,a=from==='hub'?M.hub:M.index[from];
    return {meters:Math.round(M.nav.route(a,M.index[to]).dist),title:M.nav.title(a)};
  },[from,booth]);
  const label=await endpoint(p,'from');
  if(current){
    assert.match(label,/当前位置/);
    if(from==='hub')assert.match(label,/中央广场/);
  }else assert.equal(label,expected.title);
  assert.equal(await endpoint(p,'to'),booth);
  assert.equal(await p.locator('.summary strong').innerText(),String(expected.meters));
}

async function exercise(engine,url){
  const cfg={...phone(engine),serviceWorkers:'block'};
  const dir=path.join(root,'test-results/current-origin',engine);
  fs.mkdirSync(dir,{recursive:true});
  const shot=async(p,name)=>{
    await p.waitForTimeout(75);
    await p.screenshot({path:path.join(dir,name+'.png'),scale:'css'});
  };
  const browser=await pw[engine].launch(engine==='chromium'?{channel:process.env.CPMAP_CHROME||'chrome'}:{});
  async function run(name,test,options={}){
    const ctx=await browser.newContext(cfg),errors=[],backups=[];
    await ctx.addInitScript(installSensors,options);
    // Inspect only the JSON body, echo it locally and never send a backup.
    await ctx.route('**/cpmap/api/sync',async r=>{
      const json=r.request().postDataJSON();
      backups.push(json);await r.fulfill({json});
    });
    const p=await ctx.newPage();
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(6500);
    try{
      if(options.clock)await p.clock.install();
      await p.goto(url,{timeout:20000});await p.locator('#tabs').waitFor();
      await p.evaluate(()=>{
        const draw=CPNavUI.draw;
        CPNavUI.draw=function(ctx,v,loc,s){
          window.walkFrame={x:v.x,y:v.y,k:v.k,marker:CPNavUI.marker(s),preference:s.route?.preference,
            plaza:s.from===null&&s.route?.from===MapCP.hub&&s.route?.points[0].every(n=>n===0)&&!loc.track?.p};
          return draw.call(this,ctx,v,loc,s);
        };
      });
      const initial=p.url();
      await idle(p);
      await test(p,backups);
      assert.equal(p.url(),initial,'route changed the page URL');
      assert.deepEqual(errors,[]);
      console.log(engine,name,'passed');
    }catch(e){
      console.error(engine,name);
      await shot(p,name+'-failed').catch(()=>{});throw e;
    }finally{await ctx.close()}
  }
  try{
    await run('destination',async p=>{
      await press(p,'plan');
      assert.match(await endpoint(p,'from'),/当前位置/);
      await idle(p);
      await press(p,'back');await detail(p);
      await press(p,'dest',booth);await locating(p);
      await shot(p,'locating');
      await reply(p,1);await route(p);await idle(p,1);
      await shot(p,'planned');
      await press(p,'navStart');
      await p.waitForFunction(()=>sensors.counts().listeners>0);
      const active=await counts(p);
      assert.equal(active.watches,1);
      assert.equal(active.prompts,engine==='webkit'?2:0);
      await reply(p,2);
      await p.locator('#navState',{hasText:'信号正常'}).waitFor();
      await press(p,'navStop');
      const after=await counts(p);
      assert.equal(after.watches+after.listeners,0);
    });
    for(const [state,reading] of [['denied',{error:1}],['unavailable',{error:2}],['weak',{accuracy:300}],['outside',{x:840}],['timeout',null]]){
      await run(state,async p=>{
        await press(p,'plan');await choose(p,'to',booth);await locating(p);
        if(reading)await reply(p,1,reading);
        if(state!=='denied')await p.clock.fastForward(9500);
        await plazaRoute(p,state);await idle(p,1);
        await button(p,'originEntry').waitFor();
        await button(p,'originRetry').waitFor();
        await shot(p,state);
        if(state==='denied'||state==='timeout'){
          await press(p,'originRetry');await locating(p,2);
          if(state==='timeout'){
            await reply(p,1,{x:243});await locating(p,2);
          }
          await reply(p,2);await route(p);await idle(p,2);
        }else{
          await press(p,'originEntry');await route(p,'normal',false);await idle(p,1);
        }
      },{clock:state!=='denied'});
    }
    await run('missing',async p=>{
      await detail(p);await press(p,'dest');
      await plazaRoute(p,'missing');await idle(p);
      assert.equal(await button(p,'navStart').count(),0);
      await choose(p,'originChoose','hub','中央广场');
      await route(p,'hub',false);await idle(p);
    },{missing:true});
    await run('plaza-preview',async p=>{
      await detail(p);await press(p,'dest');await reply(p,1,{error:1});
      await plazaRoute(p,'denied');
      await press(p,'prefer','1');await plazaRoute(p,'denied',1);
      await press(p,'originChoose');await press(p,'back');
      await plazaRoute(p,'denied',1);await idle(p,1);
      await press(p,'swap');
      assert.equal(await endpoint(p,'from'),booth);
      assert.equal(await endpoint(p,'to'),'中央广场');
      await press(p,'swap');
      assert.equal(await endpoint(p,'from'),'中央广场');
      assert.equal(await p.locator('#originStatus').count(),0);
      await idle(p,1);
    });
    await run('plaza-guidance',async p=>{
      await detail(p);await press(p,'dest');await reply(p,1,{error:2});
      await plazaRoute(p,'unavailable');
      await press(p,'navStart');
      await p.locator('#navState[data-signal="finding"]').waitFor();
      await reply(p,2,{accuracy:26});
      await p.locator('#navState[data-signal="weak"]').waitFor();
      await plazaRoute(p,'unavailable');
      await press(p,'prefer','1');await plazaRoute(p,'unavailable',1);
      await reply(p,2,{x:243});
      await p.locator('#navState[data-signal="normal"]').waitFor();
      assert.match(await endpoint(p,'from'),/当前位置/);
      assert.equal(await p.locator('#originStatus').count(),0);
      const meters=await p.evaluate(id=>Math.round(MapCP.nav.route(MapCP.index.cos,MapCP.index[id],1).dist),booth);
      assert.equal(await p.locator('.summary strong').innerText(),String(meters));
      await press(p,'navStop');
      await status(p,'idle');await noRoute(p);
      assert.equal(await p.evaluate(()=>sessionStorage.getItem('cpmap.cp33.lastfix.1')),null);
    });
    await run('plaza-denied-again',async p=>{
      await detail(p);await press(p,'dest');await reply(p,1,{error:1});
      await plazaRoute(p,'denied');
      await press(p,'navStart');await reply(p,2,{error:1});
      await plazaRoute(p,'denied');
      const stopped=await counts(p);
      assert.equal(stopped.watches+stopped.listeners,0);
      await reply(p,2,{x:243});await plazaRoute(p,'denied');
    });
    await run('home-plaza',async p=>{
      await press(p,'locate');await reply(p,1,{error:3});
      await p.locator('#toaster',{hasText:'中央广场'}).waitFor();
      await p.waitForFunction(()=>window.walkFrame?.k>=1.8&&Math.hypot(walkFrame.x,walkFrame.y)<.01&&!walkFrame.marker);
      assert.equal(await p.evaluate(()=>sessionStorage.getItem('cpmap.cp33.lastfix.1')),null);
      await reply(p,1,{x:243});
      await p.waitForFunction(()=>Math.abs(walkFrame.marker?.point[0]-243)<.01);
      await reply(p,1,{error:2});
      await p.waitForFunction(()=>Math.abs(walkFrame.x-243)<.01&&walkFrame.marker?.uncertain);
      await press(p,'locate');await idle(p,1);
    });
    await run('manual',async p=>{
      await press(p,'plan');await choose(p,'from','cos','COS 入口');
      await choose(p,'to',booth);await route(p,'cos',false);await idle(p);
    });
    await run('override',async p=>{
      await detail(p);await press(p,'dest');await locating(p);
      await choose(p,'from','cos','COS 入口');
      await reply(p,1);await route(p,'cos',false);await idle(p,1);
      await press(p,'from');await press(p,'originHere');await locating(p,2);
      await reply(p,2);await route(p);await idle(p,2);
      await press(p,'from');await press(p,'originHere');await locating(p,3);
      // Refresh must not teleport the origin 243 metres within a second.
      await reply(p,3,{x:243});await locating(p,3);
      await reply(p,3,{x:243});await locating(p,3);
      await reply(p,3);await route(p);await idle(p,3);
      // The same place is reachable after a genuine walk.
      await p.clock.fastForward(180000);
      await press(p,'from');await press(p,'originHere');await locating(p,4);
      await reply(p,4,{x:243});await route(p,'cos');await idle(p,4);
    },{clock:true});
    await run('back',async p=>{
      await detail(p);await press(p,'dest');await locating(p);
      await press(p,'back');await idle(p,1);
      await reply(p,1);
      await button(p,'dest',booth).waitFor();
      assert.equal(await button(p,'from').count(),0);
      await press(p,'dest');await locating(p,2);
      await reply(p,2);await route(p);await idle(p,2);
    },{single:true});
    await run('preferences-and-swap',async p=>{
      await detail(p);await press(p,'dest');
      await press(p,'prefer','1');await press(p,'prefer','2');
      await locating(p);await reply(p,1);await idle(p,1);
      const meters=await p.evaluate(()=>Math.round(MapCP.nav.route(MapCP.hub,MapCP.index['壹A01'],3).dist));
      assert.equal(await p.locator('.summary strong').innerText(),String(meters));
      await press(p,'from');await press(p,'back');await idle(p,1);
      assert.match(await endpoint(p,'from'),/当前位置.*中央广场/);
      await press(p,'swap');await idle(p,1);
      assert.equal(await endpoint(p,'from'),booth);
      assert.match(await endpoint(p,'to'),/原定位点.*中央广场/);
      await p.locator('.steps').waitFor();
      await press(p,'swap');await idle(p,1);
      assert.match(await endpoint(p,'from'),/当前位置.*中央广场/);
      assert.equal(await endpoint(p,'to'),booth);
      assert.equal(await p.locator('.summary strong').innerText(),String(meters));
    });
    await run('change-destination',async p=>{
      await detail(p);await press(p,'dest');await locating(p);
      await choose(p,'to','cos','COS 入口');await locating(p,2,'COS 入口');
      await reply(p,1,{x:243});await locating(p,2,'COS 入口');
      await reply(p,2);await idle(p,2);
      assert.equal(await p.locator('.summary strong').innerText(),'243');
      assert.equal(await endpoint(p,'to'),'COS 入口');
      await choose(p,'to',booth);await route(p);await idle(p,2);
    });
    await run('revoke',async p=>{
      await detail(p);await press(p,'dest');await reply(p,1,{x:243});
      await route(p,'cos');await press(p,'navStart');
      assert.equal(await button(p,'navAnchor').count(),0);
      await reply(p,2,{error:1});
      await plazaRoute(p,'denied');
      const stopped=await counts(p);
      assert.equal(stopped.watches+stopped.listeners,0);
      assert.equal(await p.evaluate(()=>sessionStorage.getItem('cpmap.cp33.lastfix.1')),null);
      await reply(p,2,{x:243});await plazaRoute(p,'denied');
    });
    await run('hidden',async p=>{
      await detail(p);await press(p,'dest');await locating(p);
      await p.evaluate(()=>sensors.hidden(true));await idle(p,1);
      await reply(p,1);await noRoute(p);
      await p.evaluate(()=>sensors.hidden(false));
      await status(p,'hidden');await noRoute(p);await idle(p,1);
      await press(p,'originRetry');
      await locating(p,2);await reply(p,2);await route(p);await idle(p,2);
    },{blocked:true});
    await run('one-way',async p=>{
      await press(p,'plan');await choose(p,'to','normal','常服普票入口');
      await locating(p,1,'常服普票入口');await reply(p,1);await idle(p,1);
      await p.locator('.oneway',{hasText:/7\.1/}).waitFor();
      await noRoute(p,'常服普票入口');
    });
    await run('plaza-one-way',async p=>{
      await press(p,'plan');await choose(p,'to','normal','常服普票入口');
      await reply(p,1,{error:1});await status(p,'denied');await idle(p,1);
      assert.equal(await endpoint(p,'from'),'中央广场 · 默认起点');
      await p.locator('.oneway',{hasText:/7\.1/}).waitFor();
      assert.equal(await p.locator('.steps,.summary,[data-act="navStart"]').count(),0);
      await press(p,'swap');await p.locator('.steps').waitFor();
      assert.equal(await endpoint(p,'from'),'常服普票入口');
      assert.equal(await endpoint(p,'to'),'中央广场');
    });
    await run('wishlist',async(p,backups)=>{
      await detail(p);await press(p,'save',booth);await press(p,'back');await press(p,'back');
      await press(p,'tab','save');await idle(p);
      const initial=p.url();
      await press(p,'wishGo',booth);await locating(p);await reply(p,1);
      await route(p);await idle(p,1);await shot(p,'wishlist');
      assert.equal(p.url(),initial);
      const leaked=await p.evaluate(()=>{
        const data=JSON.stringify(localStorage);
        return /latitude|longitude|lastfix/i.test(data)||CPGeo.unproject(0,0).some(n=>data.includes(String(n)));
      });
      assert.equal(leaked,false,'position persisted with local records');
      assert.equal(backups.length,0);
      await press(p,'back');await press(p,'wishCloud','on');
      await p.locator('.wishStorage strong',{hasText:'云端已备份'}).waitFor();
      assert.equal(backups.length,1);
      const body=backups[0];
      assert.deepEqual(Object.keys(body).sort(),['records','v']);
      assert.deepEqual(Object.keys(body.records),[booth]);
      assert.equal(body.records[booth].length,6);
      const payload=JSON.stringify(body);
      assert.doesNotMatch(payload,/latitude|longitude|lastfix|当前位置/i);
      for(const n of await p.evaluate(()=>CPGeo.unproject(0,0))){
        assert(!payload.includes(String(n)),'raw location in backup payload');
      }
    });
  }finally{await browser.close()}
}

(async()=>{
  let server,url=process.env.CPMAP_URL;
  try{
    if(!url){
      execFileSync('python3',['tools/build.py'],{cwd:root,stdio:'inherit'});
      server=spawn('python3',['-B','tests/serve.py'],{cwd:root,stdio:['pipe','pipe','inherit']});
      const [line]=await once(server.stdout,'data');url=line.toString().trim();
    }
    for(const engine of (process.env.CPMAP_ENGINES||'chromium,firefox,webkit').split(',')){
      assert(['webkit','chromium','firefox'].includes(engine));
      await exercise(engine,url);
    }
  }finally{if(server)server.stdin.end()}
})().catch(e=>{console.error(e.stack?.slice(0,1200));process.exitCode=1});
