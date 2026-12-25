// Independent phone profiles. Never read host location, motion or clipboard.
'use strict';
const {mkdirSync}=require('node:fs');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process');
const {once}=require('node:events');
const pw=require('playwright-core');
const phone=require('./phones.cjs');

function fakeDevice(){
  let now=Date.now();
  Date.now=()=>now;
  const sensor=window.testDevice={permission:'denied',motion:0,geo:0};
  Object.defineProperty(window,'DeviceMotionEvent',{configurable:true,value:{
    async requestPermission(){sensor.motion++;return sensor.permission}
  }});
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
    async writeText(value){sensor.copied=value}
  }});
  Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
    watchPosition(ok,bad){sensor.geo++;sensor.ok=ok;sensor.bad=bad;return sensor.geo},
    clearWatch(id){sensor.released=id},
    getCurrentPosition(ok){sensor.refill=ok}
  }});
  sensor.walk=()=>{
    for(let i=0;i<800;i++){
      now+=20;
      const e=new Event('devicemotion');
      const z=1.5*Math.sin(4*Math.PI*i/50);
      Object.assign(e,{acceleration:{x:0,y:0,z},accelerationIncludingGravity:{x:0,y:0,z:z+9.80665}});
      dispatchEvent(e);
    }
  };
  sensor.still=()=>{
    const [x,y]=CPFieldDoors.find(g=>g.hall===8&&g.id===4).pos;
    const [latitude,longitude]=CPGeo.unproject(x+6,y-8);
    for(let i=0;i<=10;i++){
      now+=3000;
      sensor.ok({coords:{latitude,longitude,accuracy:5},timestamp:now});
    }
  };
}

async function exercise(engine,base){
  const browser=await pw[engine].launch(engine==='chromium'?{channel:process.env.CPMAP_CHROME||'chrome'}:{});
  const size=engine==='webkit'?{width:390,height:844}:{width:360,height:800};
  try{
    const ctx=await browser.newContext(phone(engine,size));
    await ctx.addInitScript(fakeDevice);
    const p=await ctx.newPage(),url=new URL('check/',base).href;
    const errors=[],requests=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,150))});
    p.on('request',r=>requests.push([r.method(),r.url()]));
    p.setDefaultTimeout(7000);
    const read=sel=>p.locator('#'+sel).innerText();
    const click=sel=>p.locator('#'+sel).tap();
    const checkLayout=async()=>{
      const size=await p.evaluate(()=>[document.documentElement.scrollWidth,window.innerWidth]);
      assert(size[0]<=size[1],JSON.stringify(size));
    };
    await p.goto(url,{timeout:25000});
    assert.match(await read('primary'),/准备步测/);
    assert.equal(await p.locator('#target option').count(),26);
    assert.deepEqual(await p.evaluate(()=>[testDevice.geo,testDevice.motion]),[0,0]);
    assert.match(await p.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content'),/connect-src 'none'/);
    await checkLayout();
    await p.screenshot({path:'test-results/field/'+engine+'-walk.png',scale:'css'});
    await click('start');
    assert.match(await read('detail'),/未获运动权限/);
    await p.evaluate(()=>{testDevice.permission='granted'});
    await click('start');
    await p.locator('#stop').waitFor();
    await p.evaluate(()=>testDevice.walk());
    await click('stop');
    assert.match(await read('primary'),/^[23]\d 步 · 估算/);
    assert.equal(await p.evaluate(()=>testDevice.geo),0);
    await click('stillMode');
    await p.locator('#target').selectOption('8-4');
    await click('start');
    await p.evaluate(()=>testDevice.bad({code:1}));
    assert.match(await read('detail'),/未获定位权限/);
    await click('start');
    // All remaining interactions work with network disconnected.
    await ctx.setOffline(true);
    await p.evaluate(()=>testDevice.still());
    assert.equal(await read('primary'),'中位位置偏差 10 米');
    assert.match(await read('detail'),/x \+6 米，y -8 米/);
    assert.equal(await p.evaluate(()=>testDevice.released),2);
    const summary=await read('summary');
    assert.match(summary,/11 个样本，跨度 30 秒/);
    assert.match(summary,/直线步测 · 参考 20 米/);
    assert.doesNotMatch(summary,/31\.18\d|121\.3\d+|[a-f0-9]{28}|uid|longitude|latitude/i);
    await checkLayout();
    await p.screenshot({path:'test-results/field/'+engine+'-still.png',scale:'css',fullPage:true});
    await click('copy');
    assert.equal(await p.evaluate(()=>testDevice.copied),summary);
    await click('clear');
    assert.equal(await p.locator('#summary').textContent(),'');
    assert.deepEqual(await p.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
    assert.deepEqual(requests,[['GET',url]]);
    assert.deepEqual(errors,[]);
    console.log(engine,browser.version(),size,'motion, denial, venue offset, summary, offline and no network writes passed');
  }finally{await browser.close()}
}
(async()=>{
  process.chdir(join(__dirname,'..'));
  mkdirSync('test-results/field',{recursive:true});
  let site,url=process.env.CPMAP_URL;
  try {
    if(!url){
      execFileSync('python3',['tools/build.py','--field'],{stdio:'inherit'});
      site=spawn('python3',['-B','tests/serve.py'],{stdio:['pipe','pipe','inherit']});
      url=(await once(site.stdout,'data'))[0].toString().trim();
    }
    for(const engine of (process.env.CPMAP_ENGINES||'webkit,chromium,firefox').split(','))await exercise(engine,url);
  }finally{if(site)site.stdin.end()}
})().catch(e=>{console.error(e);process.exitCode=1});
