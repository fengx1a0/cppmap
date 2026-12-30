// The build injects exactly one data pack. No fetch or executable event plugin.
(function (W, data) {
  'use strict';
  const {event, venue, layout={}, ui={}, access={}} = data;
  const places=layout.places||[];
  if (!/^[A-Z][A-Z0-9_-]{1,23}$/.test(event.id)) throw Error('展会 ID 无效');
  const dates = event.dates.map(iso => iso.split('-').map(Number));
  const [year, month] = dates[0], days = dates.map(d => d[2]);
  const sameMonth = dates.every(d => d[0] === year && d[1] === month);
  const continuous = sameMonth && days.every((d,i) => d === days[0]+i);
  const shown = continuous && days.length > 1 ? [days[0], days[days.length-1]] : days;
  const compact = dates.map(d => d.slice(1).join('.'));
  const shortDate = sameMonth ? month+'.'+shown.join(continuous?' – ':'、') :
    dates.every(d=>d[0]===year)?compact.join('、'):dates.map(d=>d.join('.')).join('、');
  const fullDate = sameMonth ? year+'.'+shortDate : dates.map(d=>d.join('.')).join('、');
  const writtenDate = sameMonth ?
    year+' 年 '+month+' 月 '+shown.join(continuous?'–':'、')+' 日' : fullDate;
  const halls = venue.halls.map(base => {
    if (!base.id) return {...base,active:true,name:base.label,title:base.label,shortName:'广场',
      badge:'广场',blurb:'商业回廊 · 十字步道'};
    const spec = event.halls.find(x => x.id === base.id);
    if (!spec) return {...base,active:false,name:'未开放',title:'未开放',shortName:'未开放',badge:'未开放',blurb:''};
    const title = spec.title || spec.name;
    return {...base,...spec,active:true,title,shortName:spec.shortName||title,
      badge:spec.badge||spec.shortName||title,blurb:spec.blurb||''};
  });
  W.CPEvent = {
    ...event, halls, venue:venue.name, venueId:event.venue, year, month, days, shortDate, fullDate, writtenDate,
    defaultEntry:event.defaultEntry || places.find(p=>p.kind==='entry')?.id || '',
    aliases:{...venue.aliases,...event.aliases}, flow:{oneWay:[],queues:[],westClose:null,...event.flow},
    mapLabels:event.mapLabels||[], access, ui
  };
  // The immutable venue fixtures and optional event overlays share one metre grid.
  W.CPPlan = {
    hall:halls.map(h=>[h.name,h.blurb]), prefix:halls.map(h=>h.prefix),
    fixtures:venue.fixtures, rows:layout.rows||[], places, barriers:layout.barriers||[],
    districts:layout.districts||{}, approaches:layout.approaches||{}, seals:Object.assign(Object.create(null),layout.stamps)
  };
  for (const p of places) {
    if (p.stamp || p.kind==='stamp') W.CPPlan.seals[p.id]=p.stamp||W.CPPlan.seals[p.id]||p.name;
  }
  delete W.CPData;
})(window, window.CPData);
