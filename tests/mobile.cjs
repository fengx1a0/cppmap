'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {spawn, execFileSync} = require('node:child_process');
const {once} = require('node:events');
const path = require('node:path');
const pw = require('playwright-core');
process.chdir(path.join(__dirname, '..'));
const output = path.resolve('test-results/mobile');
fs.mkdirSync(output, {recursive: true});

const phone=require('./phones.cjs');
const delay = ms=>new Promise(res=>setTimeout(res,ms));

function denyLocation(){
  window.locationRequests=0;
  if(!isSecureContext){
    delete Navigator.prototype.geolocation;
    return;
  }
  function request(success,fail){
    setTimeout(()=>fail({code:1}),0);
    return ++window.locationRequests;
  }
  Object.defineProperty(navigator,'geolocation',{value:{
    getCurrentPosition:request,watchPosition:request,clearWatch(){}
  }});
}

async function run(engine,url) {
  const browser=await pw[engine].launch(engine==='chromium'?{channel:process.env.CPMAP_CHROME || 'chrome'}:{});
  const cfg=phone(engine);
  const testCloud=!process.env.CPMAP_URL || process.env.CPMAP_TEST_BACKUP==='yes';
  const errors=[],posts=[],requests=[];
  let stage='startup',p;
  const watch=page=>{
    page.setDefaultTimeout(6500);
    page.on('pageerror',e=>errors.push(e.message.slice(0,130)));
    page.on('console',e=>{if(e.type()==='error') errors.push(e.text().slice(0,140))});
    page.on('response',r=>{if(r.url().endsWith('/cpmap/api/sync'))posts.push(r.status())});
    page.on('request',r=>requests.push(new URL(r.url()).pathname));
    return page;
  };
  const snap=async name=>{
    await delay(100);
    await p.screenshot({path:path.join(output,engine+'-'+name+'.png'),scale:'css'});
  };
  const visible=selector=>p.locator(selector).first().waitFor({state:'visible'});
  const ready=async()=>{
    await visible('#app');
    await p.locator('#loading').waitFor({state:'hidden'});
    await visible('#tabs');
  };
  const act=(name,id)=>p.locator('[data-act="'+name+'"]'+(id?'[data-id="'+id+'"]':'')).first().tap();
  const tab=key=>act('tab',key);
  const go=async()=>{
    const response=await p.goto(url,{waitUntil:'domcontentloaded',timeout:18000});
    assert.equal(response.status(),200);
    await ready();
  };
  const search=async term=>{
    await p.locator('#search').tap();await p.locator('#search').fill(term);
  };
  const fresh=async(ctx)=>{
    p=watch(await ctx.newPage());
    await p.addInitScript(denyLocation);
    await go();
  };
  const routeFromEntry=async(action,id)=>{
    await act(action,id);
    const state=await p.evaluate(()=>isSecureContext?'denied':'upgrade');
    await visible('#originStatus[data-state="'+state+'"]');
    assert.equal(await p.locator('[data-act=from] b').innerText(),state==='denied'?'中央广场 · 默认起点':'当前位置');
    assert.equal(await p.locator('[data-act=to] b').innerText(),id);
    if(state==='denied'){
      await visible('.steps');
      const meters=await p.evaluate(key=>Math.round(MapCP.nav.route(MapCP.hub,MapCP.index[key]).dist),id);
      assert.equal(await p.locator('.summary strong').innerText(),String(meters));
    }else assert.equal(await p.locator('.steps,.summary,[data-act=navStart]:enabled').count(),0);
    assert.equal(await p.evaluate(()=>window.locationRequests>0),state==='denied');
    await act('originEntry');await visible('.steps');
    assert.equal(await p.locator('[data-act=from] b').innerText(),'常服普票入口');
    assert.equal(await p.locator('[data-act=to] b').innerText(),id);
  };
  const verifyFrame=async(selector,visibleHeight)=>{
    await delay(120);
    const dim=await p.evaluate(sel=>{
      const el=document.querySelector(sel),app=document.getElementById('app');
      const {top,bottom,left,right}=el.getBoundingClientRect();
      const card=document.querySelector('#panel').getBoundingClientRect();
      return {top,bottom,left,right,appH:app.clientHeight,appW:app.clientWidth,
        origin:app.getBoundingClientRect().top,cardTop:card.top,cardBottom:card.bottom,
        size:parseFloat(getComputedStyle(el).fontSize),scale:visualViewport?.scale,
        canvas:document.getElementById('overlay').height,scroll:[scrollX,scrollY]};
    },selector);
    assert.equal(dim.appH,cfg.viewport.height,JSON.stringify(dim));
    assert.equal(dim.appW,cfg.viewport.width,JSON.stringify(dim));
    assert(dim.origin===0&&dim.cardTop>=-1&&dim.cardBottom<=visibleHeight+1,JSON.stringify(dim));
    assert(dim.top>=-1&&dim.bottom<=visibleHeight+1&&dim.left>=0&&dim.right<=cfg.viewport.width,JSON.stringify(dim));
    assert.equal(dim.scale,1);assert.deepEqual(dim.scroll,[0,0]);assert(dim.size>=16);
    return dim;
  };
  const withKeyboard=async(selector,action)=>{
    await p.locator(selector).focus();
    const dim=await verifyFrame(selector,cfg.viewport.height);
    const height=Math.round(cfg.viewport.height*.54);
    await p.setViewportSize({width:cfg.viewport.width,height});
    await action();
    const sub=await verifyFrame(selector,height);
    assert.equal(dim.canvas,sub.canvas);
    await p.setViewportSize(cfg.viewport);
    await p.locator(selector).blur();
    await delay(120);
  };
  try{
    const ctx=await browser.newContext(cfg);
    const start=Date.now();
    await fresh(ctx);
    const time=Date.now()-start;
    assert.equal(await p.locator('canvas').count(),1);
    assert.equal(await p.locator('script[src],link[rel=stylesheet],img[src^="http"]').count(),0);
    assert.equal(await p.locator('#tabs button').count(),5);
    assert.equal(await p.locator('#panel .brand').isVisible(),true);
    const secure=await p.evaluate(()=>isSecureContext);
    assert.equal(secure,new URL(url).protocol==='https:'||['localhost','127.0.0.1'].includes(new URL(url).hostname));
    const worker=secure&&await p.evaluate(()=>'serviceWorker' in navigator);
    if(worker){
      await p.waitForFunction(async()=>{
        const v=document.querySelector('meta[name="cpmap-release"]').content;
        return !!(navigator.serviceWorker.controller&&await caches.match(location.href,{cacheName:'cpmap-'+v}));
      },null,{timeout:12000});
    }
    await snap('home');
    await act('clean');assert.equal(await p.locator('#panel').isVisible(),false);await act('clean');
    await act('screen');assert.equal(await p.locator('#app').evaluate(el=>el.clientWidth),cfg.viewport.height);
    await act('screen');await act('plus');await act('minus');await act('fit');
    stage='offline search, keyboard and route';
    const count=requests.length;
    await ctx.setOffline(true);
    await search('WC');
    await withKeyboard('#search',async()=>{
      await p.locator('#search').fill('１Ａ０１');
      await visible('[data-act=choose][data-id="壹A01"]');
      await snap('keyboard');
    });
    await act('choose','壹A01');
    await snap('detail');
    await act('save');
    assert.equal(await p.evaluate(()=>window.locationRequests),0,'search and save requested location');
    await routeFromEntry('dest','壹A01');
    assert.match(await p.locator('.steps').innerText(),/7.1 馆 01 门/);
    await snap('route');
    for(const id of ['1','2','1','2']){
      await act('prefer',id);await visible('.steps');
    }
    await act('swap');await visible('.oneway');await act('swap');await visible('.steps');
    await act('step','1');await act('overview');await act('access');await visible('.accessMap');
    await act('accessView','park');await visible('.accessStops');await act('accessClose');
    await act('back');await act('back');await act('back');await tab('save');
    stage='share and notes';
    await act('wishNote','壹A01');
    const note='现场 🎫 A5 <手帐>';
    await withKeyboard('#wishMemo',async()=>{
      await p.locator('#wishMemo').fill(note);
      await snap('note');
    });
    await act('wishWrite','壹A01');await act('wishDone','壹A01');
    await act('wishShare');
    const plain=await p.locator('#wishCode').inputValue();
    assert.match(plain,/^CP33\.W1\.[a-zA-Z0-9_-]+\.[a-f0-9]{8}$/);
    await act('wishInclude');
    const code=await p.locator('#wishCode').inputValue();assert.notEqual(plain,code);
    await act('wishSelect');await act('wishCopy');await snap('code');
    await act('back');await act('wishImport');
    await withKeyboard('#wishPaste',async()=>p.locator('#wishPaste').fill(code+'xx'));
    await act('wishScan');await visible('.wishWarn');
    await p.locator('#wishPaste').fill(code);await act('wishScan');
    await visible('.wishReport');assert.match(await p.locator('.wishReport').innerText(),/已有 1 个/);
    await act('wishRevise');await act('back');
    await act('wishNote','壹A01');await act('wishDelete','壹A01');await act('wishDelete','壹A01');
    await act('wishImport');await p.locator('#wishPaste').fill('\n'+code+' ');
    await act('wishScan');await visible('.wishReport');await act('wishMerge');
    assert.match(await p.locator('.wishLine').innerText(),/现场 🎫 A5 <手帐>/);
    assert.equal(await p.locator('.wishTick').first().getAttribute('aria-checked'),'false');
    await snap('list');assert.equal(requests.length,count,'in-page offline actions tried the network');
    stage='offline reopen';
    if(worker){
      await p.close();await fresh(ctx);
      await tab('save');await visible('.wishLine');
    }else{
      assert.equal(await p.locator('[data-act=wishCloud]').count(),0);
    }
    const savedRequests=requests.length;
    await routeFromEntry('wishGo','壹A01');await act('back');
    assert.equal(requests.length,savedRequests,'offline wish route tried the network');
    await ctx.setOffline(false);
    assert.equal(posts.length,0,'cloud is opt-in');
    if(testCloud&&secure){
      stage='device backup';
      await act('wishCloud','on');
      if(process.env.CPMAP_TEST_IDS){
        const id=await p.evaluate(()=>JSON.parse(localStorage.getItem('cpmap.cp33.v4.device')).id);
        assert.match(id,/^[a-f0-9]{32}$/);
        fs.appendFileSync(process.env.CPMAP_TEST_IDS,id+'\n',{mode:0o600});
      }
      const saved=async()=>p.locator('.wishStorage strong',{hasText:'云端已备份'}).waitFor();
      await saved();
      await ctx.setOffline(true);
      await act('wishDone','壹A01');
      await p.locator('.wishStorage strong',{hasText:'等待联网重试'}).waitFor();
      await ctx.setOffline(false);await saved();
      await snap('saved');
      await p.evaluate(()=>{
        for(const key of Object.keys(localStorage))if(key.startsWith('cpmap.cp33.v4.batch.'))localStorage.removeItem(key);
      });
      await p.reload();await ready();await tab('save');await saved();
      await visible('.wishLine');
      assert.equal(await p.locator('.wishTick').first().getAttribute('aria-checked'),'true');
      assert.match(await p.locator('.wishLine').innerText(),/现场 🎫 A5 <手帐>/);
      await act('wishCloud','off');assert(posts.length>=3);assert(posts.every(status=>status===200));
      stage='UID replacement and removal';
      const before=posts.length, attempted=[];
      // These are disposable contexts. Fail closed even if a regression tries
      // to register the synthetic replacement identity on a real deployment.
      await ctx.route('**/cpmap/api/sync',route=>{
        attempted.push(route.request().method());
        return route.abort();
      });
      await p.evaluate(()=>{
        const name='cpmap.cp33.v4.device',d=JSON.parse(localStorage.getItem(name));
        d.id=(d.id[0]==='0'?'1':'0')+d.id.slice(1);d.enabled=1;
        localStorage.setItem(name,JSON.stringify(d));
      });
      await p.reload();await ready();await tab('save');
      await p.locator('.wishStorage strong',{hasText:'身份已变化'}).waitFor();
      assert.equal(await p.locator('.wishTick').first().getAttribute('aria-checked'),'true');
      await ctx.setOffline(true);
      await act('wishDone','壹A01');
      await visible('.wishTick[aria-checked="false"]');
      await p.evaluate(()=>localStorage.removeItem('cpmap.cp33.v4.device'));
      await ctx.setOffline(false);
      await p.reload();await ready();await tab('save');
      await visible('.wishTick[aria-checked="false"]');
      assert.match(await p.locator('.wishLine').innerText(),/现场 🎫 A5 <手帐>/);
      assert.match(await p.locator('.wishStorage').innerText(),/已保留本机心愿/);
      await delay(450);
      assert.equal(posts.length,before);assert.deepEqual(attempted,[]);
      console.log(engine,'changed UID, offline edit and removed UID retained local data without uploading');
    }
    stage='reload';
    await p.reload();await ready();await tab('save');await visible('.wishLine');
    await ctx.close();
    stage='denied storage';
    const temp=await browser.newContext(cfg);
    await temp.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new DOMException('disabled','SecurityError')}}));
    await fresh(temp);await search('CPS03');await act('choose','CPS03');await act('save');
    await act('back');await act('back');await tab('save');await visible('.wishLine');
    assert.match(await p.locator('.wishStorage').innerText(),/仅本页有效/);
    await act('wishShare');await visible('#wishCode');
    await temp.close();
    stage='legacy cleanup';
    const old=await browser.newContext(cfg);
    await old.addInitScript(()=>localStorage.setItem('necc.cp33.toy.fav',
      JSON.stringify({v:3,ids:['me','贰T69','not-a-point'],notes:{'贰T69':'保留备注'},done:{'贰T69':true}})));
    await fresh(old);await tab('save');
    assert.equal(await p.locator('.wishLine').count(),1);
    assert.match(await p.locator('.wishLine').innerText(),/保留备注/);
    assert.equal(await p.locator('.wishTick').getAttribute('aria-checked'),'true');
    await routeFromEntry('wishGo','贰T69');await old.close();
    stage='startup recovery';
    const fault=await browser.newContext(cfg);
    await fault.addInitScript(()=>{HTMLCanvasElement.prototype.getContext=()=>null});
    const failed=await fault.newPage();
    await failed.goto(url);
    await failed.locator('#reloadMap').waitFor({state:'visible',timeout:2400});
    await fault.close();
    assert.deepEqual(errors,[]);
    console.log(engine,browser.version(),cfg.viewport, time+' ms to interactive (including new tab)',{worker,posts,errors});
  }catch(e){
    if(p&&!p.isClosed())await snap('failed').catch(()=>{});
    console.error(engine,'failed at',stage,'posts',posts,'errors',errors.slice(0,4),e.message.slice(0,460));
    throw e;
  }finally{await browser.close()}
}

(async()=>{
  let server,url=process.env.CPMAP_URL;
  try {
    if(!url){
      execFileSync('python3',['tools/build.py'],{stdio:'inherit'});
      server=spawn('python3',['-B','tests/serve.py'],{stdio:['pipe','pipe','inherit']});
      const [line]=await once(server.stdout,'data');url=line.toString().trim();
    }
    const engines=(process.env.CPMAP_ENGINES||'webkit,chromium,firefox').split(',');
    // Run the engines sequentially to keep memory usage low on mobile test hosts.
    for(const name of engines){
      try{
        await run(name,url);
        if(name!=='firefox' && process.env.CPMAP_QUICK!=='yes'){
          await require('./guide.cjs')(url,name);
          await require('./layout.cjs')(url,name);
        }
      }catch(err){
        process.exitCode=1;console.error(err.stack?.split('\n').slice(-7).join('\n'));
      }
    }
  } finally {if(server)server.stdin.end()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
