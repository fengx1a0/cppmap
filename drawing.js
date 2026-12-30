(function(M,K){
'use strict';
const edition=window.CPEvent||{},halls=edition.halls||[];
const closedHall=o=>o?.active===false||halls[o?.id]?.active===false;
const exitDoor=id=>M.nav?.exitDoor?.(id);
const radii=new WeakMap();
function hallVisible(v,o){
 if(!o?.center)return false;
 if(!o.poly?.length)return true;
 if(!radii.has(o))radii.set(o,Math.max(...o.poly.map(([x,y])=>M.distance(o.center,M.world(o.id,x,y)))));
 return v.visible(o.center,v.k*radii.get(o)+8)
}
var sin=Math.sin,cos=Math.cos,PI=Math.PI,cache=null,colours=Object.create(null);
function rgb(s){if(typeof s!=='string')return s;if(colours[s])return colours[s];var n=parseInt(s.slice(1),16);return colours[s]=[n>>16,n>>8&255,n&255]}
function shade(c,f){c=rgb(c);return [c[0]*f,c[1]*f,c[2]*f]}
function blend(a,b,t){a=rgb(a);b=rgb(b);return [a[0]*(1-t)+b[0]*t,a[1]*(1-t)+b[1]*t,a[2]*(1-t)+b[2]*t]}
M.kit={blend:blend,shade:shade};
function MapView(x,y,k,r){
 this.x=x||0;this.y=y||0;this.k=k||1;this.r=r||0;
 this.w=this.h=1;this.cx=this.cy=0;this.rescale()
}
MapView.prototype.rescale=function(){this.cr=cos(this.r);this.sr=sin(this.r)};
MapView.prototype.xy=function(x,y){
 var u=(x-this.x)*this.k,v=(y-this.y)*this.k;
 return [this.cx+this.cr*u-this.sr*v,this.cy+this.sr*u+this.cr*v]
};
MapView.prototype.at=function(p){return this.xy(p[0],p[1])};
MapView.prototype.ground=function(x,y){
 var u=(x-this.cx)/this.k,v=(y-this.cy)/this.k;
 return [this.x+u*this.cr+v*this.sr,this.y-u*this.sr+v*this.cr]
};
MapView.prototype.visible=function(p,pad){
 var b=this.at(p),k=pad||0;return b[0]>-k&&b[0]<this.w+k&&b[1]>-k&&b[1]<this.h+k
};
function polygon(c,points){
 c.beginPath();points.forEach(function(p,i){c[i?'lineTo':'moveTo'](p[0],p[1])});c.closePath()
}
function stroke(c,a,b,w,col){
 c.beginPath();c.moveTo(a[0],a[1]);c.lineTo(b[0],b[1]);c.lineWidth=w;c.strokeStyle=col;c.stroke()
}
function rect(c,x,y,w,d,col){c.fillStyle=col;c.fillRect(x-w/2,y-d/2,w,d)}
function floorMask(){
 var area=M.nav.footprint(),res=document.createElement('canvas'),n=area.n;
 res.width=n;res.height=n;
 var c=res.getContext('2d'),z=area.z,fill=c.createImageData(n,n);
 for(var i=0;i<z.length;i++)if(z[i]){
  var j=i*4;fill.data[j]=250;fill.data[j+1]=252;fill.data[j+2]=248;fill.data[j+3]=255
 }
 c.putImageData(fill,0,0);return res
}
// Colour fields are independent of the walkable floor and the route overlay.
// A single run may cross an aisle or change midway down a row.
var eventInk=['','#b5d9e9','#9ac8c9','#e1c9a0','#f1c7ba','#d2d2d2','#f1eec5'];
function districtFloor(c,b,k){
 var data=window.CPPlan?.districts?.[b.id];
 c.fillStyle='#fbfcfa';c.fill();
 if(!data)return;
 c.save();c.clip();
 var overlap=Math.min(.4,.58/k);
 for(var n=0;n<data.length;n+=5){
  c.fillStyle=eventInk[data[n]];
  c.fillRect(data[n+1]/10,data[n+2]/10,(data[n+3]-data[n+1])/10+overlap,(data[n+4]-data[n+2])/10+overlap)
 }
 c.restore()
}
function drawTables(c,r,k){
 const pitch=r.pitch||r.d/Math.max(1,r.items.length),depth=r.depth||pitch,offset=r.dir*(r.offset||0);
 if(Math.max(pitch,depth/2)*k<.9)return;
 const band=Math.min(depth*.3,pitch*.64);
 rect(c,r.hor?r.x:r.x-offset,r.hor?r.y-offset:r.y,r.hor?r.d:depth,r.hor?depth:r.d,'rgba(47,58,53,.12)');
 if(pitch*k<4){
  const ink=Math.min(depth,Math.max(band,1/k));
  rect(c,r.x,r.y,r.hor?r.d:ink,r.hor?ink:r.d,'rgba(53,65,54,.68)');
  return
 }
 const w=r.hor?pitch*.85:band,d=r.hor?band:pitch*.85;
 c.fillStyle='#465348';
 for(const t of r.items)c.fillRect(t.u-w/2,t.v-d/2,w,d)
}
const fills={creator:'#decc9f',booth:'#738875',stamp:'#ffd974',help:'#ff9757',bag:'#d8c9ac',dress:'#d8c9ac'};
function drawExhibitor(c,p,k){
 const gap=.12*Math.min(1,p.w,p.d),w=p.w-gap,d=p.d-gap;
 rect(c,p.u,p.v,w,d,fills[p.k]||'#80aece');
 if(k>1.1&&Math.min(w,d)*k>4){
  c.strokeStyle=p.k==='creator'||p.k==='stamp'?'#917442':p.k==='booth'?'#465348':'#457398';c.lineWidth=Math.min(.28,.95/k);
  c.strokeRect(p.u-w/2,p.v-d/2,w,d)
 }
}
function drawPillars(c,b,k){
 if(k<.8)return;
 b.cols.forEach(function(o){
  var w=Math.max(o[2],3.3/k),halo=Math.min(.22,.82/k);
  rect(c,o[0],o[1],w+halo*2,w+halo*2,'#fffaf5');
  rect(c,o[0],o[1],w,w,'#ed5737')
 })
}

function plan(c,v){
 var k=v.k,lim=Math.sqrt(v.w*v.w+v.h*v.h)/k,dx=v.x,dy=v.y;
 c.save();
 c.fillStyle='#dfebe8';c.fillRect(0,0,v.w,v.h);
 c.translate(v.cx,v.cy);c.rotate(v.r);c.scale(k,k);c.translate(-dx,-dy);
 if(!cache)cache=floorMask();
 c.drawImage(cache,-cache.width/4,-cache.width/4,cache.width/2,cache.width/2);
 c.beginPath();c.arc(0,0,49.75,0,PI*2);c.fillStyle='#faf5e8';c.fill();c.strokeStyle='#d0cfc3';c.lineWidth=.65;c.stroke();
 c.beginPath();c.arc(0,0,36.2,0,PI*2);c.stroke();
 // Solid blocks run right up to each hall and to the courtyard glass.
 // Draw the same footprint at every zoom, even before individual pins appear.
 if(Math.abs(dx)<lim+138&&Math.abs(dy)<lim+138){
  c.save();c.lineJoin='round';c.lineWidth=Math.max(.117,.61/k);
  function mass(points,color){
   polygon(c,points);c.fillStyle=color;c.fill();c.strokeStyle='#899fa8';c.stroke()
  }
  K.cores.forEach(function(q){mass(q.plan,'#a8bbc0')});
  K.diamonds.forEach(function(d){if(d)mass(d.outline,'#a8bbc0')});
  K.retailBays.forEach(function(b){
   var f=b.footprint;
   mass(f,b.kind==='toilet'?'#c6d6e1':b.plain?'#c7d3d6':'#ded9c8');
   if(k>1.68)stroke(c,f[0],f[1],Math.max(.18,1.11/k),b.kind==='toilet'?'#708eac':b.plain?'#8e9e9f':'#ad9262')
  });
  c.restore()
 }
 var G=K.ground.obstacles,detail=k>1.3;
 if(k>.67){
  c.lineCap='round';
  for(var i=0;i<G.length;i++){
   var o=G[i];if(o.hiX<dx-lim||o.hiY<dy-lim||o.loX>dx+lim||o.loY>dy+lim)continue;
   if(o.rect){polygon(c,o.rect);c.fillStyle='#c3d3d5';c.fill()}
   else if(o.r>.24||detail||o.inv<.007)stroke(c,o.a,o.b,Math.max(.85/k,2*o.r),'#a8bdc3')
  }
  c.lineCap='butt'
 }
 for(var h=1;h<M.H.length;h++){
  var b=M.H[h];
  if(!hallVisible(v,b))continue;
  var p=M.world(h,0,0),t=M.tints[h],col=M.colors[h];
  c.save();c.translate(p[0],p[1]);c.rotate(b.a);
  polygon(c,b.poly);
  if(closedHall(b)){
   c.fillStyle='#d4dede';c.fill();c.strokeStyle='#9aadaf';c.lineWidth=Math.max(1/k,.65);c.stroke();c.restore();continue
  }
  const queue=edition.flow?.queues?.includes(h);
  if(queue){
   c.fillStyle='rgb('+blend('#ffffff',t,.26).map(Math.round).join(',')+')';
   if(detail)c.globalAlpha=.47;
   c.fill();c.globalAlpha=1;
   if(!detail)for(const [x,y,w,d] of b.queueRails||[])rect(c,x,y,Math.max(w,1.17),d,t)
  }else districtFloor(c,b,k);
  b.walls.forEach(function(w){stroke(c,w,[w[2],w[3]],Math.max(1.15/k,.65),col)});
  b.racks.forEach(function(r){
   if(!v.visible(M.world(h,r.x,r.y),k*(r.d/2+(r.depth||0)/2+Math.abs(r.offset||0))+3))return;
   drawTables(c,r,k)
  });
  b.stands.forEach(function(f){if(v.visible(f.p,(f.w+f.d)*k/2+1))drawExhibitor(c,f,k)});
  drawPillars(c,b,k);
  for(const [x,y,w,d] of b.partitions)rect(c,x,y,Math.max(.76/k,w),Math.max(.76/k,d),'#809099');
  if(detail){

   const exit=exitDoor(h);
   b.portals.forEach(function(d){
    if(exit&&d.id!==exit.id){
     stroke(c,[d.u-d.du*d.w/2,d.v-d.dv*d.w/2],[d.u+d.du*d.w/2,d.v+d.dv*d.w/2],Math.max(1.2/k,.64),'#ac957e');return
    }
    c.beginPath();c.arc(d.u,d.v,Math.min(1.3,3.4/k),0,PI*2);c.fillStyle=K.westFlow.seam(d)?'#ae8151':d.main?'#1062af':'#198878';c.fill()
   })
  }
  c.restore()
 }
 if(k>.42&&K.westFlow){
  const w=K.westFlow;
  c.save();c.lineCap='round';
  for(let side of [-w.side,w.side]){
   const a=[-w.outer,side],b=[-w.inner,side];
   stroke(c,a,b,Math.max(.85,5/k),'#fff');
   stroke(c,a,b,Math.max(.52,3.2/k),'#1489c9')
  }
  if(w.enabled){
   const a=[w.gate,-w.half],b=[w.gate,w.half],closed=w.closed();
   stroke(c,a,b,Math.max(.86,5/k),'#fff');
   if(!closed)c.setLineDash([5/k,4/k]);
   stroke(c,a,b,Math.max(.56,3.6/k),closed?'#d95532':'#eca419')
  }
  c.restore();
 }
 c.restore()
}
M.MapView=MapView; M.plane=plan;
var pi=Math.PI,ink='#193549',white='#fff',blue='#1775ed',gold='#ffd248',red='#ee5936',green='#008f73';
var font=' "Microsoft YaHei UI","PingFang SC","Microsoft YaHei",sans-serif';
var palette={bag:'#b86e37',dress:'#886083',entry:green,leave:'#476388',gate:'#125953',metro:'#476388',wc:'#4369ad',food:'#b46a2a',store:'#a15b55',medical:'#dc4a42',help:'#bd7630',center:'#1f6071'};
const labels=edition.mapLabels?.length?edition.mapLabels:
 (M.compact||[]).filter(p=>['entry','leave','gate','metro'].includes(p.k)&&!M.courtGates?.includes(p));
const landmarks=new Map(labels.map(q=>[q.id,q]));
const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter():null;
const layouts=new WeakMap();
// Row markers belong at the ends of the actual run. Cache world coordinates,
// not screen positions, so rotation and zoom do not change the chosen row.
function layout(o){
 if(layouts.has(o))return layouts.get(o);
 const prefix=halls[o.id]?.prefix||'',lanes=[];
 for(const p of o.lanes){
  if(!p.members?.length)continue;
  const label=p.letter||(p.code.startsWith(prefix)?p.code.slice(prefix.length):p.code);
  const hor=p.members[0].hor;
  let lo=Infinity,hi=-Infinity,near=Infinity,far=-Infinity;
  for(const t of p.members){
   const along=hor?t.u:t.v,across=hor?t.v:t.u;
   lo=Math.min(lo,along);hi=Math.max(hi,along);
   near=Math.min(near,across);far=Math.max(far,across)
  }
  const center=(near+far)/2,ends=[],gap=3.3+(p.members[0].pitch||1)/2;
  for(const d of [lo-gap,hi+gap]){
   const x=hor?d:center,y=hor?center:d;
   if(!M.inside||M.inside(o.id,x,y))ends.push(M.world(o.id,x,y))
  }
  lanes.push({p,label:label||p.code,ends:ends.length?ends:[p.p]})
 }
 const zones=o.zones.slice().sort((a,b)=>b.members.length-a.members.length);
 const stands=o.stands.slice().sort((a,b)=>b.w*b.d-a.w*a.d);
 const result={lanes,zones,stands};
 layouts.set(o,result);return result
}
function short(p){
 if(p.k==='hall')return M.hallname(p.h);
 if(p.k==='row')return p.code+' 排';
 if(p.k==='creator'||p.k==='booth')return p.code||p.name;
 return p.name||p.code
}
function hexStar(c,x,y,r,cl){
 c.beginPath();
 for(var i=0;i<10;i++){
  var f=i*pi/5-pi/2,l=i%2?r*.5:r;
  c[i?'lineTo':'moveTo'](x+Math.cos(f)*l,y+Math.sin(f)*l)
 }
 c.closePath();c.fillStyle=cl;c.fill()
}
function decorate(c,v,state){
 var k=v.k,w=v.w,h=v.h,screen=state.mobile,small=k<.69,pl=state.route,pick=state.sel,t=state.tab;
 const vw=v.vw||w,vh=v.vh||h,whole=k<1.74&&!(pick?.k==='hall'||pick?.w||pick?.members);
 var active=state.loc&&state.loc.guiding?state.loc.track:null;
 if(active)pl=active.route||(!state.trip&&state.defaultOrigin?state.route:null);
 if(state.loc&&state.loc.arrival)pl=null;
 const trip=state.mode==='plan'&&state.trip?.plan;
 if(trip)pl=trip;
 var boxes=[],hits=[],seen=Object.create(null),boundLeft=Math.max(0,v.cx-vw*.5-14),boundBottom=Math.min(h,v.cy+vh*.5+10),focus=M.hallAt(v.x,v.y);
 c.textAlign='center';c.textBaseline='middle';c.lineJoin='round';c.lineCap='round';
 function size(n,weight){c.font=(weight||650)+' '+n+'px'+font}
 function color(s){c.fillStyle=s}
 function box(x,y,w,h,r){
  var a=x+w,b=y+h;r=Math.min(r,w/2,h/2);
  c.beginPath();c.moveTo(x+r,y);c.lineTo(a-r,y);c.quadraticCurveTo(a,y,a,y+r);c.lineTo(a,b-r);c.quadraticCurveTo(a,b,a-r,b);
  c.lineTo(x+r,b);c.quadraticCurveTo(x,b,x,b-r);c.lineTo(x,y+r);c.quadraticCurveTo(x,y,x+r,y);c.closePath()
 }
 function disk(x,y,r,l){color(l);c.beginPath();c.arc(x,y,r,0,pi*2);c.fill()}
 function tile(x,y,w,h,r,col,shade){
  box(x,y,w,h,r);color(col);
  if(shade){c.shadowColor='rgba(22,48,64,.23)';c.shadowBlur=shade*2;c.shadowOffsetY=shade*.8}
  c.fill();
  if(shade){c.shadowBlur=0;c.shadowOffsetY=0;c.shadowColor='rgba(0,0,0,0)'}
 }
 function mark(x,y,cl,r){disk(x,y,r+1.8,white);disk(x,y,r,cl)}
 // A small screen grid keeps names and background labels off the route
 // without testing every label against each leg of a long itinerary.
 const cols=Math.ceil(w/8),cells=pl&&new Uint8Array(cols*Math.ceil(h/8));
 function outside(a,b){
  return Math.max(a[0],b[0])<0||Math.min(a[0],b[0])>w||Math.max(a[1],b[1])<0||Math.min(a[1],b[1])>boundBottom
 }
 function reserveLine(a,b){
  if(outside(a,b))return;
  const dx=b[0]-a[0],dy=b[1]-a[1],n=Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))/5);
  for(let i=0;i<n;i++){
   const x=a[0]+dx*i/n,y=a[1]+dy*i/n;
   if(x>=0&&x<w&&y>=0&&y<h)cells[Math.floor(y/8)*cols+Math.floor(x/8)]=1
  }
 }
 function crossesLine(x,y,w,h){
  for(let i=Math.max(0,Math.floor(y/8));i<(y+h)/8;i++){
   for(let j=Math.max(0,Math.floor(x/8));j<cols&&j<(x+w)/8;j++)if(cells[i*cols+j])return true
  }
  return false
 }
 function vacant(x,y,w,h,gap,skip){
  for(var j=0;j<boxes.length;j++){
   var b=boxes[j];
   if(b!==skip&&x<b[2]+gap&&x+w>b[0]-gap&&y<b[3]+gap&&y+h>b[1]-gap)return false
  }
  return true
 }
 function register(p,x,y,w,h,priority,gap,action){
  if(p?.h&&closedHall(M.H[p.h]))return false;
  if(!priority&&(x<boundLeft||x+w>v.w||y<0||y+h>boundBottom))return false;
  if(!priority&&!vacant(x,y,w,h,gap||3))return false;
  if(cells&&!priority&&action!=='tripSpot'&&crossesLine(x,y,w,h))return false;
  var q=[x,y,x+w,y+h,p,action];
  boxes.push(q);if(p?.id){hits.push(q);seen[p.id]=1}
  return q
 }
 function text(str,x,y,cl,z){if(z){c.lineWidth=z;c.strokeStyle='rgba(255,255,255,.93)';c.strokeText(str,x,y)}color(cl);c.fillText(str,x,y)}
 function widthOf(str){return Math.ceil(c.measureText(str).width)}
 function fit(str,width,numbered){
  str=String(str||'');
  if(widthOf(str)<=width)return str;
  // Distinguish neighbouring booths even if their common prefix is long.
  let end='…';
  const digits=numbered&&str.match(/\d+$/)?.[0];
  if(digits&&widthOf(end+digits)<=width){
   end+=digits;str=str.slice(0,-digits.length)
  }
  const chars=segmenter?Array.from(segmenter.segment(str),v=>v.segment):Array.from(str);
  let lo=0,hi=chars.length;
  while(hi>lo+1){
   const mid=(lo+hi)>>1;
   if(widthOf(chars.slice(0,mid).join('')+end)<=width)lo=mid;
   else hi=mid
  }
  return chars.slice(0,lo).join('')+end
 }
 function pos(p){return v.at(p)}
 const marker=(!trip||state.loc?.guiding)&&window.CPNavUI?.marker(state);
 if(marker){
  const [x,y]=pos(marker.point);
  register(null,x-21,y-21,42,42,true);
 }
 function tag(p,txt,options){
  var o=options||{};
  if(!p||!txt||seen[p.id]||!v.visible(p.p,0))return;
  var a=pos(p.p,o.z),x=Math.round(a[0]),y=Math.round(a[1])-(o.shift||0),n=o.size||12,l=o.cl||ink;
  size(n,o.bold||700);
  const max=Math.min(vw*.75,(o.max||10)*n);
  let width=widthOf(txt);
  if(width>max){txt=fit(txt,max,txt===p.code);width=widthOf(txt)}
  width+=(o.plain?2:14)+(o.star?16:0);
  const height=n+(o.plain?3:10);
  var left=Math.round(x-width*.5),top=Math.round(y-height*.5);
  if(!register(p,left,top,width,height,o.force,o.gap))return;
  if(!o.plain)tile(left,top,width,height,o.r||7,o.bg||white,o.shadow===0?0:2);
  if(o.star)hexStar(c,left+12,y,7.3,'#d5831f');
  text(txt,x+(o.star?8:0),y+.75,l,o.plain?3:0)
 }
 function hall(h){
  const o=M.H[h];
  if(!o)return;
  const closed=closedHall(o),q=closed?null:o.poi,at=q?.p||o.center,cfg=halls[h]||{};
  if(!at||seen[q?.id]||!v.visible(at,0))return;
  const [x,y]=pos(at).map(Math.round),num=cfg.label||M.labels[h]||String(h);
  const name=closed?'未开放':cfg.badge||cfg.shortName||q?.name;
  const accent=closed?'#d4dede':M.tints[h],cl=closed?'#53686b':ink;
  if(k>=.77&&name&&name!==num&&name!==num+' 馆'){
   size(16,800);
   const code=fit(num,64),side=Math.max(38,widthOf(code)+10);
   size(13,700);
   const label=fit(name,Math.min(112,Math.max(55,k*88)));
   const W=side+Math.max(46,widthOf(label)+14)+3,D=34,l=Math.round(x-W/2),u=y-D/2-6;
   if(register(q,l,u,W,D,false,1)){
    tile(l,u,W,D,10,white,closed?1:3.3);tile(l+3,u+3,side,D-6,8,accent);
    size(16,800);text(code,l+3+side/2,u+D/2+.5,cl);
    size(13,700);text(label,l+(W+side+3)/2,u+D/2+.5,cl);
    if(k>=.94&&!closed){color(white);c.beginPath();c.moveTo(x-6,u+D-1);c.lineTo(x,u+D+5);c.lineTo(x+6,u+D-1);c.fill()}
    return
   }
  }
  const mini=k<.46;
  size(mini?13:15,800);
  const code=fit(num,Math.max(26,Math.min(64,k*93)));
  const W=Math.max(mini?34:41,widthOf(code)+9,closed?42:0),D=(mini?24:29)+(closed?11:0);
  const l=Math.round(x-W/2),u=Math.round(y-D/2)-3;
  if(!register(q,l,u,W,D,false,1))return;
  tile(l,u,W,D,8,white,closed?1:3);tile(l+2,u+2,W-4,D-4,7,accent);
  text(code,x,u+D/2+(closed?-5:.5),cl);
  if(closed){size(10,650);text(name,x,u+D-9,cl)}
 }
 function pin(p,at,cl,txt,action,subtitle,below){
  var a=pos(at,0),x=Math.round(a[0]),y=Math.round(a[1]),sz=screen?13:14;
  if(x<boundLeft-65||y<-35||x>w+65||y>h+65)return;
  const left=boundLeft+4,right=w-(screen?54:65),max=Math.max(42,Math.min(right-left,(screen?13:18)*sz+24));
  size(sz,750);
  const title=fit(txt,max-24,p?.code&&txt.endsWith(p.code));
  var W=Math.max(41,widthOf(title)+24),H=subtitle?46:30;
  if(subtitle){size(11,600);subtitle=fit(subtitle,max-18);W=Math.max(W,widthOf(subtitle)+18)}
  var isOrigin=marker?.planned&&action==='from',gap=isOrigin?24:14;
  const l=Math.max(left,Math.min(right-W,Math.round(x-W/2))),mid=l+W/2;
  const bottom=Math.min(boundBottom,state.mapBottom||h),aboveY=y-gap-H,belowY=y+gap;
  let bot=aboveY<0||below&&belowY+H<=bottom;
  if(!vacant(l,bot?belowY:aboveY,W,H,2)&&aboveY>=0&&belowY+H<=bottom)bot=!bot;
  const top=Math.max(0,Math.min(bottom-H,bot?belowY:aboveY));
  if(!register(p,l,top,W,H,true,0,action))return;
  if(!isOrigin){
   register(null,x-9,y-9,18,18,true);
   disk(x,y,10,'rgba(29,71,107,.16)');mark(x,y,cl,5.3);
   c.strokeStyle=cl;c.lineWidth=2.5;c.beginPath();c.moveTo(x,y);c.lineTo(Math.max(l+7,Math.min(l+W-7,x)),bot?top:top+H);c.stroke();
  }
  tile(l,top,W,H,10,cl,4);
  var tx=cl===gold?ink:white;
  size(sz,750);text(title,mid,top+15.5,tx);
  if(subtitle){size(11,600);text(subtitle,mid,top+32,cl===gold?'#634c03':'#f4fcfa')}
 }
 function stroke(points,width,col){
  c.beginPath();points.forEach(function(a,i){c[i?'lineTo':'moveTo'](a[0],a[1])});
  c.lineWidth=width;c.strokeStyle=col;c.stroke()
 }
 function routeLabel(p){
  if(p.k==='position')return p.name.startsWith('原定位点')?'原定位点':'当前位置';
  if(p.k==='wc'||p.k==='help'||p.k==='bag'){
   const place=p.h?M.labels[p.h]:p.code;
   return place+' '+(p.k==='wc'?p.name.split(' · ')[0]:p.name);
  }
  if(['store','food','show','biz'].includes(p.k))return p.code+' '+p.name;
  return short(p);
 }
 function routeLine(route,track,fromLeg=0,future=false){
  const path=[],th=k<1.4?5.3:k<5?6.5:8;
  if(fromLeg){
   for(let i=fromLeg;i<route.legs.length;i++){
    const points=route.legs[i].points;
    for(let j=i===fromLeg?0:1;j<points.length;j++)path.push(pos(points[j]))
   }
  }else for(const p of route.points)path.push(pos(p));
  if(path.length<2)return path;
  // Each leg joins the next at the same walkable point. Stroke the full
  // polyline at once so casing and arrows don't restart at every booth.
  c.beginPath();
  path.forEach((p,i)=>{
   c[i?'lineTo':'moveTo'](p[0],p[1]);
   if(cells&&i)reserveLine(path[i-1],p)
  });
  function paint(width,col){c.lineWidth=width;c.strokeStyle=col;c.stroke()}
  if(future){paint(th+1,white);paint(th-2,'#74adf3');return path}
  paint(th+5,'rgba(37,86,113,.21)');paint(th+3.4,white);paint(th,blue);
  if(track&&track.p&&track.progress>0){
   const passed=path.filter((_,i)=>route.lens[i]<=track.progress);
   passed.push(pos(track.p));stroke(passed,th,'#77a1ad');
  }
  var carry=29;
  for(var n=1;n<path.length;n++){
   var a=path[n-1],b=path[n],len=M.distance(a,b);
   if(!len)continue;
   if(cells&&outside(a,b)){carry=((carry-len)%48+48)%48;continue}
   var dx=(b[0]-a[0])/len,dy=(b[1]-a[1])/len;
   for(;carry<len;carry+=48){
    var x=a[0]+carry*dx,y=a[1]+carry*dy;
    if(x<0||x>w||y<0||y>h)continue;
    stroke([[x-2*dx-1.95*dy,y-2*dy+1.95*dx],[x+1.3*dx,y+1.3*dy],[x-2*dx+1.95*dy,y-2*dy-1.95*dx]],1.5,white)
   }
   carry-=len
  }
  return path
 }
 function drawRoute(route){
  var path=routeLine(route,active),close=M.distance(path[0],path[path.length-1])<150;
  if(!active||!active.p)pin(route.from,route.points[0],green,close?'起':'起 · '+routeLabel(route.from),'from',null,true);
  pin(route.to,route.points[route.points.length-1],red,close?'终':'终 · '+routeLabel(route.to),'to');
  routeSteps(route)
 }
 function routeSteps(route){
  route.stops.slice(1,-1).forEach(function(s){
   var a=pos(s.p,.2);mark(a[0],a[1],blue,2.4);
   if(k<1.45||s.kind!=='door')return;
   tag({id:'',p:s.p},s.label+(s.main?' · 主门':''),{size:12,shift:18,cl:'#175aaf'})
  })
 }
 function drawTrip(){
  const {order,legs=[]}=trip,last=order.length-1;
  const arrived=state.loc?.arrival,guiding=!arrived&&state.loc?.guiding;
  const current=arrived?last:guiding?state.trip.index||0:0;
  const focused=state.trip.focus?order.findIndex(p=>p.id===state.trip.focus):-1;
  const reference=guiding&&state.trip.fallback?.route;
  const live=guiding&&!blocked&&active?.route;
  if(!arrived){
   // A live approach replaces only the leg into the current stop. While
   // waiting for a fix, keep the original plan, never invent an approach.
   const start=live||blocked?current:Math.max(0,current-1);
   if(start<legs.length)routeLine(trip,null,start,!!live||!!reference||blocked);
   if(live)routeLine(live,active)
   else if(reference){
    routeLine(reference,null);
    pin(reference.from,reference.points[0],green,'默认 · '+short(reference.from),'from',null,true);
   }
  }
  const badges=[],compact=order.length>12&&k<5;
  const right=w-(screen?54:62),bottom=Math.min(boundBottom,state.mapBottom||h)-3;
  const top=Math.max(3,v.cy-vh/2),left=boundLeft+4;
  const offsets=[[0,0],[0,-1],[0,1],[-1,0],[1,0],[-1,-1],[1,-1],[-1,1],[1,1]];
  function place(i){
   const p=order[i],[x,y]=pos(p.at);
   if(seen[p.id])return;
   seen[p.id]=1;
   if(x<boundLeft||x>right+24||y<top-24||y>bottom+8)return;
   const past=i<current,chosen=i===focused,main=i===current||chosen,number=String(i+1);
   const cl=past?'#718c99':arrived?green:guiding?(i===current?red:blue):i===0?green:i===last?red:blue;
   const H=main?30:compact||past?22:26,W=Math.max(H,number.length*8+10);
   const shift=marker&&main?40:Math.max(H+3,30);
   for(const [dx,dy] of offsets){
    const l=Math.round(Math.max(left,Math.min(right-W,x-W/2+dx*Math.max(shift,W+3))));
    const t=Math.round(Math.max(top,Math.min(bottom-H,y-H/2+dy*shift)));
    const rect=register(p,l,t,W,H,false,2,'tripSpot');
    if(rect){
     badges.push({rect,x,y,cx:l+W/2,cy:t+H/2,H,cl,number,main,past,chosen});
     return
    }
    if(!main&&compact&&(past||badges.length>12))break
   }
  }
  // Keep the current destination and end visible in crowded rows. Reserve
  // numbers before adding any names, then let the regular map labels fit.
  place(current);
  if(focused>=0)place(focused);
  if(current!==last)place(last);
  for(let i=current+1;i<last;i++)place(i);
  for(let i=current-1;i>=0;i--)place(i);
  if(live||reference)routeSteps(live||reference);
  for(const {x,y,cx,cy,H,cl} of badges){
   if(Math.hypot(cx-x,cy-y)<=H/2)continue;
   stroke([[x,y],[cx,cy]],4,white);stroke([[x,y],[cx,cy]],2,cl);mark(x,y,cl,3)
  }
  for(const {rect,cx,cy,H,cl,number,main,past,chosen} of badges){
   const radius=(rect[2]-rect[0])/2;
   let title='',labelX;
   if(main||!past&&!compact){
    size(12,700);
    title=(arrived&&!past?'到达 · ':'')+fit(short(rect[4]),screen?84:144);
    const extra=widthOf(title)+12;
    for(const side of [1,-1]){
     const l=side===1?rect[0]:rect[0]-extra,r=side===1?rect[2]+extra:rect[2];
     if(l<left||r>right||!vacant(l,rect[1],r-l,H,3,rect)||crossesLine(side===1?rect[2]:l,rect[1],extra,H))continue;
     rect[0]=l;rect[2]=r;labelX=(l+r)/2+side*radius;
     break
    }
   }
   const [l,t,r]=rect;
   if(chosen)tile(l-2,t-2,r-l+4,H+4,H/2+2,gold,2.5);
   tile(l,t,r-l,H,H/2,white,chosen?0:2.2);
   tile(cx-radius+2,t+2,2*radius-4,H-4,H/2,cl);
   size(H===22?11:main?15:13,800);text(number,cx,cy+.7,white);
   if(labelX!==undefined){size(12,700);text(title,labelX,cy+.6,ink)}
  }
 }
 const blocked=active&&!(state.defaultOrigin&&!active.route)&&['restricted','unroutable','outside'].includes(active.reason);
 if(trip)drawTrip();
 else if(pl&&!blocked)drawRoute(pl);
 if(!pl&&state.mode==='plan'&&state.to&&!state.loc?.arrival)pin(state.to,state.to.at,red,'终 · '+routeLabel(state.to),'to');
 if(!trip&&state.loc?.arrival&&state.to)pin(state.to,state.to.at,green,'到达 · '+short(state.to),'to');
 if(!pl&&pick&&pick.k!=='hall'){
  if(pick.members){
   pick.members.forEach(function(it){var a=pos(it.p,1);disk(a[0],a[1],Math.max(2.7,k*(it.pitch||1)*.42),'rgba(255,128,0,.87)')})
  }
  var main=short(pick),sub='';
  if(pick.k==='area'||pick.k==='biz'||pick.k==='show')sub=pick.code;
  if(pick.k==='booth')sub=pick.name;
  pin(pick,pick.p,gold,main,'select',sub);
  if(pick.k==='booth'&&k>6){
   var pp=pos(pick.at,.25);mark(pp[0],pp[1],ink,3.3)
  }
 }
 const west=K?.westFlow;
 if(k>1.65&&west?.enabled){
  const [x,y]=v.xy(west.gate-8,0),closed=west.closed(),msg=closed?'西步道已封闭':west.time+' 封闭';
  size(11,700);
  const W=Math.max(88,widthOf(msg)+12);
  if(register(null,x-W/2,y-10,W,20,false)){
   tile(x-W/2,y-10,W,20,3,closed?'#ae3925':'#ffd15c');
   text(msg,x,y+.5,closed?white:ink)
  }
 }
 function themed(arr,kind){
  arr.forEach(function(p){
   if(!p||seen[p.id]||!v.visible(p.p,5))return;
   var a=pos(p.p,1.1),cl=kind==='service'?palette[p.k]||ink:'#d0831d';
   if(k<1.7&&arr.length>12){if(register(p,a[0]-5,a[1]-5,10,10,false,1))mark(a[0],a[1],cl,4)}
   else tag(p,short(p),{size:12,star:kind!=='service',cl:kind==='service'?cl:ink,bg:kind==='service'?white:'#fff1c2',max:8,z:1.3})
  })
 }
 if(!pl&&!pick&&state.featured)themed(state.featured,t);
 const count=M.H.length-1;
 if(whole){
  for(let i=1;i<=count;i++)if(!closedHall(M.H[i]))hall(i);
  tag(M.hub,small?halls[0]?.shortName||'广场':M.hub?.name,{cl:white,bg:'#284b5c',size:small?11:13,r:18});
  for(const q of labels){
   const p=M.index[q.id];
   if(!p||q.overview===false||seen[p.id]||!v.visible(p.p))continue;
   const txt=q.text||short(p),n=small?10.5:12;
   if(!q.line||small){tag(p,txt,{plain:true,size:n,cl:'#48616c'});continue}
   const [x,y]=pos(p.p).map(Math.round);
   size(n,650);
   const line=fit(q.line,48),name=fit(txt,100);
   const badge=Math.max(17,widthOf(line)+7),W=badge+widthOf(name)+12,l=x-W/2;
   if(!register(p,l,y-11,W,22,false,2))continue;
   tile(l+2,y-9,badge,18,5,q.lineColor||'#476388');
   text(line,l+2+badge/2,y+1,white);
   text(name,x+(badge+6)/2,y+.8,'#48616c',3.3)
  }
  for(let i=1;i<=count;i++)if(closedHall(M.H[i]))hall(i);
  return hits
 }
 if(k<4.4||!focus){
  tag(M.hub,M.hub?.name,{cl:white,bg:'#244757',r:18});
  for(let i=1;i<=count;i++)if(i!==focus)hall(i)
 }
 if(k>=1.78){
  for(const p of M.courtGates||[])tag(p,p.code,{size:11,cl:'#125953',plain:true,bold:780,gap:4})
 }
 // Unattached stamp points have no table or exhibitor outline to identify them.
 for(const p of M.stamps||[]){
  if(p.k!=='stamp'||seen[p.id]||!v.visible(p.p))continue;
  tag(p,short(p),{size:12,star:true,bg:'#fff1c2',max:8});
  const [x,y]=pos(p.p);
  if(!seen[p.id]&&register(p,x-6,y-6,12,12,false,1))hexStar(c,x,y,6,'#d5831f')
 }
 if(!pl||k>4){
  for(const p of M.compact||[]){
   if(k<=2.3&&!(pick?.k==='hall'&&p.h===pick.h))continue;
   if(!palette[p.k]||p.k==='food'||p.k==='store'||p.k==='wc'&&k<4.5||p.k==='center')continue;
   tag(p,landmarks.get(p.id)?.text||p.name.split(' · ')[0],{cl:palette[p.k],size:12,max:7})
  }
 }
 for(let m=0;m<count;m++){
  const hId=((focus||1)+m-1)%count+1,o=M.H[hId];
  if(!hallVisible(v,o))continue;
  if(closedHall(o)){if(hId===focus||k>=4.4)hall(hId);continue}
  const {lanes,zones,stands}=layout(o);
  if((k>=1.75||pick?.k==='hall'&&pick.h===hId)&&k<10){
   const D=k>=3?22:18;
   for(const {p,label,ends} of lanes){
    if(seen[p.id])continue;
    size(k>=3?12:11,750);
    const txt=fit(label,D*3),W=Math.max(D,widthOf(txt)+6);
    for(const end of ends){
     const [x,y]=pos(end),l=x-W/2,t=y-D/2;
     if(!register(p,l,t,W,D,false,1))continue;
     tile(l,t,W,D,6,'#34546b');text(txt,x,y+.6,white);break
    }
   }
  }
  // A hall may mix short tables with wide booths. Switch from zone names
  // to individual numbers when each run reaches a readable screen pitch.
  const tmp=[],named=new Set();
  for(const r of o.racks){
   if(k*(r.pitch||1)<8||!v.visible(M.world(hId,r.x,r.y),k*(r.d*.5+4)))continue;
   for(const p of r.items)if(!seen[p.id]&&v.visible(p.p))tmp.push(p)
  }
  tmp.sort((a,b)=>Math.abs(a.no%5)-Math.abs(b.no%5));
  for(const p of tmp){
   const step=k*(p.pitch||1);
   tag(p,p.code,{size:step>19?12:11,cl:ink,bg:'#fff6d7',gap:step>15?3:8})
  }
  for(const p of zones){
   const step=k*(p.members[Math.floor(p.members.length/2)]?.pitch||1);
   if(step>=8||p.members.length<6&&step<4)continue;
   const parts=p.name.split('·'),label=parts[step>=3.35?parts.length-1:0].trim();
   if(named.has(label))continue;
   tag(p,label,{size:k>3?12:11,plain:true,cl:'#183247',max:k<3?7:12,gap:k>4?8:11});
   if(seen[p.id])named.add(label)
  }
  // On sparse layouts small, freestanding booths can carry a label even
  // before zooming in. Keep the overview light in dense exhibitor halls.
  const crowded=stands.length*72*34>vw*vh/4;
  for(const p of stands){
   if(palette[p.k]||p.k==='stamp'||seen[p.id]||!v.visible(p.p))continue;
   const span=k*Math.sqrt(p.w*p.d);
   if(span<12&&k<5&&crowded)continue;
   const title=(p.name||'').split('·')[0].trim();
   const code=p.code||title;
   const compact=p.k==='creator'||p.k==='booth'||k>=5&&k<9||span<17;
   let name=compact?code:title||code;
   if(title&&title!==code&&k>=9&&(!compact||span>=56))name=code+' '+title;
   tag(p,name,{size:k>7?12:11,plain:k<5,max:k<4?6:12,cl:'#223d54'})
  }
  if(k>3.6&&k<17){
   const exit=exitDoor(hId);
   for(const d of o.portals){
    if(exit&&d.id!==exit.id)continue;
    const [x,y]=pos(M.world(hId,d.u,d.v)),num=d.id?M.number(d.id):'门';
    size(10,700);
    const W=Math.max(16,widthOf(num)+4);
    if(!register(null,x-W/2,y-7,W,14,false))continue;
    tile(x-W/2,y-7,W,14,4,d.main?'#1062af':'#3d9180');text(num,x,y+.5,white)
   }
  }
 }
 for(const p of M.compact||[]){
  if(p.k==='road')tag(p,p.sub||p.name,{plain:true,cl:'#4b737a',size:12});
  if(k>2.6&&(p.k==='food'||p.k==='store'))tag(p,p.name,{cl:palette[p.k],size:12,plain:k<4.3,max:7})
 }
 return hits
}
M.decorate=decorate;
})(window.MapCP,window.HallKit);
