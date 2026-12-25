// node tests/calibration.cjs — mobile layouts, synthetic fixes and motion only.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {spawn,execFileSync}=require('node:child_process');
const {once}=require('node:events');
const pw=require('playwright-core'),phone=require('./phones.cjs');
const root=path.resolve(__dirname,'..');

function sensors(){
  // Keep the callbacks of cancelled requests to simulate late provider results.
  const calls=[],live=new Set();
  function request(ok,fail,options){
    return calls.push({ok,fail,options,at:Date.now()});
  }
  Object.defineProperty(navigator,'geolocation',{value:{
    watchPosition(...args){const id=request(...args);live.add(id);return id},
    clearWatch(id){live.delete(id)},
    getCurrentPosition:request
  }});
  Object.defineProperty(navigator,'permissions',{value:{query:async()=>({state:'granted'})}});
  Object.defineProperty(window,'Accelerometer',{value:undefined});
  for(const name of ['DeviceMotionEvent','DeviceOrientationEvent']){
    if(!window[name])window[name]=function(){};
    Object.defineProperty(window[name],'requestPermission',{configurable:true,
      value:/Android/.test(navigator.userAgent)?undefined:async()=>'granted'});
  }
  const events=new Map(['devicemotion','deviceorientation','deviceorientationabsolute'].map(k=>[k,new Set()]));
  for(const method of ['addEventListener','removeEventListener']){
    const original=window[method].bind(window);
    window[method]=(key,fn,...rest)=>{
      if(!events.has(key))return original(key,fn,...rest);
      events.get(key)[method==='addEventListener'?'add':'delete'](fn);
    };
  }
  window.inputs={
    calls,live,
    reply({id=[...live][0],accuracy=4,x=0,error,stale=false}){
      const call=calls[id-1];
      if(error)return call.fail({code:error});
      const [latitude,longitude]=CPGeo.unproject(x,0);
      call.ok({timestamp:stale?call.at-1000:Date.now(),coords:{latitude,longitude,accuracy,heading:null,speed:null}});
    },
    walk(){
      const now=Date.now;
      let elapsed=0;
      Date.now=()=>now()+elapsed;
      for(let i=1;i<=240;i++){
        elapsed=Math.round(i*1000/60);
        const z=9.80665+1.5*Math.sin(4*Math.PI*i/60);
        for(const fn of events.get('devicemotion'))fn({accelerationIncludingGravity:{x:0,y:0,z}});
      }
    }
  };
}

// Sample a strip crossing the top of the expected accuracy circle. Compare
// the real overlay before and after drawing so map features cannot pass.
function observe(){
  const draw=CPNavUI.draw;
  CPNavUI.draw=function(ctx,v,loc,state){
    const marker=CPNavUI.marker(state);
    window.frame=null;
    if(!marker)return draw.apply(this,arguments);
    const [x,y]=v.at(marker.point),radius=loc.track.radius,k=ctx.getTransform().a;
    const pixels=()=>ctx.getImageData((x-6)*k,(y-radius*v.k-3)*k,12*k,6*k).data;
    const before=pixels();
    draw.apply(this,arguments);
    const changed=pixels().some((value,i)=>Math.abs(value-before[i])>12);
    window.frame={x:marker.point[0],radius,ring:changed,visible:document.elementFromPoint(x,y)===ctx.canvas};
  };
}

function layout(){
  const controls=document.querySelectorAll('#navState,#navRange,#toaster,#tools button,.summary>*,.pagehead button,.pagehead h2,.btnrow button');
  const seen=[],issues=[];
  for(const el of controls){
    const r=el.getBoundingClientRect(),id=el.id||el.dataset.act||el.innerText;
    if(!r.width||!r.height||getComputedStyle(el).visibility==='hidden')continue;
    if(r.left<0||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1||(!el.closest('#tools')&&el.scrollWidth>el.clientWidth+1))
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

async function exercise(engine,url){
  const out=path.join(root,'test-results/calibration',engine);
  fs.mkdirSync(out,{recursive:true});
  const browser=await pw[engine].launch(engine==='chromium'?{channel:process.env.CPMAP_CHROME||'chrome'}:{});
  let p,stage='open';
  const errors=[],colors={};
  const shot=name=>p.screenshot({path:path.join(out,name+'.png'),scale:'css'});
  const button=act=>p.locator('[data-act="'+act+'"]');
  const reply=(opts={})=>p.evaluate(o=>inputs.reply(o),opts);
  const count=()=>p.evaluate(()=>inputs.calls.length);
  const resize=async viewport=>{
    await p.setViewportSize(viewport);
    await p.waitForFunction(({width,height})=>{
      const app=document.getElementById('app');
      return app.clientWidth===width&&app.clientHeight===height;
    },viewport);
  };
  const toast=async text=>{
    await p.locator('#toaster:visible').waitFor();
    assert.equal(await p.locator('#toaster').innerText(),text);
  };
  async function check(name,signal,position=false){
    stage=name;
    const state=p.locator('#navState[data-signal="'+signal+'"]');
    await state.waitFor();
    assert.equal(await state.innerText(),{normal:'信号正常',weak:'信号弱',none:'无信号',finding:'定位中'}[signal]);
    colors[signal]=await state.evaluate(el=>[getComputedStyle(el).color,getComputedStyle(el).backgroundColor].join());
    assert.equal(await p.locator('#navBox,#navHint,#navQuality,#navActions,[data-act="navPick"],[data-act="navAnchor"],[data-act="navRetry"],[data-act="navDoor"]').count(),0);
    assert.doesNotMatch(await p.locator('body').innerText(),/按地点校准|选择我所在的地点|我在此门|校准中/);
    assert.equal(await button('navForce').innerText(),'强制校准');
    const frame=await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(window.frame)))));
    assert.deepEqual(await p.evaluate(layout),[]);
    const range=await p.locator('#navRange:visible').allInnerTexts();
    if(position){
      assert(frame?.ring&&frame.visible,'missing position or range circle '+JSON.stringify(frame));
      assert.equal(range.length,1);
      assert.match(range[0],/预估范围/);
      assert.equal(Number(range[0].match(/(\d+)\s*米/)?.[1]),Math.ceil(frame.radius),range[0]);
    }else{
      assert.equal(frame,null);
      assert.doesNotMatch(range.join(''),/\d+\s*米/);
    }
    await shot(name);
    return frame;
  }
  async function force(maximumAge=0){
    stage='force';
    // A 2.5 s automatic poll can fire while Playwright waits for the
    // button to become stable. Count from the actual first click, before
    // the app handles it. A duplicate call during either tap still fails.
    await p.evaluate(()=>{
      inputs.beforeTap=null;
      window.addEventListener('click',e=>{
        if(e.target.closest('[data-act="navForce"]'))inputs.beforeTap=inputs.calls.length;
      },{capture:true,once:true});
    });
    await button('navForce').tap();
    await button('navForce').tap({force:true});
    const [previous,total,options]=await p.evaluate(()=>[inputs.beforeTap,inputs.calls.length,inputs.calls.at(-1).options]);
    assert.notEqual(previous,null,'missing calibration tap');
    assert.equal(total,previous+1,'two quick taps should issue one fresh request');
    assert.equal(options.timeout,5000);
    assert(options.enableHighAccuracy);
    assert.equal(options.maximumAge,maximumAge);
    assert.equal(await p.locator('.pagehead h2').innerText(),'正在导航');
    assert.doesNotMatch(await p.locator('body').innerText(),/选择我所在的地点|校准中|校准成功|校准失败/);
    return previous+1;
  }
  try{
    const ctx=await browser.newContext({...phone(engine),serviceWorkers:'block'});
    await ctx.addInitScript(sensors);
    p=await ctx.newPage();
    p.setDefaultTimeout(6500);
    p.on('pageerror',e=>errors.push(e.message));
    await p.clock.install();
    const target=new URL(url);target.hash='walk=hub&cos&0';
    await p.goto(target.href,{timeout:20000});
    await button('navStart').waitFor();
    await p.evaluate(observe);
    assert.equal(await count(),0);
    await button('navStart').tap();
    await check('finding','finding');
    await reply({accuracy:200});await check('coarse','weak');
    await reply({error:3});await check('timeout','none');
    await reply({accuracy:18});const weak=await check('weak','weak',true);
    await reply();const normal=await check('normal','normal',true);
    assert(weak.radius>normal.radius);
    assert.equal(new Set(Object.values(colors)).size,4,JSON.stringify(colors));
    await reply({accuracy:200,x:60});
    assert.deepEqual(await check('lost','weak',true),normal,'coarse reading displaced the marker');
    await p.evaluate(()=>inputs.walk());
    const steps=await check('walking','weak',true);
    assert(steps.x>normal.x+2);
    assert.match(await p.locator('#navRange').innerText(),/步行估算/);
    const size=p.viewportSize();
    for(const viewport of [{width:320,height:568},{width:568,height:320},{width:size.height,height:size.width}]){
      await resize(viewport);
      await check('walking-'+viewport.width+'x'+viewport.height,'weak',true);
    }
    await resize(size);
    const stale=await force();await shot('pending');
    await reply({id:stale,x:12,stale:true});await toast('校准失败');
    assert.deepEqual(await check('stale','none',true),steps);
    const id=await force();
    await reply({id:stale,x:18});
    assert.doesNotMatch(await p.locator('body').innerText(),/校准成功/);
    await reply({id,x:12});await toast('校准成功');
    const calibrated=await check('success','normal',true);
    assert(Math.abs(calibrated.x-12)<.01);
    const poor=await force(3000);
    await reply({id:poor,accuracy:200,x:60});await toast('校准失败');
    assert.deepEqual(await check('inaccurate','weak',true),calibrated);
    await force();await p.clock.fastForward(6000);await toast('校准失败');
    await check('failed','none',true);
    const denied=await force();
    await reply({id:denied,error:1});await toast('校准失败');
    await check('denied','none');
    const retry=await force();
    await reply({id:denied,x:18});
    assert.doesNotMatch(await p.locator('body').innerText(),/校准成功/);
    await reply({id:retry,x:18});await toast('校准成功');
    await check('restored','normal',true);
    assert.equal(await p.evaluate(()=>inputs.live.size),1);
    await button('navStop').tap();
    assert.equal(await p.evaluate(()=>inputs.live.size),0);
    assert.deepEqual(errors,[]);
    console.log(engine,size,'signal colors, range circle, steps, calibration, stale callbacks and layout passed');
  }catch(e){
    console.error(engine,stage,errors);
    if(p)await shot(stage+'-failed').catch(()=>{});
    throw e;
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
    for(const engine of (process.env.CPMAP_ENGINES||'webkit,chromium,firefox').split(',')){
      assert(['webkit','chromium','firefox'].includes(engine));
      await exercise(engine,url);
    }
  }finally{if(server)server.stdin.end()}
})().catch(e=>{console.error(e.stack);process.exitCode=1});
