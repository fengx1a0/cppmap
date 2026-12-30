'use strict';
// The CLI and the mobile bundle execute the same adapters on the same JSON.
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root,name),'utf8');
const exists = name => fs.existsSync(path.join(root,name));
const slugPattern = /^[a-z][a-z0-9_-]{1,23}$/;

function readJSON(name,optional=false) {
  if (optional && !exists(name)) return {};
  try {
    return JSON.parse(read(name).replace(/^\uFEFF/,''), (key,value)=>{
      if (['__proto__','prototype','constructor'].includes(key)) throw Error('非法字段 '+key);
      return value;
    });
  } catch (e) {throw Error(name+' '+e.message)}
}
function readEvent(slug='cp33') {
  if (!slugPattern.test(slug)) throw Error('无效展会目录名 '+slug);
  const dir='events/'+slug+'/';
  const event=readJSON(dir+'event.json');
  if (event?.venue!=='necc') throw Error(dir+'event.json 仅支持国家会展中心一层 necc');
  const layout=readJSON(dir+'layout.json',true);
  const csv=dir+'places.csv';
  let csvStart;
  if (layout && typeof layout==='object' && !Array.isArray(layout)) {
    if (!Object.hasOwn(layout,'places')) layout.places=[];
    if (exists(csv) && Array.isArray(layout.places)) {
      const extra=execFileSync(process.env.CPMAP_PYTHON||'python3',['-B','tools/places.py',csv],
        {cwd:root,encoding:'utf8',maxBuffer:32*1024*1024,stdio:['ignore','pipe','pipe']});
      csvStart=layout.places.length;
      layout.places=layout.places.concat(JSON.parse(extra));
    }
  }
  const pack={event,layout,venue:readJSON('venues/necc.json'),ui:readJSON(dir+'ui.json',true),access:readJSON(dir+'access.json',true)};
  if(csvStart!=null)Object.defineProperty(pack,'csvStart',{value:csvStart});
  return pack;
}
// Encode as a JSON string, not a JS object literal. A product name containing
// a closing script tag must never terminate the offline bundle.
function literal(value) {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
}
function eventSource(slug='cp33',pack=readEvent(slug)) {
  return 'window.CPData=JSON.parse('+literal(JSON.stringify(pack))+');\n'+
    read('event.js')+'\n;\n'+read('access.js');
}
function loadEvent(target,slug='cp33',pack=readEvent(slug)) {
  Function('window',eventSource(slug,pack))(target);
  return target.CPEvent;
}
function mapFor(pack,clock=()=>Date.parse(pack.event.dates[0]+'T10:00:00+08:00')) {
  const W={};
  loadEvent(W,pack.event.id.toLowerCase(),pack);
  for (const file of ['floor.js','map.js','routing.js']) {
    Function('window','Date',read(file))(W,{now:clock});
  }
  return W;
}
function escape(text) {
  return String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function guideFor(event) {
  const section=(head,items)=>items.length?'<strong>'+head+'</strong><p>'+items.map(escape).join('<br>')+'</p>':'';
  const lines=Object.values(event.accessTypes).map(([name,destination])=>name+' · '+destination);
  const halls=event.halls.slice(1).filter(h=>h.active).map(h=>h.label+' '+h.name);
  const notices=event.flow.oneWay.map(rule=>event.halls[rule.hall].label+' 馆单向通行，请从 '+
    String(rule.door).padStart(2,'0')+' 门出馆。');
  if(event.flow.westClose) notices.push('西步道 '+event.flow.westClose+' 起分流，请走侧道。');
  notices.push('门禁和分流以现场为准。');
  return section('按票种入场',lines)+section('馆号索引',halls)+section('服务与通行',event.guideServices||[])+
    '<p>'+escape(notices.join(''))+'</p>';
}
function bootSource(event) {
  if(!event)event=loadEvent({});
  return read('boot.js').replace("'__CPMAP_GUIDE__'",()=>literal(guideFor(event)));
}
module.exports={readEvent,loadEvent,eventSource,mapFor,bootSource,guideFor,root};
