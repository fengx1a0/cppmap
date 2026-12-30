'use strict';

// Keep diagnostics local to the editable JSON, including the ticket and origin.
function checkAccess(access, {entryIds}) {
  function check(ok, path, message) {
    if (!ok) throw new Error('access.json ' + path + ' ' + message);
  }
  function object(value, path, fields) {
    check(value && typeof value === 'object' && !Array.isArray(value), path, '应为对象');
    if (fields) for (const key of Object.keys(value)) {
      check(fields.includes(key), path + '.' + key, '不是可配置的字段');
    }
  }
  function text(value, path) {
    check(typeof value === 'string' && value.trim(), path, '应为非空文本');
    check(!/<\/?[a-z][^>]*>/i.test(value), path, '只允许纯文本');
  }
  function optionalText(record, path, keys) {
    for (const key of keys) if (key in record) text(record[key], path + '.' + key);
  }
  function color(record, path) {
    if ('color' in record) check(typeof record.color === 'string' && /^#[a-f\d]{6}$/i.test(record.color), path + '.color', '应为 #RRGGBB');
  }
  function point(at, path) {
    check(Array.isArray(at) && at.length === 2 && at.every(Number.isFinite) &&
      at[0] >= 0 && at[0] <= 402 && at[1] >= 0 && at[1] <= 345, path, '应为示意图内 [x,y]，范围 [0,0] 至 [402,345]');
  }
  function list(values, path, validate) {
    check(Array.isArray(values), path, '应为数组');
    values.forEach((v, i) => validate(v, path + '[' + i + ']'));
  }
  function markers(record, path) {
    if (!('markers' in record)) return;
    list(record.markers, path + '.markers', (marker, at) => {
      object(marker, at, ['at','type','label','width','color']);
      point(marker.at, at + '.at');
      if ('type' in marker) check(['badge','text','parking','gate','dot'].includes(marker.type), at + '.type', '不是有效的标记类型');
      if (marker.type !== 'dot' || 'label' in marker) text(marker.label, at + '.label');
      if ('width' in marker) check(Number.isFinite(marker.width) && marker.width >= 16 && marker.width <= 402, at + '.width', '应在 16 到 402 之间');
      color(marker, at);
    });
  }

  object(access, '$', ['tickets','stops','parking','caption']);
  optionalText(access, '$', ['caption']);
  const {stops = {}, tickets = []} = access;
  object(stops, 'stops');
  for (const [id, stop] of Object.entries(stops)) {
    const at = 'stops.' + id;
    text(id, at);
    object(stop, at, ['label','directions','markers']);
    text(stop.label, at + '.label');
    optionalText(stop, at, ['directions']);
    markers(stop, at);
  }
  const entries = new Set();
  list(tickets, 'tickets', (ticket, path) => {
    object(ticket, path, ['entry','label','destination','directions','note','color','origins','routes','diagram']);
    for (const key of ['entry','label','destination']) text(ticket[key], path + '.' + key);
    const {entry, origins = [], routes = {}, diagram = {}} = ticket;
    check(entryIds.has(entry), path + '.entry', '未找到入场点 ' + entry);
    check(!entries.has(entry), path + '.entry', '重复引用入场点 ' + entry);
    entries.add(entry);
    color(ticket, path);
    optionalText(ticket, path, ['directions','note']);
    list(origins, path + '.origins', (id, at) => {
      text(id, at);
      check(Object.hasOwn(stops, id), at, '未找到出发点 ' + id);
    });
    check(new Set(origins).size === origins.length, path + '.origins', '含重复出发点');
    object(diagram, path + '.diagram', ['end','halls','markers']);
    if ('end' in diagram) point(diagram.end, path + '.diagram.end');
    if ('halls' in diagram) list(diagram.halls, path + '.diagram.halls', (hall, at) => {
      check(Number.isInteger(hall) && hall >= 1 && hall <= 8, at, '应为 1 至 8 的馆号');
    });
    markers(diagram, path + '.diagram');
    object(routes, path + '.routes');
    for (const [id, route] of Object.entries(routes)) {
      const at = path + '.routes.' + id;
      check(origins.includes(id), at, '出发点不在本票种 origins 中');
      object(route, at, ['directions','path']);
      optionalText(route, at, ['directions']);
      if ('path' in route) {
        list(route.path, at + '.path', point);
        check(route.path.length >= 2, at + '.path', '路线至少需要两个坐标点');
        if (diagram.end) check(diagram.end.every((v, i) => v === route.path.at(-1)[i]), at + '.path', '终点应与 diagram.end 一致');
      }
    }
  });
  if ('parking' in access) {
    const {parking} = access;
    object(parking, 'parking', ['title','items','note','markers']);
    optionalText(parking, 'parking', ['title','note']);
    list(parking.items, 'parking.items', (item, path) => {
      object(item, path, ['label','text']);
      text(item.label, path + '.label');
      text(item.text, path + '.text');
    });
    check(parking.items.length, 'parking.items', '应提供至少一条交通说明');
    markers(parking, 'parking');
  }
}

module.exports = {checkAccess};
