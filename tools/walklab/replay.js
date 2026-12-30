// 采集结束后才运行。两组共用已确认的步伐与融合朝向，只改变定位回调是否送达。
(function (W) {
  'use strict';
  const finite = Number.isFinite;
  const rad = Math.PI / 180;
  const wrap = a => (a % 360 + 360) % 360;
  const validAngle = a => finite(a) && a >= 0 && a <= 360;
  const epoch = 1e9; // CPTracker 使用毫秒时间戳，0 表示还没有读数。
  const unavailable = text => ({ok:false, text});
  const distance = (a, b) => a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : null;

  // 只用屏蔽区间外的两端定位定向。中位数减少单个跳点对整段方向的影响。
  function center(fixes) {
    return ['x', 'y'].map(key => {
      const values = fixes.map(f => f[key]).sort((a, b) => a - b);
      return (values[Math.floor(values.length / 2)] + values[Math.floor((values.length - 1) / 2)]) / 2;
    });
  }

  function transform(route, a, b) {
    const geo = W.CPGeo;
    // 在通道起点留一点余量，避免起步时的负向抖动被截到零。
    const origin = W.CPTracker.along(route, Math.min(20, (route.dist - distance(a, b)) / 2));
    const end = route.points.at(-1);
    const tangent = Math.atan2(end[0] - origin[0], origin[1] - end[1]) / rad;
    const turn = geo.toTrue(tangent) - Math.atan2(b[0] - a[0], b[1] - a[1]) / rad;
    const angle = geo.bearing(turn) * rad, c = Math.cos(angle), s = Math.sin(angle);
    return e => {
      const at = epoch + e.t;
      if (e.type === 'step') {
        // 记录的是融合后的真北角。CPTracker.step 的输入约定是磁北角。
        const heading = validAngle(e.angle) ? wrap(e.angle + turn - geo.declination) : null;
        return {at, meters:e.meters, heading, confidence:e.confidence};
      }
      // 本地坐标向东、向北，图上向右、向下。保留横向偏移和每一米实测位移。
      const x = e.x - a[0], y = e.y - a[1];
      const [latitude, longitude] = geo.unproject(origin[0] + c*x + s*y, origin[1] + s*x - c*y);
      const heading = validAngle(e.course) ? wrap(e.course + turn) : null;
      const coords = {latitude, longitude, accuracy:e.accuracy, speed:e.speed, heading};
      return {at, timestamp:at - (e.age ?? 0), coords};
    };
  }

  function compare(run) {
    if (!Array.isArray(run?.events) || !run.events.length) return unavailable('没有可回放的记录。');
    if (run.mode !== 'return' && run.mode !== 'straight')
      return unavailable('自由行走没有指定直线段，未做断讯对照。');
    const events = run.events.filter(e => finite(e?.t) && e.t >= 0 &&
      (!finite(run.duration) || e.t <= run.duration)).sort((a, b) => a.t - b.t);
    const mark = id => events.find(e => e.type === 'mark' && e.id === id)?.t;
    const start = mark('start'), stop = mark(run.mode === 'return' ? 'turn' : 'end');
    const visibility = events.filter(e => e.type === 'hide' || e.type === 'show');
    const previous = visibility.filter(e => e.t < start).at(-1);
    if (previous?.type === 'hide' || visibility.some(e => e.t >= start && e.t <= (stop ?? Infinity)))
      return unavailable('首段切过后台，步伐和定位都可能中断，未做断讯对照。');
    if (!(stop > start)) return unavailable('缺少完整的首段直线标记，无法回放。');
    if (stop - start < 12000) return unavailable('首段不足 12 秒，请保持前台直走久一些再试。');

    const from = (start + stop) / 2 - 5000, to = from + 10000;
    // 可沿用起步前静置时的近期定位，但不能把上一次前台的迟到坐标带进来。
    const since = Math.max(start - 8500, previous?.t ?? 0);
    const observations = events.filter(e => {
      if (e.t > stop) return false;
      if (e.type === 'step') return e.t >= start && finite(e.meters) && e.meters > 0;
      return e.type === 'fix' && [e.x, e.y, e.accuracy, e.age ?? 0].every(finite) &&
        e.accuracy > 0 && e.t >= since && e.t - (e.age ?? 0) >= since;
    });
    const fixes = observations.filter(e => e.type === 'fix');
    if (!fixes.length) return unavailable('没有可用的定位记录，无法比较断讯前后的位置。');
    const usable = fixes.filter(e => e.accuracy <= 35 && (e.age ?? 0) >= -1500 && (e.age ?? 0) <= 8500);
    const early = usable.filter(e => e.t < from);
    const late = usable.filter(e => e.t >= to && e.t - (e.age ?? 0) >= to);
    if (!early.length) return unavailable('模拟断讯前没有可用定位，无法确定起点。');
    if (!late.length) return unavailable('模拟断讯后没有可用的新定位，无法判断恢复。');
    const a = center(early.slice(0, 3)), b = center(late.slice(-3));
    if (distance(a, b) < 4) return unavailable('首尾定位相距不足 4 米，无法确定直行方向。');
    const route = W.MapCP.nav.route('hub', 'cos');
    if (!route || distance(a, b) > route.dist) return unavailable('无法将这段定位放入对照通道，请缩短直行距离重试。');

    const samples = observations.map(transform(route, a, b));
    const before = samples.filter(e => e.at < epoch + from);
    const during = samples.filter(e => e.at >= epoch + from && e.at < epoch + to);
    const after = samples.filter(e => e.at >= epoch + to);
    const masked = during.filter(e => e.coords).length;
    if (!masked) return unavailable('中段本来就没有定位回调，无法模拟额外断讯。');

    function replay(mask) {
      const tracker = W.CPTracker.create(W.MapCP, W.HallKit, W.CPGeo);
      tracker.useRoute(route, before[0].at);
      const state = tracker.state;
      function feed(e) {
        tracker.tick(e.at);
        return e.coords ? tracker.fix(e, e.at) : tracker.step(e);
      }
      before.forEach(feed);
      tracker.tick(epoch + from);
      if (!state.p || state.paused || state.lost) return null;
      const origin = state.p;
      let accepted = 0, steps = 0, uncertain = 0;
      for (const e of during) {
        if (e.coords) {
          if (!mask && feed(e)) accepted++;
        } else if (feed(e)) {
          steps++;
          if (state.uncertain) uncertain++;
        }
      }
      tracker.tick(epoch + to);
      const p = state.paused ? null : state.p;
      const result = {p, meters:distance(origin, p), held:state.source === 'last',
        accepted, steps, uncertain, recoveryMs:null};
      for (const e of after) {
        if (feed(e) && e.coords && e.timestamp >= epoch + to &&
            !state.paused && !state.lost && result.recoveryMs === null) {
          result.recoveryMs = e.at - epoch - to;
        }
      }
      return result;
    }

    const normal = replay(false), gap = replay(true);
    if (!normal || !gap) return unavailable('中段开始前定位已中断或暂停，无法做成对对照。');
    if (!normal.accepted) return unavailable('正常回放也没有采纳中段定位，无法比较额外断讯的影响。');
    const separation = distance(normal.p, gap.p);
    const steps = during.length - masked;
    const movement = r => !r.p ? '已暂停' : r.held ? '保留上次位置' : '估计位移 ' + r.meters.toFixed(1) + ' 米';
    const text = [
      (run.mode === 'return' ? '去程' : '直行') + '中段模拟屏蔽定位 10 秒（' + masked + ' 条），保留原步伐和朝向。',
      '正常组' + movement(normal) + '，断讯组' + movement(gap) + '。',
      steps ? '共 ' + steps + ' 步，正常组采纳 ' + normal.steps + ' 步，断讯组接续 ' + gap.steps + ' 步。' :
        '这段没有确认步伐，无法检验计步接续。',
      gap.uncertain ? gap.uncertain + ' 步缺少可靠朝向，按路线推算。' : '',
      gap.recoveryMs === null ? '至首段结束仍未重新采纳新定位。' :
        '解除屏蔽后 ' + (gap.recoveryMs / 1000).toFixed(1) + ' 秒重新采纳新定位。',
      separation === null ? '暂停时无法比较位置。' : '屏蔽结束时两组相距 ' + separation.toFixed(1) +
        ' 米，仅反映估计差异，不能判断实际定位精度。'
    ].join('');
    return {ok:true, text, from, to, masked, steps, normalSteps:normal.steps, gapSteps:gap.steps,
      normalMeters:normal.meters, gapMeters:gap.meters, separation, recoveryMs:gap.recoveryMs};
  }

  W.WalkReplay = {compare};
})(window);
