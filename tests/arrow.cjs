// node tests/arrow.cjs — mobile browser profiles, synthetic location and sensors only.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {spawn,execFileSync}=require('node:child_process');
const {once}=require('node:events');
const pw=require('playwright-core'),phone=require('./phones.cjs');
const root=path.resolve(__dirname,'..');

function sensors(engine){
  let time=Date.now(),next=0,lastWatch,prompts=0;
  Date.now=()=>time;
  const watches=new Map(),samples=[];
  Object.defineProperty(navigator,'geolocation',{value:{
    watchPosition(ok,fail){
      lastWatch={ok,fail};
      watches.set(++next,lastWatch);return next;
    },
    clearWatch(id){watches.delete(id)},
    getCurrentPosition(ok){samples.push(ok)}
  }});
  Object.defineProperty(navigator,'permissions',{value:{query:async()=>({state:'granted'})}});
  for(const name of ['DeviceMotionEvent','DeviceOrientationEvent']){
    if(!window[name])window[name]=function(){};
    Object.defineProperty(window[name],'requestPermission',{configurable:true,
      value:engine==='webkit'?async()=>{prompts++;return 'granted'}:undefined});
  }
  Object.defineProperty(window,'Accelerometer',{value:undefined});
  // Keep these listeners entirely away from the browser's hardware APIs.
  const events=new Map(['deviceorientation','deviceorientationabsolute','devicemotion'].map(k=>[k,new Set()]));
  for(const method of ['addEventListener','removeEventListener']){
    const original=window[method].bind(window);
    window[method]=(key,fn,...rest)=>{
      const listeners=events.get(key);
      if(!listeners)return original(key,fn,...rest);
      if(method==='addEventListener')listeners.add(fn);
      else listeners.delete(fn);
    };
  }
  function emit(type,data){
    const event=Object.assign(new Event(type),data);
    for(const fn of events.get(type))fn(event);
  }
  function orient(angle,beta=0){
    const magnetic=(angle+CPGeo.mapUp-CPGeo.declination)%360;
    if(engine==='webkit'){
      emit('deviceorientation',{webkitCompassHeading:magnetic,webkitCompassAccuracy:4,beta,gamma:0});
    }else{
      emit(engine==='firefox'?'deviceorientation':'deviceorientationabsolute',
        {absolute:true,alpha:(360-magnetic)%360,beta,gamma:0});
      emit('deviceorientation',{absolute:false,alpha:17,beta:0,gamma:0});
    }
  }
  window.inputs={
    counts:()=>({watches:watches.size,prompts,motion:events.get('devicemotion').size,
      orientation:events.get('deviceorientation').size+events.get('deviceorientationabsolute').size}),
    fix({x=0,y=0,angle=null,speed=null,accuracy=4,ms=1000,late=false}){
      time+=ms;
      const [latitude,longitude]=CPGeo.unproject(x,y);
      const heading=angle===null?null:(angle+CPGeo.mapUp)%360;
      const result={timestamp:time,coords:{latitude,longitude,accuracy,speed,heading}};
      if(late){
        lastWatch.ok(result);
        for(const callback of samples.splice(0))callback(result);
      }else{
        if(watches.size!==1)throw Error('expected one live location subscription');
        for(const w of watches.values())w.ok(result);
      }
    },
    face(angle,beta){
      for(let i=0;i<16;i++){time+=100;orient(angle,beta)}
    },
    relative(){
      for(let i=0;i<12;i++){
        time+=100;
        emit('deviceorientation',{absolute:false,alpha:72,beta:0,gamma:0});
      }
    },
    walk(seconds,angle){
      const start=time;
      for(let i=1;i<=60*seconds;i++){
        time=start+Math.round(i*1000/60);
        if(angle!=null)orient(angle);
        emit('devicemotion',{accelerationIncludingGravity:{x:0,y:0,z:9.80665+1.5*Math.sin(4*Math.PI*i/60)}});
      }
    }
  };
}

// Capture the real overlay, including the map rotation. Compare the same pixels
// before and after the marker pass so a blue route cannot pass as an arrow.
function observe(){
  const ui=window.CPNavUI,draw=ui.draw;
  document.addEventListener('focusout',e=>{
    if(e.target.matches('input,textarea'))window.lastInputBlur=performance.now();
  });
  if(typeof ui.marker!=='function')throw Error('This build lacks CPNavUI.marker');
  const paint=MapCP.plane;
  let repaints=0;
  MapCP.plane=function(...args){repaints++;return paint.apply(this,args)};
  ui.draw=function(ctx,v,loc,state){
    const marker=ui.marker(state);
    const frame=window.lastFrame={marker,repaints,rotation:v.r*180/Math.PI,screen:MapCP.screen.rotation};
    if(!marker)return draw.call(this,ctx,v,loc,state);
    const [x,y]=v.at(marker.point),scale=ctx.getTransform().a;
    const left=Math.floor((x-22)*scale),top=Math.floor((y-22)*scale),side=Math.ceil(44*scale);
    const pixels=()=>ctx.getImageData(left,top,side,side).data;
    const before=pixels();
    draw.call(this,ctx,v,loc,state);
    const after=pixels(),a=(marker.angle||0)*Math.PI/180+v.r;
    const dx=Math.sin(a),dy=-Math.cos(a);
    let front=0,back=0,ink=0,center=0;
    for(let i=0;i<side*side;i++){
      const j=i*4,r=after[j],g=after[j+1],b=after[j+2];
      const color=marker.uncertain?r-b>100&&r-g>45:b-r>100&&g-r>35;
      if(!color||Math.abs(r-before[j])+Math.abs(g-before[j+1])+Math.abs(b-before[j+2])<12)continue;
      const u=(left+i%side+.5)/scale-x,w=(top+Math.floor(i/side)+.5)/scale-y;
      ink++;
      if(Math.hypot(u,w)<2)center++;
      if(Math.abs(u*dy-w*dx)>2)continue;
      front=Math.max(front,u*dx+w*dy);
      back=Math.max(back,-u*dx-w*dy);
    }
    const visible=([u,w])=>{
      const node=MapCP.screen.rotation?document.elementFromPoint(innerWidth-w,u):document.elementFromPoint(u,w);
      return node===ctx.canvas;
    };
    Object.assign(frame,{front,back,ink:ink/scale**2,center:center/scale**2,centered:Math.hypot(x-v.cx,y-v.cy)<1,
      visible:visible([x,y])&&visible([x+dx*front,y+dy*front])});
  };
}

async function exercise(engine,url){
  const out=path.join(root,'test-results/arrow',engine);
  fs.mkdirSync(out,{recursive:true});
  const browser=await pw[engine].launch(engine==='chromium'?{channel:process.env.CPMAP_CHROME||'chrome'}:{});
  const errors=[];
  let p,stage='initial';
  const tap=act=>p.locator('[data-act="'+act+'"]:visible').first().tap();
  const counts=()=>p.evaluate(()=>inputs.counts());
  const fix=(data={})=>p.evaluate(d=>inputs.fix(d),data);
  const shot=name=>p.screenshot({path:path.join(out,name+'.png'),scale:'css'});
  const frame=()=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>
    requestAnimationFrame(()=>resolve(window.lastFrame)))));
  async function check(name,kind,angle,x,uncertain=false){
    stage=name;
    const f=await frame(),m=f?.marker,info=name+' '+JSON.stringify(f);
    assert.equal(m?.kind,kind,info);
    assert.equal(m.uncertain,uncertain,info);
    assert(Math.abs(m.point[1])<.01,info);
    if(x!=null)assert(Math.abs(m.point[0]-x)<.01,info);
    if(name!=='preview')assert(f.centered,'map lost follow mode '+info);
    assert(f.visible&&f.ink>30,'missing or obscured marker '+info);
    if(angle==null){
      assert.equal(m.angle,null,info);
      assert(f.front<11&&f.back<11,info);
    }else{
      assert(Number.isFinite(m.angle)&&Math.abs((m.angle-angle+540)%360-180)<4,info);
      assert(f.front>=10&&f.front>f.back+2,'arrow tip on wrong side '+info);
    }
    assert.equal(f.center>3,kind!=='route','wrong arrow fill '+info);
    const caption=p.locator('.navConsent:visible,#navRange:visible,#locateReadout:visible');
    const label=await caption.getAttribute('aria-label')||await caption.innerText();
    if(kind==='fixed')assert.doesNotMatch(label,/行进方向|手机朝向|空心箭头/);
    else assert.match(label,{route:/空心箭头/,course:/行进方向/,compass:/手机朝向/}[kind]);
    await shot(name);
    return f;
  }
  async function open(){
    await p.goto(url,{timeout:20000});
    await p.locator('#tabs').waitFor();
    await p.evaluate(observe);
    assert.deepEqual(await counts(),{watches:0,prompts:0,motion:0,orientation:0});
  }
  async function start(){
    await open();
    await p.locator('#search').tap();
    await p.locator('#search').fill('COS 入口');
    await p.locator('[data-act="choose"][data-id="cos"]').first().tap();
    await tap('dest');
    await p.locator('#originStatus[data-state="locating"]').waitFor();
    await fix();
    await p.locator('[data-act="navStart"]').waitFor();
    assert.match(await p.locator('[data-act="from"] b').innerText(),/当前位置.*中央广场/);
    assert.deepEqual(await counts(),{watches:0,prompts:0,motion:0,orientation:0});
    await check('preview','route',90,0);
    await tap('navStart');
    await p.waitForFunction(()=>inputs.counts().orientation>0&&inputs.counts().motion===1);
    await fix();
    await p.locator('#navState',{hasText:'信号正常'}).waitFor();
    await check('start','route',90,0);
  }
  async function stop(action){
    stage=action+'-stopped';
    await tap(action);
    const {watches,orientation,motion}=await counts();
    assert.equal(watches+orientation+motion,0,'sensor subscription survived stop');
    await fix({late:true,x:10,angle:90,speed:1.4});
    await p.evaluate(()=>inputs.face(180));
    assert.equal((await frame()).marker,null,'stale marker appeared after stop');
    await shot(stage);
  }
  try{
    const ctx=await browser.newContext({...phone(engine),serviceWorkers:'block'});
    await ctx.addInitScript(sensors,engine);
    p=await ctx.newPage();
    p.setDefaultTimeout(6500);
    p.on('pageerror',e=>errors.push(e.message));
    await start();
    await p.evaluate(()=>inputs.relative());
    await check('relative','route',90,0);
    await p.evaluate(()=>inputs.face(180,90));
    await check('upright','route',90,0);
    await p.evaluate(()=>inputs.face(0));
    await check('compass','compass',0,0);
    // Search schedules an independent viewport check 570 ms after blur.
    // Let it render before measuring the cost of a compass-only frame.
    await p.waitForFunction(()=>window.lastInputBlur==null || performance.now()-window.lastInputBlur>=570);
    await frame();
    // A stable source can turn across north without repainting map labels.
    const repaint=await p.evaluate(()=>{inputs.face(354);return lastFrame.repaints});
    const tilt=await frame();
    assert.equal(tilt.repaints,repaint,'small compass changes redrew the whole venue');
    assert(tilt.marker.angle>350&&tilt.marker.angle<358,JSON.stringify(tilt));
    await p.evaluate(()=>inputs.face(210));
    await check('turn','compass',210,0);
    assert.equal(await p.locator('.summary strong').innerText(),'243','turning in place moved the origin');
    await tap('north');
    await p.evaluate(()=>window.dispatchEvent(new Event('resize')));
    const north=await check('north','compass',210,0);
    assert(Math.abs(north.rotation+31.14)<.1,'expected true north, got '+north.rotation);
    await tap('overview');await tap('navCenter');
    await fix();
    await tap('screen');
    // Display top is now the right edge of the physical phone.
    await p.evaluate(()=>inputs.face(120));
    const landscape=await check('landscape','compass',210,0);
    assert.equal(landscape.screen,90);
    await tap('screen');
    await fix({x:12,angle:90,speed:1.4,ms:8500});
    await check('course','course',90,12);
    // One contradictory course must not instantly flip the arrow.
    await fix({x:8,angle:270,speed:1.4,ms:3000});
    await check('unconfirmed-turn','course',90,8);
    await fix({x:4,angle:270,speed:1.4,ms:3000});
    await check('reverse','course',270,4);
    await fix({x:4,speed:0,ms:6500});
    await p.evaluate(()=>inputs.face(90));
    await fix({x:60,accuracy:150});
    await p.evaluate(()=>inputs.walk(6,90));
    await p.locator('#navRange',{hasText:'步行估算'}).waitFor();
    const estimate=await check('steps','compass',90,null,true);
    assert(estimate.marker.point[0]>8&&estimate.marker.point[0]<14,'unreliable fix displaced the estimate');
    await fix({x:16,angle:90,speed:1.4});
    await check('recovered','course',90,16);
    await stop('navStop');

    await start();
    await fix({accuracy:200});
    await p.evaluate(()=>inputs.walk(6));
    await p.locator('#navRange',{hasText:'步行估算'}).waitFor();
    const steps=await check('steps-no-compass','route',90,null,true);
    assert(steps.marker.point[0]>4,'steps without compass did not advance');
    // No system heading or compass. A short pair of fixes is insufficient
    // to infer movement. Three consistent positions across 8 m support it.
    await fix({x:12,ms:3000});await fix({x:16,ms:3000});
    await check('short-baseline','route',90,16);
    await fix({x:20,ms:3000});
    await check('movement','course',90,20);
    await stop('navStop');

    await open();
    await tap('locate');
    await fix({angle:180,speed:0});
    await check('home-fixed','fixed',null,0);
    assert.deepEqual(await counts(),{watches:1,prompts:0,motion:0,orientation:0});
    await fix({x:-6,angle:270,speed:1.4,ms:4500});
    await check('home-course','course',270,-6);
    await fix({x:-6,speed:0,ms:6500});
    await check('home-stopped','fixed',null,-6);
    await tap('navCompass');
    await p.waitForFunction(()=>inputs.counts().orientation>0);
    assert.equal((await counts()).motion,0,'home compass unexpectedly activated step counting');
    await p.evaluate(()=>inputs.face(0));
    await check('home-compass','compass',0,-6);
    await tap('navCompass');
    await p.evaluate(()=>inputs.face(100));
    await check('home-compass-off','fixed',null,-6);
    assert.equal((await counts()).orientation,0);
    await tap('navCompass');
    await p.waitForFunction(()=>inputs.counts().orientation>0);
    await stop('locate');
    assert.deepEqual(errors,[]);
    console.log(engine,'mobile arrow preview, compass, course, rotation, estimates, recovery and cleanup passed');
  }catch(error){
    console.error(engine,stage,errors);
    if(p)await shot(stage+'-failed').catch(()=>{});
    throw error;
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
