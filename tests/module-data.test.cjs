'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {checkData} = require('../tools/check-data.cjs');
const {readEvent} = require('../tools/load-event.cjs');
const venue = require('../venues/necc.json');

const slug = 'expo_2-a';
const hall = {id: 1, name: '一馆'};
const desk = {id: '001', kind: 'booth', name: '小摊', hall: 1, x: 35, y: 20, width: 2, depth: 1.2};
const part = {x: 80, y: 52, step: -1.5, count: 3, dir: 1};
const row = {hall: 1, key: '甲', start: 8, segments: [part], zones: [{end: 3, name: '手作区'}]};
function data({event = {}, layout = {}, ui = {}, base = venue} = {}) {
  return {venue: base, layout, ui, access: {}, event: {
    id: 'EXPO_2-A', venue: 'necc', name: '示例展会', brand: '示例', dates: ['2027-01-02'], halls: [hall], ...event
  }};
}
function invalid(parts, field) {
  assert.throws(() => checkData(data(parts), slug), error => {
    assert.ok(error.message.includes(field), '应指出 ' + field + '，实际为 ' + error.message);
    assert.match(error.message, /\p{Script=Han}/u);
    return true;
  });
}

test('仅校验输入数据，CP33、含 CSV 的示例和空白展会均不被改写', () => {
  for (const [name, pack] of [['cp33', readEvent('cp33')], ['demo26', readEvent('demo26')], [slug, data()]]) {
    const original = structuredClone(pack);
    checkData(pack, name);
    assert.deepEqual(pack, original);
  }
});

test('目录、场次、日历、展馆配色及字段拼写', () => {
  for (const key of ['a', '1expo', 'EXPO', '../expo', 'x'.repeat(25)]) {
    assert.throws(() => checkData(data(), key), /目录名/);
  }
  checkData(data({event: {dates: ['2027-12-31', '2028-02-29'], demo: true}}), slug);
  for (const [field, value] of Object.entries({
    id: 'OTHER', name: ' ', brand: 'a'.repeat(33), venue: 'unknown', demo: 'false', dates: [], halls: [], typo: true
  })) invalid({event: {[field]: value}}, 'event.json ' + field);
  for (const date of ['2027-02-29', '2027-1-01', '0000-01-01', '2027-04-31', 20270101]) {
    invalid({event: {dates: [date]}}, 'event.json dates[0]');
  }
  for (const date of ['2027-01-01', '2027-01-02']) {
    invalid({event: {dates: ['2027-01-02', date]}}, 'event.json dates[1]');
  }
  for (const [field, value] of Object.entries({id: 0, name: '', color: '#abc', tint: '#000000ff', prefix: '中*', anchor: []})) {
    invalid({event: {halls: [{...hall, [field]: value}]}}, 'event.json halls[0].' + field);
  }
  invalid({event: {halls: [hall, hall]}}, 'event.json halls[1].id');
  invalid({event: {mapLabels: [{id: 'hub', text: '中心', lineColor: 'red'}]}}, 'mapLabels[0].lineColor');
  invalid({event: {groups: {摄影: {name: '摄影', kind: 'unknown'}}}}, 'groups.摄影.kind');
});

test('仅能选择开放馆的观众出口，每馆只设一扇单向门', () => {
  for (let id = 1; id <= 8; id++) {
    const halls = [{id, name: '展馆'}];
    for (const door of [0, 1, 10, 11, 12, 13, 14, 15, 21, 22, 23, 1.5, '1']) {
      const event = {halls, flow: {oneWay: [{hall: id, door}], queues: [id], westClose: '00:00'}};
      const valid = id <= 2 ? [1, 10, 11, 14, 15, 21] : [1, 10, 15, 21, 22];
      if (valid.includes(door)) checkData(data({event}), slug);
      else invalid({event}, 'event.json flow.oneWay[0].door');
    }
  }
  for (const westClose of ['24:00', '13:60', '9:30', false]) invalid({event: {flow: {westClose}}}, 'flow.westClose');
  invalid({event: {flow: {queues: [1, 1]}}}, 'flow.queues[1]');
  invalid({event: {flow: {queues: [2]}}}, 'flow.queues[0]');
  invalid({event: {flow: {oneWay: [{hall: 1, door: 1}, {hall: 1, door: 2}]}}}, 'flow.oneWay[1].hall');
});

test('馆内用分馆坐标，0 馆和固定设施用全图坐标，地点编号保留前导零', () => {
  const place = {id: '北-区_3.α', kind: 'entry', name: '门口', hall: 0, x: -359, y: 359};
  const pack = data({layout: {places: [desk, {...desk, id: '1', code: '0001', x: 55, fit: false}, place]}});
  checkData(pack, slug);
  assert.deepEqual(pack.layout.places.map(p => p.id), ['001', '1', '北-区_3.α']);
  const base = structuredClone(venue);
  base.fixtures[0].x = -360;
  invalid({base}, 'venues/necc.json fixtures[0].x');
  invalid({layout: {places: [{...place, width: 1, depth: 1}]}}, 'places[0].hall');
  invalid({layout: {places: [{...place, y: -360}]}}, 'places[0].y');
  for (const [field, value] of Object.entries({
    kind: 'table', hall: 3, x: 270, y: NaN, width: 71, depth: 0, fit: 'false', code: 1, stamp: true, tags: [], typo: 1
  })) invalid({layout: {places: [{...desk, [field]: value}]}}, 'layout.json places[0].' + field);
  for (const kind of ['booth', 'biz', 'creator', 'show']) {
    invalid({layout: {places: [{...place, hall: 1, x: 40, y: 50, kind}]}}, 'places[0].width');
  }
  invalid({layout: {places: [{...place, hall: 1, x: 40, y: 50, width: 2}]}}, 'places[0].depth');
});

test('排摊、固定设施、CSV 与 JSON 共用一个 ID 空间，拒绝重复和保留字', () => {
  for (const id of ['.', '..', 'me', '__proto__', 'prototype', 'toString', 'a/b', 'b c', '😀', 1,
    '001', 'hub', 'locker0', 'h1', '壹甲08', '壹甲10', 'row1甲', 'area1甲-0', venue.fixtures[0].id]) {
    invalid({layout: {rows: [row], places: [desk, {...desk, id}]}}, 'layout.json places[1].id');
  }
  invalid({layout: {rows: [row, row]}}, 'layout.json rows[1].key');
});

test('多段摊排支持倒排、横排和自定义桌宽，分区按桌数累计', () => {
  const horizontal = {...part, x: 102, horizontal: true, dir: -1, step: 2.2, depth: 1.5, offset: 0, approach: 2};
  const zones = [{end: 1, name: '一区'}, {end: 6, name: '二区'}];
  checkData(data({event: {halls: [{...hall, prefix: '南区-A2'}]}, layout: {
    rows: [{...row, segments: [part, horizontal], zones}], stamps: {'南区-A2甲09': '集章'},
    approaches: {'南区-A2甲09': [82, 50.5]}, districts: {'1': [6, 10, 20, 1350, 740]},
    barriers: [{hall: 1, x: 15, y: 31, width: 1, depth: 26}]
  }}), slug);
  for (const [field, value] of Object.entries({
    step: 0, count: 1e15, dir: 0, depth: -2, offset: 100, approach: Infinity, horizontal: 1
  })) invalid({layout: {rows: [{...row, segments: [{...part, [field]: value}]}]}}, 'rows[0].segments[0].' + field);
  invalid({layout: {rows: [{...row, segments: [{...part, y: 1}]}]}}, 'segments[0].step');
  invalid({layout: {rows: [{...row, start: 0}]}}, 'rows[0].start');
  for (const end of [1, 2, 4]) {
    invalid({layout: {rows: [{...row, zones: [zones[0], {end, name: '二区'}]}]}}, 'rows[0].zones[1].end');
  }
});

test('分享字典容量包含摊排、分区、展馆和公共点位，超出 15 位索引就拒绝', () => {
  // 14 permanent IDs, 33 rows, 33 areas and 32,688 desks make exactly 32,768.
  const rows = Array.from({length: 33}, (_, i) => {
    const count = i < 32 ? 1000 : 688;
    return {
      hall: 1, key: 'R' + i + '-',
      segments: [{x: 80 + i * 3, y: 1, step: .1, count, dir: 1}],
      zones: [{end: count, name: '手作区'}]
    };
  });
  const input = {base: {...venue, fixtures: []}, layout: {rows}};
  checkData(data(input), slug);
  rows[32].segments[0].count++;
  rows[32].zones[0].end++;
  invalid(input, 'rows[32].segments');
});

test('校验墙体、色块、停靠点和可选界面的字段路径', () => {
  invalid({layout: {barriers: [{hall: 1, x: 20, y: 105, width: 1, depth: 3}]}}, 'barriers[0].depth');
  invalid({layout: {districts: {'1': [7, 0, 0, 1, 1]}}}, 'districts.1[0]');
  invalid({layout: {districts: {'1': [1, 0, 0, 1, 1061]}}}, 'districts.1[4]');
  invalid({layout: {approaches: {A01: [120, '3']}}}, 'approaches.A01[1]');
  invalid({layout: {stamps: {A01: 1}}}, 'stamps.A01');
  checkData(data({ui: {placeholder: '找摊位', searchLabel: '搜索展会', hallDetails: {'1': {terms: ['海报']}}}}), slug);
  invalid({ui: {hallDetails: {'2': {title: '二馆'}}}}, 'ui.json hallDetails.2');
  invalid({ui: {expoOrder: [1, 1]}}, 'ui.json expoOrder[1]');
  invalid({ui: {routePlaces: ['hub', null]}}, 'ui.json routePlaces[1]');
  invalid({ui: {searchTerms: ['有效', 123]}}, 'ui.json searchTerms[1]');
});
