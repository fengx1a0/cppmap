// 独立测试环境。复用正式版的权限、前台轮询、计步、方向与校准控制器。
// 实地采集不把用户吸到展馆。只有离线对照阶段才会经过场馆路网。
(function (W) {
  'use strict';
  const finite = Number.isFinite;
  const rounded = (n, places = 2) => Number(n.toFixed(places));
  const wrap = a => ((a % 360) + 360) % 360;
  const validAngle = n => finite(n) && n >= 0 && n <= 360;
  const plane = {screen:{rotation:0}, nav:{
    validLeg:()=>true, straight:()=>true, clear:()=>true, nearest:()=>true,
    footprint:()=>({pass:true, n:1001, mid:500, unit:1})
  }};
  const floor = {zoneAt:()=>9};
  const empty = {getItem:()=>null, setItem(){}, removeItem(){}};

  function create(emit) {
    let origin, lastAt, active, previousSignal, frameCount, motion, detector, resolver, lastAngle;
    let started, orientOK, motionOK, errors;
    // WGS84 原点仅在内存中保留到本轮结束。坐标约定 x 东、y 南。
    function project(lat, lon) {
      if (!finite(lat) || !finite(lon) || Math.abs(lat)>90 || Math.abs(lon)>180) return [NaN,NaN];
      if (!origin) {
        const rad = Math.PI/180, a = 6378137, f = 1/298.257223563, e2 = f*(2-f);
        const phi = lat*rad, d = Math.sqrt(1-e2*Math.sin(phi)**2);
        origin = {lat,lon, east:a*rad*Math.cos(phi)/d, north:a*rad*(1-e2)/d**3};
      }
      const delta = (lon-origin.lon+540)%360-180;
      return [delta*origin.east,(origin.lat-lat)*origin.north];
    }
    // 任意地点不套用上海的磁偏角，保持手机相对方向变化。
    const geo = {project, uncertainty:0, bearing:wrap, magneticBearing:wrap, toTrue:wrap, declination:0};
    function issue(code) {
      if (active && !errors.has(code)) { errors.add(code); emit({type:'error',code}); }
    }
    function capture(reading, now) {
      const c = reading?.coords, at = reading?.timestamp;
      if (!active || !c || !finite(at) || at < lastAt) return false;
      if (at > now+1500 || now-at>8500 || at<started) return issue('stale');
      if (!finite(c.accuracy) || c.accuracy<=0 || c.accuracy>1e6) return issue('unavailable');
      const [x,y] = project(c.latitude,c.longitude);
      if (![x,y].every(v=>finite(v)&&Math.abs(v)<=1e5)) return issue('unavailable');
      // 校准时同一笔有效的定位先经探测器，再进入正式跟踪器。
      if (at === lastAt) return true;
      lastAt = at;
      const speed = finite(c.speed)&&c.speed>=0&&c.speed<=1000 ? rounded(c.speed) : null;
      const course = validAngle(c.heading)&&speed>.65 ? rounded(c.heading) : null;
      emit({type:'fix', x:rounded(x), y:rounded(-y), accuracy:Math.max(.01,rounded(c.accuracy)),
        age:Math.max(0, Math.round(now-at)), speed, course});
      return true;
    }
    const env = {
      navigator:W.navigator, document:W.document, screen:W.screen, location:W.location,
      get orientation(){return W.orientation}, isSecureContext:W.isSecureContext,
      addEventListener:W.addEventListener.bind(W), removeEventListener:W.removeEventListener.bind(W),
      localStorage:empty, sessionStorage:empty, CPGeo:geo,
      CPMotion:{create(){
        detector = W.CPMotion.create();
        return {...detector, motion(e,now){
          frameCount++;
          motion = true;
          return detector.motion(e,now);
        }};
      }},
      CPDirection:{create(...args){ resolver = W.CPDirection.create(...args); return resolver; }},
      CPTracker:{create(){
        // 实际当前位置采用平面上的正式质量门槛。步数距离单独评估，不虚构道路。
        const tracker = W.CPTracker.create(plane,floor,geo);
        return {...tracker,
          useRoute(_route,now){tracker.useRoute(null,now)},
          fix(reading,now,still){
            if (!capture(reading,now)) return false;
            return tracker.fix(reading,now,still);
          },
          step(s){
            if (active && finite(s.meters) && s.meters>0 && s.meters<=2)
              emit({type:'step',meters:rounded(s.meters,4),
                angle:validAngle(s.heading)?rounded(s.heading):null,
                confidence:finite(s.confidence)?rounded(Math.max(0,Math.min(1,s.confidence)),3):0});
            return false;
          }
        };
      }}
    };
    for (const k of ['DeviceMotionEvent','DeviceOrientationEvent','Accelerometer','ondevicemotion',
                    'ondeviceorientation','ondeviceorientationabsolute']) {
      if (k in W) Object.defineProperty(env,k,{get:()=>W[k]});
    }
    W.WalkBind(env);
    const controller = env.CPLocation.create(plane,floor,changed), view = controller.view;
    function changed() {
      if (!active) return;
      if (view.denied) issue('denied');
      if (view.geoMissing) issue('unavailable');
      if (view.track?.reason==='timeout'||view.track?.reason==='unavailable') issue(view.track.reason);
      if (['unsupported','denied','unavailable'].includes(view.motion)||view.noMotionData) issue('motion');
      if (view.signal!==previousSignal) {
        previousSignal = view.signal;
        emit({type:'signal', value:previousSignal});
      }
    }
    function begin(fresh,system) {
      if (fresh) { origin=null; lastAt=-Infinity; }
      started = Date.now();
      frameCount=0; motion=false; previousSignal=''; active=true; errors=new Set();
      orientOK=motionOK=null; lastAngle=null;
      controller.selectSystem(system,{temporary:true});
      if (!view.system) controller.selectSystem('ios',{temporary:true});
      if (!controller.begin({})) { active=false; return false; }
      return true;
    }
    function flush() {
      if (active && frameCount) { emit({type:'motion',frames:frameCount}); frameCount=0; }
    }
    function read() {
      if (!active) return {};
      changed();
      const now=Date.now(), t=view.track;
      const compass=detector.heading(now);
      orientOK=!!view.orientation && validAngle(compass.heading);
      if (now-started>=5000 && !orientOK) issue('orientation');
      motionOK=view.motion==='on' && motion && !view.noMotionData;
      // 采集频率高于控制器心跳，不能延用上一帧已失效的方向。
      let h=resolver?.read(now,compass,detector.still(now));
      if (!validAngle(h?.angle) || !['compass','course'].includes(h.kind)) h=null;
      lastAngle=h?rounded(h.angle):null;
      if (h) emit({type:'heading',angle:lastAngle,kind:h.kind});
      return {signal:view.signal,angle:lastAngle,kind:h?.kind,orientation:orientOK,motion:motionOK,
        denied:view.denied, motionDenied:view.motion==='denied', calibrating:view.calibrating,
        ready:view.hasSignal && view.signal!=='none', outside:t?.reason==='outside'};
    }
    function stop(finish) {
      if (active) flush();
      active=false;
      controller.stop({quiet:true,forget:true});
      detector=resolver=null;
      if (finish) origin=null;
    }
    function force(done) {
      if (active&&!view.calibrating) controller.forceCalibrate(ok=>{
        if (active) { emit({type:'calibration',ok:!!ok}); done(!!ok); }
      });
    }
    return {begin, read, flush, stop, force, detected:view.detected};
  }
  W.WalkSensors={create};
})(window);
