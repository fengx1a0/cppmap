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
  function estimating(loc){
    const t=loc.track;
    return t?.source==='steps'&&!t.paused&&(!loc.hasSignal||t.lost);
  }
  const sourceText = state => {
    const t=state.track;
    if(state.arrival)return '已到目的地附近';
    if(!t)return '';
    if(t.paused)return t.reason==='outside'?'场馆范围外':'等待校准';
    if(t.source==='steps')return estimating(state)?'步行估算':'定位与计步';
    if(t.source==='manual')return '手动起点';
    if(t.source==='last')return '上次定位';
    if(t.source==='gps')return t.lastFix?.at===t.measuredAt?'系统定位':'粗略定位';
    if(state.denied)return '未允许定位';
    if(state.geoMissing)return '定位不可用';
    if(t.reason==='weak')return '定位误差较大';
    return state.waiting?'定位中':'定位信号弱';
  };

  function currentText(s) {
    const loc=s.loc,t=loc.track;
    if(loc.arrival)return '已结束导航，请核对现场标识。';
    if(t.reason==='restricted')return '目前位置受单向通行限制，请重新选起点。';
    if(t.reason==='unroutable')return '当前位置无法接入通道，请重新选起点。';
    if(t.reason==='outside')return s.from?.k==='position'?'定位超出馆内地图，请按眼前的地点校准。':'定位超出馆内地图。已到所选起点时可手动确认。';
    if(t.reason==='direction')return '手机朝向与路线不符，已暂停估算。请确认位置。';
    if(t.paused)return '位置已过期或累计误差较大，请重新定位或按地点校准。';
    if(estimating(loc)){
      const basis=t.uncertain?'按步数沿蓝线估算':'按步数和朝向估算';
      const cause=loc.denied?'定位未授权':loc.geoMissing?'浏览器未提供定位':
        t.reason==='anchorMismatch'?'定位与校准点不符':
        t.reason==='offMapEstimate'?'定位超出地图':t.reason==='jump'?'定位跳动较大':'暂无可靠定位';
      const hint=t.near?'请核对目的地附近的摊号或门牌。':t.reason==='reverse'?'请核对前进方向。':
        loc.noMotionData||loc.motion!=='on'?'计步已中断，请重试或校准。':
        t.uncertain?'转弯时请核对位置。':loc.denied||loc.geoMissing?'可按馆门校准。':'定位恢复后自动校正。';
      return cause+'，'+basis+'。'+hint;
    }
    if(t.reason==='jump')return '定位跳动较大，正在核对下一次读数。';
    if(t.reason==='anchorMismatch')return '定位与刚确认的位置相差较大，暂用校准点。请核对现场标识。';
    if(t.near)return '可能已在目的地附近，请核对摊号或门牌。';
    const canStep=loc.motion==='on'&&!loc.noMotionData;
    if(loc.denied&&!t.p){
      if(canStep)return '定位未授权。若已在所选起点，可确认后按步数估算。';
      return loc.android?'请开启手机定位，在系统和浏览器中允许此网站使用精确位置。':'请在 Safari 设置中允许此网站使用定位。';
    }
    if(loc.geoMissing&&!t.p)return canStep?'浏览器未提供定位。请确认起点或按身边地点校准。':'浏览器未提供定位，仍可查看步行路线和门号。';
    if(t.reason==='weak'&&!t.p)return '定位误差较大，请检查是否允许精确位置，或按身边地点校准。';
    if(loc.noMotionData)return loc.android?'未收到运动数据。请检查运动传感器权限，点「重试」。':'未收到运动数据，无法按步数更新。请保持页面在前台，或检查 Safari 权限。';
    if(loc.motion==='unsupported'||loc.motion==='unavailable')return '此浏览器暂时无法计步。可按系统位置或身边地点确认进度。';
    if(loc.motion==='denied')return loc.denied||loc.geoMissing?'没有定位或计步数据，请按现场地点和门号校准。':'仅使用系统定位。未允许运动访问，失去信号时不推算。';
    if(t.reason==='offMapEstimate')return '系统位置超出地图，保留手动校准，按步数估算。请核对现场标识。';
    if(t.source==='steps'){
      if(t.reason==='reverse')return '检测到反向行走，请核对前进方向。';
      return '正结合定位和步数更新位置，请核对现场标识。';
    }
    if(t.source==='manual')return canStep?'已确认起点，开始走动后按步数估算。':'已标记起点，等待系统定位。';
    if(t.source==='last')return '上次的可靠位置。等待新读数，可能与实际位置有偏差。';
    if(!t.p)return loc.waiting?'允许定位和运动访问。已在所选起点时，可手动确认。':'暂未定位。到达所选起点后可手动确认。';
    if(!loc.guiding)return '再次点定位按钮可停止。';
    return '位置为估计值，摊号与通行请以现场为准。';
  }
  function summary(state,includeBasis=true){
    const t=state.track;
    const label=sourceText(state);
    if(!t?.p||state.arrival)return label;
    const basis=includeBasis&&estimating(state)?(t.uncertain?' · 手机步数':' · 手机步数和朝向'):'';
    const direction=directionLabel(state);
    return label+basis+' · 约 '+Math.ceil(t.radius)+' 米范围'+(direction?' · '+direction:'');
  }
  function readout(loc){
    const t=loc.track;
    if(loc.guiding)return '正在导航 · '+summary(loc);
    if(!t.p||t.paused)return (loc.waiting&&!t.p?'定位中，仅本机使用':sourceText(loc))+' · 停止定位';
    const place=W.MapCP.nav.location(...t.p);
    const status=loc.compass==='denied'?'朝向未授权':loc.compass==='on'?'等待朝向':'';
    const info=t.source==='gps'&&loc.hasSignal?(directionLabel(loc)||status):'';
    return place+' · 约'+Math.ceil(t.radius)+'米\n'+(info||sourceText(loc))+' · 停止定位';
  }
  function panel(s,btn){
    const loc=s.loc;
    if(!loc?.guiding)return '';
    return '<div id="navBox" class="navBox">'+
      '<div class="navCaption"><b id="navQuality" role="status"></b><button class="mini" data-act="navRetry" hidden>重试</button></div>'+
      '<p id="navHint"></p><div id="navActions">'+
      (s.from.k==='position'?'':btn('navAnchor','我在起点 · '+W.MapCP.ui.esc(W.MapCP.nav.title(s.from)),'mini'))+
      btn('navPick','按地点校准','mini')+
      btn('navArrive','确认到达','mini')+
      '</div></div>';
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
    const box=document.getElementById('navBox');
    if(!box)return;
    const r=t.route;
    const set=(el,str)=>{if(el&&el.textContent!==str)el.textContent=str};
    const status=document.getElementById('navState');
    const current=r.stops.findIndex((q,i)=>i>0 && q.d>t.progress+1);
    const next=r.stops[current>0?current:r.stops.length-1];
    const paused=t.paused||!t.p;
    set(status,sourceText(loc));
    set(document.getElementById('navQuality'),summary(loc,false));
    set(document.getElementById('navHint'),currentText(s));
    const marker=document.getElementById('navNext');
    set(marker, paused?'':t.near?'请核对目的地 · '+W.MapCP.nav.title(s.to):
      Math.max(1,Math.round(next.d-t.progress))+' 米后 · '+next.label);
    marker.hidden=paused;
    box.classList.toggle('weak',!loc.hasSignal||t.lost||paused);
    box.querySelector('[data-act="navRetry"]').hidden=!(loc.denied||loc.motion==='denied'||loc.motion==='unavailable'||loc.noMotionData||
      !loc.geoMissing&&(t.paused||(!loc.waiting&&!loc.hasSignal)));
    const anchor=box.querySelector('[data-act="navAnchor"]'),arrive=box.querySelector('[data-act="navArrive"]');
    if(anchor)anchor.hidden=(['manual','steps'].includes(t.source)&&!t.paused)||t.near||(!t.paused&&t.p&&loc.hasSignal&&t.source!=='last');
    arrive.hidden=!t.near;
    const left=Math.max(0,r.dist-t.progress);
    set(document.querySelector('#page .summary strong'),paused?'—':String(Math.round(left)));
    set(document.querySelector('#page .summary span'),paused?'等待定位':t.near?'目的地附近':'约 '+Math.max(1,Math.ceil(left/66))+' 分钟');
    const stops=document.querySelector('#page .steps');
    if(stops)stops.hidden=['restricted','unroutable','outside'].includes(t.reason);
    document.querySelectorAll('#page .stop').forEach((el,i)=>{
      const done=!paused&&r.stops[i].d<=t.progress;
      el.classList.toggle('passed',done);
      const on=!paused&&current===i;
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
    if(loc?.arrival||s.calibrating)return null;
    if(loc?.on){
      if(!t?.p)return null;
      const point=t.p,uncertain=!!(t.paused||t.lost||!loc.hasSignal||t.source==='manual');
      if(!t.paused&&Number.isFinite(t.heading))
        return {point,kind:t.headingSource==='course'?'course':'compass',angle:t.heading,uncertain};
      const angle=!t.paused&&loc.guiding?ahead(t.route,t.progress):null;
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

  W.CPNavUI={panel,footer,update,summary,currentText,readout,draw,marker,systemButton,systemPicker,systemLabel};
})(window);
