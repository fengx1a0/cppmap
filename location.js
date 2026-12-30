// Foreground use only. Position data never enters the wish
// journal, service worker, URL or backend. No sensor access on page load.
(function(W){
  'use strict';
  // Privacy browsers can hide individual fields or throw on property access.
  // A mobile hint alone doesn't identify an OS. Never fingerprint the device.
  function read(object,field){
    try{return object?.[field]}catch(_){return undefined}
  }
  function detect(nav){
    const text=value=>typeof value==='string'?value:'';
    const ua=text(read(nav,'userAgent')),platform=text(read(nav,'platform'));
    const hint=text(read(read(nav,'userAgentData'),'platform'));
    const ios=/\b(iPhone|iPod|iPad)\b/i.test(ua)||/^(iPhone|iPod|iPad|iOS)$/i.test(platform)||
      /^(iOS|iPadOS)$/i.test(hint)||(platform==='MacIntel'&&read(nav,'maxTouchPoints')>1);
    const android=/\b(Android|Adr)\b/i.test(ua)||/^Android$/i.test(hint)||/^Android$/i.test(platform);
    return ios===android?'':ios?'ios':'android';
  }
  // The OS preference follows the device. A remembered position belongs
  // only to the current event and browser tab.
  const systemKey='cpmap.nav.system.v1';
  const fixKey='cpmap.'+(W.CPEvent?.id??'CP33').toLowerCase()+'.lastfix.1';
  const refreshEvery=3000;
  const originTimeout=8000;
  const calibrationTimeout=5000;
  const watchGrace=240;
  const freshFor=8500;
  const known=id=>id==='ios'||id==='android';
  const refused=e=>e?.code===1||e?.name==='NotAllowedError'||e?.name==='SecurityError';
  // Some WebKit providers supply epoch microseconds. Convert only values
  // near this epoch, leaving the tracker's age and ordering checks intact.
  function reading(result,now){
    if(Number.isFinite(result?.timestamp)&&Math.abs(result.timestamp/1000-now)<86400000){
      return {coords:result.coords,timestamp:result.timestamp/1000};
    }
    return result;
  }
  function create(M,K,update) {
    const nav=W.navigator,doc=W.document,geo=W.CPGeo;
    let mode='auto',detected=detect(nav);
    try{
      const saved=W.localStorage.getItem(systemKey);
      if(known(saved))mode=saved;
    }catch(_){}
    const secure=read(W,'isSecureContext')===true;
    const upgrade=!secure&&W.location?.protocol==='http:';
    const motionEvents=!!read(W,'DeviceMotionEvent')||'ondevicemotion' in W;
    const orientationEvents=!!read(W,'DeviceOrientationEvent')||'ondeviceorientation' in W||
      'ondeviceorientationabsolute' in W;
    const view={secure,upgrade,geoMissing:!('geolocation' in nav),temporary:false,
      get mode(){return mode},
      get detected(){return detected},
      get system(){return mode==='auto'?detected:mode},
      get ios(){return this.system==='ios'},
      get android(){return this.system==='android'},
      get mobile(){return !!this.system},
      get accelerometer(){return this.android&&typeof read(W,'Accelerometer')==='function'},
      get canGuide(){return this.mobile&&(upgrade||secure&&(!this.geoMissing||motionEvents||this.accelerometer))},
      get calibrating(){return !!calibration},
      get signal(){
        if(!this.on||suspended||this.denied||this.geoMissing)return 'none';
        if(this.waiting)return 'finding';
        if(Date.now()-signalAt>freshFor)return 'none';
        if(level==='normal'&&(this.track.paused||this.track.lost))return 'none';
        return level;
      },
      on:false,guiding:false,follow:false,motion:'off',compass:'off',canOrient:orientationEvents,
      track:null,denied:false,waiting:false,hasSignal:false,arrival:false};
    // A later conflicting report invalidates reuse as a current origin,
    // while navigation may still display the previous fix as "last".
    let pageFix,reusable=false,originRequest=null;
    // A wish-list walk starts with a destination only. Build the approach
    // from a fresh observation, never from the route preview or session.
    let pendingDestination=null,deferredRoute=false;
    let tracker,detector,direction,watch=null,loop=null,session=0,watchEpoch=0;
    let replyAt=0,signalAt=0,requestedAt=0,hiddenAt=0,failedAt=0;
    let lastDraw=0,headingAt=0,displayed=null,screenAngle=null;
    let suspended=false,geoDenied=false,motionAt=0;
    let calibration=null,level='none',liveFix=null;
    let sampleReady=false,singleOnly=false,pendingSample=null,nextFixAt=0;
    let motionEpoch=0,sensor=null,useSensor=false;
    function selectSystem(id,{temporary=false}={}){
      if(!known(id)&&id!=='auto')return false;
      const previous=view.system;
      if(id==='auto')detected=detect(nav);
      mode=id;
      view.temporary=temporary;
      if(!temporary){
        try{
          const store=W.localStorage;
          if(id==='auto')store.removeItem(systemKey);
          else store.setItem(systemKey,id);
          view.temporary=store.getItem(systemKey)!==(id==='auto'?null:id);
        }catch(_){view.temporary=true}
      }
      if(previous===view.system||!view.on)return true;
      if(!view.mobile||!view.canGuide){
        stop({quiet:true,forget:true});
        return true;
      }
      if(!view.guiding){
        motionEpoch++;stopSensors();view.orientation=false;view.compass='off';
      }else{
        // Retain the existing watch and route progress. Don't request any
        // permission here or attach a late grant from the previous mode.
        motionEpoch++;stopSensors();
        useSensor=false;
        if(view.motion==='asking')view.motion='unavailable';
        if(!motionEvents&&view.motion!=='denied'){
          view.motion=view.accelerometer?'unavailable':'unsupported';
        }
        view.noMotionData=false;
        listenMotion();listenOrientation();
      }
      return true;
    }
    function remembered(){
      try{
        // A newly acquired fix also works when session storage is disabled.
        // An explicit null prevents a failed removal from reviving a denied fix.
        const fix=pageFix===undefined?JSON.parse(W.sessionStorage.getItem(fixKey)):pageFix;
        if(fix && !tracker.restore(fix,Date.now()))keep(null);
      }catch(_){}
    }
    function keep(fix){
      pageFix=fix?{...fix,p:fix.p.slice()}:null;
      reusable=!!pageFix;
      try{
        if(fix)W.sessionStorage.setItem(fixKey,JSON.stringify(fix));
        else W.sessionStorage.removeItem(fixKey);
      }catch(_){}
    }
    function originPoint(fix){
      const p=fix.p.slice(),zone=K.zoneAt(...p);
      return {k:'position',name:'当前位置 · '+M.nav.location(...p),p,at:p,
        h:zone>0&&zone<9?zone:0,measuredAt:fix.at,accuracy:fix.accuracy};
    }
    // This independent tracker may reject an impossible first jump. Its
    // old position is never rendered, used as a route origin or persisted.
    function continuityCheck(now){
      if(!pageFix || now-pageFix.at>45000)return null;
      const probe=W.CPTracker.create(M,K,geo);
      return probe.restore(pageFix,now)?probe:null;
    }
    function cancelOrigin(){
      const request=originRequest;
      if(!request)return;
      originRequest=null;
      clearTimeout(request.timer);
      if(request.watch!=null){
        try{request.api.clearWatch(request.watch)}catch(_){}
      }
    }
    // Planning runs only long enough to get one trustworthy location. Never
    // restore a prior page's session fix as a person's current location.
    function findOrigin(callback,{refresh=false}={}){
      if(view.on)stop({quiet:true});
      else cancelOrigin();
      if(doc.hidden)return callback(null,'hidden');
      if(!secure)return callback(null,upgrade?'upgrade':'unavailable');
      if(!refresh&&geoDenied)return callback(null,'denied');
      const started=Date.now();
      if(!refresh&&reusable&&pageFix.at<=started&&started-pageFix.at<=freshFor){
        return callback(originPoint(pageFix),'');
      }
      const probe=continuityCheck(started)||W.CPTracker.create(M,K,geo);
      const request=originRequest={finish};
      let watching=false,reason='timeout';
      function finish(error,fix){
        if(originRequest!==request)return;
        cancelOrigin();
        if(error==='denied')geoDenied=view.denied=true;
        if(fix||error==='denied')keep(fix||null);
        else if(error!=='hidden')reusable=false;
        callback(fix?originPoint(fix):null,error);
      }
      function failed(error){
        finish(refused(error)?'denied':error?.code===3?reason:'unavailable');
      }
      function receive(result){
        if(originRequest!==request)return;
        if(doc.hidden)return finish('hidden');
        geoDenied=view.denied=false;
        reusable=false;
        const time=Date.now();
        // A delayed timer and a provider callback may both be queued.
        if(time-started>=originTimeout)return finish(reason);
        const sample=reading(result,time);
        if(refresh&&sample?.timestamp<started){
          if(!watching)finish('weak');
          return;
        }
        // Do not let a coarse first reading become the tracker's anchor.
        if(sample?.coords?.accuracy<=15&&probe.fix(sample,time)&&probe.state.lastFix){
          return finish('',probe.state.lastFix);
        }
        reason=probe.state.reason==='outside'?'outside':'weak';
        if(!watching)finish(reason);
      }
      try{
        const api=request.api=nav.geolocation;
        watching=typeof api?.watchPosition==='function'&&typeof api.clearWatch==='function';
        view.geoMissing=!watching&&typeof api?.getCurrentPosition!=='function';
        if(view.geoMissing)return finish('missing');
        // A permission prompt can outlast the provider's own timeout.
        request.timer=setTimeout(()=>finish(reason),originTimeout);
        const options={enableHighAccuracy:true,maximumAge:0,timeout:originTimeout};
        if(!watching)return api.getCurrentPosition(receive,failed,options);
        const id=api.watchPosition(receive,failed,options);
        // A provider may have called back before returning the watch ID.
        if(originRequest===request)request.watch=id;
        else api.clearWatch(id);
      }catch(error){failed(error)}
    }
    function clearWatch(){
      watchEpoch++;
      liveFix=null;
      sampleReady=singleOnly=false;pendingSample=null;
      W.removeEventListener('online',online);
      if(watch!=null){
        try{nav.geolocation.clearWatch(watch)}catch(_){}
        watch=null;
      }
    }
    function resetDirection(){
      direction?.reset();
      detector?.reset();
      headingAt=lastDraw=0;displayed=screenAngle=null;
      if(view.track){view.track.heading=null;view.track.headingSource=null}
    }
    function stopSensors(){
      W.removeEventListener('deviceorientation',orientation);
      W.removeEventListener('deviceorientationabsolute',orientation);
      W.removeEventListener('devicemotion',motion);
      if(sensor){
        const old=sensor;sensor=null;
        old.onreading=old.onerror=null;
        try{old.stop()}catch(_){}
      }
      tracker?.breakSequence?.();
      resetDirection();
    }
    function release(){
      cancelCalibration();
      clearWatch();clearInterval(loop);loop=null;
      stopSensors();
    }
    function stop({arrived=false,quiet=false,forget=false}={}){
      cancelOrigin();
      pendingDestination=null;deferredRoute=false;
      session++;release();suspended=false;
      view.on=view.guiding=view.follow=view.waiting=false;
      view.compass='off';view.orientation=false;
      view.arrival=arrived;
      if(view.track)view.track.running=false;
      if(!arrived)view.track=tracker=null;
      if(forget)keep(null);
      if(!quiet)update(arrived?'arrive':'stop');
    }
    function refresh(what){
      if(!view.on||suspended)return;
      if(view.track.paused && view.track.reason!=='direction')resetDirection();
      if(view.track.arrived){stop({arrived:true});return}
      update(what);
    }
    // The tracker also runs standalone in the route replay. In the live
    // controller a single resolver owns the displayed bearing, even on a
    // rejected step. Updating the needle alone must not reflow the card.
    function resolveDirection(now,notify=false){
      const t=view.track;
      if(!t?.p||t.paused)return;
      const sample=detector.heading(now);
      let next=direction.read(now,sample,detector.still(now));
      if(next)headingAt=now;
      // Bridge a few low-quality frames while turning. Do not prolong a
      // missing or invalid compass, or pass this display hold to the tracker.
      else if(displayed?.kind==='compass'&&sample.heading!=null&&
          now>=headingAt&&now-headingAt<380)next=displayed;
      const changed=next?.kind!==displayed?.kind;
      const move=next&&displayed&&Math.abs((next.angle-displayed.angle+540)%360-180)>2;
      if(changed||move||!notify)displayed=next;
      t.heading=displayed?.angle??null;
      t.headingSource=displayed?.kind??null;
      if(notify&&(changed||move))refresh(changed?'quality':'heading');
    }
    function signal(result,forced=false){
      const now=Date.now(),t=view.track,old=t.lastFix,route=t.route;
      result=reading(result,now);
      const request=calibration;
      const still=view.guiding&&detector.still(now);
      if(pendingDestination && (!(result?.timestamp>=requestedAt) || !(result?.coords?.accuracy<=15) ||
         (pendingDestination.check && !pendingDestination.check.fix(result,now,still)))){
        if(request && forced)return request.fail();
        if(!request){
          const outside=pendingDestination.check?.state.reason==='outside';
          tracker.lose(outside?'outside':'weak');
          view.hasSignal=view.waiting=reusable=false;
          signalAt=now;level=outside?'none':'weak';refresh('quality');
        }
        return;
      }
      if(request){
        if(now-request.started>=calibrationTimeout)return request.fail();
        if(!Number.isFinite(result?.timestamp)||result.timestamp<request.started){
          if(forced)request.fail();
          return;
        }
        // A position outside the walkable area would pause the live tracker
        // or replace the last fix before discovering an unreachable route.
        const probe=W.CPTracker.create(M,K,geo);
        probe.useRoute(route,now);
        const accepted=probe.fix(result,now);
        if(probe.state.paused||(!accepted&&probe.state.reason!=='weak'))return request.fail();
      }
      if(tracker.fix(result,now,still)){
        if(pendingDestination){
          const {place,preference,onOrigin}=pendingDestination;
          const origin=originPoint(t.lastFix);
          pendingDestination=null;
          if(onOrigin){
            // The first stop is not fixed. Let the wish planner choose it
            // before displaying a leg or enabling an arrival confirmation.
            onOrigin(origin);
          }else{
            const approach=M.nav.route(origin,place,preference);
            if(!approach){
              tracker.pause(M.nav.restricted(origin,place)?'restricted':'unroutable');
              view.hasSignal=view.waiting=reusable=false;
              if(request)request.fail();
              refresh('route');return;
            }
            tracker.useRoute(approach,now);
            // Allow confirmation even if the first stop is already here.
            t.near=!t.paused && approach.dist<=6 && M.nav.validLeg(origin.at,place.at) &&
              M.nav.straight(origin.at,place.at,.18);
          }
        }
        failedAt=0;signalAt=Math.min(result.timestamp,now);view.waiting=false;view.hasSignal=true;
        liveFix=view.guiding?result:null;
        level=t.paused?'none':result.coords.accuracy<=15?'normal':'weak';
        nextFixAt=Math.max(nextFixAt,signalAt+refreshEvery);
        if(pendingSample)pendingSample.superseded=true;
        if(t.lastFix && t.lastFix!==old)keep(t.lastFix);
        else reusable=false;
        const stride=tracker.takeStride();
        if(stride)detector.calibrate(stride);
        direction.fix(result,now,detector.heading(now),still);
        resolveDirection(now);
        const change=route!==t.route?'route':'fix';
        if(request)return request.finish(!t.paused,change);
        refresh(change);
      }else if(t.reason){
        direction.reset();resolveDirection(now);
        reusable=false;view.hasSignal=false;view.waiting=false;
        level=t.reason==='weak'||t.reason==='jump'?'weak':'none';
        if(level==='weak'&&Number.isFinite(result?.timestamp))signalAt=Math.min(result.timestamp,now);
        if(forced)return request.finish(false);
        refresh('quality');
      }else if(forced)request.fail();
    }
    function denied(){
      const request=calibration;
      cancelCalibration();
      geoDenied=view.denied=true;view.waiting=view.hasSignal=false;
      level='none';
      clearWatch();keep(null);
      tracker.revoke();resetDirection();
      if(!view.guiding){stop({quiet:true});update('denied');return}
      refresh('route');
      request?.callback(false);
    }
    // A watch may stay silent on a stationary phone. One uncached request
    // also serves as the independent second reading needed near the goal.
    // getCurrentPosition cannot be cancelled, so release invalidates its token.
    function sample(force=false){
      if(!view.on||(!view.guiding&&!singleOnly)||suspended||doc.hidden||!sampleReady||geoDenied||pendingSample||calibration)return;
      const now=Date.now();
      if(now<nextFixAt&&(!force||view.hasSignal))return;
      nextFixAt=now+(view.guiding?refreshEvery:12000);
      const token={superseded:false};
      pendingSample=token;
      function failed(e){
        if(pendingSample!==token)return;
        pendingSample=null;
        if(refused(e))return denied();
        // An older timeout must not undo a fix delivered by the watch.
        if(token.superseded||(!view.hasSignal&&!view.waiting))return;
        reusable=view.waiting=view.hasSignal=false;
        level='none';
        tracker.lose(e?.code===3?'timeout':'unavailable');
        direction.reset();resolveDirection(Date.now());
        refresh('quality');
      }
      try{
        nav.geolocation.getCurrentPosition(p=>{
          if(pendingSample!==token)return;
          pendingSample=null;signal(p);
        },failed,{enableHighAccuracy:true,maximumAge:0,timeout:2500});
      }catch(err){failed(err)}
    }
    function online(){sample(true)}
    function subscribe(immediate=true){
      if(!view.on||geoDenied||suspended)return;
      clearWatch();replyAt=failedAt=0;
      nextFixAt=Date.now()+refreshEvery;
      const id=watchEpoch,valid=()=>view.on&&!suspended&&id===watchEpoch;
      let canSample=false;
      function unavailable(e){
        if(!valid())return;
        if(refused(e))return denied();
        sampleReady=canSample;
        reusable=view.waiting=view.hasSignal=false;
        level='none';
        failedAt=Date.now();
        tracker.lose(e&&e.code===3?'timeout':'unavailable');
        direction.reset();resolveDirection(Date.now());
        refresh('quality');
      }
      try{
        const api=nav.geolocation;
        const canWatch=typeof read(api,'watchPosition')==='function';
        const single=typeof read(api,'getCurrentPosition')==='function';
        view.geoMissing=!canWatch&&!single;
        if(view.geoMissing){
          if(!view.guiding){stop({quiet:true});update('missing');return}
          unavailable();return;
        }
        if(!canWatch){
          // Some embedded browsers expose one-shot location only. The first
          // request remains tied to the user's start gesture.
          singleOnly=sampleReady=true;
          if(view.guiding)W.addEventListener('online',online);
          if(immediate){nextFixAt=0;sample()}
          return;
        }
        canSample=view.guiding&&single;
        const next=api.watchPosition(p=>{
          if(valid()){sampleReady=canSample;replyAt=Date.now();failedAt=0;signal(p)}
        },unavailable,
          {enableHighAccuracy:true,maximumAge:0,timeout:12000});
        if(!valid()){api.clearWatch(next);return}
        watch=next;
        if(canSample){
          W.addEventListener('online',online);
          // Until a callback or an explicit grant, silence may simply mean
          // the user is still considering the browser's permission prompt.
          try{
            nav.permissions?.query?.({name:'geolocation'}).then(status=>{
              if(valid()&&read(status,'state')==='granted')sampleReady=true;
            },()=>{});
          }catch(_){}
        }
      }catch(err){unavailable(err)}
    }
    function displayAngle(){
      const screen=W.screen?.orientation;
      const angle=Number.isFinite(screen?.angle)?screen.angle:null;
      const fallback=Number.isFinite(W.orientation)?W.orientation:null;
      if(angle==null)return fallback||0;
      if(view.android)return angle; // Android tablets can be landscape at 0°.
      // The simulator's base display can be landscape even for a portrait
      // phone. Prefer the reported physical orientation if the angle conflicts.
      if(screen.type){
        const portrait=screen.type.startsWith('portrait');
        if((angle%180===0)!==portrait){
          if(fallback!=null&&(fallback%180===0)===portrait)return fallback;
          return portrait?(screen.type.endsWith('secondary')?180:0):
            (screen.type.endsWith('secondary')?-90:90);
        }
      }
      return angle;
    }
    function screenChanged(){
      if(!view.on||!view.orientation||suspended)return false;
      const current=displayAngle()+(M.screen?.rotation||0);
      if(current===screenAngle)return false;
      if(screenAngle!==null)direction.rotate();
      if(screenAngle!==null)tracker.breakSequence?.();
      screenAngle=current;
      detector.clearHeading();
      headingAt=0;
      resolveDirection(Date.now());
      return true;
    }
    function orientation(e){
      if(!view.on||suspended||!view.orientation)return;
      // Android Chrome emits relative and absolute readings concurrently.
      // Relative alpha is not north-referenced and must not erase the compass.
      if(view.android&&!Number.isFinite(e.webkitCompassHeading)&&e.absolute!==true)return;
      const now=Date.now();
      // The map's landscape toggle can rotate the app independently of the OS.
      const rotated=screenChanged();
      const angle=screenAngle;
      detector.orientation(e,now,angle);
      if(!view.track.p||view.track.paused||(!rotated&&now-lastDraw<95))return;
      lastDraw=now;
      resolveDirection(now,!rotated);
      if(rotated)refresh('quality');
    }
    function motion(e){
      if(!view.guiding||suspended||view.motion!=='on')return;
      const now=Date.now(),g=e.accelerationIncludingGravity;
      if(!vector(e.acceleration)&&!(vector(g)&&(g.x||g.y||g.z)))return;
      motionAt=now;
      if(view.noMotionData){view.noMotionData=false;refresh('quality')}
      const step=detector.motion(e,now);
      if(!step&&view.track.headingSource==='course'&&detector.still(now)&&now-lastDraw>=200){
        lastDraw=now;
        resolveDirection(now,true);
      }
      if(step){
        const t=view.track,paused=t.paused,holding=t.holding,caution=t.caution;
        const turn=detector.turn?.(now);
        if(turn)direction.turned(turn.at);
        const corrected=direction.correctStep(step);
        const accepted=tracker.step(turn?{...corrected,turn}:corrected);
        const changed=paused!==t.paused || holding!==t.holding || caution!==t.caution || t.holding;
        resolveDirection(now,!accepted&&!t.paused&&!changed);
        if(accepted)refresh('step');
        else if(changed)refresh('quality');
      }
    }
    function vector(a){return a&&Number.isFinite(a.x)&&Number.isFinite(a.y)&&Number.isFinite(a.z)}
    function listenMotion(){
      if(!view.guiding||suspended||view.motion!=='on')return;
      motionAt=Date.now();view.noMotionData=false;
      if(!useSensor){W.addEventListener('devicemotion',motion,{passive:true});return}
      // Optional Chromium fallback. Use a single source, never combine two
      // accelerometers, and never switch to this after a permission denial.
      if(sensor)return;
      let device=null;
      function failed(error){
        if(sensor!==device)return;
        sensor=null;
        if(device){
          device.onreading=device.onerror=null;
          try{device.stop()}catch(_){}
        }
        view.motion=['SecurityError','NotAllowedError'].includes(error?.name)?'denied':'unavailable';
        refresh('quality');
      }
      try{
        device=new W.Accelerometer({frequency:60});
        sensor=device;
        device.onreading=()=>{if(sensor===device)motion({accelerationIncludingGravity:device})};
        device.onerror=e=>failed(e.error);
        device.start();
      }catch(err){failed(err)}
    }
    function listenOrientation(){
      if(!view.on||suspended||!view.orientation)return;
      W.addEventListener('deviceorientation',orientation,{passive:true});
      if(view.android)W.addEventListener('deviceorientationabsolute',orientation,{passive:true});
    }
    function request(ctor,available,absolute=false){
      try{
        if(typeof ctor?.requestPermission!=='function')return Promise.resolve(available);
        const result=absolute?ctor.requestPermission(true):ctor.requestPermission();
        return Promise.resolve(result).then(s=>s==='granted',()=>false);
      }
      catch(_){return Promise.resolve(false)}
    }
    // The map's location button asks for position only. Asking for the
    // compass is a separate gesture, and never starts the step detector.
    function toggleCompass(){
      if(!view.on||view.guiding||suspended||doc.hidden||!orientationEvents||!view.track?.p)return;
      const id=session,epoch=++motionEpoch;
      if(view.orientation||view.compass==='asking'){
        view.orientation=false;view.compass='off';stopSensors();refresh('quality');return;
      }
      view.compass='asking';refresh('quality');
      request(read(W,'DeviceOrientationEvent'),orientationEvents,view.android).then(ok=>{
        if(id!==session||epoch!==motionEpoch||!view.on||view.guiding)return;
        view.orientation=ok;view.compass=ok?'on':'denied';
        listenOrientation();refresh('quality');
      });
    }
    function askMotion(){
      // Start both requests in the same user gesture. A pending compass
      // permission must not delay step detection or geolocation.
      const id=session,epoch=++motionEpoch;
      const current=()=>id===session&&epoch===motionEpoch&&view.guiding;
      stopSensors();
      useSensor=view.accelerometer&&(!motionEvents||(!useSensor&&view.noMotionData));
      view.noMotionData=false;view.motion='asking';view.orientation=false;
      const available=motionEvents||view.accelerometer;
      request(read(W,'DeviceMotionEvent'),available).then(ok=>{
        if(!current())return;
        view.motion=ok?'on':available?'denied':'unsupported';
        listenMotion();refresh('quality');
      });
      const orientationEvent=read(W,'DeviceOrientationEvent');
      request(orientationEvent,orientationEvents,view.android).then(ok=>{
        if(!current())return;
        view.orientation=ok;
        listenOrientation();refresh('quality');
      });
    }
    function heartbeat(){
      if(!view.on||suspended)return;
      const now=Date.now(),t=view.track;
      const status=()=>[t.reason,t.paused,t.source,t.holding,t.caution,view.waiting,view.hasSignal,view.noMotionData,level].join();
      const previous=status();
      view.noMotionData=view.guiding&&view.motion==='on'&&now-motionAt>7500;
      if(t.lastFix && now-t.lastFix.at>900000){keep(null);t.lastFix=null}
      tracker.tick(now);
      if(view.waiting&&now-requestedAt>11000){view.waiting=false;tracker.lose('timeout')}
      if(now-signalAt>freshFor){view.hasSignal=false;level='none'}
      if(t.heading!=null&&!t.paused)resolveDirection(now,true);
      if(sampleReady)sample();
      // Plain location mode and watch-only providers retain the slower
      // single-watch recovery path. Never interrupt an unanswered prompt.
      else if(!calibration&&!geoDenied&&!view.geoMissing&&(failedAt?now-failedAt>5500:replyAt&&now-replyAt>25000))subscribe();
      if(!view.on)return;
      const stale=now-Math.max(t.measuredAt,requestedAt)>180000;
      if(!view.guiding&&stale){stop();return}
      if(previous!==status())refresh('quality');
    }
    function begin(route,destination=null){
      cancelOrigin();
      const guiding=!!(route||destination);
      if(!view.mobile||!secure||doc.hidden||(guiding?!view.canGuide&&!destination:view.geoMissing))return false;
      stop({quiet:true});
      geoDenied=false;failedAt=signalAt=0;level='none';
      requestedAt=Date.now();
      detector=W.CPMotion.create();
      direction=W.CPDirection.create(geo,M.nav);
      tracker=W.CPTracker.create(M,K,geo);
      if(destination){
        pendingDestination={...destination,check:continuityCheck(requestedAt)};
        tracker.state.confirmStops=!destination.ordinary;
        reusable=false;
      }else if(!view.geoMissing)remembered();
      tracker.useRoute(route,requestedAt);
      Object.assign(view,{on:true,guiding,follow:true,denied:false,waiting:true,
        motion:'off',orientation:false,hasSignal:false,noMotionData:false,arrival:false,track:tracker.state});
      if(guiding)askMotion();
      loop=setInterval(heartbeat,1500);
      update('begin');
      subscribe();
      return true;
    }
    function retry(){
      if(!view.on||suspended||doc.hidden)return;
      cancelCalibration();
      if(view.guiding&&(view.motion==='denied'||view.motion==='unavailable'||view.noMotionData))askMotion();
      requestedAt=Date.now();
      geoDenied=view.denied=false;view.waiting=true;
      subscribe();refresh('quality');
    }
    function cancelCalibration(){
      const request=calibration;
      if(!request)return;
      calibration=null;
      clearTimeout(request.timer);
      clearTimeout(request.confirm);
      if(request.watch!=null){
        try{request.api.clearWatch(request.watch)}catch(_){}
      }
    }
    // A stationary provider may return the same fix to every caller. Only a
    // measurement from this active walk can be reconfirmed, never a session
    // restore or a position that has since advanced by steps.
    function currentReading(now){
      const t=view.track,c=liveFix?.coords;
      return c&&view.hasSignal&&!view.waiting&&!t.paused&&!t.holding&&!t.lost&&t.source==='gps'&&
        t.measuredAt===liveFix.timestamp&&now>=t.measuredAt&&now-t.measuredAt<refreshEvery&&
        (!Number.isFinite(c.speed)||c.speed<.35)?liveFix:null;
    }
    // Request just location. The live watch, sensor listeners, route and
    // measured steps continue while this independent reading is pending.
    function forceCalibrate(callback){
      if(!view.guiding||suspended||doc.hidden||calibration)return;
      const request=calibration={started:Date.now(),callback,finish,fail};
      const reference=currentReading(request.started);
      pendingSample=null; // Ignore any earlier, uncancellable automatic poll.
      function finish(ok,change='quality'){
        if(calibration!==request)return;
        cancelCalibration();
        view.waiting=false;
        if(ok){
          view.follow=true;
          const restart=geoDenied||view.geoMissing;
          geoDenied=view.denied=view.geoMissing=false;
          if(restart)subscribe(false);
        }
        refresh(change);
        callback(ok);
      }
      function fail(error){
        if(calibration!==request)return;
        if(refused(error))return denied();
        level='none';reusable=view.hasSignal=false;
        finish(false);
      }
      // Some providers send POSITION_UNAVAILABLE just before their watch
      // supplies a fresh fix. Give those two callbacks a single short window.
      function unavailable(error){
        if(calibration!==request)return;
        if(watch==null||error?.code!==2||refused(error))return fail(error);
        if(request.confirm==null)request.confirm=setTimeout(()=>fail(error),watchGrace);
      }
      function receive(result){
        if(calibration!==request||doc.hidden)return;
        const time=Date.now(),fix=reading(result,time);
        if(reference&&fix?.timestamp===reference.timestamp&&currentReading(time)===reference&&
            ['latitude','longitude','accuracy'].every(k=>fix.coords?.[k]===reference.coords[k])){
          // A newer watch fix wins. Reconfirming an identical stationary
          // reading only realigns the map, never renews its age or counts
          // as a second observation for arrival, direction or stride.
          if(request.confirm==null)request.confirm=setTimeout(()=>{
            if(calibration!==request||doc.hidden)return;
            if(currentReading(Date.now())===reference)finish(true,'fix');
            else fail();
          },watchGrace);
          return;
        }
        if(fix&&fix.timestamp<request.started&&fix.timestamp===liveFix?.timestamp&&watch!=null){
          unavailable({code:2});
          return;
        }
        signal(fix,true);
      }
      request.timer=setTimeout(fail,calibrationTimeout);
      refresh('quality');
      try{
        const api=request.api=nav.geolocation;
        const options={enableHighAccuracy:true,maximumAge:reference?refreshEvery:0,timeout:calibrationTimeout};
        if(typeof api?.getCurrentPosition==='function'){
          api.getCurrentPosition(receive,unavailable,options);
        }else if(typeof api?.watchPosition==='function'&&typeof api.clearWatch==='function'){
          const id=api.watchPosition(receive,unavailable,options);
          if(calibration===request)request.watch=id;
          else api.clearWatch(id);
        }else fail();
      }catch(error){fail(error)}
    }
    function replan(route){
      if(view.guiding && route){
        const t=view.track;
        pendingDestination=null;
        cancelCalibration();
        tracker.useRoute(route,Date.now());
        if(t.confirmStops && t.p && !t.paused && !t.lost && t.route && t.route.dist-t.progress<=6 &&
          M.distance(t.p,t.route.to.at)<=6 && M.nav.validLeg(t.p,t.route.to.at) &&
          M.nav.straight(t.p,t.route.to.at,.18))t.near=true;
        // A multi-stop search may finish while the phone is in the
        // background. Restore its card before any resumed sensor callback.
        if(suspended)deferredRoute=true;
        else refresh('route');
      }
    }
    function arrive(){
      if(view.guiding&&view.track.p&&!view.track.paused&&view.track.near){tracker.finish();refresh('arrive')}
    }
    function hide(){
      if(originRequest)originRequest.finish('hidden');
      if(!view.on||suspended)return;
      suspended=true;hiddenAt=Date.now();release();
      view.hasSignal=false;
    }
    function show(){
      if(!view.on||!suspended||doc.hidden)return;
      suspended=false;
      if(Date.now()-hiddenAt>10000)tracker.pause('stale');
      if(!geoDenied){view.waiting=true;requestedAt=Date.now()}
      if(deferredRoute){
        deferredRoute=false;
        refresh('route');
        if(!view.on||suspended)return;
      }
      listenMotion();listenOrientation();loop=setInterval(heartbeat,1500);subscribe();refresh('resume');
    }
    doc.addEventListener('visibilitychange',()=>doc.hidden?hide():show());
    W.addEventListener('pagehide',hide);
    W.addEventListener('pageshow',show);
    return {view,selectSystem,findOrigin,cancelOrigin,begin,stop,toggleCompass,screenChanged,retry,forceCalibrate,replan,arrive};
  }
  W.CPLocation={create};
})(window);
