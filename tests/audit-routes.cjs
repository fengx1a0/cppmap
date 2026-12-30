// Exhaustive, deterministic checks use only the public point index and test pairs.
// Supply a previous audit's CSV directory to additionally compare old distances.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const pairs=require('./fixtures/route-pairs.json'),root=path.join(__dirname,'..');
const w={};let t;
const clock=time=>{t=Date.parse('2026-12-26T'+time+'+08:00')};
clock('14:59:59');
require('../tools/load-event.cjs').loadEvent(w);
for(const src of ['floor.js','map.js','routing.js']){
  Function('window','Date',fs.readFileSync(path.join(root,src),'utf8'))(w,{now:()=>t});
}
const M=w.MapCP,N=M.nav;N.init();
const legacy=process.argv[2];
function previous(file){
  if(!legacy)return null;
  const [header,...rows]=fs.readFileSync(path.join(legacy,file+'.csv'),'utf8').trim().split(/\r?\n/);
  const fields=header.split(',');
  return new Map(rows.map(line=>{
    const r=Object.fromEntries(line.split(',').map((v,i)=>[fields[i],v]));
    return [[r.time||'',r.from,r.to,r.pref].join('/'),r];
  }));
}
function audit(name,matrix,expected,reference){
  const records=previous(name);
  const counts={ok:0,near:0,restricted:0};
  let distanceChanges=0,classificationChanges=0;
  const digest=require('node:crypto').createHash('sha256');
  function check(from,to,pref,time){
    const id=[time||'',from,to,pref].join('/'),old=records?.get(id);
    if(records)assert.ok(old,'missing baseline '+id);
    const r=N.route(from,to,pref);
    if(!r){
      assert.ok(N.restricted(M.index[from],M.index[to]),id);
      if(old)assert.equal(old.status,'restricted',id);
      counts.restricted++;digest.update(id+' restricted\n');return;
    }
    const status=r.dist<1.3?'near':'ok';
    counts[status]++;
    assert(Number.isFinite(r.dist)&&r.dist>=0,id);
    const gates=r.stops.filter(s=>s.hall);
    const doors=gates.map(s=>s.hall+'-'+s.gate.id+(s.main?'*':'')).join(' ');
    for(const s of gates){
      const main=s.hall<=2?[1,5,8,16,19]:[1,4,7,17,20];
      assert.equal(s.main,main.includes(s.gate.id),id);
      if(s.hall===7)assert(s.gate.id===1&&!s.entering,id);
    }
    assert.equal(r.ordinary,gates.filter(s=>!s.main).length,id);
    for(let i=1;i<r.points.length;i++)assert(N.validLeg(r.points[i-1],r.points[i]),id);
    const narrow=matrix?N.narrowLength(r):r.narrow;
    digest.update(JSON.stringify([id,r.dist.toFixed(3),r.minutes,r.stops.length,doors,+r.seam,
      +r.exitsSeven,+r.westSide,+r.westGate,narrow,r.ordinary,status])+'\n');
    if(old){
      if(matrix)assert.equal(old.status,status,id);
      if(Math.abs(r.dist-Number(old.metres))>.00051){
        assert(pref&N.MAIN,'unexpected distance change '+id);distanceChanges++;
      }
      if(r.ordinary!==Number(old.ordinary))classificationChanges++;
      if(!(pref&N.MAIN)){
        const keep={seam:+r.seam,westSide:+r.westSide,westGate:+r.westGate,minutes:r.minutes,narrow};
        if(matrix)Object.assign(keep,{stops:r.stops.length,gate01:+r.exitsSeven,doors:doors.replaceAll('*','')});
        else Object.assign(keep,{steps:r.stops.length,exit7:+r.exitsSeven,door:r.stops.filter(s=>s.kind==='door').length});
        for(const [field,val] of Object.entries(keep))
          assert.equal(String(val),old[field].replaceAll('*',''),id+' '+field);
      }
    }
  }
  if(matrix){
    for(const when of ['14:59:59','15:00:00']){
      clock(when);
      for(const [a,b] of pairs)for(const pref of [0,1,2,3])check(a,b,pref,when);
    }
  }else{
    clock('15:00:00');
    for(const id of Object.keys(M.index).sort())check('normal',id,0);
  }
  assert.deepEqual(counts,expected);
  const signature=digest.digest('hex');
  assert.equal(signature,reference,'Unexpected change in route geometry, gates or costs for '+name);
  console.log(name,counts,signature,legacy?{distanceChanges,classificationChanges}:'');
}
audit('matrix',true,{ok:1392,near:8,restricted:40},
  '8e8b63ff96d78cdc576b3da6df698acf02ce8a2827d6148aa36cce3ebb18ff36');
audit('sweep-normal-0-150000',false,{ok:11584,near:2,restricted:0},
  'c1f573eb6b77454d6088408f807a93dc436ba289abbcf3bab5b9471cda75819a');
