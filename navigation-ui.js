// Small additions to the existing walking card. Changing the distance or
// heading never replaces the scroller, buttons, focused field or map canvas.
(function(W) {
  'use strict';
  function systemLabel(loc){
    if(!loc.mobile)return '选择系统';
    return (loc.mode==='auto'?'自动 · ':'手动 · ')+(loc.ios?'iOS':'安卓');
  }
  function systemButton(loc,open,ico){
    const label=systemLabel(loc);
    return '<button class="systemButton'+(!loc.mobile?' unknown':'')+'" data-act="navSystem" aria-expanded="'+
      open+'" aria-controls="systemPicker" aria-label="手机系统，'+label+'">'+label+ico('right')+'</button>';
  }
  function systemPicker(loc,open=true){
    const status=loc.mobile?systemLabel(loc):'未识别';
    const hint=!loc.mobile?'未能识别手机系统。请手动选择，或直接查看路线。':
      loc.guiding&&loc.mode!=='auto'&&!loc.detected?'恢复自动识别会结束本次导航，保留路线。':
      loc.temporary?'此选择仅在本页生效。':'识别有误时可手动切换。选择只保存在此浏览器。';
    const options=[['auto','自动识别'],['ios','iOS'],['android','安卓']];
    return '<section id="systemPicker" class="systemPicker" aria-label="导航系统设置"'+(open?'':' hidden')+'>'+
      '<div class="systemHeading"><b>手机系统</b><span role="status">'+status+'</span></div>'+
      '<div class="systemChoices" role="group" aria-label="选择手机系统">'+options.map(([id,text])=>
        '<button data-act="chooseSystem" data-id="'+id+'" aria-pressed="'+(loc.mode===id)+'">'+text+'</button>'
      ).join('')+'</div><p>'+hint+'</p></section>';
  }
  const signalNames={normal:'信号正常',weak:'信号弱',none:'无信号',finding:'定位中'};
  function signalName(loc){
    return signalNames[loc.signal]||signalNames.finding;
  }
  function rangeText(loc){
    const t=loc.track;
    if(!t?.p||(t.paused&&!t.holding)||!(t.radius>0))return '';
    const basis=t.holding||t.source==='last'?'上次位置 · ':
      t.source==='steps'&&(t.lost||!loc.hasSignal)?'步行估算 · ':'';
    return basis+'预估范围 '+Math.ceil(t.radius)+' 米';
  }
  function readout(loc){
    const t=loc.track;
    if(loc.guiding)return [signalName(loc),rangeText(loc)].filter(Boolean).join(' · ');
    if(!t.p||t.paused)return (loc.waiting&&!t.p?'定位中，仅本机使用':signalName(loc))+' · 停止定位';
    const place=W.MapCP.nav.location(...t.p);
    const status=loc.compass==='denied'?'朝向未授权':loc.compass==='on'?'等待朝向':'';
    const info=t.source==='gps'&&loc.hasSignal?(directionLabel(loc)||status):'';
    const source=t.source==='last'?'上次定位':t.lastFix?.at===t.measuredAt?'系统定位':'粗略定位';
    return place+' · 预估范围 '+Math.ceil(t.radius)+' 米\n'+(info||source)+' · 停止定位';
  }
  function footer(s,btn,ico){
    const loc=s.loc;
    if(loc?.guiding)return btn('overview','全程','gray')+btn('navCenter',ico('center')+'定位','gray')+
      btn('navStop','结束导航','accent');
    if(!loc?.canGuide)return btn('overview','全程','accent');
    if(loc.arrival)return btn('overview','全程','gray')+btn('navStop','完成','accent');
    return btn('overview','全程','gray')+btn('navStart',ico('go')+(loc.secure?'开始导航':'用 HTTPS 导航'),'accent');
  }

  function update(s) {
    const loc=s.loc,t=loc.track;
    if(!loc.guiding||!t||!t.route)return;
    const status=document.getElementById('navState');
    if(!status)return;
    const r=t.route;
    const set=(el,str)=>{if(el&&el.textContent!==str)el.textContent=str};
    const show=(el,visible)=>{if(el.hidden===visible)el.hidden=!visible};
    const current=r.stops.findIndex((q,i)=>i>0 && q.d>t.progress+1);
    const next=r.stops[current>0?current:r.stops.length-1];
    const paused=(t.paused&&!t.holding)||!t.p;
    const live=!paused&&!t.holding;
    set(status,signalName(loc));
    status.dataset.signal=loc.signal;
    const force=document.querySelector('[data-act="navForce"]');
    force.disabled=!!loc.calibrating;
    force.setAttribute('aria-busy',String(force.disabled));
    const marker=document.getElementById('navNext');
    // The tracker decides when to warn. Keep the status node and its text
    // intact between transitions so position updates don't announce it again.
    show(document.getElementById('navCaution'),!!t.caution);
    show(marker,!paused&&!t.caution);
    set(marker,marker.hidden?'':t.holding?'前往 · '+next.label:
      t.near?'请核对目的地 · '+W.MapCP.nav.title(s.to):
      Math.max(1,Math.round(next.d-t.progress))+' 米后 · '+next.label);
    show(document.querySelector('[data-act="navArrive"]'),live&&!!t.near);
    const left=Math.max(0,r.dist-t.progress);
    set(document.querySelector('#page .summary strong'),live?String(Math.round(left)):'—');
    set(document.querySelector('#page .summary span'),!live?'':t.near?'目的地附近':'约 '+Math.max(1,Math.ceil(left/66))+' 分钟');
    const stops=document.querySelector('#page .steps');
    if(stops)stops.hidden=['restricted','unroutable','outside'].includes(t.reason);
    document.querySelectorAll('#page .stop').forEach((el,i)=>{
      const done=live&&r.stops[i].d<=t.progress;
      el.classList.toggle('passed',done);
      const on=live&&current===i;
      el.classList.toggle('nextStop',on);
      if(on)el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');
    });
  }

  // Only a route hint may use the planned path as its source. In particular
  // this value never enters the tracker, even when no compass is available.
  function ahead(route,progress) {
    if(!route||!Number.isFinite(progress)||route.dist-progress<1.3)return null;
    const from=W.CPTracker.along(route,progress);
    for(const offset of [2.5,1,.5]){
      const to=W.CPTracker.along(route,Math.min(route.dist,progress+offset));
      const dx=to[0]-from[0],dy=to[1]-from[1];
      if(Math.hypot(dx,dy)>.2)return (Math.atan2(dx,-dy)*180/Math.PI+360)%360;
    }
    return null;
  }
  function marker(s) {
    const loc=s.loc,t=loc?.track;
    if(s.trip && !loc?.guiding)return null;
    if(loc?.arrival)return null;
    if(loc?.on){
      if(!t?.p)return null;
      const point=t.p,uncertain=!!(t.paused||t.holding||t.lost||!loc.hasSignal||t.source==='manual');
      const measured=t.headingSource==='course'||t.headingSource==='compass';
      if(!t.paused&&Number.isFinite(t.heading)&&(!t.holding||measured))
        return {point,kind:t.headingSource==='course'?'course':'compass',angle:t.heading,uncertain};
      const angle=!t.paused&&!t.holding&&loc.guiding?ahead(t.route,t.progress):null;
      return {point,kind:angle===null?'fixed':'route',angle,uncertain};
    }
    if(s.mode==='plan'&&s.from?.k==='position'&&s.route?.from===s.from){
      const angle=ahead(s.route,0);
      if(angle!==null)return {point:s.route.points[0],kind:'route',angle,uncertain:false,planned:true};
    }
    return null;
  }
  function directionLabel(loc){
    const m=marker({loc});
    if(!m)return '';
    return {course:'行进方向',compass:'手机朝向',route:'空心箭头指路',fixed:''}[m.kind];
  }
  function draw(c,v,loc,s={loc}){
    const m=marker(s);
    if(!m||!v.visible(m.point,100))return;
    const [x,y]=v.at(m.point),{uncertain,kind,angle}=m;
    const color=uncertain?'#d37616':'#0b80ef',dark=uncertain?'#a54b0d':'#0756b6';
    c.save();c.translate(x,y);
    if(!m.planned){
      c.beginPath();c.arc(0,0,Math.max(12,loc.track.radius*v.k),0,Math.PI*2);
      c.fillStyle=uncertain?'rgba(255,176,55,.10)':'rgba(13,127,245,.085)';
      c.strokeStyle=uncertain?'rgba(188,105,31,.55)':'rgba(13,127,245,.35)';
      c.lineWidth=1.3;if(uncertain)c.setLineDash([4,4]);c.fill();c.stroke();c.setLineDash([]);
    }
    c.lineJoin='round';c.fillStyle=color;c.strokeStyle='#fff';c.lineWidth=3;
    c.shadowColor='rgba(16,60,90,.30)';c.shadowBlur=5;c.shadowOffsetY=2;
    if(kind==='fixed'){
      c.beginPath();c.arc(0,0,8.5,0,Math.PI*2);c.fill();c.stroke();
    }else{
      c.rotate(angle*Math.PI/180+v.r);
      if(m.planned)c.scale(.86,.86);
      // A white keyline separates the arrow from the route in both modes.
      c.beginPath();c.moveTo(0,-18);c.lineTo(13,13);c.lineTo(0,8);c.lineTo(-13,13);c.closePath();
      c.lineWidth=kind==='route'?7:5;c.stroke();
      c.shadowColor='transparent';c.fillStyle=kind==='route'?'#fff':color;c.fill();
      if(kind==='route'){
        c.strokeStyle=color;c.lineWidth=3.3;c.stroke();
      }else{
        c.beginPath();c.moveTo(0,-18);c.lineTo(13,13);c.lineTo(0,8);c.closePath();
        c.fillStyle=dark;c.fill();
      }
    }
    c.restore();
  }

  W.CPNavUI={footer,update,readout,rangeText,directionLabel,draw,marker,systemButton,systemPicker,systemLabel,signalName};
})(window);
