// A live position can guide the order. Only fixed event stops enter the preview.
(function (W) {
  'use strict';

  const SHORT_LIST = 7;
  const failure = code => Object.assign(new Error(code), { code });
  const hasPoint = p => Array.isArray(p?.at) && Number.isFinite(p.at[0]) && Number.isFinite(p.at[1]);

  // Minimum open path from index 0. Costs can differ in each direction.
  function shortest(cost, automatic) {
    const memo = cost.map(() => []);
    function visit(from, mask) {
      if (!mask) return { dist: 0, path: [] };
      if (memo[from][mask]) return memo[from][mask];
      let best = { dist: Infinity };
      for (let to = 1; to < cost.length; to++) {
        if (!(mask & (1 << to)) || !Number.isFinite(cost[from][to])) continue;
        const tail = visit(to, mask ^ (1 << to));
        const dist = cost[from][to] + tail.dist;
        // Break ties in total walking distance by the shorter approach.
        const nearer = automatic && from === 0 && best.path && dist === best.dist &&
          cost[0][to] < cost[0][best.path[0]];
        if (dist < best.dist || nearer) best = { dist, path: [to, ...tail.path] };
      }
      return memo[from][mask] = best;
    }
    // Bit zero (the fixed first stop or the ordering origin) is already visited.
    const best = visit(0, (1 << cost.length) - 2);
    return best.path && [0, ...best.path];
  }

  async function compareRoutes(M, places, route, automatic) {
    // Start with lower bounds. Only run the expensive map search for a leg
    // that can still improve the order. Never draw an unmeasured connection.
    const cost = places.map(a => places.map(b =>
      M.nav.restricted(a, b) ? Infinity : M.distance(a.at, b.at)));
    const cache = places.map(() => []);
    let skipApproach = false;
    for (;;) {
      const path = shortest(cost, automatic);
      if (!path) {
        if (!automatic || skipApproach) throw failure('unreachable');
        // A visitor outside an exit-only hall cannot enter it. Allow any first
        // stop for the preview, keeping every restriction between stops.
        skipApproach = true;
        cost[0].fill(0);
        continue;
      }
      const i = path.findIndex((to, i) => i > (skipApproach ? 1 : 0) && !cache[path[i - 1]][to]);
      if (i === -1) {
        if (automatic) path.shift();
        const order = path.map(index => places[index]);
        const legs = path.slice(1).map((to, j) => cache[path[j]][to]);
        return { order, legs };
      }
      const from = path[i - 1], to = path[i];
      const leg = await route(places[from], places[to]);
      cache[from][to] = leg;
      cost[from][to] = leg ? leg.dist : Infinity;
    }
  }

  // Visit every stop inside the exit-only hall before leaving it.
  // Outdoor stops (h = 0) are spread across the site, so compare them freely.
  function* nearby(start, rest, exitHall) {
    const groups = new Map();
    for (const p of rest) {
      if (!groups.has(p.h)) groups.set(p.h, []);
      groups.get(p.h).push(p);
    }
    let current = start;
    while (groups.size) {
      const sameHall = (exitHall && groups.get(exitHall)) || (current.h && groups.get(current.h));
      let best = Infinity, group, index;
      for (const candidates of groups.values()) {
        if (sameHall && candidates !== sameHall) continue;
        for (let i = 0; i < candidates.length; i++) {
          const p = candidates[i].at;
          const dx = current.at[0] - p[0], dy = current.at[1] - p[1];
          const d = dx * dx + dy * dy;
          if (d < best) { best = d; group = candidates; index = i; }
        }
      }
      current = group.splice(index, 1)[0];
      if (!group.length) groups.delete(current.h);
      yield current;
    }
  }

  async function follow(start, rest, route) {
    const order = [start], legs = [];
    for (const next of rest) {
      const leg = await route(order[order.length - 1], next);
      if (!leg) throw failure('unreachable');
      order.push(next);
      legs.push(leg);
    }
    return { order, legs };
  }

  function overview(M, { order, legs }, preference, closed) {
    const from = order[0], to = order[order.length - 1], p = from.at.slice(0, 2);
    const result = {
      order, legs, from, to, preference, closed, points: [p], lens: [0],
      stops: [{ kind: 'from', label: M.nav.title(from), p, d: 0 }],
      dist: 0, ops: 0, ordinary: 0, narrow: 0,
      exitHall: 0, exitsSeven: false, westGate: false, westSide: false, seam: false
    };
    for (const leg of legs) {
      const offset = result.dist;
      for (let i = 1; i < leg.points.length; i++) {
        result.points.push(leg.points[i]);
        result.lens.push(offset + leg.lens[i]);
      }
      for (const stop of leg.stops.slice(1)) {
        const kind = stop.kind === 'to' && leg.to !== to ? 'via' : stop.kind;
        result.stops.push({ ...stop, kind, d: offset + stop.d });
      }
      for (const key of ['dist', 'ops', 'ordinary', 'narrow']) result[key] += leg[key];
      for (const key of ['exitHall', 'exitsSeven', 'westGate', 'westSide', 'seam']) result[key] ||= leg[key];
    }
    result.minutes = Math.ceil(result.dist / 66);
    return result;
  }

  async function plan(M, places, startId, preference = 0, options = {}) {
    const ordered = options.ordered === true;
    const automatic = startId === null && !ordered;
    function checkAbort() {
      if (options.signal?.aborted) throw Object.assign(failure('aborted'), { name: 'AbortError' });
    }
    checkAbort();
    if (!Array.isArray(places) || !places.length) throw failure('invalid');
    const ids = new Set();
    let exitHall = 0;
    for (const p of places) {
      if (!hasPoint(p) || !p.id || M.index[p.id] !== p || p.k === 'position' ||
          p.k === 'external' || ids.has(p.id)) throw failure('invalid');
      ids.add(p.id);
      // No ordering can start inside two different exit-only halls.
      if (M.nav.isExitOnly(p.h)) {
        if (exitHall && exitHall !== p.h) throw Object.assign(failure('restricted'), { hall: p.h });
        exitHall = p.h;
      }
    }
    let start, rest;
    if (automatic) {
      const { origin } = options;
      start = hasPoint(origin) && M.nav.clear(origin.at, .263) ? origin : M.hub;
      rest = places;
    } else {
      if (!ids.has(startId) || ordered && places[0].id !== startId) throw failure('invalid');
      start = M.index[startId];
      rest = places.filter(p => p !== start);
      const blocked = rest.find((p, i) => M.nav.restricted(ordered ? places[i] : start, p));
      if (blocked) throw Object.assign(failure('restricted'), { hall: blocked.h });
    }
    if (places.some(p => !M.nav.clear(p.at, .263))) throw failure('unreachable');
    preference = (preference | 0) & 3;

    const compare = !ordered && rest.length > 1 && places.length <= SHORT_LIST;
    // The search never returns to its start. For automatic ordering it can
    // test one approach per stop as well as every directed pair of stops.
    const total = Math.max(1, compare ? rest.length ** 2 : places.length - 1);
    let reported = -1;
    function report(done) {
      if (done > reported && (done === 0 || done === total || done - reported >= total / 100)) {
        reported = done;
        options.progress?.(done, total);
      }
      checkAbort();
    }

    report(0);
    const flow = W.HallKit.westFlow, changed = Symbol();
    for (;;) {
      // A plan that spans a west gate change must use one set of rules throughout.
      const closed = flow.closed();
      let done = 0, deadline;
      async function pause() {
        await new Promise(resolve => setTimeout(resolve, 0));
        deadline = performance.now() + 12;
      }
      async function route(a, b) {
        if (!done) await pause();
        checkAbort();
        if (closed !== flow.closed()) throw changed;
        const leg = M.nav.route(a, b, preference);
        report(++done);
        // Process pending cancellation even when the last leg was expensive.
        if (performance.now() >= deadline || done % 64 === 0) await pause();
        checkAbort();
        if (closed !== flow.closed()) throw changed;
        return leg;
      }
      try {
        let trip;
        if (compare) {
          trip = await compareRoutes(M, [start, ...rest], route, automatic);
        } else {
          const stops = ordered ? rest : nearby(start, rest, exitHall);
          trip = await follow(automatic ? stops.next().value : start, stops, route);
        }
        const result = overview(M, trip, preference, closed);
        report(total);
        if (closed === flow.closed()) return result;
      } catch (error) {
        if (error !== changed) throw error;
      }
    }
  }

  W.CPTripPlanner = { plan };
})(window);
