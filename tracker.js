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

  // The arrival hall's closed doors are drawn over openings in the base
  // floor. A user marker must have clearance from these closed thresholds.
  function onClosedDoor(M,p) {
    if(!M.H?.[7] || p[0]<3 || p[1]<87)return false;
    const [u,v]=M.uv(7,p);
    return M.H[7].portals.some(d=>{
      if(d.id===1)return false;
      const x=u-d.u,y=v-d.v;
      return abs(x*d.dv-y*d.du)<.34 && abs(x*d.du+y*d.dv)<d.w/2+.32;
    });
  }
  // Resolve only nearby cells on the navigable floor, never an arbitrary
  // boundary cell for an out-of-venue fix. Do not cross a hall wall to snap.
  function floorPoint(M, K, p, limit) {
    const nav = M.nav, {pass, n, mid, unit} = nav.footprint();
    if (!pass || !p || p.length<2 || !p.every(finite) || p.some(v => abs(v) > mid * unit + limit)) return null;
    const zone = K.zoneAt(p[0], p[1]);
    if (!(zone>0)) return null;
    if (nav.clear(p,.35) && !onClosedDoor(M,p) && nav.nearest(p)) return p;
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
        if (nav.validLeg(p,q) && nav.clear(q,.32) && !onClosedDoor(M,q)) {best = d; closest = q}
      }
    }
    return closest;
  }

  // Only a sequence of actual steps can open the inline notice. Neither a
  // connectivity change nor phone rotations on their own count as movement.
  function walkingNotice(state) {
    let reliableAt=0, lastStep=0, count=0, candidate, leg, changes=[];
    let consumed=false, quietUntil=0, blindSince=0, alignedSince=0;
    function clearWalk() {
      count=blindSince=alignedSince=lastStep=0;
      changes=[];leg=candidate=null;
      state.caution=false;
    }
    function reset(now) {
      clearWalk();
      consumed=false;reliableAt=now;
    }
    function sample(at, bearing, diff) {
      if(at-lastStep>3000)clearWalk();
      lastStep=at;count++;
      if(bearing===null) {
        candidate=null;alignedSince=0;
        if(!blindSince)blindSince=at;
        return;
      }
      if(diff<=55 || diff>=145) {
        if(!alignedSince || !candidate || abs(delta(bearing,candidate.angle))>26)alignedSince=at;
        if(at-alignedSince>=4000 && !state.holding)state.caution=false;
      } else alignedSince=0;
      // Wait for a coherent new leg, not just a single frame of a swing.
      if(!candidate || at-candidate.at>1800 || abs(delta(bearing,candidate.angle))>26) {
        candidate={start:at,at,angle:bearing,n:1};
        return;
      }
      candidate.angle+=delta(bearing,candidate.angle)/++candidate.n;
      candidate.at=at;
      if(candidate.n<3 || at-candidate.start<800)return;
      blindSince=0;
      const next=candidate.angle;
      if(leg!=null && abs(delta(next,leg))>=60) {
        changes.push({at,conflict:diff>68,angle:abs(delta(next,leg))});
        if(changes.length>8)changes.shift();
      }
      leg=next;
    }
    function check(now) {
      if(!state.running||!state.p||state.arrived||state.near||
          (state.paused && state.reason!=='direction')||now-lastStep>6000) {
        clearWalk();return;
      }
      if(consumed||now<quietUntil||now-reliableAt<20000||!lastStep||now-lastStep>2000||count<12)return;
      const turns=changes.filter(e=>now-e.at<=24000);
      const latest=turns[turns.length-1];
      const repeated=turns.length>=3 && latest.at-turns[0].at>=6000 &&
        turns.reduce((sum,turn)=>sum+turn.angle,0)>=240 &&
        now-latest.at<=7000 && turns.filter(e=>e.conflict).length>=2;
      const missing=state.holding && blindSince && now-blindSince>=12000;
      if(!repeated&&!missing)return;
      state.caution=true;
      consumed=true;
      quietUntil=now+60000;
    }
    return {sample,check,reset,clearWalk};
  }

  // All times are wall clock milliseconds, including the platform timestamp.
  function create(M, K, geo) {
    const nav = M.nav;
    const state = {
      running:false, route:null, p:null, progress:0, heading:null,
      source:'waiting', radius:0, lastFix:null, measuredAt:0, reason:'',
      arrived:false, near:false, lost:false, paused:false, uncertain:false,
      holding:false, caution:false, confirmStops:false
    };
    const notice=walkingNotice(state);
    let anchorAt = 0, lastReading = 0, lastStep = 0, walked = 0, stepCount = 0;
    let jump = null, arrival = null, forwardSteps = 0, reverseSteps = 0, mismatch = 0;
    let strideAnchor = null, stride = null, originalDistance=0;
    let initialRadius = 0, manualBase = false, selectedRoute = null, stillAccuracy = 0;
    let heldSince=0, unplaced=0, confirmedSign=0, confirmedAt=0;
    let gyroAt=0, gyroSign=0, gyroSteps=0, blindMeters=0, requireDirection=false;
    let rejected=null, detour=null, suspect=null, lastSample=null;

    function resetCourse() {
      forwardSteps = reverseSteps = mismatch = 0;
    }
    function resetTurn() {
      confirmedSign=confirmedAt=gyroAt=gyroSign=gyroSteps=0;
    }
    function breakSequence() {
      if(lastStep)requireDirection=true;
      resetCourse();resetTurn();notice.clearWalk();
      strideAnchor=arrival=null;
    }
    function freshWalk(now) {
      breakSequence();notice.reset(now);
      lastStep=heldSince=unplaced=blindMeters=0;
      state.holding=requireDirection=false;
    }
    function anchor(p, now, radius, source, trusted=true) {
      rejected=detour=suspect=null;
      manualBase=source==='manual';
      anchorAt = now; initialRadius = radius; walked = 0;
      if (source !== 'gps') {
        lastSample=manualBase?null:{p,steps:stepCount};
        freshWalk(now);
      }
      heldSince=unplaced=0;
      if(trusted){blindMeters=0;requireDirection=false}
      Object.assign(state, {p:p.slice(0, 2), measuredAt:now, radius, source, lost:false,
        paused:false, uncertain:false, holding:false, reason:'', near:false});
    }
    function useRoute(route, now) {
      freshWalk(now);jump=null;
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
      return (a===b || a>8 && b>8) && !K.westFlow?.crosses(p,q.point) &&
        q.error<=clamp(radius*.70,5,12) &&
        nav.validLeg(p,q.point) && nav.straight(p,q.point,.21) && !onClosedDoor(M,q.point);
    }
    function match(p, now, fresh, previous=null) {
      const r=state.route;
      if (!state.running || !r) return;
      const prior = fresh ? null : state.progress;
      const q=projectOnRoute(r,p,prior,16);
      if (canMatch(p,q,state.radius) && (!previous || distance(p,q.point)<.01 ||
          (nav.validLeg(previous,q.point) && nav.straight(previous,q.point,.18)))) {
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
      freshWalk(now);state.route=route;state.progress=0;
    }
    function lose(reason) {
      state.lost=true;
      if(!state.paused)state.reason=reason;
      if(state.source==='gps')state.source='last';
      arrival=null;
    }
    function pause(reason) {
      breakSequence();
      state.holding=false;
      lose(reason);
      state.paused=true;state.reason=reason;state.heading=null;state.near=false;
      strideAnchor=jump=null;
    }
    function revoke(){
      freshWalk(0);
      rejected=detour=suspect=lastSample=null;
      // Drop the position and any automatically rerouted path derived from
      // it. An explicitly confirmed landmark may still support step counting.
      jump=arrival=strideAnchor=stride=state.lastFix=null;
      state.near=false;
      lose('denied');
      if(manualBase)return;
      Object.assign(state,{p:null,measuredAt:0,heading:null,source:'waiting',
        radius:0,paused:false,progress:0,route:selectedRoute,reason:'denied'});
    }
    function rejectPosition(at,blocked=false) {
      // Keep the last confirmed fix and the step stream. These callbacks
      // never count as route progress, a new origin or arrival evidence.
      if(!rejected || at-rejected.last>8500)
        rejected={since:jump && at-jump.at<=8500 ? jump.at : at};
      rejected.last=at;
      if(blocked)rejected.walk=null;
      jump=null;
      state.near=false;
      lose('jump');
      return false;
    }
    function clearThreshold() {
      // The west barrier can close under an existing point at 15:00. Move
      // that old anchor only onto free floor on its own side of the barrier.
      const west=K.westFlow,p=state.p;
      if(!p || !west?.near?.(p[0],p[1],.35) || !west.closed() || nav.clear(p,.32))return;
      const safe=floorPoint(M,K,p,2);
      if(safe && !west.crosses(p,safe)){
        state.p=safe;state.near=false;arrival=detour=null;
      }
    }
    // A plausible first corner fix may be waiting for confirmation. Also
    // allow a new sequence of precise fixes to demonstrate an actual walk
    // after a burst of bad data. Repeats and back-and-forth jitter do not
    // build up travel time. The full route still has to fit the time budget.
    function continuedWalk(p,at,quiet,accuracy) {
      if(quiet || accuracy>15){
        if(rejected)rejected.walk=null;
        return false;
      }
      const prev=jump || rejected?.walk;
      if(prev){
        const seconds=(at-prev.at)/1000;
        if(seconds<.75)return false;
        const d=distance(prev.p,p);
        if(seconds<=8.5 && nav.validLeg(prev.p,p)){
          // Measured but unplaced steps can corroborate two noisy fixes.
          // Never add those steps to the route or count a repeated point.
          if(state.holding && unplaced>=2.5 && at-lastStep<=2200 &&
              d>=2 && d<=3.2*seconds+accuracy)return true;
          if(d>=.65 && d<=3.2*seconds+.5 && nav.straight(prev.p,p,.18)){
            if(jump)return d>=2.5 && seconds>=1.5;
            const net=distance(prev.start,p), length=prev.length+d;
            if(net>=.8*length){
              rejected.walk={...prev,p,at,length};
              return net>=2.5 && at-prev.since>=1800;
            }
          }
        }
      }
      if(rejected)rejected.walk={p,at,start:p,since:at,length:0};
      return false;
    }
    function observationTime(p,at,quiet,accuracy) {
      // Repeated bad readings are not independent evidence of a walk. Use
      // the time of the first implausible fix, not the age of the last good
      // one growing unboundedly. Steps continue to move the reference point.
      if(rejected && at-rejected.last>8500)rejected=null;
      if(rejected)rejected.last=at;
      if((jump||rejected) && continuedWalk(p,at,quiet,accuracy)){
        if(rejected)rejected.walk=null;
        return at;
      }
      const first=rejected?.since??(jump && at-jump.at<=8500 ? jump.at : at);
      // A slow provider can repeat an impossible point even on a straight
      // aisle. A new anchor, a real gap or displacement breaks the run.
      if(!suspect || distance(suspect.p,p)>=2.5)suspect={p,at:first};
      return min(first,suspect.at);
    }
    function reachable(p,at,first,acrossWall,quiet) {
      const old=state.p;
      if(!old)return true;
      // The marker may already have advanced using steps. Do not spend the
      // same elapsed seconds again on a shortcut across a wall.
      const seconds=max(0,(first-(acrossWall?state.measuredAt:anchorAt))/1000);
      const travel=3.2*seconds;
      const d=distance(old,p);
      if(!acrossWall)return d<=12.5+travel;
      if(quiet && seconds<45)return false;
      // At a wall end even a short detour can fit within the error radius.
      // Seeing the same point across it twice is not evidence of turning.
      if(seconds<10 && first<at && jump && at-jump.at>=750)return false;
      // A nearby point across a partition may be tens of metres away by
      // foot. Check the legal detour, not the accuracy circle. Avoid a full
      // venue search for short jumps across closed or one-way thresholds.
      const budget=3+travel;
      if(d>budget || (!nav.validLeg(old,p) && seconds<15))return false;
      if(typeof nav.route!=='function')return false;
      const point=at=>({k:'position',at,p:at,h:M.hallAt(...at)||0,name:'定位点'});
      const closed=!!K.westFlow?.closed();
      if(!detour || detour.closed!==closed || distance(detour.from,old)>.45 ||
          !nav.validLeg(old,detour.from) || !nav.straight(old,detour.from,.18) ||
          distance(detour.to,p)>.45 || !nav.validLeg(detour.to,p) ||
          !nav.straight(detour.to,p,.18)){
        const path=nav.route(point(old),point(p),0);
        detour={from:old.slice(),to:p.slice(),closed,meters:path?.dist??Infinity};
      }
      return detour.meters+distance(detour.from,old)+distance(detour.to,p)<=budget;
    }
    function fix(reading, now, still=false) {
      clearThreshold();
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
      // Measure silence from the previous report, including rejected ones.
      // A resumed provider must still pass the normal legal travel checks.
      if(at-lastReading>45000)suspect=null;
      lastReading=at;
      // A callback queued before the restart cannot locate this new leg.
      if(state.holding && (at<heldSince || lastStep-at>1200))return false;
      if(state.holding && acc>15){lose('weak');return false}
      if (acc>35 || (state.p && acc>20 && (manualBase ||
          (state.lastFix && now-state.lastFix.at<90000)))) {
        lose('weak');return false;
      }
      const mapped=raw;
      // Some solid cores have no zone ID. A bad fix in one of them is an
      // indoor obstruction, not evidence that the user left the venue.
      if(state.p && (K.ground?.clear(...raw,.18)===false||onClosedDoor(M,raw)))
        return rejectPosition(min(at,now),true);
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
      // Reject impossible travel before writing any new position or route.
      const reliable=state.measuredAt>0;
      const old=state.p, d=old?distance(p,old):Infinity;
      const acrossWall=old&&(!nav.validLeg(old,p)||!nav.straight(old,p,.18));
      const trustedAnchor=!manualBase && state.lastFix?.at===anchorAt;
      const stationary=quiet && stillAccuracy && acc>=stillAccuracy*.6;
      const hold=stationary?min(18,1.5*min(acc,stillAccuracy)):min(3,acc*.55);
      // A stationary report cannot establish an irreversible crossing.
      // Also keep large jumps between stops out of the arrival and fix
      // caches even when they would just fit the normal walking budget.
      const drift=old && !acrossWall && quiet && lastStep<=anchorAt &&
        (!nav.validLeg(p,old) || (trustedAnchor && stationary && d>=max(12.5,hold)));
      const sampled=min(at,now), observed=observationTime(p,sampled,quiet,acc);
      if(drift && observed-anchorAt<=45000)return rejectPosition(sampled);
      // Compare provider coordinates before snapping to the route. Even a
      // coarse provider can refresh just the timestamp on every footstep.
      const repeated=lastSample && distance(lastSample.p,raw)<.05;
      const stepping=state.running && !state.paused && !state.holding && old && now-lastStep<=2500;
      if(repeated && d>=.5){
        if(stepping && state.source==='steps' && (forwardSteps>=2 || reverseSteps>=3) &&
            (walked>=1 || stepCount-lastSample.steps>=3))lastSample.frozen=true;
        // A stop close to the old point can be a genuine return. A stale
        // coordinate far behind cannot restart a paused walk.
        if(lastSample.frozen && (stepping || d>clamp(acc,3,10))){
          lose('jump');return false;
        }
      }
      if(!reachable(p,sampled,observed,acrossWall,quiet))return rejectPosition(sampled);
      // Do not age out a pending wall check just by resending the same
      // coordinates or suspending the position provider.
      const closeInTime=observed-state.measuredAt<10000;
      const quality=hypot(geo.uncertainty,acc);
      // Step evidence can span several high-frequency watch callbacks.
      // A lone fix must not undo a walk or choose a different aisle. Let
      // precise observations take over again after a break in the walk.
      const recent=stepping &&
        (at-anchorAt<=8500 || (acc>10 && state.lastFix && at-state.lastFix.at<=45000));
      const direction=recent && forwardSteps>=2 ? 1 : recent && reverseSteps>=3 ? -1 : 0;
      const moving=recent && (direction!==0 || walked>=1);
      const coarseWalk=stepping && acc>15 && walked>=1;
      const projection=(moving||coarseWalk) && projectOnRoute(state.route,p,state.progress,16);
      if(coarseWalk && !canMatch(p,projection,quality)){
        lose('weak');return false;
      }
      // Allow a good fix to correct a few missed strides. Require agreement
      // sooner for readings too imprecise to resolve a ten metre aisle.
      const rollback=acc>10 ? 3 : clamp(1.5*acc,3,10);
      const conflict=moving && (!canMatch(p,projection,quality) ||
        abs(projection.d-state.progress)>12 || direction*(projection.d-state.progress)<-rollback);
      // A second independent fix can place the visitor in another corridor.
      // Never draw a direct segment between opposite sides of a wall.
      const large=old && d>max(36,2*acc+state.radius+3*(now-state.measuredAt)/1000);
      if (state.p && reliable && ((acrossWall&&closeInTime) ||
          (!state.paused && now-state.measuredAt<16000 && (conflict||large)))) {
        const agrees=jump && at-jump.at<=12000 && distance(p,jump.p)<=max(7,min(acc,14)) &&
          K.zoneAt(...p)===K.zoneAt(...jump.p) && nav.validLeg(jump.p,p) && nav.straight(jump.p,p,.18);
        if(!agrees || at-jump.at<750 || (conflict && acc>15)){
          if(!agrees)jump={p,at};
          if(!state.paused)state.reason='jump';
          arrival=null;return false;
        }
        resetCourse();strideAnchor=null;
      }
      const first=!state.p||state.paused;
      jump=null;
      if(!recent)resetCourse();
      if(!repeated || lastSample.frozen)lastSample={p:raw,steps:stepCount};
      if (acc<=15) state.lastFix={p,at,accuracy:acc};
      if (finite(c.heading)&&c.heading>=0&&c.heading<360&&finite(c.speed)&&c.speed>.65)
        state.heading=geo.bearing(c.heading);
      // Two consecutive explicit stops and no intervening steps allow more
      // jitter than a missing speed. A better fix, a new zone or resumed
      // movement must be able to release the hold immediately.
      const continuous=old&&!acrossWall&&!state.lost&&!state.paused&&!state.holding&&
        at-anchorAt<=8500&&K.zoneAt(...old)===K.zoneAt(...p);
      const settled=continuous && state.source==='gps' &&
        d<hold && (!finite(c.speed)||c.speed<.45);
      stillAccuracy=quiet&&!moving?acc:0;
      let position=settled?old:p;
      // On a short, observed walk, the current route progress already
      // includes the steps since the last fix. Correct it gradually while
      // observations agree on the same unobstructed part of the route.
      // A fresh start, turn across a wall or recovery always uses the fix.
      if(continuous && !settled && !conflict && direction && acc<=20 && d<=min(18,acc*1.5)){
        // Vary the gain continuously with accuracy and age. A fresh, precise
        // measurement has more influence than a delayed indoor observation.
        const gain=clamp(1/(1+(acc/5)**1.5),.14,.6)*clamp(1-(now-at)/6000,.4,1);
        const change=gain*(projection.d-state.progress);
        const correction=acc>10 && direction*change<-.2 ? -.2*direction : change;
        const adjusted=along(state.route,state.progress+correction);
        if(K.zoneAt(...adjusted)===K.zoneAt(...p)&&nav.validLeg(p,adjusted)&&
          nav.straight(p,adjusted,.21)&&nav.validLeg(old,adjusted)&&
          nav.straight(old,adjusted,.21))position=adjusted;
      }
      if(state.holding || state.paused || conflict || acrossWall || d>12 || now-confirmedAt>30000)
        resetTurn();
      anchor(position,at,quality,'gps',acc<=15);
      if(!settled || first)match(state.p,now,first,old);
      if(!state.paused && acc<=15)notice.reset(min(now,at));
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
      if (!state.confirmStops && acc<=10 && closeEnough && !tooShort && !checkSign.has(r.to.k) &&
          K.zoneAt(...mapped)===K.zoneAt(r.to.at[0],r.to.at[1]) &&
          nav.validLeg(mapped,r.to.at) && nav.straight(mapped,r.to.at,.18)) {
        if(!arrival || at-arrival>8500)arrival=at;
        else if(at-arrival>=1600)finish();
      } else arrival=null;
      return true;
    }
    function finish() {
      freshWalk(0);
      state.arrived=true;state.running=false;state.paused=false;state.reason='';
      state.near=false;
      if(state.route)state.progress=state.route.dist;
    }
    function tick(now) {
      clearThreshold();
      notice.check(now);
      if (state.p && !state.lost && now-anchorAt>8500)lose('timeout');
      if (arrival && now-arrival>8500)arrival=null;
      if (!state.p || (state.paused && state.reason!=='direction')) return;
      if (now-anchorAt>300000 || (state.source==='last'&&!state.holding&&now-anchorAt>45000) ||
          ((state.source==='steps'||state.holding)&&now-lastStep>45000)) pause('stale');
    }
    // A half-turn is relative evidence, never a compass. Confirm it with
    // consecutive walking samples, and use only a recent known travel sign.
    function relativeSign(event, bearing, gap) {
      const turn=event.turn, now=event.at;
      if(bearing!==null) {
        gyroSign=gyroSteps=0;
        if(turn && finite(turn.at) && turn.at<=now)gyroAt=max(gyroAt,turn.at);
        return 0;
      }
      const valid=turn?.reverse===true && finite(turn.angle) && turn.angle>=145 && turn.angle<=180 &&
        finite(turn.at) && turn.at<=now && now-turn.at<=5000;
      if(!valid || turn.at<gyroAt) {
        if(gyroSteps>0)requireDirection=true;
        gyroSign=gyroSteps=0;
        return 0;
      }
      if(turn.at>gyroAt){
        gyroAt=turn.at;gyroSteps=0;
        gyroSign=confirmedSign && turn.at>confirmedAt && now-confirmedAt<=30000 ? -confirmedSign : 0;
      }
      requireDirection=true;
      gyroSteps=gap>1800?1:gyroSteps+1;
      return gyroSteps>=2?gyroSign:0;
    }
    function hold(at, meters) {
      if(!state.holding)heldSince=at;
      state.holding=state.uncertain=true;
      state.near=false;
      strideAnchor=arrival=null;
      // Continue to count real movement. Do not invent a direction or dump
      // deferred steps into a new aisle once the sensors recover.
      unplaced+=meters;
      state.radius=hypot(initialRadius,4+walked*.19)+unplaced;
      if(unplaced+walked>160)pause('drift');
      return false;
    }
    function step(event) {
      const r=state.route;
      if(!event || !finite(event.at)||!finite(event.meters)||event.meters<.2||event.meters>1.4||
         event.at<=lastStep||event.at<anchorAt||!r||!state.running||!state.p||
         (state.paused&&state.reason!=='direction'))return false;
      tick(event.at); if(state.paused&&state.reason!=='direction')return false;
      const gap=lastStep?event.at-lastStep:0;
      const conflictBefore=reverseSteps>0 || mismatch>=2;
      if(gap>2500)resetCourse();
      lastStep=event.at;stepCount++;
      const p=state.p, d=state.progress, m=event.meters;
      const bearing=event.confidence>=.52&&finite(event.heading)&&event.heading>=0&&event.heading<=360
        ?geo.magneticBearing(event.heading):null;
      if(bearing!==null)state.heading=bearing;
      const diff=bearing===null?0:headingDifference(r,d,bearing);
      notice.sample(event.at,bearing,diff);
      forwardSteps=bearing!==null&&diff<=68?forwardSteps+1:0;
      reverseSteps=diff>140?reverseSteps+1:0;
      mismatch=diff>68&&diff<=140?mismatch+1:0;
      if(reverseSteps || mismatch)strideAnchor=null;
      const relative=relativeSign(event,bearing,gap);
      const observed=forwardSteps>=2?1:reverseSteps>=3?-1:0;
      if(observed) {
        confirmedSign=observed;
        confirmedAt=finite(event.headingAt)&&event.headingAt<=event.at?event.headingAt:event.at;
        requireDirection=false;blindMeters=0;
      }
      if(mismatch>=5) {
        // Pause only route extrapolation, not the sensor stream. Consistent
        // steps along the route can resume it even before a GPS callback.
        state.paused=true;state.reason='direction';state.heading=null;
        return hold(event.at,m);
      }
      if(bearing===null) {
        blindMeters+=m;
        if(gap>=4000 || conflictBefore || confirmedSign<0 || blindMeters>22)requireDirection=true;
      }
      const blind=requireDirection && !observed;
      if(!observed && !relative && (blind || state.holding))return hold(event.at,m);
      if ((reverseSteps>0&&reverseSteps<3)||mismatch>=2)return false;
      // Constrain dead reckoning to the chosen walkable route. With no
      // reliable heading only step length is known, not which fork was taken.
      const reverse=relative<0 || reverseSteps>=3;
      const to=clamp(d+(reverse?-m:m),0,r.dist);
      const q=along(r,to);
      if(!nav.validLeg(p,q)){pause('restricted');return false}
      if(!nav.clear(q,.18)||onClosedDoor(M,q))return hold(event.at,m);
      const radius=hypot(initialRadius,4+walked*.19)+unplaced;
      if (walked+unplaced+m>160 || radius>39) {pause('drift');return false}
      walked+=m;
      heldSince=0;
      Object.assign(state,{progress:to,p:q,radius,source:'steps',measuredAt:event.at,
        paused:false,holding:false,uncertain:bearing===null,near:r.dist-to<=7,
        reason:reverse?'reverse':state.reason==='anchorMismatch'?'anchorMismatch':''});
      if(!state.near)arrival=null;
      return true;
    }
    function takeStride(){const result=stride;stride=null;return result}
    return {state, useRoute, restore, manual, atDoor, fix, lose, pause, revoke, step, tick, finish, takeStride, breakSequence};
  }

  W.CPTracker={create, along, projectOnRoute, floorPoint};
})(window);
