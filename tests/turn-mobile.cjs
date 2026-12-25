// CPMAP_URL=http://127.0.0.1:8787/cpmap/ node tests/turn-mobile.cjs
// Phone profiles only. All fixes and device readings are synthetic.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const pw=require('playwright-core'),phone=require('./phones.cjs');
const out=path.resolve(__dirname,'..','test-results','turn-mobile');

function sensors(engine){
  let now=Date.now(),sequence=0,retired,observer;
  const started=now,watches=new Map(),requests=[];
  Date.now=()=>now;
  Object.defineProperty(navigator,'geolocation',{value:{
    watchPosition(ok,fail){watches.set(++sequence,{ok,fail});return sequence},
    clearWatch(id){retired=watches.get(id);watches.delete(id)},
    getCurrentPosition(ok,fail,opts){requests.push({ok,fail,opts})}
  }});
  Object.defineProperty(navigator,'permissions',{value:{query:async()=>({state:'granted'})}});
  Object.defineProperty(window,'Accelerometer',{value:undefined});
  for(const key of ['DeviceMotionEvent','DeviceOrientationEvent']){
    if(!window[key])window[key]=function(){};
    Object.defineProperty(window[key],'requestPermission',{configurable:true,
      value:engine==='webkit'?async()=>'granted':undefined});
  }
  function reading(x,y){
    const [latitude,longitude]=CPGeo.unproject(x,y);
    return {timestamp:++now,coords:{latitude,longitude,accuracy:4,heading:null,speed:null}};
  }
  function emit(type,data){
    const event=Object.assign(new Event(type),data);
    // A replay dispatches faster than real time. Give both sensor streams
    // the same monotonic timestamps as the synthetic 60 Hz sampling clock.
    Object.defineProperty(event,'timeStamp',{value:now-started});
    window.dispatchEvent(event);
  }
  function face(degrees){
    const ios=engine==='webkit';
    const rotation=ios?window.orientation||0:screen.orientation?.angle||0;
    const magnetic=(CPGeo.toTrue(degrees)-CPGeo.declination-rotation+360)%360;
    emit(engine==='chromium'?'deviceorientationabsolute':'deviceorientation',{beta:18,gamma:0,...(ios?
      {webkitCompassHeading:magnetic,webkitCompassAccuracy:4}:{absolute:true,alpha:(360-magnetic)%360})});
  }
  window.turn={
    counts:()=>[watches.size,requests.length],
    fix(x,y){for(const w of [...watches.values()])w.ok(reading(x,y))},
    unavailable(){for(const w of [...watches.values()])w.fail({code:2})},
    calibrate(x){const call=requests.at(-1);call.ok(reading(x,0));return call.opts},
    late(){retired.ok(reading(6,0))},
    hidden(value){
      Object.defineProperty(document,'hidden',{configurable:true,value});
      Object.defineProperty(document,'visibilityState',{configurable:true,value:value?'hidden':'visible'});
      document.dispatchEvent(new Event('visibilitychange'));
    },
    // Count actual transitions, including short-lived messages between two
    // checkpoints. Observe the navigation card throughout one session.
    watchCard(){
      observer?.disconnect();
      const start=now;
      let showing=false;
      this.shown=[];
      observer=new MutationObserver(()=>{
        const el=document.getElementById('navCaution');
        const visible=!!(el&&!el.hidden&&el.textContent.trim()&&el.getClientRects().length);
        if(visible&&!showing)this.shown.push(now-start);
        showing=visible;
      });
      observer.observe(document.getElementById('panel'),{
        subtree:true,childList:true,attributes:true,attributeFilter:['hidden']
      });
    },
    async move(seconds,heading,walking){
      const start=now;
      for(let i=1;i<=seconds*60;i++){
        now=start+Math.round(i*1000/60);
        if(heading!=null)face(heading==='sway'?(i%30<15?150:30):heading);
        const z=9.80665+(walking?1.5*Math.sin(4*Math.PI*i/60):0);
        emit('devicemotion',{accelerationIncludingGravity:{x:0,y:0,z}});
        if(i%6===0)await Promise.resolve(); // Flush DOM observers every 100 ms of sensor time.
      }
    }
  };
}

function layout(){
  const seen=[],issues=[];
  const controls='#navCaution,#navState,#navRange,#navNext,.summary>*,.pagehead button,.btnrow button,#tools button';
  for(const el of document.querySelectorAll(controls)){
    const r=el.getBoundingClientRect(),id=el.id||el.dataset.act||el.innerText;
    if(!r.width||!r.height||getComputedStyle(el).visibility==='hidden')continue;
    const clip=el.closest('.scroller')?.getBoundingClientRect();
    if(r.left<0||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1||
       (clip&&(r.top<clip.top-1||r.bottom>clip.bottom+1))||
       (el.id!=='compass'&&el.scrollWidth>el.clientWidth+1)) // Rotated compass SVG extends past its circular button.
      issues.push('clipped '+id);
    if(el.matches('button')&&!el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)))
      issues.push('covered '+id);
    for(const [other,q,name] of seen){
      if(other.contains(el)||el.contains(other))continue;
      if(Math.min(r.right,q.right)>Math.max(r.left,q.left)+1&&Math.min(r.bottom,q.bottom)>Math.max(r.top,q.top)+1)
        issues.push(id+' overlaps '+name);
    }
    seen.push([el,r,id]);
  }
  return issues;
}

async function exercise(browser,engine,size,url){
  const ctx=await browser.newContext({...phone(engine,size),serviceWorkers:'block'});
  await ctx.addInitScript(sensors,engine);
  const p=await ctx.newPage(),errors=[];
  let stage='open';
  p.setDefaultTimeout(6500);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('dialog',async dialog=>{errors.push(dialog.message());await dialog.dismiss()});
  const message=p.locator('#navCaution');
  const button=act=>p.locator('[data-act="'+act+'"]');
  const tap=act=>button(act).tap();
  const shot=async name=>{
    // The simulated sensor clock advances independently of canvas paints.
    await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    const {width,height}=p.viewportSize();
    return p.screenshot({path:path.join(out,engine+'-'+width+'x'+height+'-'+name+'.png'),scale:'css'});
  };
  const move=(seconds,heading,walking=true)=>p.evaluate(args=>turn.move(...args),[seconds,heading,walking]);
  const fix=(x=0,y=0)=>p.evaluate(args=>turn.fix(...args),[x,y]);
  const lose=()=>p.evaluate(()=>turn.unavailable());
  const counts=()=>p.evaluate(()=>turn.counts());
  const left=()=>p.locator('.summary strong').innerText();
  const signal=level=>p.locator('#navState[data-signal="'+level+'"]').waitFor();
  async function quiet(){
    assert.equal(await message.isVisible(),false,stage);
    assert.deepEqual(await p.evaluate(()=>turn.shown),[],stage);
    assert.equal(await p.locator('#toaster:visible').count(),0,stage);
  }
  async function begin(x=0,y=0){
    await tap('navStart');
    await signal('finding');
    assert.equal((await counts())[0],1);
    assert.equal(await message.isVisible(),false);
    await fix(x,y);
    await signal('normal');
    await p.evaluate(()=>turn.watchCard());
  }
  async function end(){
    await tap('navStop');
    await button('navStart').waitFor();
    assert.equal((await counts())[0],0);
    assert.equal(await message.isVisible(),false);
  }
  async function checkWarning(){
    const shown=await p.evaluate(()=>turn.shown);
    assert.equal(shown.length,1,'expected one warning, saw '+JSON.stringify(shown));
    assert(shown[0]>=20000,'warning appeared after only '+shown[0]+' ms');
    assert.equal(await p.locator('#panel.navigating #navCaution:visible').count(),1);
    assert.equal(await message.innerText(),'定位不稳，请留意路标');
    assert.equal(await message.getAttribute('role'),'status');
    assert.match(await p.locator('#navRange:visible').innerText(),/上次位置 · 预估范围/);
    assert.match(await button('from').innerText(),/上次位置/);
    assert.equal(await p.locator('#navNext:visible,#toaster:visible,dialog[open],[role=dialog]:visible,#navCaution button').count(),0);
    for(const act of ['navStop','navForce','overview','navCenter'])assert(await button(act).isEnabled(),act);
    assert.deepEqual(await p.evaluate(layout),[]);
  }
  async function turns(silent=false){
    if(!silent)await lose();
    await move(11,90);await signal('none');
    await move(4,180);await move(4,270);
    await quiet();
    await move(4,0);await move(4,180);
    await checkWarning();
  }
  async function resize(viewport){
    await p.setViewportSize(viewport);
    await p.waitForFunction(({width,height})=>{
      const app=document.getElementById('app');
      return app.clientWidth===width&&app.clientHeight===height;
    },viewport);
  }
  // The map scale is expressed in CSS pixels per metre. The 243 m route
  // fits at a lower zoom than the location view on both landscape sizes.
  const waitForZoom=close=>p.waitForFunction(close=>{
    const scale=document.getElementById('scale');
    const zoom=parseFloat(scale.lastElementChild.style.width)/parseFloat(scale.firstElementChild.textContent);
    return close?zoom>2:zoom<2;
  },close);
  try{
    const route=new URL(url);
    route.hash='walk=hub&'+encodeURIComponent('肆A26')+'&0';
    await p.goto(route.href,{timeout:20000});
    await button('navStart').waitFor();
    assert.deepEqual(await counts(),[0,0]);
    const build=await p.evaluate(()=>document.querySelector('meta[name="cpmap-release"]')?.content);
    console.log(engine,browser.version(),size,'release',build);

    stage='planned-bend';
    // The last bend to 肆A26 lies near (-158,-105.5), about 26 m ahead.
    await begin(-134,-94);await lose();
    await move(20,295);
    const bend=Number(await left());
    await move(5,225);
    assert(bend>12&&bend<24&&Number(await left())<bend-3,'no progress through the planned turn');
    await quiet();await shot(stage);await end();
    await tap('to');await p.locator('#search').fill('COS 入口');
    await p.locator('[data-act="choose"][data-id="cos"]').first().tap();
    await begin();
    assert.equal(await left(),'243');

    stage='offline-with-fixes';
    await ctx.setOffline(true);
    assert.equal(await p.evaluate(()=>navigator.onLine),false);
    for(let n=1;n<=10;n++){
      await move(3,90*n%360);
      await fix(n*2);await signal('normal');await quiet();
    }
    await shot(stage);await end();

    stage='stationary-and-sway';
    await begin();await lose();
    for(const angle of [90,180,270,0,90,180])await move(4,angle,false);
    assert.equal(await left(),'243');await quiet();
    await move(7,90);await move(6,'sway');await quiet();
    await move(6,90);
    assert(Number(await left())<238);
    await quiet();await end();

    stage='one-turn';
    await begin();await lose();await move(21,90);
    const straight=Number(await left());
    assert(straight<222);
    await move(5,0);await quiet();await shot(stage);
    await move(5,90);await quiet();
    assert(Number(await left())<straight-2,'did not resume after one turn');
    await end();

    stage='one-sustained-turn';
    await begin();await lose();await move(21,90);await move(18,0);
    await quiet();await shot(stage);await end();

    stage='slow-u-turn';
    await begin();await lose();await move(13,90);
    await move(4,152);await move(4,214);await move(4,276);
    const reversed=Number(await left());
    await move(4,276);
    assert(Number(await left())>reversed+3,'a sustained U-turn should count steps toward the origin');
    await quiet();await end();

    stage='brief-outage';
    await begin();await lose();
    for(const angle of [90,180,270,0,180])await move(3.5,angle);
    await quiet();await end();

    stage='repeated-turns';
    await begin();await turns(true);await shot(stage);
    const onset=await p.evaluate(()=>turn.shown[0]);
    await fix(20);await signal('normal');
    assert.equal(await left(),'223');
    assert.equal(await message.isVisible(),false);
    await shot('restored');await end();

    // Display rotation resets the physical compass reference. Capture an
    // independent sequence in landscape rather than carrying portrait data.
    await resize({width:size.height,height:size.width});
    await begin();await turns();await shot(stage);
    await tap('overview');await waitForZoom(false);
    await tap('navCenter');await waitForZoom(true);
    await checkWarning();
    await move(6,90);
    assert.equal(await message.isVisible(),false,'consistent walking should dismiss the warning');
    assert(Number.isFinite(Number(await left())));
    assert.equal(await p.evaluate(()=>turn.shown.length),1);
    await end();
    await resize(size);
    await ctx.setOffline(false);

    stage='long-stop';
    await begin();await lose();await move(14,90);
    const before=Number(await left());
    assert(before>218&&before<230);
    await move(7,null,false);
    assert.equal(await left(),String(before));
    await move(8,null);
    assert.equal(await left(),'—');
    assert.match(await p.locator('#navRange').innerText(),/上次位置/);
    assert.match(await button('from').innerText(),/上次位置/);
    assert.equal(await button('navArrive').isVisible(),false);
    await quiet();await shot(stage);
    await move(5,90);
    const resumed=Number(await left());
    assert(before-resumed>=3&&before-resumed<=8,'missing direction advanced the route or blocked recovery');
    assert.match(await p.locator('#navRange').innerText(),/步行估算/);
    assert.match(await p.locator('#navRange').getAttribute('aria-label'),/手机朝向/);
    await quiet();await shot('heading-restored');await end();

    stage='missing-heading';
    await begin();await lose();await move(14,90);
    const last=Number(await left());
    await move(7,null,false);
    await move(11,null);await quiet();
    await move(5,null);await checkWarning();await shot(stage);
    const warning=await p.evaluate(()=>turn.shown[0]);
    assert(warning>=33000,'walking without a direction for less than 12 seconds');
    await move(6,90);
    const recovered=Number(await left());
    assert(last-recovered>=4&&last-recovered<=9,'deferred steps should never be applied to a new direction');
    assert.equal(await message.isVisible(),false,'restored direction did not dismiss the warning');
    await fix(26);await signal('normal');
    assert.equal(await message.isVisible(),false);
    await end();

    stage='calibration';
    await begin();await turns();
    const requests=(await counts())[1];
    await tap('navForce');
    assert.equal((await counts())[1],requests+1);
    assert(await button('navForce').isDisabled());
    const opts=await p.evaluate(()=>turn.calibrate(20));
    assert(opts.enableHighAccuracy&&opts.maximumAge===0);
    await signal('normal');
    assert.equal(await p.locator('#toaster:visible').innerText(),'校准成功');
    assert.equal(await message.isVisible(),false);
    assert.equal(await left(),'223');
    await shot(stage);await end();

    stage='hidden';
    await begin();await turns();
    await p.evaluate(()=>turn.hidden(true));
    assert.equal((await counts())[0],0);
    await move(12,90);await p.evaluate(()=>turn.hidden(false));
    assert.equal((await counts())[0],1);
    await p.evaluate(()=>turn.late());
    await signal('finding');
    assert.equal(await message.isVisible(),false);
    assert.equal(await left(),'—');
    await fix(35);await signal('normal');
    assert.equal(await left(),'208');
    await shot(stage+'-restored');await end();

    stage='restart';
    await begin();await turns();await end();
    await begin();await lose();await move(22,90);
    assert(Number(await left())<220);
    await quiet();await end();
    assert.deepEqual(errors,[]);
    console.log(engine,size,'PASS, one warning after',onset,'ms, long stop and resumed distances',before,resumed);
  }catch(e){
    console.error(engine,size,stage,errors,await p.evaluate(()=>turn.shown).catch(()=>[]),
      await p.locator('#page').innerText().catch(()=>''));
    await shot(stage+'-failed').catch(()=>{});
    throw e;
  }finally{await ctx.close()}
}

require('./with-map.cjs')(async url=>{
  fs.mkdirSync(out,{recursive:true});
  for(const engine of (process.env.CPMAP_ENGINES||'webkit,chromium,firefox').split(',')){
    assert(['webkit','chromium','firefox'].includes(engine));
    const browser=await pw[engine].launch(engine==='chromium'?{channel:process.env.CPMAP_CHROME||'chrome'}:{});
    try{
      for(const size of [{width:393,height:852},{width:320,height:568}])await exercise(browser,engine,size,url);
    }finally{await browser.close()}
  }
}).catch(e=>{console.error(e.stack);process.exitCode=1});
