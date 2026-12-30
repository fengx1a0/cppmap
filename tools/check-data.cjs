'use strict';

// Validate JSON and the merged CSV rows before constructing a map or route grid.
const stalls = ['booth', 'biz', 'creator', 'show'];
const kinds = [...stalls, 'entry', 'leave', 'gate', 'help', 'bag', 'dress', 'medical', 'stamp', 'food', 'store', 'wc'];
const categories = [...kinds, 'hall', 'metro', 'area', 'row', 'road', 'center'];
const reserved = new Set(['.', '..', 'me', 'prototype', ...Object.getOwnPropertyNames(Object.prototype)]);
// The high bit of each W1 dictionary index is reserved for the note flag.
const maxPlaces = 32768;

function check(ok, path, message) {
  if (!ok) throw new Error(path + ' ' + message);
}
function field(path, key) {
  return path + (path.endsWith('.json') ? ' ' : '.') + key;
}
function record(value, path, keys) {
  check(value && typeof value === 'object' && !Array.isArray(value), path, '应为对象');
  if (keys) for (const key of Object.keys(value)) {
    check(keys.includes(key), field(path, key), '不是可配置的字段');
  }
}
function list(array, path, visit, limit = 4096, min = 0) {
  if (array === undefined && min === 0) return;
  check(Array.isArray(array), path, '应为数组');
  check(array.length >= min && array.length <= limit, path, `应有 ${min} 至 ${limit} 项`);
  for (let i = 0; i < array.length; i++) visit(array[i], `${path}[${i}]`, i);
}
function entries(value, path, visit, limit = 4096) {
  if (value === undefined) return;
  record(value, path);
  const keys = Object.keys(value);
  check(keys.length <= limit, path, '最多允许 ' + limit + ' 项');
  for (const key of keys) {
    const at = path + '.' + key;
    text(key, at, 256);
    check(!['__proto__', 'constructor', 'prototype'].includes(key), at, '不可使用保留字段');
    visit(key, value[key], at);
  }
}
function unique(seen, key, path) {
  if (seen.has(key)) throw new Error(`${path} ${key} 与 ${seen.get(key)} 重复`);
  seen.set(key, path);
}
function text(value, path, max = 2048) {
  check(typeof value === 'string' && value.trim(), path, '应为非空文本');
  check(value.length <= max * 2 && [...value].length <= max, path, '最多允许 ' + max + ' 个字符');
  check(!/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\uD800-\uDFFF]/u.test(value), path, '含有无效字符');
}
function texts(item, path, keys) {
  for (const key of keys) if (Object.hasOwn(item, key)) text(item[key], field(path, key));
}
function strings(values, path) {
  list(values, path, (s, at) => text(s, at));
}
function identifier(id, path) {
  check(typeof id === 'string' && /^[\p{L}\p{N}._-]{1,96}$/u.test(id) && !reserved.has(id), path,
    'ID 应为 1 至 96 个字母、数字、点、短横或下划线，不能使用保留名称');
}
function flag(item, path, key) {
  if (Object.hasOwn(item, key)) check(typeof item[key] === 'boolean', field(path, key), '应为布尔值');
}
function color(value, path) {
  check(typeof value === 'string' && /^#[a-fA-F0-9]{6}$/.test(value), path, '颜色应为 #RRGGBB');
}
function prefix(value, path) {
  check(typeof value === 'string' && /^[\p{Script=Han}A-Za-z0-9-]{1,8}$/u.test(value), path,
    '前缀应为 1 至 8 个汉字、英文字母、数字或短横');
}
function hall(id, path, open, plaza = false) {
  if (plaza && id === 0) return;
  check(Number.isInteger(id) && id >= 1 && id <= 8, path, '馆号应为 ' + (plaza ? 0 : 1) + ' 至 8 的整数');
  if (open) check(open.has(id), path, id + ' 馆未开放，请核对 event.json halls');
}
function hallKey(key, path, open) {
  check(/^[1-8]$/.test(key), path, '请用 1 至 8 的馆号作为键');
  hall(Number(key), path, open);
}
function range(value, path, min, max) {
  check(Number.isFinite(value) && value >= min && value <= max, path, `坐标应在 ${min} 至 ${max} 之间`);
}
function coordinates(item, path, world) {
  range(item.x, path + '.x', world ? -359 : 0, world ? 359 : 269);
  range(item.y, path + '.y', world ? -359 : 0, world ? 359 : 106);
}
function rectangle(item, path) {
  for (const [key, center, span] of [['width', item.x, 269], ['depth', item.y, 106]]) {
    const value = item[key];
    check(Number.isFinite(value) && value > 0, path + '.' + key, '须同时填写宽和深，且均为正数');
    check(value / 2 <= Math.min(center, span - center) + 1e-9, path + '.' + key, '矩形超出展馆边界');
  }
}
function alias(key, value, path) {
  text(value, path);
}

function checkVenue(venue, ids) {
  const file = 'venues/necc.json';
  record(venue, file, ['name', 'halls', 'fixtures', 'aliases']);
  text(venue.name, file + ' name', 256);
  list(venue.halls, file + ' halls', (h, path, i) => {
    record(h, path, ['id', 'label', 'prefix', 'color', 'tint']);
    check(h.id === i, path + '.id', '应按馆号顺序填写，此处应为 ' + i);
    text(h.label, path + '.label');
    prefix(h.prefix, path + '.prefix');
    color(h.color, path + '.color');
    color(h.tint, path + '.tint');
  }, 9, 9);
  entries(venue.aliases, file + ' aliases', alias);
  check(Array.isArray(venue.fixtures), file + ' fixtures', '应为数组');
  list(venue.fixtures, file + ' fixtures', (p, path) => {
    record(p, path, ['id', 'kind', 'name', 'hall', 'x', 'y', 'sub', 'accessible']);
    identifier(p.id, path + '.id');
    unique(ids, p.id, path + '.id');
    text(p.name, path + '.name', 256);
    texts(p, path, ['sub']);
    flag(p, path, 'accessible');
    check(['wc', 'food', 'store'].includes(p.kind), path + '.kind', '固定设施类型应为 wc、food 或 store');
    hall(p.hall, path + '.hall', null, true);
    // NECC fixtures always use world coordinates, including in-hall washrooms.
    coordinates(p, path, true);
  });
}

function checkFlow(flow, path, open) {
  record(flow, path, ['westClose', 'queues', 'oneWay']);
  if ('westClose' in flow && flow.westClose !== null) {
    check(typeof flow.westClose === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(flow.westClose),
      path + '.westClose', '分流时间应为 HH:MM 或 null');
  }
  const queues = new Map(), exits = new Map();
  list(flow.queues, path + '.queues', (id, at) => {
    hall(id, at, open);
    unique(queues, id, at);
  }, 8);
  list(flow.oneWay, path + '.oneWay', (item, at) => {
    record(item, at, ['hall', 'door']);
    hall(item.hall, at + '.hall', open);
    unique(exits, item.hall, at + '.hall');
    // The loading doors at the end of each hall are not public portals.
    const [last, first] = item.hall <= 2 ? [11, 14] : [10, 15];
    const n = item.door;
    check(Number.isInteger(n) && (n >= 1 && n <= last || n >= first && n <= first + 7),
      at + '.door', `${item.hall} 馆出馆门号应为 1–${last} 或 ${first}–${first + 7}`);
  }, 8);
}

function checkEvent(event, venue, slug, file) {
  record(event, file, ['id', 'venue', 'name', 'brand', 'demo', 'dates', 'halls', 'defaultEntry', 'flow',
    'mapLabels', 'aliases', 'categories', 'codeAliases', 'groups', 'guideServices']);
  check(event.id === slug.toUpperCase(), file + ' id', '应与目录名对应，为 ' + slug.toUpperCase());
  check(event.venue === 'necc', file + ' venue', '只支持国家会展中心一层 necc');
  text(event.name, file + ' name', 256);
  text(event.brand, file + ' brand', 32);
  flag(event, file, 'demo');
  list(event.dates, file + ' dates', (date, path, i) => {
    check(typeof date === 'string' && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(date) &&
      Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date,
      path, '请填写有效日期 YYYY-MM-DD');
    check(!i || date > event.dates[i - 1], path, '日期应按先后排列且不能重复');
  }, 366, 1);
  const open = new Map(), prefixes = new Map();
  list(event.halls, file + ' halls', (h, path) => {
    record(h, path, ['id', 'name', 'title', 'blurb', 'shortName', 'badge', 'anchor', 'prefix', 'color', 'tint']);
    hall(h.id, path + '.id');
    check(!open.has(h.id), path + '.id', '馆号重复');
    text(h.name, path + '.name', 256);
    texts(h, path, ['title', 'blurb', 'shortName', 'badge']);
    if ('anchor' in h) identifier(h.anchor, path + '.anchor');
    if ('prefix' in h) prefix(h.prefix, path + '.prefix');
    for (const key of ['color', 'tint']) if (key in h) color(h[key], path + '.' + key);
    const code = h.prefix ?? venue.halls[h.id].prefix;
    unique(prefixes, code, path + '.prefix');
    open.set(h.id, code);
  }, 8, 1);
  if ('flow' in event) checkFlow(event.flow, file + ' flow', open);
  if ('defaultEntry' in event) identifier(event.defaultEntry, file + ' defaultEntry');
  const labels = new Map();
  list(event.mapLabels, file + ' mapLabels', (item, path) => {
    record(item, path, ['id', 'text', 'line', 'lineColor', 'overview']);
    identifier(item.id, path + '.id');
    unique(labels, item.id, path + '.id');
    text(item.text, path + '.text');
    texts(item, path, ['line']);
    if ('lineColor' in item) color(item.lineColor, path + '.lineColor');
    flag(item, path, 'overview');
  });
  entries(event.aliases, file + ' aliases', alias);
  entries(event.codeAliases, file + ' codeAliases', alias);
  entries(event.categories, file + ' categories', (key, value, path) => {
    check(categories.includes(key), path, '未知的地点类别');
    text(value, path);
  });
  entries(event.groups, file + ' groups', (key, group, path) => {
    record(group, path, ['name', 'kind']);
    check(categories.includes(group.kind), path + '.kind', '未知的地点类别');
    text(group.name, path + '.name');
  });
  strings(event.guideServices, file + ' guideServices');
  return open;
}

function checkSegment(part, path) {
  record(part, path, ['x', 'y', 'step', 'count', 'dir', 'horizontal', 'depth', 'offset', 'approach']);
  coordinates(part, path, false);
  flag(part, path, 'horizontal');
  const {x, y, step, count, dir, horizontal, depth = 2.26} = part;
  check(Number.isInteger(count) && count > 0 && count <= 1000, path + '.count', '每段应有 1 至 1000 张桌');
  check(dir === 1 || dir === -1, path + '.dir', '朝向应为 1 或 -1');
  check(Number.isFinite(step) && step !== 0, path + '.step', '有向桌宽应为非零有限数');
  check(Number.isFinite(depth) && depth > 0, path + '.depth', '桌深应为正数');
  const {offset = depth * .834 / 2.26} = part;
  check(Number.isFinite(offset) && Math.abs(offset) <= depth / 2, path + '.offset', '偏移不能超过桌深的一半');
  if ('approach' in part) {
    check(Number.isFinite(part.approach) && part.approach > 0 && part.approach <= (horizontal ? 106 : 269),
      path + '.approach', '停靠距离应为馆内的正数');
  }
  // Check the whole rack, including half a pitch beyond the first and last desk.
  const first = horizontal ? x : y, last = first + step * (count - 1), half = Math.abs(step) / 2;
  check(Math.min(first, last) >= half - 1e-9 && Math.max(first, last) + half <= (horizontal ? 269 : 106) + 1e-9,
    path + '.step', '按 count 和 step 展开的摊排超出展馆边界');
  const back = (horizontal ? y : x) - dir * offset;
  check(back >= depth / 2 - 1e-9 && back + depth / 2 <= (horizontal ? 106 : 269) + 1e-9,
    path + '.depth', '按 depth 和 offset 放置的摊排超出展馆边界');
}

function checkRows(rows, path, open, ids) {
  list(rows, path, (row, at) => {
    record(row, at, ['hall', 'key', 'start', 'segments', 'zones']);
    hall(row.hall, at + '.hall', open);
    identifier(row.key, at + '.key');
    const {start = 1} = row;
    check(Number.isSafeInteger(start) && start > 0, at + '.start', '起始编号应为正整数');
    const key = row.hall + row.key, prefix = open.get(row.hall) + row.key;
    unique(ids, 'row' + key, at + '.key');
    let size = 0;
    list(row.segments, at + '.segments', (part, pos) => {
      checkSegment(part, pos);
      size += part.count;
      check(size <= 2000, pos + '.count', '每排最多 2000 张桌');
    }, 2000, 1);
    check(Number.isSafeInteger(start + (size - 1)), at + '.start', '摊位编号超出安全整数范围');
    let previous = 0;
    list(row.zones, at + '.zones', (zone, pos) => {
      record(zone, pos, ['end', 'name']);
      text(zone.name, pos + '.name', 256);
      check(Number.isInteger(zone.end) && zone.end > previous && zone.end <= size,
        pos + '.end', '分区累计桌数应递增且不超过 ' + size);
      unique(ids, 'area' + key + '-' + previous, pos + '.end');
      previous = zone.end;
    }, 2000, 1);
    check(previous === size, at + '.zones[' + (row.zones.length - 1) + '].end', '最后一个分区应覆盖全部 ' + size + ' 张桌');
    check(ids.size + size <= maxPlaces, at + '.segments', '心愿分享字典最多容纳 ' + maxPlaces + ' 个地点');
    // Match map.js's string IDs, including zero padding, without constructing POIs.
    for (let i = 0; i < size; i++) {
      const id = prefix + String(start + i).padStart(2, '0');
      identifier(id, at + '.key');
      unique(ids, id, at + '.key');
    }
  });
}

function checkDistricts(key, values, path, open) {
  hallKey(key, path, open);
  check(Array.isArray(values) && values.length <= 50000 && values.length % 5 === 0, path,
    '应为最多 10000 组 [色号, 左, 上, 右, 下] 连续排列的数组，单位为分米');
  for (let i = 0; i < values.length; i += 5) {
    check(Number.isInteger(values[i]) && values[i] >= 1 && values[i] <= 6, path + '[' + i + ']', '色号应为 1 至 6');
    for (let n = 1; n <= 4; n++) {
      const at = path + '[' + (i + n) + ']';
      range(values[i + n], at, 0, n % 2 ? 2690 : 1060);
      if (n > 2) check(values[i + n] > values[i + n - 2], at, '色块的宽和深应为正数');
    }
  }
}

function checkLayout(layout, file, open, ids) {
  record(layout, file, ['places', 'rows', 'stamps', 'approaches', 'districts', 'barriers']);
  checkRows(layout.rows, file + ' rows', open, ids);
  list(layout.places, file + ' places', (p, path) => {
    record(p, path, ['id', 'kind', 'name', 'hall', 'x', 'y', 'code', 'sub', 'tags', 'stamp', 'width', 'depth', 'fit']);
    identifier(p.id, path + '.id');
    unique(ids, p.id, path + '.id');
    text(p.name, path + '.name', 256);
    texts(p, path, ['code', 'sub', 'tags', 'stamp']);
    flag(p, path, 'fit');
    check(kinds.includes(p.kind), path + '.kind', '未知的地点类型，可用 ' + kinds.join('、'));
    hall(p.hall, path + '.hall', open, true);
    coordinates(p, path, p.hall === 0);
    if (stalls.includes(p.kind) || 'width' in p || 'depth' in p) {
      check(p.hall !== 0, path + '.hall', '0 馆不能设置有尺寸的地点，请指定开放展馆');
      rectangle(p, path);
    }
  }, maxPlaces - ids.size);
  list(layout.barriers, file + ' barriers', (b, path) => {
    record(b, path, ['hall', 'x', 'y', 'width', 'depth']);
    hall(b.hall, path + '.hall', open);
    coordinates(b, path, false);
    rectangle(b, path);
  }, 2000);
  entries(layout.stamps, file + ' stamps', (id, value, path) => {
    identifier(id, path);
    text(value, path);
  }, maxPlaces);
  entries(layout.approaches, file + ' approaches', (id, pair, path) => {
    identifier(id, path);
    check(Array.isArray(pair) && pair.length === 2, path, '停靠点应为 [x,y]');
    // A point can use either coordinate system. The map resolves its hall.
    range(pair[0], path + '[0]', -359, 359);
    range(pair[1], path + '[1]', -359, 359);
  }, maxPlaces);
  entries(layout.districts, file + ' districts', (key, value, path) => checkDistricts(key, value, path, open), 8);
}

function checkUI(ui, file, open) {
  const labels = ['about', 'parkingLabel', 'bagNote', 'stampNote', 'pendingNote', 'placeholder', 'searchLabel'];
  const terms = ['searchTerms', 'emptyTerms', 'accessTerms', 'parkingTerms', 'expoPriority'];
  const points = ['stampTarget', 'pendingExpo'];
  record(ui, file, [...labels, ...terms, ...points, 'stampLabel', 'expoLabel', 'commonPlaces', 'routePlaces', 'expoOrder', 'hallDetails']);
  texts(ui, file, labels);
  for (const key of ['stampLabel','expoLabel']) if (key in ui) {
    text(ui[key], file+' '+key, 3);
    check(/^[\p{L}\p{N}]+$/u.test(ui[key]), file+' '+key, '建议使用简短文字作为分类名');
  }
  for (const key of terms) strings(ui[key], file + ' ' + key);
  for (const key of points) if (key in ui) identifier(ui[key], file + ' ' + key);
  for (const key of ['commonPlaces', 'routePlaces']) {
    const seen = new Map();
    list(ui[key], file + ' ' + key, (id, path) => {
      identifier(id, path);
      unique(seen, id, path);
    });
  }
  const order = new Map();
  list(ui.expoOrder, file + ' expoOrder', (id, path) => {
    hall(id, path, open);
    unique(order, id, path);
  }, 8);
  entries(ui.hallDetails, file + ' hallDetails', (key, detail, path) => {
    hallKey(key, path, open);
    record(detail, path, ['title', 'blurb', 'terms']);
    texts(detail, path, ['title', 'blurb']);
    strings(detail.terms, path + '.terms');
  }, 8);
}

function checkData(pack, slug) {
  check(typeof slug === 'string' && /^[a-z][a-z0-9_-]{1,23}$/.test(slug),
    'events/ 目录名', '须以小写字母开头，包含 2 至 24 个小写字母、数字、短横或下划线');
  const dir = 'events/' + slug + '/';
  record(pack, dir);
  const {venue, event, layout = {}, ui = {}} = pack;
  const ids = new Map([['hub', '中央广场']]);
  for (let i = 0; i < 4; i++) {
    for (const key of ['court', 'way', 'locker']) ids.set(key + i, '场馆内置地点');
  }
  checkVenue(venue, ids);
  const open = checkEvent(event, venue, slug, dir + 'event.json');
  for (const p of venue.fixtures) if (p.hall && !open.has(p.hall)) ids.delete(p.id);
  for (const id of open.keys()) unique(ids, 'h' + id, dir + 'event.json ' + id + ' 馆内置地点');
  checkLayout(layout, dir + 'layout.json', open, ids);
  checkUI(ui, dir + 'ui.json', open);
}

module.exports = {checkData};
