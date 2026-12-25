'use strict';

// Run with node tests/wish-tabs.cjs. Uses fresh isolated browsers with cloud backup disabled. Defaults to the disposable server.
const assert = require('node:assert/strict');
const {spawn, execFileSync} = require('node:child_process');
const {once} = require('node:events');
const path = require('node:path');
const pw = require('playwright-core');
const root = path.join(__dirname, '..');
const id = '壹A01', old = 'cpp:CP32|壹A01', legacy = 'necc.cp33.toy.fav';
const viewport = {width:390,height:844};
const act = (p, action, key) => p.locator('[data-act="' + action + '"]' +
  (key ? '[data-id="' + key + '"]' : '')).first().tap();

async function run(engine, url) {
  const browser = await pw[engine].launch(engine === 'chromium' ? {channel:process.env.CPMAP_CHROME || 'chrome'} : {});
  const cfg = {...require('./phones.cjs')(engine,viewport), serviceWorkers:'block'};
  const errors = [];
  async function open(ctx) {
    const p = await ctx.newPage();
    p.on('pageerror', error => errors.push(error.message));
    p.setDefaultTimeout(6500);
    await p.goto(url);
    await act(p, 'tab', 'save');
    return p;
  }
  async function edit(p, note) {
    await act(p,'wishNote',id);
    await p.locator('#wishMemo').fill(note);
  }
  async function save(p) {
    await act(p,'wishWrite',id);
    await p.locator('#wishMemo').waitFor({state:'hidden'});
  }
  const remove = p => act(p,'wishDelete',id);
  const cancel = p => act(p,'back');
  const check = (p, text) => p.locator('.wishLine', {hasText:text}).waitFor();
  async function toggle(p, key, checked) {
    await act(p,'wishDone',key);
    await p.locator('[data-act="wishDone"][data-id="' + key + '"][aria-checked="' + checked + '"]').waitFor();
  }
  async function conflict(p, message, draft) {
    await p.locator('#wishDraft').waitFor();
    assert.match(await p.locator('.wishWarn').innerText(), message);
    assert.equal(await p.locator('#wishDraft').inputValue(), draft);
    assert.equal(await p.locator('[data-act="wishWrite"],[data-act="wishDelete"]').count(), 0);
  }
  try {
    const ctx = await browser.newContext(cfg);
    await ctx.addInitScript(({legacy,id,old}) => {
      if (!localStorage.getItem(legacy)) localStorage.setItem(legacy, JSON.stringify({
        v:3, ids:[id,old], notes:{[id]:'初始备注'}, done:{[id]:true},
        cpp:{[old]:{event:'CP32',code:'壹A01',products:[{title:'书签'},{title:'画册'}]}}
      }));
      window.seenNote = '';
      addEventListener('storage', e => {
        if (e.key?.startsWith('cpmap.cp33.v4.batch.') && e.newValue) {
          const row = JSON.parse(e.newValue).rows[id];
          if (row) window.seenNote = row[3];
        }
      });
    },{legacy,id,old});
    const a = await open(ctx), b = await open(ctx);
    assert.match(await a.locator('[data-act="wishGo"]').getAttribute('aria-label'), /去这里.*壹A01.*1\.1 馆/);
    await act(a,'wishShare');
    const code = await a.locator('#wishCode').inputValue();
    await cancel(a);

    // The second tab really received the storage event before it submits.
    await edit(b,'旧草稿');
    await edit(a,'初始备注');await remove(a);await remove(a);
    await act(a,'wishImport');await a.locator('#wishPaste').fill(code);
    await act(a,'wishScan');await act(a,'wishMerge');
    await edit(a,'重新加入的新备注');await save(a);
    await b.waitForFunction(() => window.seenNote === '重新加入的新备注');
    await save(b);await conflict(b,/重新加入/,'旧草稿');
    await act(b,'wishLatest',id);
    assert.equal(await b.locator('#wishMemo').inputValue(),'重新加入的新备注');
    await b.locator('#wishMemo').fill('第二页草稿');
    await edit(a,'第一页改过了');await save(a);
    await save(b);await conflict(b,/备注已更新/,'第二页草稿');
    await cancel(b);
    await check(b,'第一页改过了');

    await edit(b,'合并备注');await toggle(a,id,true);await save(b);
    await check(a,'合并备注');
    await edit(b,'合并备注');await remove(b);
    await toggle(a,id,false);await remove(b);
    await conflict(b,/已逛状态已更新/,'合并备注');await cancel(b);
    await a.reload();await act(a,'tab','save');await check(a,'合并备注');
    assert.equal(await a.locator('[data-act="wishDone"][data-id="壹A01"]').getAttribute('aria-checked'),'false');

    // Schedule the two button clicks for the same instant. Both editors
    // hold the same revision, so exactly one write must be rejected.
    const pages = [a,b];
    for (const fallback of [false,true]) {
      if (fallback) {
        await ctx.addInitScript(() => Object.defineProperty(navigator,'locks',{value:undefined}));
        for (const p of pages) { await p.reload();await act(p,'tab','save'); }
      }
      const drafts = ['甲页','乙页'].map(x => x + (fallback ? '第二次' : '第一次'));
      await Promise.all(pages.map((p,i) => edit(p,drafts[i])));
      const time = Date.now() + 50;
      await Promise.all(pages.map(p => p.evaluate(at => {
        setTimeout(() => document.querySelector('[data-act="wishWrite"]').click(), at - Date.now());
      },time)));
      await Promise.all(pages.map(p => p.locator('#wishMemo').waitFor({state:'hidden'})));
      const blocked = await Promise.all(pages.map(p => p.locator('#wishDraft').isVisible()));
      assert.equal(blocked.filter(Boolean).length,1);
      const i = blocked.indexOf(true);
      await conflict(pages[i],/备注已更新/,drafts[i]);
      await cancel(pages[i]);
      await Promise.all(pages.map(p => check(p,drafts[1-i])));
    }

    await edit(b,'移除前草稿');await edit(a,'合并备注');await remove(a);await remove(a);
    await a.locator('.wishHead').waitFor();
    await save(b);await conflict(b,/已在其他页面移除/,'移除前草稿');await cancel(b);
    await toggle(a,old,true);await act(a,'wishNote',old);
    await a.locator('#wishMemo').fill('历史备注');await act(a,'wishWrite',old);
    await check(a,'历史备注');
    await b.reload();await act(b,'tab','save');await check(b,'历史备注');
    assert.equal(await b.locator('[data-act="wishDone"]').getAttribute('aria-checked'),'true');
    assert.equal(await b.locator('[data-act="wishGo"],[data-act="wishShare"]').count(),0);
    assert.match(await b.locator('.wishHead').innerText(),/已逛 0 \/ 0/);
    await act(b,'wishNote',old);await act(b,'wishDelete',old);
    assert.match(await b.locator('.wishWarn').innerText(),/2 件展品/);
    await ctx.close();

    const broken = await browser.newContext({...cfg, viewport:{width:320,height:568}});
    await broken.addInitScript(key => localStorage.setItem(key,'{bad'), legacy);
    const p = await open(broken);
    await act(p,'wishRetry');
    assert.match(await p.locator('.wishStorage.warning').innerText(),/无法读取/);
    assert.equal(await p.evaluate(key => localStorage.getItem(key),legacy),'{bad');
    await p.evaluate(({legacy,id}) => localStorage.setItem(legacy,JSON.stringify([id])),{legacy,id});
    await act(p,'wishRetry');await check(p,id);
    assert.equal(await p.locator('.wishStorage.warning').count(),0);
    await broken.close();
    assert.deepEqual(errors,[]);
    console.log(engine, browser.version(), 'two-tab wish editing, history and recovery passed');
  } finally { await browser.close(); }
}

(async () => {
  if (process.env.CPMAP_URL) {
    for (const engine of (process.env.CPMAP_ENGINES || 'webkit').split(',')) await run(engine,process.env.CPMAP_URL);
    return;
  }
  execFileSync('python3',['tools/build.py'],{cwd:root,stdio:'inherit'});
  const server = spawn('python3',['-B','tests/serve.py'],{cwd:root,stdio:['pipe','pipe','inherit']});
  try {
    const [line] = await once(server.stdout,'data');
    for (const engine of (process.env.CPMAP_ENGINES || 'webkit').split(',')) await run(engine,line.toString().trim());
  } finally { server.stdin.end(); }
})().catch(error => {console.error(error); process.exitCode = 1;});
