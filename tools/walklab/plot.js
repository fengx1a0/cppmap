// 在白色卡片上按实际米数画轨迹。离开前台及长时间无读数时不连线。
(function(W) {
  'use strict';
  const colors={start:'#098872',turn:'#f56b43',end:'#112f43'};
  function draw(canvas,run,direction) {
    const w=canvas.clientWidth, h=canvas.clientHeight;
    const ratio=Math.min(2,W.devicePixelRatio||1);
    if(w<=64||h<=55)return;
    const ctx=canvas.getContext('2d');
    if(!ctx)return;
    if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){
      canvas.width=Math.round(w*ratio); canvas.height=Math.round(h*ratio);
    }
    ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);
    const points=[],marks=[];
    let pen=null,back=false,walking=false,left=0,right=0,top=0,bottom=0;
    for(const e of run.events){
      if(e.type==='hide'||e.type==='show')pen=null;
      if(e.type==='mark'){
        if(pen&&e.t-pen.t<4000)marks.push({...pen,id:e.id});
        if(e.id==='turn')back=true;
        walking=true;
      }
      if(e.type!=='fix')continue;
      const p={x:e.x,y:e.y,t:e.t-e.age,accuracy:e.accuracy,
        prev:pen&&e.t-e.age-pen.t<=8500?pen:null,color:!walking?'#8d9da3':back?'#058c77':'#2874d3'};
      left=Math.min(p.x,left);right=Math.max(p.x,right);
      bottom=Math.min(p.y,bottom);top=Math.max(p.y,top);
      points.push(p);pen=p;
    }
    ctx.font='bold 12px -apple-system, sans-serif';
    ctx.fillStyle='#496a72';
    ctx.fillText('N ↑',w-35,19);
    if(!points.length){
      ctx.textAlign='center';ctx.fillText('收到定位后显示相对轨迹',w/2,h/2);ctx.textAlign='start';return;
    }
    const k=Math.min((w-64)/Math.max(12,right-left),(h-55)/Math.max(12,top-bottom));
    const X=p=>w/2+(p.x-(right+left)/2)*k,Y=p=>h/2-(p.y-(top+bottom)/2)*k;
    const units=[1,2,5,10,20,50,100,200,500,1000,2000,5000,10000,20000,50000];
    const m=units.find(n=>n*k>=23)||50000;
    function line(x,y,u,v,color,width=1){
      ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.stroke();
    }
    for(let i=w/2%(m*k);i<w;i+=m*k)line(i,0,i,h,'#dbe9e4');
    for(let i=h/2%(m*k);i<h;i+=m*k)line(0,i,w,i,'#dbe9e4');
    function dot(p,r,fill,stroke,width=1.6){
      ctx.beginPath();ctx.arc(X(p),Y(p),r,0,Math.PI*2);
      ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();
    }
    const last=points.at(-1);
    dot(last,Math.min(k*last.accuracy,Math.hypot(w,h)+1),'#2577cf17','#2777cd40');
    ctx.lineCap='round';
    for(const p of points){
      if(p.prev){
        ctx.setLineDash(p.color==='#058c77'?[4,3]:[]);
        line(X(p.prev),Y(p.prev),X(p),Y(p),p.color,3);
      }else dot(p,2,p.color,'#fff');
    }
    ctx.setLineDash([]);
    for(const p of marks)dot(p,5,colors[p.id],'#fff',2);
    if(pen&&Number.isFinite(direction)){
      ctx.save();ctx.translate(X(last),Y(last));ctx.rotate(direction*Math.PI/180);
      ctx.beginPath();ctx.moveTo(0,-13);ctx.lineTo(9,10);ctx.lineTo(0,6);ctx.lineTo(-9,10);ctx.closePath();
      ctx.fillStyle='#2377de';ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='#fff';ctx.stroke();ctx.restore();
    }else dot(last,4,'#2377de','#fff',2);
    line(12,h-11,12+m*k,h-11,'#385765',2);
    ctx.fillStyle='#385765';ctx.fillText(m+' m',12,h-17);
  }
  W.drawWalk=draw;
})(window);
