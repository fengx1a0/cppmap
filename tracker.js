// The navigation state is separate from the point catalog. No sensor reading
// becomes a booth, a saved wish, or a server record.
(function (W) {
  'use strict';

  const {abs, min, max, round, hypot, atan2, PI} = Math;
  const finite = Number.isFinite;
  const rad = PI / 180;
  const clamp = (n, lo, hi) => min(hi, max(lo, n));
  const delta = (a, b) => ((a - b + 540) % 360) - 180;
  const angle = (a, b) => (atan2(b[0] - a[0], a[1] - b[1]) / rad + 360) % 360;
  const distance = (a, b) => hypot(a[0] - b[0], a[1] - b[1]);
  // Stands can be a metre apart. Even a stable fix can land an aisle away.
  const checkSign = new Set(['booth','row','area','creator','biz','show']);

  // Only called with distance supported by a fix or by measured footsteps.
  function along(r, d) {
    const n = r.points.length;
    let lo = 1, hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (r.lens[mid] < d) lo = mid + 1;
      else hi = mid;
    }
    const a = r.points[lo - 1], b = r.points[lo];
    const t = clamp((d - r.lens[lo - 1]) / (r.lens[lo] - r.lens[lo - 1] || 1), 0, 1);
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  }

  function projectOnRoute(r, p, prior, allowance) {
    let best = {error:Infinity, score:Infinity};
    for (let i = 1; i < r.points.length; i++) {
      const a = r.points[i - 1], b = r.points[i], x = b[0] - a[0], y = b[1] - a[1];
      const t = clamp(((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y || 1), 0, 1);
      const point = [a[0] + x * t, a[1] + y * t];
      const d = r.lens[i - 1] + t * (r.lens[i] - r.lens[i - 1]);
      const error = distance(point, p);
      // At intersections avoid jumping to a later passage of the route.
      const jump = prior == null ? 0 : min(12, max(0, abs(d - prior) - allowance) * .6);
      const score = error + jump;
      if (score < best.score) best = {point, d, error, score};
    }
    return best;
  }

  function headingDifference(r, d, bearing) {
    const tangent = angle(along(r, max(0, d - .7)), along(r, min(r.dist, d + 3)));
    const diff = abs(delta(bearing, tangent));
    if (diff <= 40 || diff > 140) return diff;
    // The step estimate can lead or trail a turn by a few metres. Use a
    // nearby leg to interpret the bearing, never to skip ahead to the bend.
    for (let i = 1; i < r.points.length && r.lens[i - 1] <= d + 4; i++) {
      if (r.lens[i] < d - 4 || r.lens[i] - r.lens[i - 1] < 1) continue;
      const local = abs(delta(bearing, angle(r.points[i - 1], r.points[i])));
      if ((local <= 30 && r.lens[i] >= d) || (local >= 150 && r.lens[i - 1] <= d)) return local;
    }
    return diff;
  }

  // Resolve only nearby cells on the navigable floor, never an arbitrary
  // boundary cell for an out-of-venue fix. Do not cross a hall wall to snap.
  function floorPoint(M, K, p, limit) {
    const nav = M.nav, {pass, n, mid, unit} = nav.footprint();
    if (!pass || !p || p.length<2 || !p.every(finite) || p.some(v => abs(v) > mid * unit + limit)) return null;
    const zone = K.zoneAt(p[0], p[1]);
    if (!(zone>0)) return null;
    if (zone > 0 && nav.clear(p, .35) && nav.nearest(p)) return p;
    const ix = round(p[0] / unit) + mid, iy = round(p[1] / unit) + mid;
    let closest = null, best = limit + .001;
    const band = Math.ceil(limit / unit);
    for (let y = max(0, iy - band); y <= min(n - 1, iy + band); y++) {
      for (let x = max(0, ix - band); x <= min(n - 1, ix + band); x++) {
        if (!pass[y * n + x]) continue;
        const q = [(x - mid) * unit, (y - mid) * unit], d = distance(q, p);
        if (d >= best) continue;
        const z = K.zoneAt(q[0], q[1]);
        if (!z || (zone > 0 && z !== zone && (zone <= 8 || z <= 8))) continue;
        if (nav.validLeg(p,q) && nav.clear(q, .32)) {best = d; closest = q}
      }
    }
    return closest;
  }

  // All times are wall clock milliseconds, including the platform timestamp.
  function create(M, K, geo) {
    const nav = M.nav;
    const state = {
      running:false, route:null, p:null, progress:0, heading:null,
      source:'waiting', radius:0, lastFix:null, measuredAt:0, reason:'',
      arrived:false, near:false, lost:false, paused:false, uncertain:false
    };
    let anchorAt = 0, lastReading = 0, lastStep = 0, walked = 0, stepCount = 0;
    let jump = null, arrival = null, forwardSteps = 0, reverseSteps = 0, mismatch = 0;
    let strideAnchor = null, stride = null, originalDistance=0;
    let initialRadius = 0, manualBase = false, selectedRoute = null, stillAccuracy = 0;

    function resetCourse() {
      forwardSteps = reverseSteps = mismatch = 0;
    }
    function anchor(p, now, radius, source) {
      manualBase=source==='manual';
      anchorAt = now; initialRadius = radius; walked = 0;
      if (source !== 'gps') resetCourse();
      Object.assign(state, {p:p.slice(0, 2), measuredAt:now, radius, source, lost:false,
        paused:false, uncertain:false, reason:'', near:false});
    }
    function useRoute(route, now) {
      resetCourse();jump=null;
      selectedRoute=route;
      state.route=route;state.progress=0;state.arrived=false;state.near=false;
      originalDistance=route?route.dist:0;
      state.running=!!route;arrival=null;
      if (!route) return;
      if (state.p && !state.paused && now - state.measuredAt <= 45000) match(state.p, now, true);
      else if (state.p) {state.paused=true;state.reason='stale'}
    }
    function restore(fix, now) {
      if (!fix || !Array.isArray(fix.p) || fix.p.length !== 2 || !fix.p.every(finite) ||
          !finite(fix.at) || now < fix.at || now - fix.at > 900000 ||
          !finite(fix.accuracy) || fix.accuracy <= 0 || fix.accuracy > 15) return false;
      const p = floorPoint(M, K, fix.p, 3);
      if (!p) return false;
      lastReading=fix.at;
      state.lastFix = {p,at:fix.at,accuracy:fix.accuracy};
      anchor(p, fix.at, hypot(geo.uncertainty,fix.accuracy), 'last');
      state.paused = now - fix.at > 45000;
      state.lost=true;
      return true;
    }
    function manual(point, now) {
      if (!state.running || !point || !point.at) return false;
      const p = floorPoint(M,K,point.at.slice(0,2),3);
      if (!p) return false;
      // The confirmation applies only to dead reckoning. Never translate
      // later GPS readings by the difference between two unrelated fixes.
      lastReading=max(lastReading,now);
      strideAnchor = jump = arrival = null;
      anchor(p,now,3,'manual');
      state.lost = true;
      match(p,now,true);
      return true;
    }
    function atDoor(index,now) {
      if(!state.running||!state.route||!Number.isInteger(index))return false;
      const r=state.route, stop=r.stops[index];
      if(!stop||stop.kind!=='door'||!stop.p)return false;
      const actual=along(r,min(r.dist,stop.d+.5));
      if(!nav.clear(actual,.19))return false;
      lastReading=max(lastReading,now);
      strideAnchor=jump=arrival=null;
      anchor(actual,now,4,'manual');
      state.progress=min(r.dist,stop.d+.5);
      state.lost=true;
      return true;
    }
    function canMatch(p, q, radius) {
      const a=K.zoneAt(...p), b=K.zoneAt(...q.point);
      return (a===b || a>8 && b>8) && q.error<=clamp(radius*.70,5,12) &&
        nav.validLeg(p,q.point) && nav.straight(p,q.point,.21);
    }
    function match(p, now, fresh) {
      const r=state.route;
      if (!state.running || !r) return;
      const prior = fresh ? null : state.progress;
      const q=projectOnRoute(r,p,prior,16);
      if (canMatch(p,q,state.radius)) {
        state.progress=q.d;
        state.p=q.point;
        return;
      }
      // A live origin is ephemeral. It is never inserted into M.index.
      resetCourse();
      const a=K.zoneAt(...p);
      const here={k:'position',name:'当前位置 · '+nav.location(...p),h:a>0&&a<9?a:0,p,at:p};
      const route=nav.route(here,r.to,r.preference);
      if (!route) {
        state.reason=nav.restricted(here,r.to)?'restricted':'unroutable';
        state.paused=true;
        return;
      }
      state.route=route;state.progress=0;
    }
    function lose(reason) {
      state.lost=true;
      if(!state.paused)state.reason=reason;
      if(state.source==='gps')state.source='last';
      arrival=null;
    }
    function pause(reason) {
      resetCourse();
      lose(reason);
      state.paused=true;state.reason=reason;state.heading=null;state.near=false;
      strideAnchor=jump=null;
    }
    function revoke(){
      resetCourse();
      // Drop the position and any automatically rerouted path derived from
      // it. An explicitly confirmed landmark may still support step counting.
      jump=arrival=strideAnchor=stride=state.lastFix=null;
      state.near=false;
      lose('denied');
      if(manualBase)return;
      Object.assign(state,{p:null,measuredAt:0,heading:null,source:'waiting',
        radius:0,paused:false,progress:0,route:selectedRoute,reason:'denied'});
    }
    function fix(reading, now, still=false) {
      const c=reading && reading.coords, at=reading && reading.timestamp;
      if (finite(at)&&at<=lastReading)return false;
      if (!c || !finite(at) || at>now+1500 || now-at>8500 ||
          !finite(c.accuracy) || c.accuracy<=0) {arrival=null;return false}
      // A delayed provider callback can still be newer than the previous
      // GPS fix while trailing the latest observed walk by several strides.
      if (!state.paused && state.source==='steps' && state.measuredAt-at>1200) {
        arrival=null;return false;
      }
      const raw=geo.project(c.latitude,c.longitude);
      if(!raw.every(finite)){arrival=null;return false}
      const acc=c.accuracy;
      lastReading=at;
      if (acc>35 || (state.p && acc>20 && (manualBase ||
          (state.lastFix && now-state.lastFix.at<90000)))) {
        lose('weak');return false;
      }
      const mapped=raw;
      const p=hypot(...raw)<=455?floorPoint(M,K,mapped,min(9,acc+3)):null;
      if(!p){
        // An off-map provider may send the same invalid fix repeatedly.
        // Never snap it to the venue or erase a user's explicit landmark.
        if(manualBase&&!state.paused)lose('offMapEstimate');
        else pause('outside');
        return false;
      }
      // A recently confirmed sign is useful when indoor fixes consistently
      // land an aisle away. Protect it briefly while there is independent
      // evidence of movement. Never apply a permanent offset to the GPS.
      const quiet=finite(c.speed)?c.speed>=0&&c.speed<.2:still&&now-at<=1000;
      if(manualBase && !state.paused && at-anchorAt<=60000 &&
          (at-anchorAt<=12000 || quiet || at-lastStep<=8500) && distance(p,state.p)>12){
        lose('anchorMismatch');
        return false;
      }
      // Reject an isolated physically implausible jump. A corroborating
      // reading, or a plausible fix after an outage, corrects immediately.
      const reliable=state.measuredAt>0;
      const acrossWall=state.p&&(!nav.validLeg(state.p,p)||!nav.straight(state.p,p,.18));
      const closeInTime=now-state.measuredAt<10000;
      const quality=hypot(geo.uncertainty,acc);
      // Step evidence can span several high-frequency watch callbacks.
      // A lone fix must not undo a walk or choose a different aisle. Let
      // precise observations take over again after a break in the walk.
      const recent=state.running && !state.paused && state.p && now-lastStep<=2500 &&
        (at-anchorAt<=8500 || (acc>10 && state.lastFix && at-state.lastFix.at<=45000));
      const direction=recent && forwardSteps>=2 ? 1 : recent && reverseSteps>=3 ? -1 : 0;
      const moving=recent && (direction!==0 || walked>=1);
      const projection=moving && projectOnRoute(state.route,p,state.progress,16);
      // Allow a good fix to correct a few missed strides. Require agreement
      // sooner for readings too imprecise to resolve a ten metre aisle.
      const rollback=acc>10 ? 3 : clamp(1.5*acc,3,10);
      const conflict=moving && (!canMatch(p,projection,quality) ||
        abs(projection.d-state.progress)>12 || direction*(projection.d-state.progress)<-rollback);
      // A second independent fix can place the visitor in another corridor.
      // Never draw a direct segment between opposite sides of a wall.
      if (state.p && reliable && !state.paused && now-state.measuredAt<16000 &&
          (conflict||(acrossWall&&closeInTime)||distance(p,state.p)>max(36, 2*acc + state.radius + 3*(now-state.measuredAt)/1000))) {
        const agrees=jump && at-jump.at<=12000 && distance(p,jump.p)<=max(7,min(acc,14)) &&
          K.zoneAt(...p)===K.zoneAt(...jump.p) && nav.validLeg(jump.p,p) && nav.straight(jump.p,p,.18);
        if(!agrees || at-jump.at<750 || (conflict && acc>15)){
          if(!agrees)jump={p,at};
          state.reason='jump';arrival=null;return false;
        }
        resetCourse();strideAnchor=null;
      }
      const first=!state.p||state.paused;
      jump=null;
      if(!recent)resetCourse();
      if (acc<=15) state.lastFix={p,at,accuracy:acc};
      if (finite(c.heading)&&c.heading>=0&&c.heading<360&&finite(c.speed)&&c.speed>.65)
        state.heading=geo.bearing(c.heading);
      const old=state.p;
      const d=old?distance(p,old):Infinity;
      // Two consecutive explicit stops and no intervening steps allow more
      // jitter than a missing speed. A better fix, a new zone or resumed
      // movement must be able to release the hold immediately.
      const continuous=old&&!acrossWall&&!state.lost&&!state.paused&&
        at-anchorAt<=8500&&K.zoneAt(...old)===K.zoneAt(...p);
      const hold=quiet&&stillAccuracy&&acc>=stillAccuracy*.6
        ?min(18,1.5*min(acc,stillAccuracy)):min(3,acc*.55);
      const settled=continuous && state.source==='gps' &&
        d<hold && (!finite(c.speed)||c.speed<.45);
      stillAccuracy=quiet&&!moving?acc:0;
      let position=settled?old:p;
      // On a short, observed walk, the current route progress already
      // includes the steps since the last fix. Correct it gradually while
      // observations agree on the same unobstructed part of the route.
      // A fresh start, turn across a wall or recovery always uses the fix.
      if(continuous && !settled && !conflict && direction && acc<=20 && d<=min(18,acc*1.5)){
        const gain=acc>10 ? .2 : clamp(3/acc,.22,.6);
        const change=gain*(projection.d-state.progress);
        const correction=acc>10 && direction*change<-.2 ? -.2*direction : change;
        const adjusted=along(state.route,state.progress+correction);
        if(K.zoneAt(...adjusted)===K.zoneAt(...p)&&nav.validLeg(p,adjusted)&&
          nav.straight(p,adjusted,.21)&&nav.validLeg(old,adjusted)&&
          nav.straight(old,adjusted,.21))position=adjusted;
      }
      anchor(position,at,quality,'gps');
      if(!settled || first)match(state.p,now,first);
      if (acc<=6 && state.running && state.route) {
        const a=strideAnchor;
        if (!a || at-a.at>55000 || a.route!==state.route || state.progress<a.d-3)
          strideAnchor={d:state.progress,at,steps:stepCount,route:state.route};
        else if(stepCount-a.steps>=24 && state.progress-a.d>=16){
          const measured=(state.progress-a.d)/(stepCount-a.steps);
          if(measured>=.42&&measured<=.98)stride=measured;
          strideAnchor=null;
        }
      }
      const r=state.route;
      if (!state.running || !r || state.paused) return true;
      const dist=distance(mapped,r.to.at), remaining=r.dist-state.progress;
      state.near=checkSign.has(r.to.k)?dist<=6&&remaining<=7:dist<=12&&remaining<=15;
      // An estimate or a single imprecise fix never ends a walk. Adjacent
      // booths can be much closer than the device's reported accuracy.
      // Two fixes can share the same systematic error. When the error
      // circles of the planned endpoints overlap, let the visitor confirm.
      const closeEnough = dist<=min(5,max(3,acc*.6)) && remaining<=6;
      const tooShort = originalDistance <= 2*quality;
      if (acc<=10 && closeEnough && !tooShort && !checkSign.has(r.to.k) &&
          K.zoneAt(...mapped)===K.zoneAt(r.to.at[0],r.to.at[1]) &&
          nav.validLeg(mapped,r.to.at) && nav.straight(mapped,r.to.at,.18)) {
        if(!arrival || at-arrival>8500)arrival=at;
        else if(at-arrival>=1600)finish();
      } else arrival=null;
      return true;
    }
    function finish() {
      state.arrived=true;state.running=false;state.paused=false;state.reason='';
      state.near=false;
      if(state.route)state.progress=state.route.dist;
    }
    function tick(now) {
      if (state.p && !state.lost && now-anchorAt>8500)lose('timeout');
      if (arrival && now-arrival>8500)arrival=null;
      if (!state.p || state.paused) return;
      if (now-anchorAt>300000 || (state.source==='last'&&now-anchorAt>45000) ||
          (state.source==='steps'&&now-lastStep>45000)) pause('stale');
    }
    function step(event) {
      const r=state.route;
      if(!event || !finite(event.at)||!finite(event.meters)||event.meters<.2||event.meters>1.4||
         event.at<=lastStep||event.at<anchorAt||!r||!state.running||!state.p||state.paused)return false;
      tick(event.at); if(state.paused)return false;
      if(event.at-lastStep>2500)resetCourse();
      lastStep=event.at;stepCount++;
      const p=state.p, d=state.progress, m=event.meters;
      const bearing=event.confidence>=.52&&finite(event.heading)&&event.heading>=0&&event.heading<=360
        ?geo.magneticBearing(event.heading):null;
      if(bearing!==null)state.heading=bearing;
      const diff=bearing===null?0:headingDifference(r,d,bearing);
      forwardSteps=bearing!==null&&diff<=68?forwardSteps+1:0;
      reverseSteps=diff>140?reverseSteps+1:0;
      mismatch=diff>68&&diff<=140?mismatch+1:0;
      if(reverseSteps || mismatch)strideAnchor=null;
      if(mismatch>=5){pause('direction');return false}
      if ((reverseSteps>0&&reverseSteps<3)||mismatch>=2)return false;
      // Constrain dead reckoning to the chosen walkable route. With no
      // reliable heading only step length is known, not which fork was taken.
      const reverse=reverseSteps>=3;
      const to=clamp(d+(reverse?-m:m),0,r.dist);
      const q=along(r,to);
      if(!nav.validLeg(p,q)){pause('restricted');return false}
      const radius=hypot(initialRadius,4+walked*.19);
      if (walked+m>160 || radius>39) {pause('drift');return false}
      walked+=m;
      Object.assign(state,{progress:to,p:q,radius,source:'steps',measuredAt:event.at,
        uncertain:bearing===null,near:r.dist-to<=7,
        reason:reverse?'reverse':state.reason==='anchorMismatch'?'anchorMismatch':''});
      if(!state.near)arrival=null;
      return true;
    }
    function takeStride(){const result=stride;stride=null;return result}
    return {state, useRoute, restore, manual, atDoor, fix, lose, pause, revoke, step, tick, finish, takeStride};
  }

  W.CPTracker={create, along, projectOnRoute, floorPoint};
})(window);
