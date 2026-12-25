// All output angles are clockwise from the top of the venue plan. Neither a
// route tangent nor a point snapped to a route is a bearing observation.
(function (W) {
  'use strict';
  const finite = Number.isFinite;
  const {abs, min, max, hypot, atan2, PI} = Math;
  const wrap = a => (a % 360 + 360) % 360;
  const delta = (a, b) => wrap(a - b + 180) - 180;
  const blend = (a, b, weight) => wrap(a + delta(b, a) * weight);
  const distance = (a, b) => hypot(b[0] - a[0], b[1] - a[1]);
  const bearing = (a, b) => wrap(atan2(b[0] - a[0], a[1] - b[1]) * 180 / PI);

  // Position differences over one refresh interval often measure GPS noise.
  // A longer baseline is useful only when the intermediate positions agree
  // on a walkable, nearly straight segment. Drop the old leg after a turn.
  function trend(history, nav) {
    if (history.length < 3) return null;
    const end = history[history.length - 1];
    for (let i = 0; i < history.length - 2; i++) {
      const start = history[i], seconds = (end.at - start.at) / 1000;
      if (seconds < 6) break;
      const d = distance(start.p, end.p);
      if (d < max(5, 1.35 * hypot(start.acc, end.acc)) || d / seconds < .48 ||
          d / seconds > 2.6 || !nav.validLeg(start.p, end.p) ||
          !nav.straight(start.p, end.p, .18)) continue;
      const angle = bearing(start.p, end.p);
      let coherent = false;
      for (let j = i + 1; j < history.length - 1; j++) {
        const middle = history[j], half = (middle.at - start.at) / (end.at - start.at);
        if (half < .22 || half > .78) continue;
        coherent = distance(start.p, middle.p) >= d * .14 && distance(middle.p, end.p) >= d * .14 &&
          abs(delta(bearing(start.p, middle.p), angle)) <= 36 &&
          abs(delta(bearing(middle.p, end.p), angle)) <= 36;
        if (!coherent) break;
      }
      if (coherent) return angle;
    }
    return null;
  }

  function create(geo, nav) {
    let history = [], course = null, pending = null, suspect = null, lastAt = -Infinity, turnAt = -Infinity;
    const compass = sample => sample?.confidence >= .52 && finite(sample.heading) &&
      sample.heading >= 0 && sample.heading <= 360 ? geo.magneticBearing(sample.heading) : null;
    function reset() {
      history = []; course = pending = suspect = null; lastAt = turnAt = -Infinity;
    }
    // Call only after CPTracker accepts the position. This short-lived trail
    // never leaves the active page, even when a single fix is remembered.
    function fix(result, now, sample, still=false) {
      const c = result.coords, at = min(result.timestamp, now);
      if (!finite(at) || at <= lastAt || now - at > 3500) return;
      if (at - lastAt > 6000) reset();
      lastAt = at;
      const acc = c.accuracy, speed = c.speed;
      if (!finite(acc) || acc <= 0 || acc > 15 || (still && !finite(speed)) ||
          (finite(speed) && (speed < .35 || speed > 3.2))) {
        history = []; course = pending = suspect = null; return;
      }
      const p = geo.project(c.latitude, c.longitude);
      if (!p.every(finite)) return;
      let track = null;
      if (acc <= 8) {
        history = history.filter(x => at - x.at <= 12000);
        const last = history[history.length - 1];
        if (last && distance(p, last.p) > max(7, 2 * max(last.acc, acc) + 2.7 * (at - last.at) / 1000)) {
          history = []; course = pending = suspect = null;
        }
        if (!history.length || at - history[history.length - 1].at >= 600) {
          history.push({p, at, acc});
          track = trend(history, nav);
        }
      } else history = [];
      const reported = finite(c.heading) && c.heading >= 0 && c.heading < 360 &&
        finite(speed) && speed > .65 ? geo.bearing(c.heading) : null;
      if (reported === null && track === null) {
        if (course?.inferred && history[history.length - 1]?.at === at) course = null;
        return;
      }
      let angle = reported ?? track;
      const phone = now - at <= 800 ? compass(sample) : null;
      const aligned = phone !== null && abs(delta(phone, angle)) <= 27;
      const paired = track !== null && reported !== null && abs(delta(track, reported)) <= 35;
      if (paired) angle = blend(reported, track, .35);
      const recent = course && at - course.at <= 4500;
      const confirms = pending && at - pending.at >= 500 && at - pending.at <= 4500 &&
        abs(delta(angle, pending.angle)) < 30;
      const jump = recent && abs(delta(angle, course.angle)) > 55;
      if (jump && !confirms && !paired && !aligned) {
        if (!pending || abs(delta(angle, pending.angle)) >= 30 || at - pending.at > 4500)
          pending = {angle, at};
        return;
      }
      // A single platform course can show a direction with the compass off,
      // but cannot by itself overrule a reliable compass or steer footsteps.
      const compatible = course && at - course.at <= 6500 && abs(delta(angle, course.angle)) < 30;
      const repeated = compatible && at - course.since >= 500;
      if (repeated && at - course.at < 3500) angle = blend(course.angle, angle, .64);
      course = {angle, at, reference:aligned ? phone : null, inferred:reported === null,
        since: compatible ? course.since : at,
        strong: !!(paired || repeated || confirms || (reported === null && track !== null))};
      if (aligned) suspect = null;
      else if (phone !== null && course.strong && abs(delta(phone, angle)) > 45)
        suspect = {phone, at};
      pending = null;
    }
    function read(now, sample, still=false) {
      const phone = compass(sample);
      const age = course ? now - course.at : Infinity;
      if (age >= 0 && age <= 3800 && !(course.inferred && still)) {
        // A course from before a corner must not hold the arrow on the old
        // aisle. An already conflicting compass cannot establish such a turn.
        const turn = phone !== null && course.reference !== null
          ? abs(delta(phone, course.reference)) : 0;
        if (age > 650 && turn > 38 && turn < 110 && sample.confidence >= .6)
          return {kind:'compass', angle:phone, confidence:sample.confidence};
        const same = phone !== null && abs(delta(course.angle, phone)) <= 45;
        if (same || phone === null || (course.strong && age <= 3300)) {
          // Blend across 359°/0° on the short arc. Two conflicting headings
          // never average into an invented perpendicular direction.
          const weight = course.strong ? .25 : .65;
          const angle = same ? blend(course.angle, phone, weight) : course.angle;
          return {kind:'course', angle, confidence:age <= 3300 && (course.strong || same) ? .72 : .4};
        }
      }
      // A metal structure or the way a phone is held can make a stable
      // compass misleading. Don't revive a known conflict on one missed fix.
      if (phone === null || (suspect && now - suspect.at < 6500 &&
          abs(delta(suspect.phone, phone)) < 22)) return null;
      return {kind:'compass', angle:phone, confidence:sample.confidence};
    }
    function correctStep(step) {
      const h = read(step.at, step);
      if (!h) return step.confidence >= .52 ? {...step, heading:null, confidence:0} : step;
      if (h.kind !== 'course' || h.confidence < .52) return step;
      // CPTracker.step receives a magnetic bearing, including in the replay.
      return {...step, heading:wrap(geo.toTrue(h.angle) - geo.declination),
        headingAt:course.at, confidence:h.confidence};
    }
    // A rotated screen changes which edge the compass describes.
    function rotate() {
      suspect = null;
      if (course) course.reference = null;
    }
    // A previously valid platform course can outlive a short U-turn. A
    // confirmed turn invalidates pre-turn evidence without creating a bearing.
    function turned(at) {
      if(!finite(at) || at<=turnAt)return;
      turnAt=at;
      if(course && course.at<=at)course=null;
      if(pending && pending.at<=at)pending=null;
      if(suspect && suspect.at<=at)suspect=null;
      history=history.filter(entry=>entry.at>at);
      lastAt=max(lastAt,at);
    }
    return {fix, read, correctStep, rotate, turned, reset};
  }
  W.CPDirection = {create};
})(window);
