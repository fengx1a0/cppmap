const { test } = require('node:test');
const assert = require('node:assert/strict');

global.window = global;
require('../tools/load-event.cjs').loadEvent(window);
require('../floor.js');
require('../map.js');
require('../routing.js');
const M = window.MapCP;
const ids = (q, scope = 0) => M.search(q, scope).map(p => p.id);
const fullWidth = code => code.replace(/[A-Z0-9.-]/g, c => String.fromCharCode(c.charCodeAt(0) + 65248));

test('全部摊号、摊排、分区、商铺和双馆通道都能按显示编号定位', () => {
  const kinds = ['booth', 'creator', 'biz', 'show', 'row', 'area', 'food', 'store', 'road'];
  for (const p of Object.values(M.index)) {
    if (!kinds.includes(p.k)) continue;
    for (const code of [p.code, fullWidth(p.code)]) assert.deepEqual(ids(code), [p.id], code);
    if (p.k !== 'booth') continue;
    const tail = p.code.slice(1);
    for (const code of [p.h + tail.toLowerCase(), '〇一二三四五六七八'[p.h] + tail, p.h + '.1 馆 ' + tail, p.h + 'H-' + tail]) {
      assert.deepEqual(ids(code), [p.id], code);
    }
    assert.deepEqual(ids(tail, p.h), [p.id], p.code);
  }
});

test('区分 H 排和馆号后缀，短排号不会混入名称和企业编号', () => {
  assert.deepEqual(ids('A'), ['row1A', 'row2A', 'row3A', 'row4A', 'row8A']);
  assert.deepEqual(ids('AB'), ['row2AB']);
  assert.deepEqual(ids('2IJ'), ['row2IJ']);
  assert.deepEqual(ids('1H01'), ['壹H01']);
  assert.deepEqual(ids('１Ｈ－Ａ排０１号'), ['壹A01']);
  assert.deepEqual(ids('2H01-13'), ids('贰H01–13'));
  assert.deepEqual(ids('8.1馆'), ['h8']);
  assert.deepEqual(ids('5.1、6.1 馆间出口'), ['SW']);
  assert.deepEqual(ids('8I31', 2), []);
  for (const q of ['', '　', '8EE01', '8VV01', 'CPC04', '未收录的摊名']) assert.deepEqual(ids(q), [], q);
});

test('独立 H 优先匹配实际摊排，无 H 排时定位展馆，设施和集章可按馆查询', () => {
  for (let h = 1; h <= 8; h++) {
    const row = M.index['row' + h + 'H'];
    const expected = row ? row.id : 'h' + h;
    for (const code of [h + 'h', fullWidth(h + 'H'), '〇壹贰叁肆伍陆柒捌'[h] + 'H']) {
      assert.deepEqual(ids(code), [expected], code);
      assert.deepEqual(ids(code, h % 8 + 1), []);
      assert.deepEqual(ids(code + '卫生间'), ids('卫生间', h));
      assert.deepEqual(ids(code + '-WC'), ids('WC', h));
      assert.deepEqual(ids(code + '集章'), row ? row.members.filter(p => p.seal).map(p => p.id) : ids('集章', h));
    }
    assert.deepEqual(ids(h + 'H01'), row ? [row.members[0].id] : []);
    if (row) assert.deepEqual(ids(h + 'H排01号'), [row.members[0].id]);
  }
  assert.deepEqual(ids('6H明日方舟'), ids('明日方舟', 6));
  assert.deepEqual(ids('2H排球'), ids('排球', 2));
  assert.deepEqual(ids('1H-H01'), ['壹H01']);
});

test('逐一回搜展商和街区名称，保留重名与简称，创摊和游戏分开', () => {
  for (const p of M.points) {
    if (p.k !== 'row') assert.ok(M.search(p.name, 0).includes(p), p.id + ' ' + p.name);
  }
  assert.deepEqual(ids('镜海'), ['CPA55', 'CPA56']);
  assert.equal(ids('创摊').length, 218);
  assert.equal(ids('原创游戏').length, 57);
  assert.deepEqual(ids('原游01'), ['原创游戏01']);
  assert.deepEqual(ids('企创1'), ['创01']);
  assert.deepEqual(ids('kfc'), ['D-L114']);
  assert.deepEqual(ids('方舟'), ids('明日方舟'));
  assert.deepEqual(ids('arknights'), ids('明日方舟'));
  assert.ok(ids('FF14').includes('CPS32'));
});

test('英文缩写按独立词匹配，短摊号只附带真正同名的主题', () => {
  assert.deepEqual(ids('BA'), []);
  assert.deepEqual(ids('OC'), ['CPC01', 'area1A-0']);
  const es = M.points.filter(p => p.k === 'area' && p.name.includes('ES'));
  assert.deepEqual(ids('ＥＳ'), es.map(p => p.id));
  for (const [q, tail] of [['P2', 'P02'], ['P16', 'P16'], ['P5', 'P05']]) {
    const booths = [...'壹贰叁肆捌'].map(h => h + tail);
    const themes = q === 'P5' ? ['area1C-82', 'area1E-0'] : [];
    assert.deepEqual(ids(q), booths.concat(themes));
  }
});

test('卫生间支持分馆、男女合用与无障碍条件组合', () => {
  const wc = M.points.filter(p => p.k === 'wc');
  const accessible = wc.filter(p => p.name.includes('无障碍'));
  assert.deepEqual(ids('wc'), wc.map(p => p.id));
  assert.deepEqual(ids('七号馆洗手间'), wc.filter(p => p.h === 7).map(p => p.id));
  assert.deepEqual(ids('无障碍卫生间'), accessible.map(p => p.id));
  assert.deepEqual(ids('WC无障碍'), ids('无障碍厕所'));
  for (const sex of ['男', '女', '男女']) {
    assert.deepEqual(ids(sex + '厕'), ids(sex + '卫生间'));
    const expected = accessible.filter(p => p.name.includes(sex)).map(p => p.id);
    assert.deepEqual(ids('无障碍' + sex + '卫'), expected);
  }
});

test('集章和摊位、别名、街区、展馆求交，排除未标星摊号', () => {
  assert.equal(ids('集章').length, M.stamps.length);
  assert.deepEqual(ids('CPS03集章'), []);
  assert.deepEqual(ids('集章 CPS45'), ['CPS45']);
  assert.deepEqual(ids('二馆集章'), M.stamps.filter(p => p.h === 2).map(p => p.id));
  for (const [q, name] of [['明日方舟', '罗德岛'], ['第五人格', '第五人格']]) {
    const expected = M.stamps.filter(p => p.name.includes(name)).map(p => p.id);
    assert.deepEqual(ids(q + '集章').sort(), expected.sort());
  }
});
