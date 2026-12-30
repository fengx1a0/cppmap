const { test } = require('node:test');
const assert = require('node:assert/strict');

global.window = global;
require('../tools/load-event.cjs').loadEvent(window);
require('../floor.js');
require('../map.js');
require('../routing.js');
require('../drawing.js');
require('../cards.js');
const M = window.MapCP;
const render = (query,options={}) => M.ui.page({mode:'search',query,from:M.entry,fav:[],done:{},...options});
const ids = (html,act='choose') => Array.from(html.matchAll(new RegExp('data-act="'+act+'"[^>]*data-id="([^"]*)"','g')), m => m[1]);
const points = html => ids(html).map(id => M.index[id]);

test('单个摊号直达，多馆短号按馆选择，P5 分列同号摊位和主题', () => {
  assert.doesNotMatch(render('1H01'), /searchHall|searchKind/);
  assert.deepEqual(ids(render('A'), 'searchHall'), ['0','1','2','3','4','8']);
  assert.deepEqual(ids(render('A01',{searchHall:2})), ['贰A01']);
  const html = render('P5');
  assert.match(html, /7 个结果/);
  assert.match(html, /摊号 5.*主题 2/);
  assert.match(html, /摊号 · 5.*主题 · 2/);
  assert.deepEqual(ids(html), M.search('P5').map(p=>p.id));
  assert.deepEqual(ids(html,'searchKind'), ['','booth','area']);
  assert.deepEqual(ids(render('P5',{searchKind:'area'})), ['area1C-82','area1E-0']);
  assert.deepEqual(ids(render('P5',{searchHall:1,searchKind:'booth'})), ['壹P05']);
  assert.deepEqual(ids(render('P5',{searchHall:2}),'searchKind'), []);
  assert.deepEqual(ids(render('WC',{searchHall:-1})), M.search('WC').filter(p=>!p.h).map(p=>p.id));
});

test('交通捷径独立计数，停车词和主题不会误标为同号摊位', () => {
  for (const term of ['P2','Ｐ１６']) {
    const html = render(term);
    assert.match(html, /交通 1 · 地点 5/);
    assert.match(html, /停车与接驳.*摊号 · 5/);
    assert.deepEqual(ids(html,'access'), ['transport']);
    assert.deepEqual(ids(html), M.search(term).map(p=>p.id));
  }
  const cp = render('CP33');
  assert.match(cp, /交通 1 · 地点 16/);
  assert.match(cp, /入场指引.*企业摊 · 1.*入场 · 6.*主题 · 9/);
  assert.equal(ids(cp).length, 16);
  assert.doesNotMatch(render('停车'), /同号摊位|摊号/);
  assert.doesNotMatch(render('票种'), /地点 0|0 个结果|暂未收录/);
  assert.doesNotMatch(render('CPS03集章'), /searchHall|searchKind|data-act="access"/);
});

test('跨类别分页每次增加五十项，筛选后只统计匹配项', () => {
  const page = n => render('集章',{page:n});
  assert.deepEqual([1,2,3,4].map(n=>ids(page(n)).length), [50,100,150,171]);
  assert.match(page(1), /余 121 项/);
  assert.doesNotMatch(page(4), /查看更多|searchBlocked/);
  assert.deepEqual(ids(page(4)).sort(), M.stamps.map(p=>p.id).sort());
  const biz = render('集章',{searchKind:'biz'});
  assert.equal(ids(biz).length, 24);
  assert.doesNotMatch(biz, /查看更多/);
  assert.equal(points(biz).every(p=>p.seal&&p.k==='biz'), true);
  const h = render('集章',{searchHall:5});
  assert.deepEqual(ids(h), M.stamps.filter(p=>p.h===5).map(p=>p.id));
});

test('7.1 馆单向规则按起终点方向判断，替代项满足性别与无障碍要求', () => {
  const outside = {choosing:'to',from:M.hub};
  const html = render('7H无障碍女卫生间',outside);
  assert.match(html, /单向通行.*逆行入馆.*其他可选卫生间/);
  assert.match(html, /4 个结果/);
  const all = points(html);
  assert.equal(all.length, 6);
  assert.ok(all.slice(0,2).every(p=>!M.nav.restricted(M.hub,p)&&p.name.includes('无障碍')&&p.name.includes('女')));
  assert.ok(all.slice(2).every(p=>p.h===7));
  assert.equal((html.match(/searchBlocked/g)||[]).length, 4);
  assert.ok(points(render('7H男厕',outside)).slice(0,2).every(p=>p.name.includes('男')&&p.h!==7));
  assert.match(render('WC',{...outside,searchHall:7}), /其他可选卫生间/);
  assert.match(render('7.1 馆',outside), /单向通行/);
  assert.doesNotMatch(render('7.1 馆',outside), /其他可选卫生间/);
  for (const options of [{choosing:'to',from:M.entry},{choosing:'from',to:M.hub},{choosing:'from',to:null}])
    assert.doesNotMatch(render('7H卫生间',options), /searchAlternative|searchBlocked|逆行/);
  const from = render('1H卫生间',{choosing:'from',to:M.entry});
  assert.match(from, /终点在 7.1 馆内/);
  assert.ok(points(from).slice(0,2).every(p=>p.h===7));
});

test('公共回廊不误判为馆内，单向限制结果最后显示，仍可查看', () => {
  const all = points(render('卫生间',{from:M.hub,page:2}));
  assert.equal(all.length, 93);
  assert.ok(all.slice(0,83).every(p=>!M.nav.restricted(M.hub,p)));
  assert.ok(all.slice(83).every(p=>M.nav.restricted(M.hub,p)));
  assert.doesNotMatch(render('卫生间',{from:M.hub,searchHall:-1}), /逆行|searchBlocked/);
  assert.doesNotMatch(render(''), /searchBlocked/);
});
