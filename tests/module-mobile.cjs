// Exercise two release builds on one origin, in a single phone tab.
'use strict';
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {once}=require('node:events');
const {mkdtempSync,readFileSync,rmSync}=require('node:fs');
const {createServer}=require('node:http');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const pw=require('playwright-core'),phone=require('./phones.cjs');
const scopes={CP33:'/cpmap/',DEMO26:'/demo26/'};

// Distinct worker scopes share localStorage and Cache Storage. Serve only
// the two public files per event, never the backup catalog or a live API.
function buildMaps(){
  const dir=mkdtempSync(join(tmpdir(),'cpmap-mobile-')),files=new Map();
  try{
    for(const [event,scope] of Object.entries(scopes)){
      const slug=event.toLowerCase(),out=join(dir,slug);
      execFileSync('python3',['-B','tools/build.py','--event',slug,'--out',out],
        {cwd:join(__dirname,'..'),stdio:'inherit'});
      files.set(scope,readFileSync(join(out,'index.html')));
      files.set(scope+'sw.js',readFileSync(join(out,'sw.js')));
    }
    return createServer((req,res)=>{
      const file=files.get(req.url);
      if(!file||req.method!=='GET')return res.writeHead(404).end();
      res.writeHead(200,{'Content-Type':req.url.endsWith('.js')?'text/javascript':'text/html',
        'Cache-Control':'no-store'}).end(file);
    });
  }finally{rmSync(dir,{recursive:true,force:true})}
}

// Supply a fix at the start of the imported walk, without using device sensors.
function atFirstBooth(){
  for(const key of ['DeviceMotionEvent','DeviceOrientationEvent','Accelerometer'])
    Object.defineProperty(window,key,{value:undefined});
  Object.defineProperty(navigator,'geolocation',{value:{
    watchPosition(ok){
      const [latitude,longitude]=CPGeo.unproject(...MapCP.index['北区A03'].at);
      return setTimeout(()=>ok({timestamp:Date.now(),coords:{latitude,longitude,accuracy:4}}),0);
    },
    clearWatch(id){clearTimeout(id)}
  }});
}

async function exercise(browser,engine,origin){
  const ctx=await browser.newContext(phone(engine));
  const p=await ctx.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(7000);
  const button=(act,id)=>p.locator('[data-act="'+act+'"]'+(id?'[data-id="'+id+'"]':''));
  const tap=(act,id)=>button(act,id).tap();
  const ids=act=>button(act).evaluateAll(nodes=>nodes.map(el=>el.dataset.id).sort());
  const text=selector=>p.locator(selector).innerText();
  async function open(event,offline=false){
    const response=await p.goto(origin+scopes[event],{timeout:20000});
    assert(response.ok());
    assert.equal(await p.locator('meta[name="cpmap-event"]').getAttribute('content'),event);
    await p.locator('#tabs').waitFor();
    if(offline){
      assert.equal(await p.evaluate(()=>navigator.onLine),false);
      assert(response.fromServiceWorker(),event+' did not reopen from its worker');
    }else{
      await p.waitForFunction(()=>navigator.serviceWorker?.controller?.state==='activated',null,{timeout:20000});
      await p.getByRole('button',{name:'地图说明'}).tap();
      await p.locator('#offlineState',{hasText:'本版已缓存'}).waitFor();
      await tap('back');
    }
  }
  async function scan(code){
    await tap('wishImport');
    await p.locator('#wishPaste').fill(code);
    await tap('wishScan');
  }
  async function reject(code){
    await scan(code);
    assert.match(await text('.wishWarn'),/场次/);
    assert.equal(await p.locator('[data-act=wishMerge],[data-act=navStart]').count(),0);
    await tap('back');
  }
  async function endpoint(side,id){
    await tap(side);
    await p.locator('#search').fill(id);
    await tap('choose',id);
  }
  async function crossHall(){
    await button('navStart').waitFor();
    assert.equal(await text('[data-act=from] b'),'北区A03');
    assert.equal(await text('[data-act=to] b'),'南H08');
    assert.match(await text('.steps'),/走出 2\.1 馆.*进入 7\.1 馆/s);
  }

  // The plaza exists under the same ID in both packs. A leaked record
  // cannot hide behind the filter for unknown or removed booths.
  await open('CP33');
  await tap('tab','halls');
  await tap('choose','hub');
  await tap('save','hub');
  await tap('back');
  await tap('tab','save');
  await tap('wishDone','hub');
  await tap('wishShare');
  const old=await p.locator('#wishCode').inputValue();
  assert.match(old,/^CP33\.W1\./);

  await open('DEMO26');
  await tap('tab','halls');
  assert.deepEqual(await ids('choose'),['h2','h3','h7','hub']);
  await tap('choose','h7');
  await tap('choose','small-desk');
  assert.match(await text('.lead'),/掌心手工书.*Z-03/s);
  await tap('back');
  await tap('back');
  await tap('access');
  assert.equal(await button('accessType','star-vip').getAttribute('aria-pressed'),'true');
  assert.match(await text('.accessSteps'),/贵宾通道/);
  await tap('accessPlan');
  assert.equal(await text('[data-act=from] b'),'西北贵宾入口');
  await endpoint('to','南H08');
  assert.match(await text('.steps'),/进入 7\.1 馆/);
  await endpoint('from','北区A03');
  await crossHall();
  await tap('home');
  await tap('tab','save');
  await p.locator('.wishEmpty').waitFor();
  await reject(old);

  await tap('tab','seal');
  assert.deepEqual(await ids('choose'),['ink','北区A03','南H12']);
  await tap('sealhall','3');
  assert.deepEqual(await ids('choose'),['ink']);
  await tap('choose','ink');
  assert.match(await text('.lead'),/拓印印记/);
  await tap('save','ink');
  await tap('back');
  await tap('tab','save');
  await tap('wishShare');
  const wish=await p.locator('#wishCode').inputValue();
  assert.match(wish,/^DEMO26\.W1\./);
  await tap('routeShare');
  const route=await p.locator('#routeCode').inputValue();
  assert.match(route,/^DEMO26\.R1\./);
  await tap('back');
  await tap('wishNote','ink');
  await tap('wishDelete','ink');
  await tap('wishDelete','ink');
  await scan(wish);
  await tap('wishMerge');
  assert.deepEqual(await ids('wishDone'),['ink']);

  // Both scopes must survive the second install and a cold offline navigation.
  await ctx.setOffline(true);
  await open('CP33',true);
  await tap('tab','save');
  await reject(wish);
  await reject(route);
  assert.deepEqual(await ids('wishDone'),['hub']);
  assert.equal(await button('wishDone','hub').getAttribute('aria-checked'),'true');
  await p.addInitScript(atFirstBooth);
  await open('DEMO26',true);
  await tap('tab','save');
  assert.deepEqual(await ids('wishDone'),['ink']);
  await scan(route);
  await crossHall();
  await tap('navStart');
  await p.locator('#navState[data-signal="normal"]').waitFor();
  assert.equal(await text('[data-act=to] b'),'南H08');
  await tap('navStop');
  await button('navStart').waitFor();
  // Editing the imported walk must use this event's catalog and gate rules.
  // The same hall number is exit-only in CP33 but bidirectional here.
  await tap('tripEdit');
  await tap('tripAdd');
  await p.locator('#search').fill('西北贵宾入口');
  await tap('tripPick','star-vip');
  await tap('tripFirst','star-vip');
  await tap('tripPlan');
  await button('tripRemove','北区A03').waitFor();
  assert.deepEqual(await ids('tripSpot'),['star-vip','北区A03','南H08']);
  await tap('tripRemove','北区A03');
  await button('routeShare').waitFor();
  await tap('routeShare');
  const edited=await p.locator('#routeCode').inputValue();
  assert.match(edited,/^DEMO26\.R1\./);
  assert.deepEqual(await p.evaluate(code=>CPWish.dictionary(MapCP.index).decodeRoute(code).ids,edited),
    ['star-vip','南H08']);
  await tap('back');
  await tap('back');
  assert.deepEqual(await ids('wishDone'),['ink']);
  assert.deepEqual(errors,[]);
  await ctx.close();
  console.log(engine,browser.version(),'CP33 / DEMO26 event switching and offline navigation passed');
}

(async()=>{
  const server=buildMaps();
  try{
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const origin='http://127.0.0.1:'+server.address().port;
    for(const engine of (process.env.CPMAP_ENGINES||'webkit,chromium').split(',')){
      assert(['webkit','chromium','firefox'].includes(engine));
      const browser=await pw[engine].launch(engine==='chromium'?{channel:process.env.CPMAP_CHROME||'chrome'}:{});
      try{await exercise(browser,engine,origin)}finally{await browser.close()}
    }
  }finally{server.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1});
