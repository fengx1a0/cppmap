// Build an exhibition catalog on the NECC ground floor. Hall coordinates
// are in metres on the drawing, x right, y down. Hall 0 uses world metres.
(function (W,D) {
'use strict';
const E=W.CPEvent;
var M=W.MapCP={}, pi=Math.PI, c=Math.cos,s=Math.sin, P=D.prefix, H=[null], points=[], index=Object.create(null);
const labels=E.halls.map(h=>h.label), colors=E.halls.map(h=>h.color), tint=E.halls.map(h=>h.tint);
const shortNames=E.halls.map(h=>h.shortName), blurb=E.halls.map(h=>h.blurb);
const typeName={hall:'展馆',booth:'摊位',biz:'展商',creator:'创作者',wc:'卫生间',store:'商铺',stamp:'集章',help:'服务',food:'餐饮',gate:'出入口',metro:'交通',area:'街道',row:'摊排',road:'通道',entry:'入场',leave:'离场',bag:'寄存',medical:'医疗点',dress:'更衣室',center:'广场',show:'特别企划',...E.categories};
const alias=Object.create(null),groups=Object.create(null);
for(const [term,group] of Object.entries(E.groups||{}))groups[normalize(term)]=group;
for(const [name,term] of Object.entries(E.aliases))alias[normalize(name)]=term;
function polar(a,r,v){return [c(a)*r-s(a)*(v||0),s(a)*r+c(a)*(v||0)]}
function distance(a,b){return Math.hypot(a[0]-b[0],a[1]-b[1])}
function num(n){return (n<10?'0':'')+n}
function normalize(x){return String(x||'').normalize('NFKC').toLowerCase().replace(/[\s•·☆★_:—–,、\/\-。\\()「」【】《》!]/g,'')}
function hallname(n){return n?labels[n]+' 馆':'中央广场'}
function world(h,x,y,z){var o=H[h];if(!o)return [x,y,z||0];var v=y+(o.s>0?15:-121),u=110+x;return [o.ca*u-o.sa*v,o.sa*u+o.ca*v,z||0]}
function uv(h,p){var o=H[h];return [o.ca*p[0]+o.sa*p[1]-110,-o.sa*p[0]+o.ca*p[1]-(o.s>0?15:-121)]}
function inside(h,x,y,b){var o=H[h];if(!o)return false;b=b||0;var v=o.s>0?y:106-y;return x>=b&&x<=269-b&&v>=b&&v<=106-b&&(v<=o.cut-b||x>=19.7+b&&x-v>=10-o.cut+b*1.414214)}
function hallAt(x,y){var p=[x,y];for(var h=1;h<=8;h++){var t=uv(h,p);if(inside(h,t[0],t[1],0))return h}return 0}
function add(q){
 if(index[q.id])throw Error('重复点位 '+q.id);
 q.code=q.code||'';q.sub=q.sub||'';q.seal=D.seals[q.id]||'';
 if(q.h)H[q.h].points.push(q);
 if(!q.at)q.at=q.p;
 if(!q.p)q.p=q.at;
 index[q.id]=q;points.push(q);return q
}
function service(id,h,k,name,u,v,sub,tag,code){
 return add({id:id,h:h,k:k,name:name,code:code||'',p:world(h,u,v),sub:sub,tags:tag||''})
}
function obstacle(h,x,y,w,d,ref){H[h].blocks.push([x-w/2,y-d/2,x+w/2,y+d/2,ref])}
for(var h=1;h<=8;h++){
 var a=[0,-45,-45,-135,-135,135,135,45,45][h]*pi/180;
 var side=h%2?1:-1,cut=h===1?44:[2,3,6,7].indexOf(h)>=0?52:43;
 var shape=[[0,0],[269,0],[269,106],[116-cut,106],[19.7,cut+9.7],[19.7,cut],[0,cut]].map(function(p){return [p[0],side>0?p[1]:106-p[1]]});
 var m=H[h]={id:h,a:a,ca:c(a),sa:s(a),cut:cut,s:side,poly:shape,points:[],blocks:[],racks:[],tables:[],stands:[],portals:[],cols:[],lanes:[],zones:[],boundary:[],walls:[],count:0};
 m.center=world(h,142,53);
 m.active=E.halls[h].active;
 if(m.active)m.poi=add({h:h,k:'hall',id:'h'+h,code:labels[h],name:E.halls[h].title,sub:blurb[h],
   tags:hallname(h)+' '+h+'号馆 '+P[h]+'馆 '+E.halls[h].name,p:m.center,at:world(h,32,side>0?28:78)});
 W.HallKit.profile(m);
 m.barriers=D.barriers.filter(p=>p.hall===h).map(p=>[p.x,p.y,p.width,p.depth]);
 m.partitions.push(...m.barriers);
 m.cols.concat(m.partitions).forEach(function(b){obstacle(h,b[0],b[1],b[2],b[3]||b[2],'建筑')});
 for(var j=0;j<shape.length;j++){
  var t=shape[j],e=shape[(j+1)%shape.length],len=distance(t,e),dx=(e[0]-t[0])/len,dy=(e[1]-t[1])/len,ints=[];
  m.portals.forEach(function(p){if(Math.abs((p.u-t[0])*dy-(p.v-t[1])*dx)>.01)return;var z=(p.u-t[0])*dx+(p.v-t[1])*dy;if(z>0&&z<len)ints.push([z-p.w/2,z+p.w/2])});
  ints.sort(function(a,b){return a[0]-b[0]});var cur=0;
  ints.concat([[len,len]]).forEach(function(intv){if(intv[0]>cur+.02)m.walls.push([t[0]+dx*cur,t[1]+dy*cur,t[0]+dx*intv[0],t[1]+dy*intv[0]]);cur=intv[1]});
 }
}
const activeHalls=H.slice(1).filter(o=>o.active);
function makeRow(spec){
 const {hall:h,key:letter,segments,zones,start=1}=spec;
 const r=h+letter,row=P[h]+letter,o=H[h],members=[];
 for(const part of segments){
  const {x,y,dir,count,step,horizontal:hor=false,depth=2.26,offset=depth*.834/2.26}=part;
  const pitch=Math.abs(step),length=count*pitch,lane=[];
  const stop=part.approach??(depth/2-offset+1.454);
  for(let i=0;i<count;i++){
   const no=start+members.length,id=row+num(no),a=x+(hor?step*i:0),b=y+(hor?0:step*i);
   if(index[id])throw Error('重复点位 '+id);
   const area=zones.find(z=>members.length<z.end).name;
   const at=D.approaches[id]||[a+(hor?0:dir*stop),b+(hor?dir*stop:0)];
   const p={h,k:'booth',id,code:id,name:area,row,no,u:a,v:b,dir,hor,pitch,depth,offset,
    p:world(h,a,b),at:world(h,...at),seal:D.seals[id]||''};
   index[id]=p;members.push(p);o.tables.push(p);lane.push(p)
  }
  const cx=x+(hor?step*(count-1)/2:0),cy=y+(hor?0:step*(count-1)/2);
  if(step<0)lane.reverse();
  o.racks.push({x:cx,y:cy,d:length,pitch,depth,offset,dir,hor,row,
    start:lane[0].no,end:lane[lane.length-1].no,letter,items:lane});
  obstacle(h,cx-(hor?0:dir*offset),cy-(hor?dir*offset:0),hor?length:depth,hor?depth:length,{row})
 }
 const main=members[0],far=members[members.length-1],cen=members[Math.floor(members.length/4)].p;
 const title=Array.from(new Set(zones.map(z=>z.name.split('·')[0]))).join(' / ');
 const p=add({k:'row',id:'row'+r,code:row,letter,h,name:title,sub:main.code+' – '+far.code,p:cen,at:main.at,
   members,tags:zones.map(z=>z.name).join(' ')});
 o.lanes.push(p);
 let lo=0;
 for(const z of zones){
  const seq=members.slice(lo,z.end),a=seq[Math.floor(seq.length/2)],label=seq[0].code+'–'+num(seq[seq.length-1].no);
  const q=add({k:'area',id:'area'+r+'-'+lo,h,name:z.name,code:label,p:a.p,at:a.at,row,members:seq,
    sub:'图示区域 · '+row+' 排',tags:z.name});
  o.zones.push(q);lo=z.end
 }
 o.count+=members.length
}
D.rows.forEach(makeRow);
function wcWords(name,accessible){
 const sex=name.startsWith('男女')?'男女卫 女卫 男卫 男厕 女厕':
  name.startsWith('女')?'女卫 女厕':name.startsWith('男')?'男卫 男厕':'男女卫 女卫 男卫 男厕 女厕';
 return 'WC 洗手间 卫生间 厕所 '+(accessible?'无障碍 ':'')+sex;
}
function place(b){
 const {hall:h,id,kind:k,x:u,y:v,width:w,depth:d,name,sub,tags,fit}=b;
 const o=H[h],p=add({h,k,id,code:b.code||id,name,p:world(h,u,v),sub,tags:tags||''});
 if(k==='wc')p.tags=(p.tags+' '+wcWords(name,name.includes('无障碍'))).trim();
 if(w){
  Object.assign(p,{u,v,w,d,fit});
  W.HallKit.fitBooth(o,p);
  p.p=world(h,p.u,p.v);
  o.stands.push(p);obstacle(h,p.u,p.v,p.w,p.d,p)
 }
 if(o&&['biz','creator','show','booth'].includes(k))o.count++;
 return p
}
for(const b of D.places)if(b.width)place(b);
function openAt(o,x,y,r,ignore){
 if(!inside(o.id,x,y,r))return false;
 for(var i=0;i<o.blocks.length;i++){var b=o.blocks[i];if(b[4]!==ignore&&x>b[0]-r&&x<b[2]+r&&y>b[1]-r&&y<b[3]+r)return false}
 return true
}
function approach(o,p){
 var ds=[[0,1],[0,-1],[-1,0],[1,0]],x=p.u,y=p.v;
 var best=null,score=-1000;
 ds.forEach(function(a,j){
  var w=a[0]?p.w:p.d;
  for(var z=0;z<5;z++){
   var off=[0,-.29,.29,-.42,.42][z]*(a[0]?p.d:p.w);
   var sx=x+a[1]*off+a[0]*w*.5,sy=y+a[0]*off+a[1]*w*.5;
   var f=0;
   for(var r=.46;r<5;r+=.3){if(!openAt(o,sx+a[0]*r,sy+a[1]*r,.32,p))break;f=r}
   if(f<1.05||f-.18*j-.4*z<=score)continue;
   score=f-.18*j-.4*z;best=[sx+a[0]*Math.min(f-.25,1.62),sy+a[1]*Math.min(f-.25,1.62)]
  }
 });
 if(!best){best=[x,y];p.indirect=true}
 p.at=world(o.id,best[0],best[1])
}
for(const o of activeHalls)o.stands.forEach(approach.bind(null,o));
var hub=service('hub',0,'center','中央广场',0,0,'圆楼 · 四向步道交会','广场 回廊 餐饮 商场','中心');
// These four names describe the side of the central court, not the venue's outside gates.
var courtGates=W.HallKit.axes.map(function(axis,i){
 var xy=polar(axis.a,49.1),direction=axis.name,code=direction+'口';
 var q=service('court'+i,0,'gate','中央广场'+code,xy[0],xy[1],'玻璃幕墙开口 · 会展'+direction+'步道','中央广场'+direction+'门 圆楼 '+code,code);
 q.axis=axis.a;
 return q
});
for(const b of D.places)if(!b.width)place(b);
['东北','西北','西南','东南'].forEach(function(n,i){
 var a=H[i*2+1].a;
 var title=labels[2*i+1]+' / '+labels[2*i+2];
 var pt=polar(a,144);
 var way=service('way'+i,0,'road',n+'馆间通道',pt[0],pt[1],title+' 馆间','连廊 侧廊 通道 '+title,title);
 way.gates=W.HallKit.sideDoors(a).map(function(axis){return courtGates[W.HallKit.axes.indexOf(axis)]});
 var pos=polar(a,235,-5);
 service('locker'+i,0,'bag','小型寄存柜',pos[0],pos[1],title+' 馆间 · 位置示意',title+' 寄存 自助 储物柜',n)
});
for(const b of D.fixtures){
 const {hall:h,kind:k,name:n,id,accessible}=b;
 if(h&&!H[h].active)continue;
 const wc=k==='wc',out=h===0,code=out?id:labels[h];
 let tag=wc?wcWords(n,accessible):'餐饮 商铺 商业回廊 '+id;
 const match=out&&W.HallKit.byLandmark.get(id);
 if(match)tag+=' '+(match.tags||'')+' '+(match.en||'')+' '+match.area;
 const towards=match&&match.area==='圆楼'&&W.HallKit.wings.find(wing=>Math.cos(match.normal-wing.a)>.9995);
 const q=add({id,h,k,code:out&&wc?'回廊':code,name:n+(accessible?' · 无障碍':''),
   sub:towards?towards.name+'馆间通道对面 · 圆楼':b.sub,p:match?match.at.slice():[b.x,b.y,0],tags:tag});
 if(towards)index['way'+W.HallKit.wings.indexOf(towards)].opposite=q;
 if(!out)[q.u,q.v]=uv(h,q.p)
}
for(const [id,xy] of Object.entries(D.approaches)){
 const p=index[id];if(!p)throw Error('找不到停靠点 '+id);
 p.at=world(p.h,...xy)
}
for(const o of activeHalls){
 const target=E.halls[o.id].anchor;
 if(target){
  if(index[target]?.h!==o.id)throw Error('展馆定位点不在本馆 '+target);
  o.poi.at=index[target].at
 }
}
const main=E.defaultEntry?index[E.defaultEntry]:hub;
if(!main||main!==hub&&main.k!=='entry')throw Error('默认入口无效 '+E.defaultEntry);
const stamps=Object.keys(D.seals).map(k=>{
 if(!index[k])throw Error('集章点不存在 '+k);
 return index[k]
});
var compact=points.filter(function(p){return p.k!=='area'&&p.k!=='row'});
const digits='零一二三四五六七八', formal='〇壹贰叁肆伍陆柒捌', uniqueCode=new Map(), directory=[];
const numbered=new Map(), sku=new Map(), lanes=new Map();
function addCode(map,key,point){
 const list=map.get(key);
 if(!list)map.set(key,[point]);
 else if(!list.includes(point))list.push(point)
}
function unpad(q){return q.replace(/(^|\D)0+(?=\d+$)/,'$1')}
const codeAliases=Object.entries(E.codeAliases||{}).map(([a,b])=>[normalize(a),normalize(b)])
 .sort((a,b)=>b[0].length-a[0].length);
const stampNames=stamps.filter(p=>p.row&&p.k==='booth').map(p=>[normalize(p.seal),p]);
for(const h of activeHalls){
 for(const p of h.lanes){
  const key=digitize(normalize(p.letter));
  addCode(lanes,key,p);
  addCode(lanes,h.id+key,p);
  addCode(lanes,digitize(normalize(p.code)),p)
 }
}

function digitize(s){
 return s.replace(/[零〇一二三四五六七八壹贰叁肆伍陆柒捌]/g,x=>String(Math.max(digits.indexOf(x),formal.indexOf(x))));
}
for(const p of points){
 if(p.k==='row')continue;
 const name=normalize(p.name), code=normalize(p.code);
 // A street range or a link between two halls is one identifier.
 if(['area','food','store','road'].includes(p.k))addCode(uniqueCode,digitize(code),p);
 if(['biz','creator','show','booth'].includes(p.k)){
  for(const key of new Set([code,normalize(p.id)])){
   addCode(sku,key,p);
   if(/\d$/.test(key))addCode(numbered,unpad(key),p)
  }
 }
 if(!p.h&&/^\d/.test(name))addCode(uniqueCode,name,p);
 const fields=[p.name,p.sub,p.tags,p.seal,typeName[p.k]];
 const words=fields.join(' ').toLowerCase().match(/[a-z0-9]+/g)||[];
 directory.push({p,name,code,words,text:fields.map(normalize).join(' ')});
}
function matches(item,term){
 if(item.p.k!=='area'&&item.code.startsWith(term))return true;
 // Short names such as OC and ES are words, even next to Chinese text.
 if(/^[a-z]{1,2}\d*$/.test(term)||term==='cos')return item.words.includes(term);
 return item.text.includes(term);
}
const stampTerms=[...new Set(['集章','打卡',normalize(E.ui.stampLabel)].filter(Boolean))].sort((a,b)=>b.length-a.length);
function stampQuery(q){const text=normalize(q);return stampTerms.find(word=>text.includes(word))}
function search(input,scope){
 let q=normalize(input);
 if(!q)return [];
 const stampOnly=stampQuery(q);
 if(stampOnly){
  const word=stampOnly.endsWith('点')?stampOnly:stampOnly+'点';
  q=q.split(word).join('').split(stampOnly).join('');
 }
 const inScope=p=>!scope||p.h===scope;
 function finish(results){
  if(!stampOnly)return [...new Set(results.filter(inScope))];
  const hits=new Set();
  for(const p of results){
   for(const m of p.members||[p])if(m.seal&&inScope(m))hits.add(m);
  }
  return Array.from(hits);
 }
 if(!q)return stamps.filter(inScope);
 const token=digitize(q),exact=uniqueCode.get(token);
 if(exact?.some(inScope))return finish(exact);
 // 1H and 1H01 name a real row and booth. In 5H or 1H-卫生间, H denotes the hall.
 const hRow=/^[1-8]h(?:排)?\d*号?$/.test(token)&&index['row'+token[0]+'H'];
 const parts=!hRow&&token.match(/^([1-8])(?:\.1(?:号?馆)?|号?馆|h(?!\d))(.*)$/);
 if(parts){
  const h=Number(parts[1]);
  if(!H[h].active||scope&&scope!==h)return [];
  scope=h;
  if(!parts[2])return stampOnly?stamps.filter(inScope):[H[h].poi];
  q=q.slice(q.length-parts[2].length);
 }
 if(/^[1-8]$/.test(digitize(q))){
  const h=+digitize(q);
  if(!H[h].active)return [];
  return stampOnly?stamps.filter(p=>p.h===h&&inScope(p)):finish([H[h].poi]);
 }
 const group=groups[q];
 if(group){
  const source=group.kind==='booth'?Object.values(index):points;
  return finish(source.filter(p=>p.k===group.kind&&p.name===group.name));
 }
 let key=q.replace(/号$/,'');
 for(const [prefix,replacement] of codeAliases){
  if(key.startsWith(prefix)&&/^\d+$/.test(key.slice(prefix.length))){
   key=replacement+key.slice(prefix.length);break;
  }
 }
 // A printed standalone booth and an inferred row may share a code in
 // different halls. Never let a match outside the selected hall shadow it.
 const exactCodes=sku.get(key)?.filter(inScope);
 const coded=exactCodes?.length?exactCodes:numbered.get(unpad(key))?.filter(inScope)||[];
 // Resolve the longest matching printed row prefix. Hall numbers, custom
 // prefixes and a bare row name are registered from the same definition.
 const n=digitize(key).replace(/排(?=\d*号?$)/,'').replace(/号$/,'');
 const header=lanes.get(n);
 if(header?.some(inScope))return finish([...header,...coded]);
 const rows=[];
 const match=n.match(/^(.*?)(\d+)$/);
 if(match){
  for(let cut=n.length-1;cut>=match[1].length;cut--){
   const rowKey=n.slice(0,cut),group=lanes.get(rowKey);
   if(!group)continue;
   for(const lane of group){
    const item=index[lane.code+num(Number(n.slice(cut)))];
    if(item&&item.row===lane.code&&inScope(item))rows.push(item)
   }
   if(rows.length&&(scope||rowKey!==digitize(normalize(group[0].letter))))return finish([...rows,...coded]);
   if(rows.length)break
  }
 }
 if(coded.length)return finish([...rows,...coded]);
 const wc=q.replace('无障碍','').match(/^(男女|男|女)?(?:卫生间|洗手间|厕所|公厕|卫|厕|wc)$/);
 if(wc||q==='无障碍'){
  const sex=wc&&wc[1], accessible=q.includes('无障碍');
  return finish(compact.filter(p=>p.k==='wc'&&(!accessible||p.name.includes('无障碍')||(p.tags||'').includes('无障碍'))&&
   (!sex||(sex==='男女'?p.name.startsWith(sex):(p.tags||'').includes(sex+'卫')))));
 }
 const terms=new Set([q]);
 for(const term of terms)if(Object.hasOwnProperty.call(alias,term))terms.add(normalize(alias[term]));
 const ranked=[[],[],[],[]];
 for(const item of directory){
  const p=item.p;
  if(!inScope(p))continue;
  for(const term of terms){
   if(!matches(item,term))continue;
   const rank=item.name===q||item.code===q?0:p.k==='area'||p.k==='hall'?3:term===q?1:2;
   ranked[rank].push(p);
   break;
  }
 }
 for(const [name,p] of stampNames){
  if(!inScope(p))continue;
  for(const term of terms)if(name.includes(term)){ranked[1].push(p);break}
 }
 return finish(rows.concat(...ranked));
}
// Geometry is shared by the canvas, route obstacles and taps. Prefer the
// actual footprint over a neighbour's tap padding, even for very small booths.
function hitExhibit(hall, [x,y], zoom){
 if(!hall?.active)return null;
 let nearest=null,best=Infinity,balance=Infinity;
 function candidate(p,ax,ay,w,d,margin){
  const dx=Math.abs(x-ax),dy=Math.abs(y-ay);
  const gap=Math.hypot(Math.max(0,dx-w/2),Math.max(0,dy-d/2));
  const score=(x-p.u)**2+(y-p.v)**2;
  if(gap>margin||gap>best||gap===best&&score>=balance)return;
  nearest=p;best=gap;balance=score;
 }
 for(const p of hall.stands)candidate(p,p.u,p.v,p.w,p.d,.65);
 for(const r of hall.racks){
  const along=r.hor?x:y,center=r.hor?r.x:r.y;
  const cross=(r.hor?r.y:r.x)-r.dir*r.offset;
  const margin=Math.max(.35,5/zoom);
  if(Math.abs(along-center)>r.d/2+margin||Math.abs((r.hor?y:x)-cross)>r.depth/2+margin)continue;
  const i=Math.max(0,Math.min(r.items.length-1,Math.floor((along-center+r.d/2)/r.pitch)));
  const p=r.items[i];
  candidate(p,r.hor?p.u:cross,r.hor?cross:p.v,r.hor?r.pitch:r.depth,r.hor?r.depth:r.pitch,margin);
 }
 if(nearest?.row&&zoom*nearest.pitch<11)return hall.lanes.find(r=>r.members.includes(nearest));
 return nearest;
}
function category(k){return typeName[k]||'点位'}
Object.assign(M,{H:H,groups,stampQuery,hitExhibit,activeHalls,courtGates:courtGates,index:index,points:points,compact:compact,stamps:stamps,polar:polar,number:num,distance:distance,world:world,uv:uv,inside:inside,hallAt:hallAt,hallname:hallname,labels:labels,colors:colors,tints:tint,shortNames:shortNames,blurb:blurb,category:category,normalize:normalize,search:search,hub:hub,entry:main});
})(window,window.CPPlan);
