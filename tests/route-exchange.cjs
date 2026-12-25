// node tests/route-exchange.cjs — exchange real UI codes between isolated phone profiles.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const pw=require('playwright-core'),phone=require('./phones.cjs');
const out=path.resolve(__dirname,'..','test-results','route-exchange');
const order=['贰A01','壹A01','壹C05'],[first,booth,last]=order;

function setup(wishes){
  if(wishes)localStorage.setItem('necc.cp33.toy.fav',JSON.stringify({v:3,...wishes}));
  const now=Date.parse('2026-12-26T10:00:00+08:00');
  Date.now=()=>now;
  const watches=new Map(),copies=[];
  let requests=0,permissions=0;
  Object.defineProperty(navigator,'clipboard',{value:{
    async writeText(text){copies.push(text);throw new DOMException('Blocked','NotAllowedError')}
  }});
  Object.defineProperty(navigator,'geolocation',{value:{
    watchPosition(ok,fail){watches.set(++requests,{ok,fail});return requests},
    clearWatch(id){watches.delete(id)},
    getCurrentPosition(){requests++}
  }});
  Object.defineProperty(navigator,'permissions',{value:{query:async()=>({state:'prompt'})}});
  Object.defineProperty(window,'Accelerometer',{value:undefined});
  for(const key of ['DeviceMotionEvent','DeviceOrientationEvent']){
    if(!window[key])window[key]=function(){};
    Object.defineProperty(window[key],'requestPermission',{configurable:true,
      value:async()=>{permissions++;return 'denied'}});
  }
  window.sim={
    copies,counts:()=>({requests,permissions,watches:watches.size}),
    reply(id){
      if(watches.size!==1)throw Error('Expected exactly one location watch');
      const {ok,fail}=watches.values().next().value;
      if(!id)return fail({code:1});
      const [latitude,longitude]=CPGeo.unproject(...MapCP.index[id].at);
      ok({timestamp:Date.now(),coords:{latitude,longitude,accuracy:4,heading:null,speed:null}});
    }
  };
}

const button=(p,act,id)=>p.locator('[data-act="'+act+'"]'+(id==null?'':'[data-id="'+id+'"]'));
const tap=(p,act,id)=>button(p,act,id).tap();
const stops=p=>button(p,'tripSpot').evaluateAll(els=>els.map(el=>el.dataset.id));
const endpoint=(p,key)=>button(p,key).locator('b').innerText();
const counts=p=>p.evaluate(()=>sim.counts());
const store=p=>p.evaluate(()=>Object.entries(localStorage).sort());
async function idle(p,requests=0){
  assert.deepEqual(await counts(p),{requests,permissions:0,watches:0});
}
async function preferences(p,mask){
  for(const bit of [1,2])
    assert.equal(await button(p,'prefer',bit).getAttribute('aria-pressed'),String(!!(mask&bit)));
}
async function distance(p,ids,mask){
  const meters=await p.evaluate(({ids,mask})=>Math.round(ids.slice(1).reduce((total,to,i)=>
    total+MapCP.nav.route(ids[i],to,mask).dist,0)),{ids,mask});
  assert.equal(await p.locator('#page .summary strong').innerText(),String(meters));
}
async function itinerary(p,ids=order,mask=1){
  await button(p,'navStart').waitFor();
  assert.deepEqual(await stops(p),ids);
  await preferences(p,mask);
  if(ids.length>1)await distance(p,ids,mask);
  else assert.equal(await p.locator('#page .summary').count(),0);
}
async function walk(p,from,current=false){
  await button(p,'navStart').waitFor();
  await p.locator('#page .steps').waitFor();
  assert.equal(await p.locator('[data-act="routeShare"],[data-act="routeImport"]').count(),0);
  const label=await endpoint(p,'from');
  if(current)assert.match(label,/当前位置/);
  else assert.equal(label,await p.evaluate(id=>MapCP.nav.title(MapCP.index[id]),from));
  assert.equal(await endpoint(p,'to'),booth);
  await preferences(p,1);
  await distance(p,[from,booth],1);
}
async function choose(p,key,id,query=id){
  await tap(p,key);
  await p.locator('#search').fill(query);
  await tap(p,'choose',id);
}
async function exported(p,shot){
  const field=p.locator('#routeCode'),code=await field.inputValue();
  assert(await field.evaluate(el=>el.readOnly));
  assert.match(code,/^CP33\.R1\.\S+$/);
  if(shot){
    for(const act of ['routeCopy','routeSelect']){
      await field.evaluate(el=>el.setSelectionRange(0,0));
      await tap(p,act);
      await p.waitForFunction(()=>{
        const el=document.querySelector('#routeCode');
        return el.selectionStart===0&&el.selectionEnd===el.value.length;
      });
    }
    assert.deepEqual(await p.evaluate(()=>sim.copies),[code]);
    await shot('selected');
  }
  await tap(p,'back');
  return code;
}
async function share(p,shot){
  await tap(p,'routeShare');
  return exported(p,shot);
}
async function recentWalk(p){
  await tap(p,'wishShare');
  const code=await share(p);
  await p.locator('.wishHead').waitFor();
  return code;
}
async function scan(p,code){
  await p.locator('#wishPaste').fill(code);
  await tap(p,'wishScan');
}
async function read(p,code){
  await tap(p,'wishImport');
  await scan(p,code);
}
async function reject(p,code){
  await scan(p,code);
  assert.match(await p.locator('#page .wishWarn').innerText(),/\S/);
  assert.equal(await p.locator('#wishPaste').inputValue(),code);
  assert.equal(await p.locator('[data-act="wishMerge"],[data-act="navStart"]').count(),0);
  await idle(p);
}

async function exercise(browser,engine,url){
  const {origin,hostname}=new URL(url);
  assert(['127.0.0.1','[::1]','localhost'].includes(hostname),'Use a loopback map');
  async function profile(name,wishes,run){
    const ctx=await browser.newContext({...phone(engine),serviceWorkers:'block'});
    const errors=[];
    await ctx.addInitScript(setup,wishes);
    await ctx.route('**/*',route=>{
      const req=route.request(),target=new URL(req.url());
      if(target.origin===origin&&req.method()==='GET'&&!target.pathname.includes('/api/'))
        return route.continue();
      errors.push('Blocked request '+req.method()+' '+target.pathname);
      return route.abort();
    });
    const p=await ctx.newPage();
    p.setDefaultTimeout(7000);
    p.on('pageerror',e=>errors.push(e.message));
    const shot=label=>p.screenshot({path:path.join(out,engine+'-'+name+'-'+label+'.png'),scale:'css'});
    try{
      await p.goto(url,{timeout:20000});
      await p.locator('#tabs').waitFor();
      const initial=await store(p),address=p.url();
      await ctx.setOffline(true);
      assert.equal(await p.evaluate(()=>navigator.onLine),false);
      const result=await run(p,shot);
      assert.equal(p.url(),address);
      assert.deepEqual(await store(p),initial,'route exchange changed local records');
      assert.deepEqual(errors,[]);
      return result;
    }catch(error){
      console.error(engine,name,errors,await counts(p).catch(()=>null));
      await shot('failed').catch(()=>{});
      throw error;
    }finally{await ctx.close()}
  }

  const sender={ids:[booth,last,first,'normal'],notes:{[last]:'取预售'},done:{[booth]:true}};
  const {sample,...codes}=await profile('sender',sender,async(p,shot)=>{
    await tap(p,'tab','save');
    await tap(p,'wishShare');
    await tap(p,'wishInclude');
    const wish=await p.locator('#wishCode').inputValue();
    assert.match(wish,/^CP33\.W1\./);
    await tap(p,'back');
    await tap(p,'tripOpen');
    await button(p,'tripEdit').waitFor();
    const all=await stops(p);
    assert.equal(all[0],'normal','the one-way exit from 7.1 must come first');
    assert.deepEqual(all.sort(),[...sender.ids].sort());
    await tap(p,'tripEdit');
    await tap(p,'tripClear');
    await tap(p,'tripToggle',last);
    await tap(p,'tripToggle',booth);
    await tap(p,'tripFirst',first);
    await tap(p,'tripPlan');
    await tap(p,'prefer',1);
    await itinerary(p);
    const trip=await share(p,shot);
    await itinerary(p);
    await tap(p,'tripEdit');
    assert.match(await button(p,'tripFirst',first).getAttribute('aria-label'),/当前起点/);
    await tap(p,'tripClear');
    await tap(p,'tripFirst',booth);
    await tap(p,'tripPlan');
    await itinerary(p,[booth]);
    const single=await share(p);
    await tap(p,'home');
    await tap(p,'plan');
    assert.equal(await button(p,'routeImport').count(),0);
    await choose(p,'from','cos','COS 入口');
    await choose(p,'to',booth);
    await walk(p,'cos');
    await tap(p,'back');
    await tap(p,'tab','save');
    const fixed=await recentWalk(p);
    await idle(p);
    await tap(p,'home');
    await tap(p,'plan');
    await choose(p,'to',booth);
    await p.locator('#originStatus[data-state="locating"]').waitFor();
    await p.evaluate(()=>sim.reply('hub'));
    await walk(p,'hub',true);
    await tap(p,'back');
    await tap(p,'tab','save');
    const here=await recentWalk(p);
    await idle(p,1);
    assert.equal(new Set([single,fixed,here]).size,3);
    const sample=await p.evaluate(()=>{
      const places=Object.values(MapCP.index);
      return ['CPA17','CPS36','CPS02'].map(code=>places.find(point=>point.code===code).id);
    });
    return {wish,trip,single,fixed,here,sample};
  });

  const done=Object.fromEntries(sample.map(id=>[id,true]));
  const {all,automatic,pinned}=await profile('visited',{ids:sample,done},async(p,shot)=>{
    await tap(p,'tab','save');
    const planAll=p.locator('.wishHead [data-act="tripOpen"]');
    assert.match(await planAll.innerText(),/规划全部\s*已逛 3 \/ 3/);
    assert.equal(await p.locator('.wishLine.visited').count(),3);
    await shot('list');
    await planAll.tap();
    await button(p,'tripEdit').waitFor();
    const all=await stops(p);
    assert.deepEqual([...all].sort(),[...sample].sort());
    await itinerary(p,all,0);
    await shot('preview');
    const automatic=await share(p);
    await itinerary(p,all,0);
    await idle(p);
    await tap(p,'navStart');
    await p.locator('.tripWaiting').waitFor();
    await p.evaluate(()=>sim.reply(null));
    await p.locator('.tripFallback',{hasText:'中央广场'}).waitFor();
    await shot('fallback');
    await tap(p,'navStop');
    await itinerary(p,all,0);
    // Hold the displayed sequence and preferences constant. Only the
    // decision to start at a specific booth should change the code.
    await tap(p,'tripEdit');
    assert.equal(await button(p,'tripHere').getAttribute('aria-pressed'),'true');
    await tap(p,'tripFirst',all[0]);
    assert.equal(await button(p,'tripHere').getAttribute('aria-pressed'),'false');
    await tap(p,'tripPlan');
    await itinerary(p,all,0);
    const pinned=await share(p);
    assert.notEqual(pinned,automatic);
    return {all,automatic,pinned};
  });

  await profile('empty',null,async(p,shot)=>{
    await tap(p,'tab','save');
    await p.locator('.wishEmpty').waitFor();
    assert.equal(await button(p,'routeImport').count(),0);
    // W1 and R1 share the same input. A wish still requires confirmation.
    await read(p,codes.wish);
    await button(p,'wishMerge').waitFor();
    assert.equal(await button(p,'navStart').count(),0);
    assert.equal(await p.locator('.wishLine em').innerText(),'取预售');
    await button(p,'wishRevise').first().tap();
    for(const bad of [codes.wish.slice(0,-1),codes.trip.slice(0,-1),codes.wish+'\n'+codes.trip,
      codes.trip.replace('CP33','CP32')])
      await reject(p,bad);
    await shot('invalid');
    await scan(p,'明天一起逛！\n'+codes.trip.slice(0,11)+'\n'+codes.trip.slice(11)+'\n现场见。');
    await itinerary(p);
    await shot('preview');
    assert.equal(await share(p),codes.trip);
    await itinerary(p);
    await tap(p,'prefer',2);
    await itinerary(p,order,3);
    await idle(p);
    await tap(p,'navStart');
    await p.locator('.tripWaiting').waitFor();
    assert.equal(await p.locator('.tripTarget b').innerText(),first);
    await p.evaluate(()=>sim.reply(null));
    await p.locator('.tripFallback',{hasText:'中央广场'}).waitFor();
    assert.equal(await p.locator('.tripTarget b').innerText(),first);
    assert.equal((await counts(p)).watches,0);
    await tap(p,'navStop');
    await itinerary(p,order,3);
    await tap(p,'home');
    await tap(p,'tab','save');
    await p.locator('.wishEmpty').waitFor();
    await read(p,codes.fixed);
    await walk(p,'cos');
    await tap(p,'home');
    await tap(p,'tab','save');
    await tap(p,'wishShare');
    assert.equal(await exported(p),codes.fixed);
  });

  const saved={ids:[last,'贰C20'],notes:{[last]:'朋友代领'},done:{[last]:true}};
  await profile('saved',saved,async(p,shot)=>{
    await tap(p,'tab','save');
    for(const [code,auto] of [[automatic,true],[pinned,false]]){
      await read(p,code);
      await itinerary(p,all,0);
      assert.equal(await share(p),code);
      await tap(p,'tripEdit');
      assert.equal(await button(p,'tripHere').getAttribute('aria-pressed'),String(auto));
      const chosen=button(p,'tripFirst',all[0]);
      if(auto)assert.equal(await chosen.innerText(),'设起点');
      else assert.match(await chosen.getAttribute('aria-label'),/当前起点/);
      await idle(p);
      await tap(p,'home');
      await tap(p,'tab','save');
    }
    await read(p,codes.trip);
    await itinerary(p);
    await tap(p,'tripEdit');
    assert.match(await button(p,'tripFirst',first).getAttribute('aria-label'),/当前起点/);
    await tap(p,'home');
    await tap(p,'tab','save');
    assert.match(await p.locator('.wishHead').innerText(),/已逛 1 \/ 2/);
    assert.equal(await button(p,'wishDone',last).getAttribute('aria-checked'),'true');
    assert.equal(await p.locator('.wishLine em').innerText(),'朋友代领');
    await read(p,codes.single);
    await itinerary(p,[booth]);
    assert.equal(await share(p),codes.single);
    await tap(p,'home');
    await tap(p,'tab','save');
    await read(p,codes.fixed);
    await walk(p,'cos');
    await tap(p,'home');
    await tap(p,'tab','save');
    assert.equal(await recentWalk(p),codes.fixed);
    await read(p,codes.here);
    await p.locator('#originStatus[data-state="idle"]').waitFor();
    assert.equal(await endpoint(p,'from'),'当前位置');
    assert.equal(await endpoint(p,'to'),booth);
    assert.equal(await p.locator('.steps,.summary,[data-act="navStart"]').count(),0);
    assert.match(await button(p,'originRetry').innerText(),/使用当前位置/);
    await preferences(p,1);
    await idle(p);
    await shot('waiting');
    await tap(p,'originRetry');
    await p.locator('#originStatus[data-state="locating"]').waitFor();
    await p.evaluate(()=>sim.reply(null));
    await p.locator('#originStatus[data-state="denied"]').waitFor();
    assert.equal(await endpoint(p,'to'),booth);
    assert.match(await p.locator('#page').innerText(),/中央广场/);
    await distance(p,['hub',booth],1);
    await shot('denied');
    await preferences(p,1);
    await idle(p,1);
    await tap(p,'originRetry');
    await p.locator('#originStatus[data-state="locating"]').waitFor();
    // The recipient is at COS entrance, while the sender was in the central plaza.
    await p.evaluate(()=>sim.reply('cos'));
    await walk(p,'cos',true);
    await tap(p,'home');
    await tap(p,'tab','save');
    assert.equal(await recentWalk(p),codes.here,'code changed with the GPS fix');
    await idle(p,2);
    // A route can be forwarded before supplying a new position. Both here
    // and during a walk the latest preferences must reach the next person.
    await read(p,codes.here);
    await tap(p,'prefer',2);
    await preferences(p,3);
    await tap(p,'back');
    const updatedHere=await recentWalk(p);
    assert.notEqual(updatedHere,codes.here);
    await read(p,updatedHere);
    await preferences(p,3);
    await idle(p,2);
    await tap(p,'back');
    await read(p,codes.fixed);
    await tap(p,'navStart');
    await tap(p,'prefer',2);
    await tap(p,'navStop');
    await tap(p,'back');
    const updatedFixed=await recentWalk(p);
    assert.notEqual(updatedFixed,codes.fixed);
    await read(p,updatedFixed);
    await preferences(p,3);
    assert.equal(await endpoint(p,'to'),booth);
    assert.equal((await counts(p)).watches,0);
  });
  console.log(engine,browser.version(),'offline route exchange, privacy and clipboard fallback passed');
}

require('./with-map.cjs')(async url=>{
  fs.mkdirSync(out,{recursive:true});
  for(const engine of (process.env.CPMAP_ENGINES||'webkit,chromium,firefox').split(',')){
    assert(['webkit','chromium','firefox'].includes(engine));
    const browser=await pw[engine].launch(engine==='chromium'?{channel:process.env.CPMAP_CHROME||'chrome'}:{});
    try{await exercise(browser,engine,url)}finally{await browser.close()}
  }
}).catch(e=>{console.error(e.stack);process.exitCode=1});
