// Replace the map at one URL, keeping the original tabs and caches alive.
'use strict';
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {once}=require('node:events');
const {mkdtempSync,readFileSync,rmSync}=require('node:fs');
const {createServer}=require('node:http');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const pw=require('playwright-core'),phone=require('./phones.cjs');
const scope='/cpmap/';

function buildMaps(){
  const dir=mkdtempSync(join(tmpdir(),'cpmap-swap-')),maps={};
  try{
    for(const event of ['CP33','DEMO26']){
      const slug=event.toLowerCase(),out=join(dir,slug);
      execFileSync('python3',['-B','tools/build.py','--event',slug,'--out',out],
        {cwd:join(__dirname,'..'),stdio:'inherit'});
      const html=readFileSync(join(out,'index.html'),'utf8');
      const release=html.match(/name="cpmap-release" content="([a-f0-9]{16})"/)[1];
      const prefix=event==='CP33'?'cpmap-':'cpmap-DEMO26-'+encodeURIComponent(scope)+'-';
      maps[event]={html,release,event,key:prefix+release,worker:readFileSync(join(out,'sw.js'))};
    }
    return maps;
  }finally{rmSync(dir,{recursive:true,force:true})}
}

// Ask the actual controller. The script URL and registration scope never change.
async function checkController(page,map){
  const key=await page.evaluate(()=>new Promise((resolve,reject)=>{
    const channel=new MessageChannel();
    const timer=setTimeout(()=>reject(Error('Controller did not reply')),5000);
    channel.port1.onmessage=e=>{
      clearTimeout(timer);channel.port1.close();resolve(e.data);
    };
    navigator.serviceWorker.controller.postMessage('cpmap-cache-name',[channel.port2]);
  }));
  assert.equal(key,map.key);
}

async function exercise(browser,engine,{CP33,DEMO26}){
  const profile=phone(engine),ctx=await browser.newContext(profile),errors=[];
  ctx.setDefaultTimeout(15000);
  let live=CP33,hold=false;
  const pending=[];
  const server=createServer((req,res)=>{
    // A browser's offline switch may not cover its worker network stack.
    if(!live)return res.destroy();
    const worker=req.url===scope+'sw.js';
    if(req.method!=='GET'||(!worker&&req.url!==scope))return res.writeHead(404).end();
    const body=worker?live.worker:live.html;
    const send=()=>res.writeHead(200,{'Cache-Control':'no-store',
      'Content-Type':worker?'text/javascript':'text/html; charset=utf-8'}).end(body);
    if(worker&&hold){pending.push(send);server.emit('held')}
    else send();
  });
  async function open(map,offline=false){
    const page=await ctx.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    const response=await page.goto('http://127.0.0.1:'+server.address().port+scope);
    assert(response.ok());
    if(offline)assert(response.fromServiceWorker(),'Offline map did not come from its worker');
    await page.locator('#tabs').waitFor();
    assert.deepEqual(await page.evaluate(()=>[
      CPEvent.id,document.querySelector('meta[name="cpmap-release"]').content,
      innerWidth,innerHeight,navigator.onLine
    ]),[map.event,map.release,profile.viewport.width,profile.viewport.height,!offline]);
    await page.getByRole('button',{name:'地图说明'}).tap();
    await page.locator('#offlineState').waitFor();
    return page;
  }
  async function ready(page,map){
    await page.locator('#offlineState',{hasText:'本版已缓存'}).waitFor();
    await checkController(page,map);
  }
  async function stale(page,controller){
    await checkController(page,controller);
    assert.doesNotMatch(await page.locator('#offlineState').innerText(),/本版已缓存/);
  }
  try{
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const first=await open(CP33);
    await ready(first,CP33);

    live=DEMO26;
    const demo=await open(DEMO26);
    await ready(demo,DEMO26);
    await stale(first,DEMO26);

    // The network serves the exact first HTML again, but its old Cache
    // Storage entry cannot reopen this URL while DEMO26 still controls it.
    live=CP33;hold=true;
    const returning=await open(CP33);
    if(!pending.length)await once(server,'held',{signal:AbortSignal.timeout(15000)});
    assert(await returning.evaluate(async key=>!!await caches.match(location.href,{cacheName:key}),CP33.key));
    await stale(returning,DEMO26);
    await ready(demo,DEMO26);

    hold=false;
    for(const send of pending)send();
    await ready(returning,CP33);
    await ready(first,CP33);
    await stale(demo,CP33);

    live=null;
    await ctx.setOffline(true);
    await Promise.all(ctx.pages().map(page=>page.close()));
    const reopened=await open(CP33,true);
    await ready(reopened,CP33);
    assert.deepEqual(errors,[]);
    console.log(engine,browser.version(),profile.viewport,'CP33 → DEMO26 → CP33 same-URL swap and offline reopen passed');
  }finally{
    server.close();
    server.closeAllConnections();
    await ctx.close();
  }
}

(async()=>{
  const maps=buildMaps();
  for(const engine of (process.env.CPMAP_ENGINES||'chromium').split(',')){
    assert(['webkit','chromium','firefox'].includes(engine));
    const browser=await pw[engine].launch(engine==='chromium'?{channel:process.env.CPMAP_CHROME||'chrome'}:{});
    try{await exercise(browser,engine,maps)}finally{await browser.close()}
  }
})().catch(e=>{console.error(e.stack);process.exitCode=1});
