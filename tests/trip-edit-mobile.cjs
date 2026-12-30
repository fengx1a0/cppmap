// node tests/trip-edit-mobile.cjs — edit shared and local routes on an offline phone.
'use strict';
const assert=require('node:assert/strict');
const pw=require('playwright-core'),phone=require('./phones.cjs');
const first='贰A01',near='壹A01',far='壹C05',extra='贰C20',gate='cos';
const saved=['贰B11','壹E21'];

function setup(ids){
  localStorage.setItem('necc.cp33.toy.fav',JSON.stringify({
    v:3,ids,notes:{[ids[1]]:'取预售'},done:{[ids[1]]:true}
  }));
  let now=Date.parse('2026-12-26T10:00:00+08:00');
  Date.now=()=>now;
  const watches=new Map();
  let requests=0,sensors=0;
  Object.defineProperty(navigator,'geolocation',{value:{
    watchPosition(ok){watches.set(++requests,ok);return requests},
    clearWatch(id){watches.delete(id)},
    getCurrentPosition(){requests++}
  }});
  Object.defineProperty(navigator,'permissions',{value:{query:async()=>({state:'prompt'})}});
  Object.defineProperty(window,'Accelerometer',{value:class{start(){sensors++}stop(){}}});
  for(const key of ['DeviceMotionEvent','DeviceOrientationEvent']){
    if(!window[key])window[key]=function(){};
    Object.defineProperty(window[key],'requestPermission',{configurable:true,
      value:async()=>{sensors++;return 'denied'}});
  }
  window.sim={
    counts:()=>({requests,sensors,watches:watches.size}),
    fix(id){
      if(watches.size!==1)throw Error('Expected exactly one location watch');
      const [latitude,longitude]=CPGeo.unproject(...MapCP.index[id].at);
      // The next watch must deliver a newer reading even at the same booth.
      now+=1000;
      watches.values().next().value({timestamp:now,coords:{latitude,longitude,accuracy:4,heading:null,speed:null}});
    }
  };
}

async function exercise(browser,engine,url){
  const {hostname,origin}=new URL(url);
  assert(['127.0.0.1','[::1]','localhost'].includes(hostname),'Use a loopback map');
  const ctx=await browser.newContext({...phone(engine),serviceWorkers:'block'});
  const errors=[];
  await ctx.addInitScript(setup,saved);
  await ctx.route('**/*',route=>{
    const req=route.request(),target=new URL(req.url());
    if(req.method()==='GET'&&target.origin===origin&&!target.pathname.includes('/api/'))
      return route.continue();
    errors.push('Unexpected request '+req.method()+' '+target.pathname);
    return route.abort();
  });
  const p=await ctx.newPage();
  p.on('pageerror',err=>errors.push(err.message));
  p.setDefaultTimeout(8000);
  const button=(act,id)=>p.locator('[data-act="'+act+'"]'+(id==null?'':'[data-id="'+id+'"]'));
  const tap=(act,id)=>button(act,id).tap();
  const ids=act=>button(act).evaluateAll(els=>els.map(el=>el.dataset.id));
  const store=()=>p.evaluate(()=>Object.entries(localStorage).sort());
  const counts=()=>p.evaluate(()=>sim.counts());
  const search=p.locator('#search');
  let stage='load';

  async function scan(code){
    await tap('wishImport');
    await p.locator('#wishPaste').fill(code);
    await tap('wishScan');
  }
  async function importRoute(kind,ids){
    await scan(await p.evaluate(route=>CPWish.dictionary(MapCP.index).encodeRoute(route),
      {kind,ids,preference:1}));
  }
  async function share(kind,ids){
    await tap('routeShare');
    const code=await p.locator('#routeCode').inputValue();
    const route=await p.evaluate(text=>CPWish.dictionary(MapCP.index).decodeRoute(text),code);
    assert.deepEqual(route,{kind,ids,preference:1});
    await tap('back');
    return code;
  }
  async function preview(order){
    await button('navStart').waitFor();
    assert.deepEqual(await ids('tripSpot'),order);
    assert.deepEqual(await ids('tripRemove'),order);
    assert.equal(await button('prefer',1).getAttribute('aria-pressed'),'true');
    assert.equal(await button('prefer',2).getAttribute('aria-pressed'),'false');
    const summary=p.locator('#page .summary strong');
    if(order.length===1)assert.equal(await summary.count(),0);
    else{
      const meters=await p.evaluate(ids=>Math.round(ids.slice(1).reduce((sum,to,i)=>
        sum+MapCP.nav.route(ids[i],to,1).dist,0)),order);
      assert.equal(await summary.innerText(),String(meters));
    }
  }
  async function selection(stops,start=null){
    assert.equal(await button('tripHere').getAttribute('aria-pressed'),String(start===null));
    const checked=await button('tripToggle').evaluateAll(els=>els
      .filter(el=>el.getAttribute('aria-checked')==='true').map(el=>el.dataset.id));
    assert.deepEqual(checked.sort(),[...stops].sort());
    if(start)assert.match(await button('tripFirst',start).getAttribute('aria-label'),/当前起点/);
    assert.equal(await button('tripPlan').isDisabled(),!stops.length);
  }
  async function find(id){
    await tap('tripAdd');
    await search.fill(id===gate?'COS 入口':id);
    await button('tripPick',id).waitFor();
  }
  async function add(id){
    await find(id);
    await tap('tripPick',id);
  }
  try{
    await p.goto(url,{timeout:20000});
    await tap('tab','save');
    await button('tripOpen').waitFor();
    const initial=await store(),address=p.url();
    await ctx.setOffline(true);
    assert.equal(await p.evaluate(()=>navigator.onLine),false);

    // The sender's order is deliberately longer. Deleting just the third
    // row should also reverse the two remaining booths in hall one.
    stage='import and remove';
    const original=[first,far,extra,near];
    await importRoute('trip',original);
    await preview(original);
    await tap('tripSpot',far);
    await tap('tripRemove',extra);
    await preview([first,near,far]);
    await tap('tripRemove',first);
    await preview([near,far]);
    await share('auto',[near,far]);

    stage='cancel nested search and draft';
    await tap('tripEdit');
    await selection([near,far]);
    await tap('tripToggle',far);
    await find(gate);
    await tap('back');
    await selection([near]);
    await tap('back');
    await preview([near,far]);

    stage='add from preview and avoid duplicates';
    const order=[gate,near,far];
    await add(gate);
    await preview(order);
    await tap('tripAdd');
    await search.fill(near);
    const duplicate=button('tripPick',near);
    if(await duplicate.isVisible()&&await duplicate.isEnabled())await duplicate.tap();
    if(await search.isVisible())await tap('back');
    await preview(order);

    stage='pin, share and restore';
    await tap('tripEdit');
    await selection(order);
    await tap('tripFirst',gate);
    await selection(order,gate);
    await tap('tripPlan');
    await preview(order);
    const pinned=await share('trip',order);
    await tap('back');
    await scan(pinned);
    await preview(order);
    await tap('tripEdit');
    await selection(order,gate);
    await tap('tripHere');
    await selection(order);
    await tap('tripPlan');
    await preview(order);
    const automatic=await share('auto',order);
    await tap('back');

    stage='plan all and add in editor';
    await tap('tripOpen');
    await preview(saved);
    await tap('tripRemove',saved[1]);
    await preview([saved[0]]);
    await tap('tripEdit');
    await add(far);
    await selection([saved[0],far]);
    await tap('tripPlan');
    await preview([saved[0],far]);
    await tap('back');

    stage='import walks and undo final removal';
    await importRoute('walk',[first,near]);
    await tap('tripEdit');
    await selection([first,near],first);
    await tap('back');
    assert.equal(await button('from').locator('b').innerText(),first);
    assert.equal(await button('to').locator('b').innerText(),near);
    await tap('back');
    await importRoute('walk',[near]);
    await tap('tripEdit');
    await selection([near]);
    await tap('tripPlan');
    await preview([near]);
    await tap('tripRemove',near);
    await selection([]);
    await tap('back');
    await preview([near]);
    assert.deepEqual(await counts(),{requests:0,sensors:0,watches:0});
    assert.deepEqual(await store(),initial);

    // Only now request a simulated fix. A live walk origin must never be
    // turned into an extra catalog stop, even when it matches a booth.
    stage='ordinary walk with transient origin';
    await tap('home');
    await tap('plan');
    await tap('to');
    await search.fill(near);
    await tap('choose',near);
    await p.locator('#originStatus[data-state="locating"]').waitFor();
    await p.evaluate(id=>sim.fix(id),far);
    await p.locator('#page .steps').waitFor();
    const measured=await button('from').locator('b').innerText();
    const previousSteps=await p.locator('#page .steps').innerText();
    await tap('tripEdit');
    await find(extra);
    await tap('back');
    await tap('back');
    assert.equal(await button('from').locator('b').innerText(),measured);
    assert.equal(await p.locator('#page .steps').innerText(),previousSteps);
    assert.deepEqual(await counts(),{requests:1,sensors:0,watches:0});
    await tap('swap');
    const pin=await button('to').locator('b').innerText();
    assert.match(pin,/原定位点/);
    await tap('tripEdit');
    await selection([near],near);
    assert.match(await p.locator('.tripWarning').innerText(),/原定位点/);
    await tap('back');
    assert.equal(await button('to').locator('b').innerText(),pin);
    await p.locator('#page .steps').waitFor();
    await tap('swap');
    await p.locator('#page .steps').waitFor();
    await tap('tripEdit');
    await selection([near]);
    await find(extra);
    await search.press('Enter');
    await selection([near,extra]);
    await tap('tripPlan');
    await preview([extra,near]);
    await share('auto',[extra,near]);
    assert.deepEqual(await counts(),{requests:1,sensors:0,watches:0});
    await tap('back');
    assert.equal(await button('from').count(),0,'accepted edits left the obsolete walk in history');

    stage='automatic first stop from live fix';
    await tap('home');
    await tap('tab','save');
    await scan(automatic);
    await preview(order);
    await tap('navStart');
    await p.locator('.tripWaiting').waitFor();
    await p.evaluate(id=>sim.fix(id),far);
    await button('navArrive').waitFor();
    assert.equal(await p.locator('.tripTarget b').innerText(),far);
    assert.deepEqual(await ids('tripSpot'),[near,gate]);
    await tap('navStop');
    await button('tripEdit').waitFor();
    assert.equal((await counts()).watches,0);

    // Pin the first stop before restarting. Once it has been confirmed the
    // editor must drop that pin and select only the two unvisited stops.
    stage='edit remaining stops during guidance';
    await tap('tripEdit');
    await tap('tripFirst',far);
    await tap('tripPlan');
    await preview([far,near,gate]);
    await tap('navStart');
    await p.locator('.tripWaiting').waitFor();
    await p.evaluate(id=>sim.fix(id),far);
    await tap('navArrive');
    assert.equal(await p.locator('.tripTarget b').innerText(),near);
    assert.equal((await counts()).watches,1);
    await tap('tripEdit');
    assert.equal((await counts()).watches,0);
    await selection([near,gate]);
    assert.equal(await button('tripToggle',far).getAttribute('aria-checked'),'false');
    await tap('tripFirst',gate);
    await selection([near,gate],gate);
    await tap('tripPlan');
    await preview([gate,near]);
    await share('trip',[gate,near]);
    assert.equal((await counts()).watches,0);
    assert.deepEqual(await store(),initial,'editing routes changed saved wishes or notes');
    assert.equal(p.url(),address);
    assert.deepEqual(errors,[]);
    console.log(engine,browser.version(),'offline stop editing, sharing and automatic start passed');
  }catch(error){
    console.error(engine,stage,errors,await counts().catch(()=>null));
    throw error;
  }finally{await ctx.close()}
}

require('./with-map.cjs')(async url=>{
  for(const engine of (process.env.CPMAP_ENGINES||'webkit,chromium').split(',')){
    assert(['webkit','chromium','firefox'].includes(engine));
    const browser=await pw[engine].launch(engine==='chromium'?{channel:process.env.CPMAP_CHROME||'chrome'}:{});
    try{await exercise(browser,engine,url)}finally{await browser.close()}
  }
}).catch(e=>{console.error(e.stack);process.exitCode=1});
