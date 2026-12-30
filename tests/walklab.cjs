// WALKLAB_URL points directly to the walk test. All inputs and clipboard writes stay in this browser context.
'use strict';
const assert=require('node:assert/strict');
const {mkdirSync,readFileSync}=require('node:fs');
const {join}=require('node:path');
const pw=require('playwright-core'),phone=require('./phones.cjs');
const WalkStats=require('../tools/walklab/stats.js');
const url=new URL(process.env.WALKLAB_URL||'http://127.0.0.1:8794/');
const large={width:393,height:852},small={width:320,height:568};
const privateData=/latitude|longitude|\b(lat|lon|lng)\b|uid|[a-f0-9]{28}|39\.9246|116\.435/i;
const idle={requests:0,prompts:0,subscriptions:0,watches:0,motion:0,orientation:0,locks:0};

function sensors(){
  const watches=new Map(),singles=[],listeners=new Map();
  let requests=0,prompts=0,subscriptions=0,locks=0,retired;
  Object.defineProperty(navigator,'geolocation',{value:{
    watchPosition(ok){watches.set(++requests,ok);return requests},
    clearWatch(id){retired=watches.get(id);watches.delete(id)},
    getCurrentPosition(ok){requests++;singles.push(ok)}
  }});
  Object.defineProperty(navigator,'clipboard',{value:{async writeText(text){inputs.copied=text}}});
  Object.defineProperty(navigator,'wakeLock',{value:{async request(){locks++;return {async release(){locks--}}}}});
  Object.defineProperty(navigator,'permissions',{value:{query:async()=>({state:'prompt'})}});
  Object.defineProperty(window,'Accelerometer',{value:undefined});
  for(const name of ['DeviceMotionEvent','DeviceOrientationEvent']){
    const type=class extends Event {};
    type.requestPermission=async()=>{prompts++;return inputs.denied===name?'denied':'granted'};
    Object.defineProperty(window,name,{value:type});
  }
  // Never register hardware listeners, even on engines that do not require a prompt.
  for(const key of ['devicemotion','deviceorientation','deviceorientationabsolute'])listeners.set(key,new Set());
  for(const method of ['addEventListener','removeEventListener']){
    const original=window[method].bind(window);
    window[method]=(key,fn,...rest)=>{
      if(!listeners.has(key))return original(key,fn,...rest);
      if(method==='addEventListener'){subscriptions++;listeners.get(key).add(fn)}
      else listeners.get(key).delete(fn);
    };
  }
  function emit(type,data){
    const event=Object.assign(new Event(type),data);
    for(const fn of listeners.get(type))fn(event);
  }
  // A synthetic east-west route well outside the venue, one fix per second.
  function fix(east,speed=0,heading=null){
    // One degree of longitude spans 85,487.69 m here (WGS84).
    const latitude=39.924613,longitude=116.435072+east/85487.69;
    return {timestamp:Date.now(),coords:{latitude,longitude,accuracy:4,speed,heading}};
  }
  window.inputs={
    counts:()=>({requests,prompts,subscriptions,locks,watches:watches.size,motion:listeners.get('devicemotion').size,
      orientation:listeners.get('deviceorientation').size+listeners.get('deviceorientationabsolute').size}),
    hidden(hidden){
      Object.defineProperty(document,'hidden',{configurable:true,value:hidden});
      Object.defineProperty(document,'visibilityState',{configurable:true,value:hidden?'hidden':'visible'});
      document.dispatchEvent(new Event('visibilitychange'));
    },
    late(){retired(fix(500));for(const ok of singles.splice(0))ok(fix(500))},
    segment({seconds,from,to,heading}){
      const frames=seconds*50,speed=Math.abs(to-from)/seconds;
      let i=0;
      const timer=setInterval(()=>{
        i++;
        if(i%5===0)emit('deviceorientation',{webkitCompassHeading:heading,webkitCompassAccuracy:4,beta:0,gamma:0});
        const z=speed?1.5*Math.sin(4*Math.PI*i/50):0;
        emit('devicemotion',{acceleration:{x:0,y:0,z},accelerationIncludingGravity:{x:0,y:0,z:9.80665+z}});
        if(i%50===0){
          const result=fix(from+(to-from)*i/frames,speed,speed?heading:null);
          for(const ok of [...watches.values(),...singles.splice(0)])ok(result);
        }
        if(i===frames)clearInterval(timer);
      },20);
    }
  };
}

function layout(){
  const errors=[],seen=[];
  if(document.documentElement.scrollWidth>innerWidth+1)errors.push('horizontal overflow');
  for(const el of document.querySelectorAll('button,select,input,#summary')){
    const r=el.getBoundingClientRect(),name=el.id||el.innerText;
    if(!r.width||!r.height||getComputedStyle(el).visibility==='hidden')continue;
    if(el.matches('button,select')&&Math.min(r.width,r.height)<44)errors.push(name+' target '+r.width+'×'+r.height);
    if(r.left<0||r.right>innerWidth+1||el.scrollWidth>el.clientWidth+1)errors.push('clipped '+name);
    for(const [other,q] of seen){
      if(Math.min(q.right,r.right)>Math.max(q.left,r.left)+1&&Math.min(q.bottom,r.bottom)>Math.max(q.top,r.top)+1)
        errors.push(name+' overlaps '+other);
    }
    seen.push([name,r]);
  }
  return errors;
}

async function exercise(engine){
  const out=join(__dirname,'..','test-results','walklab',engine);
  mkdirSync(out,{recursive:true});
  const browser=await pw[engine].launch(engine==='chromium'?{channel:process.env.CPMAP_CHROME||'chrome'}:{});
  const errors=[],blocked=[];
  let p,stage='open',loaded=false;
  const tap=id=>p.locator('#'+id).tap();
  const read=id=>p.locator('#'+id).innerText();
  const counts=()=>p.evaluate(()=>inputs.counts());
  const shot=name=>p.screenshot({path:join(out,name+'.png'),scale:'css',fullPage:true});
  async function check(name){
    stage=name;
    for(const size of [small,large]){
      await p.setViewportSize(size);
      assert.equal(await p.evaluate(()=>innerWidth),size.width);
      assert.deepEqual(await p.evaluate(layout),[],name+' '+size.width);
      if(engine==='chromium')await p.waitForTimeout(230); // Let the native touch highlight fade.
      await shot(name+'-'+size.width);
      if(name==='ready'){
        const system=p.locator('#systemOptions summary');
        await system.tap();
        assert.deepEqual(await p.evaluate(layout),[]);
        await system.tap();
      }
    }
  }
  async function segment(seconds,from=0,to=from,heading=90){
    await p.evaluate(options=>inputs.segment(options),{seconds,from,to,heading});
    await p.clock.runFor(seconds*1000);
  }
  async function stopped(){
    const {watches,motion,orientation,locks}=await counts();
    assert.deepEqual([watches,motion,orientation,locks],[0,0,0,0]);
  }
  async function report(restore=false){
    await stopped();
    const summary=await read('summary');
    assert.doesNotMatch(summary,privateData);
    await p.evaluate(()=>inputs.late());
    const saved=await p.evaluate(()=>localStorage.getItem('aislemap.walklab.v1'));
    assert.doesNotMatch(saved,privateData);
    if(restore){
      stage='restore';
      loaded=false;await p.reload();loaded=true;
      await p.clock.runFor(1000);
      assert.deepEqual(await counts(),idle);
      assert.equal(await read('summary'),summary);
    }
    await tap('copy');
    assert.equal(await p.evaluate(()=>inputs.copied),summary);
    const [file]=await Promise.all([p.waitForEvent('download'),tap('export')]);
    assert.match(file.suggestedFilename(),/\.json$/i);
    const json=readFileSync(await file.path(),'utf8');
    assert.doesNotMatch(json,privateData);
    const data=JSON.parse(json);
    assert.equal(data.schema,'aislemap.walklab.v1');
    assert.equal(data.version,require('../package.json').version);
    assert.deepEqual(data.run,JSON.parse(saved));
    const stats=WalkStats.analyze(data.run);
    assert.deepEqual(data.stats,stats);
    assert(summary.includes(WalkStats.summary(data.run,stats)),summary);
    await tap('clear');
    assert.equal(await p.locator('#summary').textContent(),'');
    assert.deepEqual(await p.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
    return data;
  }
  try{
    const profile=phone(engine,large);
    // Fractional Android pixel ratios can duplicate the first tile of a 393px capture.
    if(engine==='chromium')profile.deviceScaleFactor=2;
    const ctx=await browser.newContext({...profile,serviceWorkers:'block'});
    await ctx.addInitScript(sensors);
    // Allow the initial page and its static resources. Reject and record other network traffic.
    await ctx.route('**/*',route=>{
      const r=route.request(),target=new URL(r.url());
      if(!loaded&&r.method()==='GET'&&target.origin===url.origin&&
        ['document','script','stylesheet','font','image'].includes(r.resourceType()))return route.continue();
      blocked.push(r.method()+' '+r.url());return route.abort();
    });
    await ctx.routeWebSocket('**/*',ws=>{blocked.push(ws.url());return ws.close()});
    p=await ctx.newPage();
    p.setDefaultTimeout(7000);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,150))});
    await p.clock.install({time:new Date('2026-12-01T00:00:00Z')});
    await p.goto(url.href,{timeout:25000});
    loaded=true;
    assert(await p.evaluate(()=>isSecureContext),'Use HTTPS or localhost');
    assert.match(await p.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content'),/connect-src 'none'/);
    await p.clock.pauseAt(new Date('2026-12-01T00:01:00Z'));
    await check('ready');
    assert.deepEqual(await counts(),idle);
    await tap('start');
    assert.match(await read('stage'),/静置/);
    const active=await counts();
    assert(active.prompts>=2&&active.watches===1&&active.motion&&active.orientation,JSON.stringify(active));
    await segment(16);
    assert.match(await read('mark'),/出发/);
    await tap('force');
    assert.equal((await counts()).requests,active.requests+1);
    await segment(1);
    assert.match(await read('calibration'),/成功/);
    await tap('mark');
    await segment(22,0,30);
    assert.match(await read('mark'),/到折返点/);
    await check('outbound');
    await tap('mark');
    await segment(2,30,30,270);
    await segment(22,30,0,270);
    assert.match(await read('mark'),/回到起点/);
    await tap('mark');
    await check('complete');
    const {run,stats,replay}=await report(true);
    assert.equal(run.mode,'return');
    assert.equal(run.distance,30);
    assert.deepEqual(run.events.filter(e=>e.type==='mark').map(e=>e.id),['start','turn','end']);
    const fixes=run.events.filter(e=>e.type==='fix');
    assert(fixes.length>=60&&Math.abs(Math.max(...fixes.map(f=>f.x))-30)<.1);
    assert(fixes.every(f=>Math.abs(f.y)<.1)&&Math.abs(fixes.at(-1).x)<.1);
    assert(stats.calibrated&&stats.still.spanMs>=12000&&stats.still.steps===0&&stats.still.driftM===0);
    assert(stats.complete&&!stats.interrupted&&stats.referenceM===60&&stats.walkingMs>=44000);
    assert(stats.steps>=78&&stats.steps<=88&&Math.abs(stats.stepM-60)<5);
    assert(stats.legs.length===2&&stats.legs.every(l=>Math.abs(l.displacementM-30)<.1));
    assert(Number.isFinite(stats.closureM)&&stats.closureM<=1&&Math.abs(stats.turnDeg-180)<5);
    assert.equal(replay.ok,true);
    assert.equal(replay.to-replay.from,10000);
    assert(replay.masked===10&&replay.gapSteps>0&&Number.isFinite(replay.recoveryMs));

    stage='pause';
    await tap('start');await segment(16);await tap('mark');await segment(5,0,6);
    await tap('force');
    await p.evaluate(()=>inputs.hidden(true));
    await stopped();
    const paused=await counts();
    await p.clock.fastForward(5000);
    await p.evaluate(()=>{inputs.hidden(false);inputs.late()});
    await p.clock.fastForward(1000);
    assert.deepEqual(await counts(),paused);
    assert.match(await read('stage'),/暂停|中断/);
    await check('paused');
    await tap('resume');
    assert.equal((await counts()).watches,1);
    await segment(5,6,12);await tap('finish');
    const partial=await report();
    assert(partial.stats.interrupted&&!partial.stats.complete);
    assert.equal(partial.stats.errorM,null);
    assert.deepEqual(partial.run.events.filter(e=>['hide','show'].includes(e.type)).map(e=>e.type),['hide','show']);
    assert(partial.stats.fixes>=10&&partial.run.events.filter(e=>e.type==='fix').every(e=>Math.abs(e.x)<=12.1));

    for(const [kind,mode] of [['Orientation','straight'],['Motion','free']]){
      stage='denied-'+kind;
      const free=mode==='free';
      await p.locator('#mode').selectOption(mode);
      assert.equal(await p.locator('#distance').isHidden(),free);
      if(!free)await p.locator('#distance').selectOption('20');
      assert.match(await read('total'),free?/自由/:/共 20 米/);
      await p.evaluate(k=>{inputs.denied='Device'+k+'Event'},kind);
      await tap('start');await segment(16);await tap('mark');await segment(16,0,20);
      const denied=await counts();
      assert.equal(denied.watches,1);
      assert.equal(!!denied.motion,kind!=='Motion');
      assert.equal(!!denied.orientation,kind!=='Orientation');
      assert.equal(await read('mark'),free?'结束步行':'到达终点');
      await tap('mark');
      const limited=await report();
      assert.equal(limited.run.mode,mode);
      assert.equal(limited.stats.referenceM,free?null:20);
      assert(limited.stats.fixes>0&&limited.stats.complete);
      assert(kind==='Motion'?limited.stats.steps===null:limited.stats.steps>0);
      assert(limited.run.events.some(e=>e.type==='error'&&e.code===kind.toLowerCase()));
    }
    assert.deepEqual(blocked,[]);
    assert.deepEqual(errors,[]);
    console.log(engine,browser.version(),'320x568, 393x852, return, straight, free, calibration, pause, denial, restore, export and privacy passed');
  }catch(e){
    console.error(engine,stage,errors,blocked);
    if(p)await shot(stage+'-failed').catch(()=>{});
    throw e;
  }finally{await browser.close()}
}

(async()=>{
  for(const engine of (process.env.CPMAP_ENGINES||'webkit,chromium,firefox').split(',').map(s=>s.trim())){
    assert(['webkit','chromium','firefox'].includes(engine));
    await exercise(engine);
  }
})().catch(e=>{console.error(e);process.exitCode=1});
