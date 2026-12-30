(function(W,D){
  'use strict';
  const $=id=>D.getElementById(id);
  const put=(id,value)=>{ if($(id).textContent!==String(value)) $(id).textContent=value; };
  const show=(id,on)=>$(id).hidden=!on;
  const note=message=>{show('notice',!!message);put('notice',message||'')};
  const key='aislemap.walklab.v1', limit=20*60000;
  const signalNames={normal:'信号正常',weak:'信号弱',none:'无信号',finding:'定位中'};
  const labels={ios:'iPhone / iPad',android:'Android'};
  let firstStill,stillPoints;
  let run,output,busy=false,paused=false,stage,zero,interval,wake,epoch=0,latest,readyAt;
  let steps,meters,count,lastFlush,lastSave,lastPlot,lastFix,angle,hasFrames,initialized,sessionMode;
  const session=W.WalkSensors.create(record);
  const time=ms=>[Math.floor(ms/60000),Math.floor(ms/1000)%60].map(n=>String(n).padStart(2,'0')).join(':');
  const elapsed=()=>run.duration=Math.min(limit,Math.max(run.duration,Date.now()-zero));
  function record(e){
    if(!busy||run.events.length>=50000)return;
    const event={type:e.type,t:elapsed(),...e};
    run.events.push(event);
    if(e.type==='fix'){
      count++;lastFix=event;
      if(stage==='still'){firstStill??=event.t-event.age;stillPoints++}
    }
    if(e.type==='motion') hasFrames=true;
    if(e.type==='step'&&stage!=='still'){steps++;meters+=e.meters}
  }
  function save(){
    try { W.localStorage.setItem(key,JSON.stringify(run)); }
    catch(_){note('本机存储不可用，结束后请直接导出，暂时不要刷新。')}
  }
  function explain(){
    const mode=$('mode').value,distance=Number($('distance').value);
    show('distanceLabel',mode!=='free');
    for(const id of ['pathBack','back'])show(id,mode==='return');
    put('target',mode==='return'?'折返点':'终点');
    put('total',mode==='free'?'自由行走':'共 '+distance*(mode==='return'?2:1)+' 米');
    const text=mode==='return'?'走到折返点打一次点，转身原路返回，在同一个起点结束。':
      mode==='straight'?'直走到已量好的终点，停稳后点「到达终点」。':
      '可在附近自由走动，结束后查看轨迹。未量距离，本轮不计算距离误差。';
    put('guide','先在起点静置至少 15 秒，再点「出发」。'+text);
    const os=$('system').value==='auto'?session.detected:$('system').value;
    put('systemText',(labels[os]||'未识别系统，请在下方选择')+' · 请允许精确位置与运动访问。');
  }
  function setup(){
    show('setup',true);
    for(const id of ['live','trace','report']) show(id,false);
    put('badge','测试版');
    if(!session.detected)$('systemOptions').open=true;
    show('previous',!!output);
    explain();W.scrollTo(0,0);
  }
  async function lock(){
    const id=++epoch;
    try{
      const token=await W.navigator.wakeLock?.request('screen');
      if(!token)return;
      if(epoch!==id||!busy||paused){await token.release();return}
      wake=token;
    }catch(_){}
  }
  function release(final){
    clearInterval(interval);
    session.stop(final);
    epoch++;
    if(wake){wake.release().catch(()=>{});wake=null}
  }
  function start(fresh){
    if((fresh&&busy)||(!fresh&&(!busy||!paused))||D.hidden)return;
    if(fresh){
      if(!W.isSecureContext){note('请用 Safari 通过 HTTPS 打开走测页。');return}
      zero=Date.now();
      run={mode:$('mode').value,distance:$('mode').value==='free'?null:Number($('distance').value),duration:0,events:[]};
      sessionMode=$('system').value;
      stage='still';steps=meters=count=0;busy=true;output=null;
      put('summary','');note('');
    }else if(elapsed()>=limit){finish('已到 20 分钟上限。');return}
    else record({type:'show'});
    paused=false;hasFrames=false;firstStill=null;stillPoints=0;
    latest=lastFix=angle=null;
    lastFlush=lastSave=elapsed();lastPlot=-1000;
    readyAt=run.duration+15000;
    if(!session.begin(fresh,sessionMode)){
      release(true);
      busy=false;
      if(!fresh)renderReport();
      note('无法启动。请在 Safari 中通过 HTTPS 打开，确认允许访问位置或运动数据。');return;
    }
    lock();
    show('setup',false);show('report',false);show('live',true);show('trace',true);
    show('paused',false);show('mark',true);show('force',true);show('calibration',false);
    put('badge','采集中');put('finish','提前结束');
    put('legend',(run.mode==='return'?'蓝色为去程，绿色为回程。':'蓝色为本次行走。')+'浅色圈表示最近一次系统自报的定位范围。');
    tick();interval=setInterval(tick,250);save();W.scrollTo(0,0);
  }
  function tick(){
    if(!busy||paused)return;
    const t=elapsed();
    if(t>=limit||run.events.length>=49000){finish('已到本轮采集上限。');return}
    if(t-lastFlush>=1000){session.flush();lastFlush=t}
    latest=session.read();
    if(t-lastSave>=4000){save();lastSave=t}
    put('time',time(t));
    const delay=stage==='still'?Math.max(0,Math.ceil((readyAt-t)/1000)):0;
    $('mark').disabled=!!delay;
    const back=stage==='back',turn=stage==='out'&&run.mode==='return';
    if(stage==='still'){
      put('stage',delay?'在起点静置':'准备出发');
      put('instruction',delay?'站在起点不动，手机顶部朝向前方。请保持本页亮屏。':
        !lastFix?'尚未收到新定位。可继续等，或出发只测步数。':
        stillPoints<5||lastFix.t-lastFix.age-firstStill<12000?'静置采样不足，建议多等几秒。现在也可出发测步数。':
        '可以先点「强制校准」。等结果出现后，点「出发」再迈步。');
      put('mark',delay?'静置中 · '+delay+' 秒':'出发');
    }else{
      put('stage',back?'原路返回':turn?'前往折返点':run.mode==='free'?'自由步行':'前往终点');
      put('instruction',back?'沿原路返回，在最初站立的位置停稳，等约 3 秒再结束。':
        turn?'直行 '+run.distance+' 米，站稳约 3 秒。先打点，再转身。':'自然步行，停稳约 3 秒再结束。');
      put('mark',back?'回到起点':turn?'到折返点':run.mode==='free'?'结束步行':'到达终点');
    }
    put('steps',hasFrames||steps?steps:'—');
    put('meters',hasFrames||steps?meters.toFixed(1)+' m':'—');
    put('count',count);
    put('signal',signalNames[latest.signal]||'无信号');$('signal').dataset.signal=latest.signal||'none';
    const stale=lastFix&&t-lastFix.t+lastFix.age>8500;
    put('radius',lastFix?(stale?'上次半径 ':'自报半径 ')+lastFix.accuracy.toFixed(1)+' 米':latest.denied?'定位未授权':'等待定位');
    const motion=latest.motion?'运动正常':latest.motionDenied?'运动未授权':'等待运动数据';
    const heading=latest.kind==='course'?'移动方向':latest.kind==='compass'?'罗盘方向':'等待方向';
    put('sensors',motion+' · '+heading+(latest.outside?' · 请在起点附近走测':latest.denied?' · 仅测运动':''));
    angle=latest.angle;
    put('direction',angle==null?'暂无方向':heading+' '+Math.round(angle)%360+'°');
    $('force').disabled=!!latest.calibrating;
    put('force',latest.calibrating?'校准中…':'强制校准');
    if(t-lastPlot>=500){W.drawWalk($('plot'),run,angle);lastPlot=t}
  }
  function mark(){
    if(!busy||paused||$('mark').disabled)return;
    if(elapsed()>=limit){finish('已到 20 分钟上限。');return}
    session.flush();lastFlush=run.duration;
    const id=stage==='still'?'start':stage==='out'&&run.mode==='return'?'turn':'end';
    record({type:'mark',id});
    if(id==='end')return finish();
    stage=id==='start'?'out':'back';show('calibration',false);
    tick();save();
  }
  function pause(){
    if(!busy||paused)return;
    release(false);record({type:'hide'});paused=true;save();
    put('badge','已暂停');put('stage','采集中断');put('instruction','回到刚才停下的位置再继续。');
    show('paused',true);show('mark',false);show('force',false);show('calibration',false);
    put('signal','已暂停');$('signal').dataset.signal='none';put('sensors','后台时段不计算步数和距离。');
    put('finish','结束并查看现有数据');
  }
  function finish(message){
    if(!busy)return;
    release(true);elapsed();busy=false;paused=false;
    if(message)note(message);
    save();renderReport();
  }
  function renderReport(){
    const stats=W.WalkStats.analyze(run);
    let replay;
    try {
      if(!initialized){W.MapCP.nav.init();initialized=true}
      replay=W.WalkReplay.compare(run);
    }catch(_){replay={ok:false,text:'本轮未能完成回放，可导出文件后复算。'}}
    output={schema:key,version:'__VERSION__',run,stats,replay};
    const diagnostics=[];
    if(run.events.some(e=>e.type==='error'&&e.code==='denied'))diagnostics.push('定位权限曾被拒绝。');
    if(!stats.motionFrames)diagnostics.push('没有收到运动数据。');
    if(!stats.headings)diagnostics.push('没有可用的步行方向。');
    else if(!run.events.some(e=>e.type==='heading'&&e.kind==='compass'))
      diagnostics.push('仅观察到移动方向，未取得独立罗盘方向。');
    const marks=run.events.filter(e=>e.type==='mark').map(e=>({start:'出发',turn:'折返',end:'结束'}[e.id])+' '+time(e.t));
    const annotation=[marks.join(' · '),diagnostics.join('')].filter(Boolean).join('\n');
    put('badge','已停止');put('result','本轮结果');
    put('status',!stats.complete?'未走完':stats.interrupted?'有中断':'已走完');
    put('summary',[W.WalkStats.summary(run,stats),annotation,'断讯对照\n'+replay.text].filter(Boolean).join('\n\n'));
    put('copyStatus','可直接把文件发给分析者，或复制下方摘要。');
    show('live',false);show('setup',false);show('report',true);show('trace',stats.totalFixes>0);
    put('direction','北向上');
    put('legend',(run.mode==='return'?'蓝色去程，绿色回程。':'蓝色为行走轨迹。')+'灰色为静置，圆圈为末次自报范围。');
    if(stats.totalFixes)W.drawWalk($('plot'),run,null);
    W.scrollTo(0,0);
  }
  async function copy(){
    if(!output)return;
    try{
      await W.navigator.clipboard.writeText($('summary').textContent);
      put('copyStatus','摘要已复制，可直接粘贴。');
    }catch(_){
      const range=D.createRange(),sel=W.getSelection();range.selectNodeContents($('summary'));
      sel?.removeAllRanges();sel?.addRange(range);
      put('copyStatus','已选中摘要，请长按文字复制。');
    }
  }
  function download(){
    if(!output)return;
    const blob=new Blob([JSON.stringify(output)],{type:'application/json'});
    const a=D.createElement('a');
    a.download='aislemap-walk-'+run.mode+'-'+run.duration+'ms.json';
    a.href=URL.createObjectURL(blob);D.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    put('copyStatus','在 Safari 的下载项目或“文件”里查找 JSON。也可复制摘要。');
  }
  function clear(){
    if(busy)return;
    note('');
    try{W.localStorage.removeItem(key)}catch(_){note('浏览器暂不允许删除本地存储。')}
    output=run=lastFix=latest=null;put('summary','');
    $('plot').width=1;setup();
  }
  function force(){
    if(!busy||paused||latest?.calibrating)return;
    $('force').disabled=true;put('force','校准中…');show('calibration',false);
    session.force(ok=>{
      if(!busy||paused)return;
      put('calibration',ok?'校准成功':'校准失败');show('calibration',true);tick();save();
    });
  }
  $('start').onclick=()=>start(true);
  $('mark').onclick=mark;$('resume').onclick=()=>start(false);
  $('finish').onclick=()=>finish();$('force').onclick=force;
  $('copy').onclick=copy;$('export').onclick=download;$('clear').onclick=clear;
  $('previous').onclick=()=>{note('');renderReport()};
  $('again').onclick=()=>{note('开始下一轮会覆盖上一轮，请先导出要保留的记录。');setup()};
  for(const id of ['system','mode','distance']) $(id).onchange=explain;
  D.addEventListener('visibilitychange',()=>{if(D.hidden)pause()});
  W.addEventListener('pagehide',pause);
  // Safari 返回页面时会恢复下拉框的值。同步提示，避免沿用自动识别的旧文案。
  W.addEventListener('pageshow',()=>{
    if(!busy&&!$('setup').hidden) W.requestAnimationFrame(explain);
  });
  W.addEventListener('resize',()=>{if(run&&!$('trace').hidden)W.drawWalk($('plot'),run,busy&&!paused?angle:null)});
  setup();
  try{
    const saved=W.localStorage.getItem(key);
    if(saved){
      run=JSON.parse(saved);
      renderReport();
      note('已恢复本机的上次记录。重新加载后不会自动采集。');
    }
  }catch(_){note('本机没有可恢复的记录。可直接开始新一轮。')}
})(window,document);
