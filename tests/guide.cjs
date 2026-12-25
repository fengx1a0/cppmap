const assert = require('node:assert/strict');
const { chromium, webkit } = require('playwright-core');

const url = process.env.CPMAP_URL;
const tickets = [
  ['常服普票', '常服普票入口', ['west', 'drop5', 'drop20']],
  ['COS', 'COS 入口', ['west']],
  ['VIP', 'VIP 入口', ['north', 'west']],
  ['摊主', '摊主入口', ['north', 'west']],
  ['展商', '展商入口', ['west']],
  ['邀请函 / 专业观众', '邀请函及专业观众入口', ['north', 'west']]
];
const stops = { west: '2号线 · 5号口', north: '17号线 · 15号口', drop5: '5 号门', drop20: '20 号门' };

async function exercise(page) {
  const find = selector => page.locator(selector);
  const tap = selector => find(selector).tap();
  const tab = name => tap('#tabs [data-id="' + name + '"]');
  const selected = selector => find(selector + ' .active').innerText();
  const rows = find('#page .line');
  async function inspect(row) {
    const id = await row.getAttribute('data-id');
    await row.tap();
    assert.equal(await find('[data-act="dest"]').getAttribute('data-id'), id);
    await tap('[data-act="back"]');
  }

  await tab('halls');
  await tap('#page .accessLink');
  assert.equal(await find('.accessOptions button').count(), tickets.length);
  await tap('[data-act="accessPlan"]');
  assert.equal(await find('[data-act="from"] b').innerText(), '常服普票入口');
  assert.equal(await find('[data-act="to"] b').innerText(), '选择地点或搜摊号');
  await tap('[data-act="back"]');
  assert.equal(await rows.count(), 9);
  for (const row of await rows.all()) await inspect(row);
  for (const [name, labels] of [
    ['service', ['入场', '离场', '卫生间', '医疗', '寄存', '咨询与回收', '更衣', '餐饮与商铺', '通道']],
    ['seal', ['全部', '1.1 馆', '2.1 馆', '3.1 馆', '4.1 馆', '5.1 馆', '6.1 馆', '8.1 馆']],
    ['expo', ['全部', '6.1 馆', '5.1 馆', '4.1 馆', '8.1 馆']]
  ]) {
    await tab(name);
    const filters = find('.filterbar button');
    assert.deepEqual(await filters.allInnerTexts(), labels);
    for (const [i, label] of labels.entries()) {
      await filters.nth(i).tap();
      assert.equal(await find('.filterbar .chosen').innerText(), label);
      assert.ok(await rows.count(), label);
      if (label.endsWith('馆')) assert.ok((await rows.allInnerTexts()).every(text => text.includes(label)), label);
      if (name === 'seal') assert.equal(await rows.locator('.badge').count(), await rows.count());
      await inspect(rows.first());
      assert.equal(await find('.filterbar .chosen').innerText(), label);
    }
  }

  await tap('#page .line[data-id="CPG01"]');
  await tap('[data-act="dest"]');
  const destination = await find('[data-act="to"] b').innerText();
  assert.match(destination, /^CPG01 /);
  for (const [type, entry, origins] of tickets) {
    await tap('#page .accessLink');
    await find('.accessOptions').getByText(type, {exact:true}).tap();
    assert.equal(await selected('.accessOptions'), type);
    assert.deepEqual(await find('.accessStarts button').evaluateAll(buttons => buttons.map(b => b.dataset.id)), origins);
    for (const id of origins) {
      await tap('.accessStarts [data-id="' + id + '"]');
      assert.equal(await find('.accessStarts .active').getAttribute('data-id'), id);
      const map = find('.accessMap');
      assert.equal(await map.getAttribute('aria-label'), type + '入场示意 · ' + await find('.accessSteps h3').innerText());
      assert.ok((await map.textContent()).includes(stops[id]));
      if (id === 'drop20') assert.match(await find('.accessSteps').innerText(), /现场普票指引/);
    }
    await tap('.accessSwitch [data-id="park"]');
    assert.equal(await find('.accessMap').getAttribute('aria-label'), '停车场与上下车点');
    assert.match(await find('.accessStops').innerText(), /接驳车上车.*P2.*网约车上车.*P16/s);
    await tap('.accessFoot [data-id="route"]');
    assert.equal(await selected('.accessOptions'), type);
    assert.equal(await find('.accessStarts .active').getAttribute('data-id'), origins.at(-1));
    await tap('[data-act="accessPlan"]');
    assert.equal(await find('.pagehead h2').innerText(), '步行路线');
    assert.equal(await find('[data-act="from"] b').innerText(), entry);
    assert.equal(await find('[data-act="to"] b').innerText(), destination);
    assert.ok(Number(await find('.summary strong').innerText()) > 0);
  }
}

async function run(url, engine, width, height) {
  const name = engine.name() + ' ' + width + '×' + height;
  const browser = await engine.launch(engine === chromium ? {channel:process.env.CPMAP_CHROME||'chrome'} : {});
  try {
    const page = await browser.newPage(require('./phones.cjs')(engine.name(),{width,height}));
    page.setDefaultTimeout(5000);
    // Opening CPG01 can request an origin before a ticket has been selected.
    await page.addInitScript(() => { delete Navigator.prototype.geolocation });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url);
    await page.locator('#app').waitFor({timeout:15000});
    await exercise(page);
    assert.deepEqual(errors, []);
    console.log(name, '展馆、服务、集章、企业、6 票种 11 起点、停车与接驳、保留终点通过');
  } finally {
    await browser.close();
  }
}

module.exports = (url, engine) => engine === 'webkit' ? run(url, webkit, 390, 844) : run(url, chromium, 320, 568);
if (require.main === module) {
  assert.ok(url,'Pass CPMAP_URL or use npm run test:mobile');
  Promise.all(['webkit','chromium'].map(name => module.exports(url,name))).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
