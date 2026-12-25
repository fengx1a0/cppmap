// Fixed map controls and card headers must stay reachable on small phones.
// Ignore off-screen list rows. They belong to an independently scrollable list.
const assert=require('node:assert/strict');
const pw=require('playwright-core');
const sizes=[[320,568],[360,640],[375,667],[402,874],[414,896],[430,932],[568,320],[640,300],[720,280],[667,375],[844,390],[390,844]];

module.exports=async function verifyLayout(url,engine) {
  const browser=await pw[engine].launch(engine==='chromium'?{channel:process.env.CPMAP_CHROME||'chrome'}:{});
  const ctx=await browser.newContext(require('./phones.cjs')(engine,{width:390,height:844}));
  const p=await ctx.newPage();
  p.setDefaultTimeout(6500);
  const issues=[];
  let checked=0;
  try {
    await p.addInitScript(()=>{
      let reject;
      function request(success,fail){reject=fail;return 1}
      Object.defineProperty(navigator,'geolocation',{value:{
        watchPosition:request,getCurrentPosition:request,clearWatch(){reject=null}
      }});
      window.denyLocation=()=>reject({code:1});
    });
    p.on('pageerror',e=>issues.push(['js',e.message]));
    await p.goto(url);await p.locator('#app').waitFor();
    const act=(a,id)=>p.locator('[data-act="'+a+'"]'+(id?'[data-id="'+id+'"]':'')).first().tap();
    const scan=async step=>{
      for(const [width,height] of sizes){
        await p.setViewportSize({width,height});
        await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
        if(step==='home'&&await p.evaluate(()=>isSecureContext&&'geolocation' in navigator)){
          assert(await p.locator('#locate').isVisible(),engine+' locate button missing at '+width+'×'+height);
        }
        const result=await p.evaluate(()=>{
          const failures=[];
          let total=0;
          const container=document.querySelector('#cpAccess:not([hidden])')||document.querySelector('#app');
          for(const el of container.querySelectorAll('button,input,textarea')){
            const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
            if(!r.width||!r.height||getComputedStyle(el).visibility==='hidden'||el.disabled)continue;
            const list=el.closest('.scroller,.filterbar,.accessScroll');
            if(list){
              const b=list.getBoundingClientRect();
              if(x<b.left||x>b.right||y<b.top||y>b.bottom)continue;
            }
            const target=document.elementFromPoint(x,y);
            total++;
            if(!el.contains(target))failures.push([el.id||el.dataset.act,el.dataset.id,target?.id||target?.tagName]);
          }
          return {total,failures};
        });
        if(result.failures.length)issues.push([step,width,height,result.failures]);
        checked+=result.total;
      }
    };
    const scanOrigin=async state=>{
      const status=p.locator('#originStatus[data-state="'+state+'"]');
      await status.waitFor();
      assert.equal(await p.locator('[data-act=from] b').innerText(),state==='denied'?'中央广场 · 默认起点':'当前位置');
      assert.equal(await p.locator('[data-act=to] b').innerText(),'壹A01');
      if(state==='denied'){
        await p.locator('.steps').waitFor();
        await p.locator('[data-act=originRetry]').waitFor();
        await p.locator('[data-act=originChoose]').waitFor();
      }else assert.equal(await p.locator('.steps,.summary,[data-act=navStart]:enabled').count(),0);
      await p.locator('[data-act=originEntry]').waitFor();
      await scan(state);
      assert(await status.isVisible(),state+' card disappeared on resize');
    };
    await scan('home');
    await p.locator('#search').tap();await p.locator('#search').fill('壹A01');await act('choose','壹A01');
    await scan('detail');await act('save');await act('dest');
    if(await p.evaluate(()=>isSecureContext)){
      await scanOrigin('locating');
      await p.evaluate(()=>window.denyLocation());
      await scanOrigin('denied');
    }else await scanOrigin('upgrade');
    await act('originEntry');await p.locator('.steps').waitFor();
    await scan('route');await act('access');
    await scan('guide');await act('accessClose');await act('back');await act('back');await act('back');
    await act('tab','save');await scan('wishes');await act('wishImport');await scan('import');
    assert.deepEqual(issues,[]);
    console.log(engine,sizes.length+' phone sizes, '+checked+' visible controls reached');
  }finally{await browser.close()}
};
