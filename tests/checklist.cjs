const pw=require('playwright-core');
const assert=require('node:assert/strict');
const url=process.env.CPMAP_URL;
assert(url, 'Set CPMAP_URL to the map address');
(async()=>{
 const browser=await pw.webkit.launch();
 try{
  const ctx=await browser.newContext({...pw.devices['iPhone 15'],viewport:{width:402,height:874},serviceWorkers:'block',reducedMotion:'reduce'});
  const p=await ctx.newPage(), errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(5500);
  const loc=(a,id)=>p.locator('[data-act="'+a+'"]'+(id!=null?'[data-id="'+id+'"]':'')).first();
  const press=(a,id)=>loc(a,id).tap();
  const query=async q=>{await p.locator('#search').tap();await p.locator('#search').fill(q)};
  const selected=async (a,id)=>assert.equal(await loc(a,id).getAttribute('aria-pressed'),'true',a);
  await p.goto(url);await p.locator('#tabs').waitFor();
  await p.locator('#floatInfo').tap();
  await press('readSize');await selected('readSize');
  assert.equal(await p.locator('.explain').evaluate(e=>parseFloat(getComputedStyle(e).fontSize)),17);
  await press('readSize');await press('back');
  await press('tab','service');await selected('tab','service');
  const medical=await loc('filter','medical').boundingBox();
  assert(medical.x+medical.width<402);
  await press('filter','wc');await selected('filter','wc');
  await press('wcAccess');await selected('wcAccess');
  assert.match(await p.locator('.subtitle').innerText(),/50 处/);
  await press('wcGender','女');await selected('wcGender','女');
  assert.match(await p.locator('.subtitle').innerText(),/沿途通行/);
  await press('tab','halls');await press('choose','hub');await press('choose','south');
  assert.equal(await loc('dest').getAttribute('data-id'),'south');
  await press('home');await query('P5');
  assert.match(await p.locator('#page').innerText(),/摊号 · 5[\s\S]+主题 · 2/);
  await press('searchKind','booth');await press('searchHall','2');await selected('searchHall','2');
  await p.locator('#search').press('Enter');
  assert.equal(await loc('dest').getAttribute('data-id'),'贰P05');
  await press('back');await selected('searchHall','2');
  await p.locator('#search').fill('Ｐ１６');assert.match(await p.locator('#page').innerText(),/交通 1 · 地点 5/);
  await press('access');await selected('accessView','park');await press('accessClose');
  await p.locator('#search').fill('1.1馆咨询');await press('choose','info1');await press('origin');
  await press('to');assert.equal(await p.locator('#search').getAttribute('aria-label'),'搜索终点');
  await p.locator('#search').fill('7.1馆无障碍卫生间');
  assert.match(await p.locator('#page').innerText(),/其他可选卫生间/);
  await p.locator('#search').fill('2.1馆咨询');await press('choose','info2');
  assert.match(await loc('from').innerText(),/1.1 馆/);assert.match(await loc('to').innerText(),/2.1 馆/);
  assert.deepEqual(errors,[]);
  console.log('402×874 WebKit: accessible names, card size, medical, WC filters, south access, search groups, history, restrictions, endpoints passed');
  await ctx.close();
  for(const kind of ['css','script']){
   const context=await browser.newContext({...pw.devices['iPhone 15'],serviceWorkers:'block',viewport:{width:402,height:874}});
   const page=await context.newPage();
   await page.route(url,async route=>{
    const resp=await route.fetch();
    const html=await resp.text();
    const fault=kind==='css'?html.replace(/<style>[\s\S]*?<\/style>/g,''):html.slice(0,html.lastIndexOf('<script>'))+'</body></html>';
    await route.fulfill({response:resp,body:fault});
   });
   await page.goto(url);
   await page.getByRole('button',{name:'简版指引'}).tap({timeout:3500});
   assert.match(await page.locator('#simpleGuide').innerText(),/医疗点/);
   await context.close();
  }
  console.log('Client-only fault injection on the served HTML: CSS or app JS missing, independent guide passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message.slice(0,480));process.exitCode=1});
