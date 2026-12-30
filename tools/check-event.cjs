'use strict';

// Run these checks with the real map builder, rather than a second model of
// the footprints. A bad reference must fail before a new release is staged.
const {readEvent, mapFor, bootSource, eventSource} = require('./load-event.cjs');
const {checkData} = require('./check-data.cjs');
const {checkAccess} = require('./check-access.cjs');

function checkFootprints(M, layout) {
  const warnings=[];
  for (const hall of M.activeHalls) {
    const rects=[];
    function rect(id,x,y,w,d,rack) {
      const x0=x-w/2,y0=y-d/2,x1=x+w/2,y1=y+d/2;
      if (![x0,x1].every(u=>[y0,y1].every(v=>M.inside(hall.id,u,v,0)))) {
        throw Error(M.hallname(hall.id)+' '+id+' 的边界越出展馆或切角');
      }
      rects.push({id,x0,x1,y0,y1,rack});
    }
    for (const p of hall.stands) rect(p.id,p.u,p.v,p.w,p.d);
    for (const r of hall.racks) {
      const x=r.x-(r.hor?0:r.offset*r.dir),y=r.y-(r.hor?r.offset*r.dir:0);
      rect(r.row+r.start+'–'+r.end,x,y,r.hor?r.d:r.depth,r.hor?r.depth:r.d,r);
    }
    hall.barriers.forEach((box,i)=>rect('临时隔断 '+(i+1), ...box));
    // Sweep in x. Back-to-back desks can share a backing board; a coincident
    // pair of fronts, intersecting aisles or a stand across a wall is invalid.
    rects.sort((a,b)=>a.x0-b.x0);
    for (let i=0;i<rects.length;i++) {
      const a=rects[i];
      for (let j=i+1;j<rects.length && rects[j].x0<a.x1-.02;j++) {
        const b=rects[j];
        if (Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0)<=.02) continue;
        const r=a.rack,s=b.rack;
        if (r && s && r.row===s.row && r.hor===s.hor && r.dir!==s.dir &&
            ((r.hor?r.y-s.y:r.x-s.x)*r.dir)>0) continue;
        throw Error(M.hallname(hall.id)+' '+a.id+' 与 '+b.id+' 的占地重叠');
      }
    }
  }
  for (const [id,xy] of Object.entries(layout.approaches||{})) {
    const p=M.index[id];
    if (!p || p.h && !M.inside(p.h,...xy,0) || !p.h && M.hallAt(...xy)) {
      throw Error('layout.json approaches.'+id+' 停靠点与所属馆不匹配');
    }
  }
  for (const p of layout.places||[]) {
    const q=M.index[p.id];
    if (p.hall ? !M.inside(p.hall,p.x,p.y,0) : M.hallAt(p.x,p.y)) {
      throw Error('layout.json / places.csv '+p.id+' 坐标和所属馆不匹配');
    }
    if (p.width && (Math.abs(q.w-p.width)>.001||Math.abs(q.d-p.depth)>.001)) {
      warnings.push(p.id+' 与柱或隔墙相交，实际显示 '+q.w.toFixed(2)+' × '+q.d.toFixed(2)+' 米');
    }
  }
  return warnings;
}
// The runtime's undirected raster is sufficient for ordinary open floors.
// With exit-only halls, test reverse reachability from the plaza once so a
// partition cannot strand a booth behind an unapproved door. An orthogonal
// flood is sufficient: diagonals in the planner cannot cut blocked corners.
function reachableToPlaza(W) {
  const {MapCP:M,CPEvent:event,HallKit:K}=W;
  if (!event.flow.oneWay.length) return null;
  const {z,pass,n,mid,unit}=M.nav.footprint();
  const start=M.nav.nearest(M.hub.at), visited=new Uint8Array(pass.length);
  const queue=new Uint32Array(pass.length), exits=Array.from({length:9},(_,h)=>M.nav.isExitOnly(h));
  const at=cell=>[(cell%n-mid)*unit,(Math.floor(cell/n)-mid)*unit];
  const west=K.westFlow, seam=Math.floor(west.gate/unit)+mid;
  const moves=[1,-1,n,-n];
  let front=0, next=1;
  visited[start]=1;queue[0]=start;
  while(front<next){
    const to=queue[front++],zone=z[to];
    for (let j=0;j<4;j++){
      const from=to+moves[j];
      if(!pass[from]||visited[from])continue;
      const other=z[from];
      if(other!==zone&&(exits[zone]||exits[other]&&!M.nav.validLeg(at(from),at(to))))continue;
      if(west.enabled&&j<2&&(from%n<=seam)!==(to%n<=seam)&&west.crosses(at(from),at(to)))continue;
      visited[from]=1;queue[next++]=from;
    }
  }
  return visited;
}
function validate(pack,slug) {
  try {
    checkData(pack,slug);
  } catch(e) {
    if (pack.csvStart!=null) e.message=e.message.replace(/layout\.json places\[(\d+)\]/g,
      (original,i)=>Number(i)<pack.csvStart?original:'places.csv 第 '+(Number(i)-pack.csvStart+1)+' 条数据');
    throw e;
  }
  const entries=(pack.layout?.places||[]).filter(p=>p.kind==='entry');
  checkAccess(pack.access||{}, {entryIds:new Set(entries.map(p=>p.id))});
  const W=mapFor(pack), {MapCP:M,CPEvent:E}=W, ids=Object.keys(M.index).sort();
  if (ids.length>32768) throw Error('心愿分享字典超过 32,768 个地点，请拆分场次');
  const point=(id,field)=>{
    if(!Object.hasOwn(M.index,id)) throw Error(field+' 引用不存在的地点 '+id);
  };
  for (const q of E.mapLabels) point(q.id,'event.json mapLabels');
  for (const field of ['commonPlaces','routePlaces']) {
    for (const id of E.ui[field]||[]) point(id,'ui.json '+field);
  }
  for (const key of ['stampTarget','pendingExpo']) if(E.ui[key])point(E.ui[key],'ui.json '+key);
  const warnings=checkFootprints(M,pack.layout||{});
  M.nav.init();
  const reached=reachableToPlaza(W);
  for(const id of ids) {
    const p=M.index[id],zone=W.HallKit.zoneAt(...p.at);
    if((p.h||0)!==(zone>=1&&zone<=8?zone:0)){
      throw Error(id+' 的停靠点超出所属馆，请调整朝向、approach 或 approaches');
    }
    const nearest=M.nav.nearest(p.at);
    if (reached && nearest && !reached[nearest]) {
      throw Error(id+' 无法从指定出口到达中央广场，请检查单向馆隔断或出口');
    }
    if (!M.nav.clear(p.at)||!nearest) {
      throw Error(id+' 的导航落点不通，请检查通道宽度、展位朝向或临时隔断');
    }
  }
  for(const o of E.flow.oneWay){
    if(!M.nav.route('h'+o.hall,'hub',0)) throw Error(M.hallname(o.hall)+' 到指定出口不通，请核对隔断和门号');
  }
  const stats={
    id:E.id, demo:!!E.demo, halls:M.activeHalls.map(h=>h.id), points:ids.length, entries:entries.length,
    booths:M.activeHalls.reduce((n,h)=>n+h.count,0), stamps:M.stamps.length,
    tickets:Object.keys(E.accessTypes).length, warnings
  };
  return {W,ids,stats};
}
function compile(slug) {
  const pack=readEvent(slug);
  const {W,ids,stats}=validate(pack,slug);
  const {id,name,brand,venue,demo}=W.CPEvent;
  return {id,name,brand,venue,demo:!!demo,ids,stats,boot:bootSource(W.CPEvent),source:eventSource(slug,pack)};
}
module.exports={validate,compile};
if (require.main===module) {
  try {
    const [arg,...rest]=process.argv.slice(2);
    const bundle=arg==='--compile';
    if (rest.length>(bundle?1:0))throw Error('用法 npm run check:event -- <场次目录名>');
    const slug=(bundle?rest[0]:arg)??'cp33';
    const result=compile(slug);
    if(bundle)process.stdout.write(JSON.stringify(result));
    else console.log(JSON.stringify(result.stats,null,2));
  } catch(e) {console.error('展会校验失败 · '+e.message);process.exitCode=1}
}
