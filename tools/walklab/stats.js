// 只接收本轮的相对米制位置和相对毫秒。浏览器和离线复验共用同一套计算。
(function () {
  'use strict';
  const modes = { return: '原路折返', straight: '直线', free: '自由步行' };
  const fields = {
    mark: ['id'], fix: ['x', 'y', 'accuracy', 'age', 'speed', 'course'],
    heading: ['angle', 'kind'], step: ['meters', 'angle', 'confidence'],
    hide: [], show: [], calibration: ['ok'], motion: ['frames'], error: ['code'], signal: ['value']
  };
  const range = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
  const angle = n => range(n, 0, 360);
  function check(ok) {
    if (!ok) throw new TypeError('记录格式无效。请使用走测页导出的相对数据。');
  }
  function record(obj, allowed) {
    check(obj && typeof obj === 'object' && !Array.isArray(obj));
    const proto = Object.getPrototypeOf(obj);
    check(!proto || !Object.getPrototypeOf(proto));
    for (const key of Reflect.ownKeys(obj)) {
      check(allowed.includes(key) && 'value' in Object.getOwnPropertyDescriptor(obj, key));
    }
  }
  function validate(run) {
    record(run, ['mode', 'distance', 'duration', 'events']);
    const { mode, distance, duration, events } = run;
    check(typeof mode === 'string' && Object.hasOwn(modes, mode));
    check(distance === null || range(distance, 1, 1000));
    // 给 20 分钟处的停止回调预留调度余量，绝不接受日历时间戳。
    check(range(duration, 0, 21 * 60000) && Array.isArray(events) && events.length <= 100000);
    for (const e of events) {
      const type = e && Object.getOwnPropertyDescriptor(e, 'type')?.value;
      check(typeof type === 'string' && /^[a-z][a-zA-Z0-9_-]{0,31}$/.test(type));
      record(e, ['type', 't', ...(Object.hasOwn(fields, type) ? fields[type] : [])]);
      check(range(e.t, 0, duration));
      switch (type) {
        case 'mark': check(['start', 'turn', 'end'].includes(e.id)); break;
        case 'fix':
          check(range(e.x, -100000, 100000) && range(e.y, -100000, 100000));
          check(range(e.accuracy, 0, 1000000) && e.accuracy > 0 && range(e.age, 0, 60000));
          check((e.speed == null || range(e.speed, 0, 1000)) && (e.course == null || angle(e.course)));
          break;
        case 'motion': check(Number.isInteger(e.frames) && range(e.frames, 1, 100000)); break;
        case 'step':
          check(range(e.meters, 0, 2) && e.meters > 0 && (e.angle == null || angle(e.angle)));
          check(e.confidence == null || range(e.confidence, 0, 1));
          break;
        case 'heading': check(angle(e.angle) && ['compass', 'course'].includes(e.kind)); break;
        case 'calibration': check(typeof e.ok === 'boolean'); break;
        case 'error': check(['timeout', 'denied', 'unavailable', 'motion', 'orientation', 'stale'].includes(e.code)); break;
        case 'signal': check(['normal', 'weak', 'none', 'finding'].includes(e.value)); break;
      }
    }
  }

  const round = n => Math.round(n * 1e6) / 1e6;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const ofType = (events, type) => events.filter(e => e.type === type);
  function median(values) {
    if (!values.length) return null;
    values.sort((a, b) => a - b);
    return (values[(values.length - 1) >> 1] + values[values.length >> 1]) / 2;
  }
  function span(points) {
    return points.length ? points[points.length - 1].t - points[0].t : 0;
  }
  // 打点前会先结算累计运动帧。同一毫秒按实际写入顺序区分静置、去程、回程和收尾。
  const before = (e, mark) => e.t < mark.t || e.t === mark.t && e.order < mark.order;
  function timeline(run) {
    const data = [], gaps = [], marks = {};
    const calibrations = { success: 0, failure: 0 };
    let since = 0, hidden = false, lastFix = -Infinity, calibrated = null;
    const sorted = run.events.slice().sort((a, b) => a.t - b.t);
    for (const [order, e] of sorted.entries()) {
      if (e.type === 'hide' && !hidden) {
        gaps.push({ from: e.t, to: run.duration });
        hidden = true;
      } else if (e.type === 'show' && hidden) {
        hidden = false;
        gaps[gaps.length - 1].to = since = e.t;
      } else if (!hidden) {
        if (e.type === 'mark') {
          if (!marks[e.id]) marks[e.id] = { t: e.t, since, order };
        } else if (e.type === 'calibration') {
          calibrated = e.ok;
          calibrations[e.ok ? 'success' : 'failure']++;
        } else {
          // 定位按测量时间归段。切回前台后到达的上一段旧位置不能借给新段。
          let t = e.t;
          if (e.type === 'fix') {
            t -= e.age;
            if (t < since || t <= lastFix || e.age > 8500) continue;
            lastFix = t;
          }
          data.push({ ...e, t, since, order });
        }
      }
    }
    return { data, gaps, marks, calibrated, calibrations, since };
  }

  function stationary(data, start) {
    const samples = data.filter(e => e.since === start.since && before(e, start));
    const points = ofType(samples, 'fix'), spanMs = span(points);
    let driftM = null;
    if (points.length >= 5 && spanMs >= 12000) {
      const center = { x: median(points.map(p => p.x)), y: median(points.map(p => p.y)) };
      driftM = round(points.reduce((max, p) => Math.max(max, dist(center, p)), 0));
    }
    const steps = ofType(samples, 'step').length || (samples.some(e => e.type === 'motion') ? 0 : null);
    return { fixes: points.length, spanMs, driftM, steps };
  }

  // 相邻间隔只比较同一段前台内的测量时间。最长空窗还包括每次进入、离开前台的两端。
  function fixTiming(fixes, start, stop, gaps) {
    if (!fixes.length || stop <= start.t) return { fixIntervalMs: null, maxFixGapMs: null };
    const intervals = [];
    let left = start.t, since = start.since, index = 0, longest = 0;
    function measure(right) {
      let previous = null;
      while (index < fixes.length && fixes[index].since === since) {
        const t = fixes[index++].t;
        if (previous !== null) intervals.push(t - previous);
        longest = Math.max(longest, t - (previous ?? left));
        previous = t;
      }
      longest = Math.max(longest, right - (previous ?? left));
    }
    for (const gap of gaps) {
      if (gap.to <= since || gap.from >= stop) continue;
      measure(gap.from);
      left = since = gap.to;
    }
    measure(stop);
    return { fixIntervalMs: median(intervals), maxFixGapMs: longest || null };
  }

  // 端点采用最近的一笔读数。附近还需另一笔支持，避免把很久以前的点当成打点位置。
  function anchor(points, mark) {
    if (!mark) return null;
    const near = points.filter(p => p.since === mark.since && Math.abs(p.t - mark.t) <= 4500 && p.accuracy <= 35);
    if (span(near) < 1000) return null;
    const gap = p => Math.abs(p.t - mark.t);
    const best = near.reduce((a, b) => gap(a) <= gap(b) ? a : b);
    return gap(best) <= 2500 ? best : null;
  }

  // 各类样本按测量时间有序。去程取最后一段，回程取第一段，忽略不足两秒的零星读数。
  function nearestRun(samples, outbound, split) {
    let best = null;
    for (let i = 0, j; i < samples.length; i = j) {
      j = i + 1;
      while (j < samples.length && !split(samples[j - 1], samples[j])) j++;
      if (j - i < 3 || samples[j - 1].t - samples[i].t < 2000) continue;
      best = samples.slice(i, j);
      if (!outbound) break;
    }
    return best;
  }

  const difference = (a, b) => Math.abs((a - b + 540) % 360 - 180);
  // 一秒内的多次刷新只贡献一个向量。用圆周平均跨过 359°/0°，方向分散时不判转向。
  function direction(headings) {
    if (!headings) return null;
    const bins = new Map();
    for (const e of headings) {
      const second = Math.floor(e.t / 1000), a = e.angle * Math.PI / 180;
      const bin = bins.get(second) || { x: 0, y: 0, n: 0 };
      bin.x += Math.sin(a);
      bin.y += Math.cos(a);
      bin.n++;
      bins.set(second, bin);
    }
    let x = 0, y = 0;
    for (const bin of bins.values()) { x += bin.x / bin.n; y += bin.y / bin.n; }
    if (bins.size < 3 || Math.hypot(x, y) < .7 * bins.size) return null;
    return Math.atan2(x, y) * 180 / Math.PI;
  }
  function legDirection(samples, turn, outbound) {
    // 先找连续步伐。没有足够步数时，才用持续有速度的定位佐证行进。
    const paused = (a, b) => b.t - a.t > 1800;
    const moving = nearestRun(ofType(samples, 'step'), outbound, paused) ??
      nearestRun(samples.filter(e => e.type === 'fix' && e.accuracy <= 35 && e.speed > .65), outbound, paused);
    if (!moving) return null;
    // 只在行进段靠近折返点的十秒内取方向，避开打点前后一秒和方向跳变。
    const first = moving[0].t, last = moving.at(-1).t;
    const left = outbound ? Math.max(first, last - 10000) : Math.max(first, turn.t + 1000);
    const right = outbound ? Math.min(last, turn.t - 1000) : Math.min(last, first + 10000);
    const headings = samples.filter(e => e.type === 'heading' && e.t >= left && e.t <= right);
    return direction(nearestRun(headings, outbound, (a, b) =>
      b.t - a.t > 1500 || difference(a.angle, b.angle) > 45));
  }
  function headingChange(walking, turn) {
    const out = legDirection(walking.filter(e => before(e, turn)), turn, true);
    const back = legDirection(walking.filter(e => !before(e, turn)), turn, false);
    return out === null || back === null ? null : round(difference(out, back));
  }
  function comparison(stepM, referenceM, valid) {
    const errorM = valid && stepM !== null && referenceM !== null ? round(stepM - referenceM) : null;
    const errorPct = errorM === null ? null : round(100 * errorM / referenceM);
    return { referenceM, errorM, errorPct };
  }
  function analyze(run) {
    validate(run);
    const { mode, duration } = run;
    const { data, gaps, marks, calibrated, calibrations, since } = timeline(run);
    const returning = mode === 'return', reference = mode === 'free' ? null : run.distance;
    const start = marks.start;
    const end = start && marks.end?.t > start.t ? marks.end : null;
    const stop = Math.max(start?.t ?? 0, marks.end?.t ?? duration);
    const turn = returning && marks.turn?.t > start?.t && (!marks.end || marks.turn.t < stop)
      ? marks.turn : null;
    const complete = !!end && (!returning || !!turn);
    const still = stationary(data, start || { since, t: Infinity });
    const walking = data.filter(e => start && !before(e, start) && (!marks.end || before(e, marks.end)));
    const points = ofType(data, 'fix'), fixes = ofType(walking, 'fix');
    const from = anchor(points, start), mid = anchor(points, turn), to = anchor(points, end);
    const countingFrames = data.some(e => e.type === 'motion');
    const legs = [];
    let observedMovement = true;
    function leg(id, begin, finish, a, b) {
      const left = begin.t, right = finish?.t ?? stop;
      const samples = walking.filter(e => !before(e, begin) && (!finish || before(e, finish)));
      const hidden = gaps.filter(g => g.from < right && g.to > left);
      const lostMs = hidden.reduce((sum, g) => sum + Math.min(g.to, right) - Math.max(g.from, left), 0);
      const motion = ofType(samples, 'motion'), steps = ofType(samples, 'step'), locations = ofType(samples, 'fix');
      const motionFrames = motion.reduce((sum, e) => sum + e.frames, 0);
      const count = steps.length || (motionFrames ? 0 : null);
      const stepM = count === null ? null : round(steps.reduce((sum, e) => sum + e.meters, 0));
      // 有每秒心跳时检查首尾和中间的空档。缺帧不影响独立的定位读数。
      const gap = countingFrames && (right - (motion.at(-1)?.t ?? left) > 3000 ||
        motion.some((e, i) => e.t - (motion[i - 1]?.t ?? left) > 3000));
      const interrupted = !!hidden.length || gap;
      const local = locations.filter(p => p.accuracy <= 35);
      const changed = span(local) >= 1000 && local.some(p => dist(p, local[0]) > .01);
      if (!changed) observedMovement = false;
      const displacementM = !hidden.length && changed && a && b && a.t < b.t
        ? round(dist(a, b)) : null;
      legs.push({ id, complete: !!finish, interrupted, walkingMs: right - left - lostMs, motionFrames,
        steps: count, stepM, ...comparison(stepM, reference, !!finish && !interrupted),
        fixes: locations.length, displacementM });
    }
    if (start) leg('out', start, returning ? turn : end, from, returning ? mid : to);
    if (turn) leg('back', turn, end, mid, to);
    const total = key => legs.reduce((sum, l) => sum + (l[key] ?? 0), 0);
    const walkInterrupted = legs.some(l => l.interrupted);
    const interrupted = !!gaps.length || walkInterrupted;
    const steps = legs.some(l => l.steps !== null) ? total('steps') : null;
    const stepM = steps === null ? null : round(total('stepM'));
    const referenceM = reference === null ? null : reference * (returning ? 2 : 1);
    const comparable = complete && !walkInterrupted && legs.every(l => l.steps !== null);
    const continuous = complete && !gaps.some(g => g.from < stop && g.to > start.t);
    const headings = ofType(walking, 'heading');
    const turnDeg = turn && continuous && !walkInterrupted ? headingChange(walking, turn) : null;
    const turnDetected = turnDeg === null ? null : turnDeg >= 120;
    // 仅两端有点或全程定位冻结时，不能由相同的起终坐标推出“完美闭合”。
    const closureM = turn && continuous && from && to && from.t < to.t && observedMovement
      ? round(dist(from, to)) : null;
    const accuracyM = median(fixes.map(p => p.accuracy));
    const warnings = [];
    if (!complete) warnings.push('打点不全，不能比较全程。');
    if (walkInterrupted) warnings.push('有中断，仅累计收到的步数，受影响路段不算距离误差。');
    else if (interrupted) warnings.push('页面曾切到后台，静置只取最后一段。');
    if (legs.some(l => l.steps === null)) warnings.push('有路段缺少运动数据。');
    if (steps === 0) warnings.push('有运动帧，但未识别到步伐。');
    if (still.steps > 1) warnings.push('准备阶段识别到多步，静置漂移不可靠。');
    if (still.driftM === null) warnings.push('静置需至少 5 个定位且跨 12 秒。');
    if (still.driftM === 0) warnings.push('静置读数重合，可能是重复定位。');
    if (!fixes.length) warnings.push('步行期间没有可用定位。');
    else if (accuracyM > 30) warnings.push('手机自报的定位半径较大。');
    if (returning && complete && closureM === null) warnings.push('定位不足或中断，无法计算闭合差。');
    if (returning && complete && turnDeg === null) warnings.push('折返前后缺少连续行进或稳定方向的证据。');
    const result = { mode, complete, interrupted, walkingMs: total('walkingMs'), totalFixes: points.length, fixes: fixes.length,
      accuracyM, ...fixTiming(fixes, start, stop, gaps), still, motionFrames: total('motionFrames'), steps, stepM,
      ...comparison(stepM, referenceM, comparable), legs, closureM, headings: headings.length, turnDeg,
      turnDetected, calibrated, calibrations, warnings };
    reports.set(run, { result, text: format(result) });
    return result;
  }

  const meters = n => n === null ? '无数据' : n.toFixed(1) + ' 米';
  const seconds = ms => ms === null ? '无数据' : ms < 100 ? '不足 0.1 秒' : (ms / 1000).toFixed(1) + ' 秒';
  const signed = n => (n > 0 ? '+' : '') + n.toFixed(1);
  function line(label, s) {
    const values = [label, s.steps === null ? '无计步数据' : s.steps + ' 步，累计 ' + meters(s.stepM)];
    if (s.referenceM !== null) values.push('参考 ' + meters(s.referenceM), s.errorM === null ? '未比较' :
      '估算减参考 ' + signed(s.errorM) + ' 米（' + signed(s.errorPct) + '%）');
    if (s.displacementM != null) values.push('定位两端相距 ' + meters(s.displacementM));
    return values.join(' · ');
  }
  function format(s) {
    const st = s.still;
    const lines = ['逛展地图 · 手机走测 · ' + modes[s.mode] + (s.complete ? '' : '（未完成）'),
      (st.steps > 1 ? '准备阶段 ' : '静置 ') + st.fixes + ' 点，跨度 ' + (st.spanMs / 1000).toFixed(1) +
        ' 秒，距中位点最远 ' + meters(st.driftM) + (st.steps === null ? '' : '，识别 ' + st.steps + ' 步'),
      '前台步行 ' + (s.walkingMs / 1000).toFixed(1) + ' 秒，运动 ' + s.motionFrames + ' 帧，定位 ' +
        s.fixes + ' 点，系统自报半径中位数 ' + meters(s.accuracyM),
      '定位更新间隔中位数 ' + seconds(s.fixIntervalMs) + '，最长未更新 ' + seconds(s.maxFixGapMs)];
    if (s.mode === 'return') {
      for (const l of s.legs) lines.push(line(l.id === 'out' ? '去程' : '回程', l));
      lines.push(line('合计', s), '起终定位闭合差 ' + meters(s.closureM) + '，融合方向夹角 ' +
        (s.turnDeg === null ? '无法判断' : Math.round(s.turnDeg) + '°（' +
          (s.turnDetected ? '方向明显反转' : '未见明显反转') + '）'));
    } else lines.push(line('步测', s.legs[0] ?? s));
    if (s.calibrated !== null) {
      const { success, failure } = s.calibrations;
      const counts = success + failure > 1 ? '校准成功 ' + success + ' 次，失败 ' + failure + ' 次，' : '';
      lines.push(counts + '最后一次校准' + (s.calibrated ? '成功' : '失败'));
    }
    if (s.warnings.length) lines.push(s.warnings.join(''));
    lines.push('起步可能漏计。手机朝向受握姿影响，静置波动和闭合差均不能证明绝对定位精度。');
    return lines.join('\n');
  }
  // 只复制本模块生成的固定文本。即使传入导出文件中的旧统计或任意警告，也不拼入摘要。
  const reports = new WeakMap();
  function summary(run, stats) {
    const report = reports.get(run);
    if (!report || report.result !== stats) analyze(run);
    return reports.get(run).text;
  }
  const api = { analyze, summary };
  if (typeof window !== 'undefined') window.WalkStats = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
