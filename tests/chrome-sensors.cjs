// Drive Chrome's sensor providers. In a separate run, hide the legacy
// motion interface to exercise the browser's native Accelerometer fallback.
'use strict';
const assert=require('node:assert/strict');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

module.exports=async function checkProviders(browser,url,tools){
  for(const generic of [false,true])await sample(browser,url,tools,generic);
};
async function sample(browser,url,{options,ll,open,enterRoute,press,text,waitText,shots},generic){
  const ctx=await browser.newContext({...options(412,915),geolocation:ll(0,0),
    permissions:['geolocation','accelerometer','gyroscope','magnetometer']});
  if(generic)await ctx.addInitScript(()=>{
    delete window.DeviceMotionEvent;
    delete window.ondevicemotion;
  });
  const p=await open(ctx,url);
  const source=generic?'Accelerometer':'DeviceMotionEvent';
  const session=await ctx.newCDPSession(p);
  const supply=(type,reading)=>session.send('Emulation.setSensorOverrideReadings',{type,reading});
  const vector=z=>({xyz:{x:0,y:0,z}});
  const rotation=deg=>{
    const theta=deg*Math.PI/360;
    return {quaternion:{x:0,y:0,z:Math.sin(theta),w:Math.cos(theta)}};
  };
  const types=['absolute-orientation','relative-orientation','accelerometer','linear-acceleration','gyroscope'];
  try{
    if(generic)assert(await p.evaluate(()=>!window.DeviceMotionEvent&&
      !('ondevicemotion' in window)&&typeof window.Accelerometer==='function'));
    for(const type of types)await session.send('Emulation.setSensorOverrideEnabled',{type,enabled:true});
    await supply('accelerometer',vector(9.80665));
    await supply('linear-acceleration',vector(0));
    await supply('gyroscope',vector(0));
    await supply('absolute-orientation',rotation(-65.38));
    await supply('relative-orientation',rotation(145));
    await enterRoute(p,url);
    await press(p,'navStart');
    await waitText(p,'#navState','系统定位');
    // The test provider reports very large uncertainty. The app must keep
    // the prior fix and wait for actual movement, even when the site is offline.
    await ctx.setOffline(true);
    await ctx.setGeolocation(ll(85,0,400));
    await waitText(p,'#navState','上次定位');
    await wait(450);
    assert.equal(await text(p,'.summary strong'),'243');
    const start=performance.now();
    for(let frame=0;frame<150;frame++){
      const ms=performance.now()-start,z=1.65*Math.sin(ms*Math.PI/250);
      // Absolute north references the venue route. Send a contradictory
      // relative orientation at the same time to catch accidental mixing.
      const yaw=1.8*Math.sin(ms*Math.PI/610);
      await Promise.all([
        supply('accelerometer',vector(9.80665+z)),supply('linear-acceleration',vector(z)),
        supply('absolute-orientation',rotation(-65.38+yaw)),
        supply('relative-orientation',rotation(145+yaw))
      ]);
      await wait(Math.max(0,(frame+1)*1000/30+start-performance.now()));
    }
    const remaining=Number(await text(p,'.summary strong'));
    const hint=await text(p,'#navHint');
    console.log('Chrome emulated providers',source,remaining,hint);
    assert(remaining>=233&&remaining<=241);
    assert.equal(await text(p,'#navState'),'步行估算');
    assert.match(hint,/暂无可靠定位，按步数和朝向估算/);
    await shots(p,generic?'chrome-accelerometer':'chrome-providers');
    await ctx.setGeolocation(ll(17,0));
    await waitText(p,'#navState','系统定位');await waitText(p,'.summary strong','226');
    await press(p,'navStop');
    assert.equal(await text(p,'.summary strong'),'243');
    await ctx.setOffline(false);
    console.log('Chrome Geolocation and simultaneous absolute, relative and motion providers passed',source);
  }catch(e){await shots(p,'providers-failed');throw e}
  finally{await ctx.close()}
}
