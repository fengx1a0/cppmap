// 只比较本次明确开始的观测，独立于导航、路线匹配和位置缓存。
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const geo = window.CPGeo;
  const targets = new Map([['center', { name: '中央广场 · 圆庭中心', pos: [0, 0] }]]);
  for (const { hall, id, pos } of window.CPFieldDoors) {
    const key = hall + '-' + id;
    const name = hall + '.1 馆 · ' + String(id).padStart(2, '0') + ' 号门';
    targets.set(key, { name, pos });
    $('target').add(new Option(name, key));
  }

  let walk = true, active = null, count = 0;
  function show(primary, detail, status = '') {
    $('primary').textContent = primary;
    $('detail').textContent = detail;
    $('status').textContent = status;
  }
  function prepare(isWalk) {
    if (active) return;
    walk = isWalk;
    $('walkMode').setAttribute('aria-pressed', String(walk));
    $('stillMode').setAttribute('aria-pressed', String(!walk));
    $('stillOptions').hidden = walk;
    $('walkOptions').hidden = !walk;
    $('start').textContent = walk ? '开始步测' : '开始静置';
    $('stop').textContent = walk ? '走完了' : '提前结束';
    const key = $('target').value;
    const place = key === 'center' ? '圆庭中心' : '所选馆号、门号对应的门中心';
    $('stillHint').textContent = targets.has(key)
      ? '在上海国家会展中心一层靠近' + place + '静置。遵守现场导流，无法靠近时换个点。'
      : '在任意地点保持静止，观察手机定位的波动。到展馆后可改选一层门号或中央广场。';
    if (walk) show('准备步测', '只用运动传感器，不读取位置。');
    else show('准备静置', '允许精确定位，收到首个有效读数后开始计时。');
  }
  function controls() {
    for (const id of ['walkMode', 'stillMode', 'distance', 'target', 'duration', 'copy', 'clear']) {
      $(id).disabled = !!active;
    }
    $('start').hidden = !!active;
    $('stop').hidden = !active || (walk && !active.detector);
    $('cancel').hidden = !active || !walk;
  }
  function release(run) {
    active = null; // 已发出的一次性定位请求无法取消，令后续回调失效。
    clearInterval(run.timer);
    if (run.listener) window.removeEventListener('devicemotion', run.listener);
    if (run.watch != null) run.api.clearWatch(run.watch);
    if (run.points) run.points.length = 0;
    controls();
  }
  function abort(run, reason) {
    if (active !== run) return;
    release(run);
    show('已停止', reason);
  }
  function report(run, title, primary, detail, status) {
    release(run);
    show(primary, detail, status);
    $('reports').hidden = false;
    const lines = ['逛展地图 AisleMap · 第 ' + (++count) + ' 轮', title, primary, detail, status];
    $('summary').textContent = [lines.filter(Boolean).join('\n'), $('summary').textContent].filter(Boolean).join('\n\n');
    $('summary').scrollTop = 0;
  }

  // 步测只累计真实运动事件交给当前版 CPMotion 确认的步长。
  const valid = v => v && [v.x, v.y, v.z].every(Number.isFinite);
  const noMotion = '没有收到有效运动数据。请检查 Safari 运动权限，再从起点重测。';
  const deniedMotion = '未获运动权限。请在 Safari 中允许此网站访问运动数据后重试。';
  async function startWalk(run) {
    show('等待运动权限', '请先站在起点。');
    try {
      const type = window.DeviceMotionEvent;
      if (!type && !('ondevicemotion' in window)) return abort(run, '浏览器没有提供运动传感器接口，请用 iPhone 的 Safari 重试。');
      // 必须在点击事件中同步发出请求，不能先等待其他权限或定时器。
      if (type?.requestPermission && await type.requestPermission() !== 'granted') return abort(run, deniedMotion);
    } catch (_) {
      return abort(run, deniedMotion);
    }
    if (active !== run) return;
    run.detector = window.CPMotion.create();
    run.distance = Number($('distance').value);
    run.start = Date.now();
    run.steps = run.meters = run.frames = 0;
    run.listener = event => {
      if (active !== run || document.hidden) return;
      const total = event.accelerationIncludingGravity;
      if (!valid(event.acceleration) && !(valid(total) && (total.x || total.y || total.z))) return;
      const now = Date.now();
      if (run.last && now - run.last > 1000) run.gap = true;
      run.last = now;
      run.frames++;
      const step = run.detector.motion(event, now);
      if (step) {
        run.steps++;
        run.meters += step.meters;
      }
      if (step || run.frames === 1) show(run.steps + ' 步 · ' + run.meters.toFixed(1) + ' 米',
        '已收到运动数据，请直走 ' + run.distance + ' 米。到终点停稳后点「走完了」。');
    };
    show('等待运动数据', '先别走，收到数据后会提示。');
    window.addEventListener('devicemotion', run.listener, { passive: true });
    controls();
  }
  function finishWalk(run) {
    if (!run.frames) return abort(run, noMotion);
    const delta = +(run.meters - run.distance).toFixed(1);
    const note = !run.steps ? '收到运动数据，但未识别到步伐。' :
      run.gap || Date.now() - run.last > 1000 ? '运动数据有中断，可能漏步。' : '起步时可能漏计前几步。';
    report(run, '直线步测 · 参考 ' + run.distance + ' 米',
      run.steps + ' 步 · 估算 ' + run.meters.toFixed(1) + ' 米',
      '估算减参考为 ' + (delta > 0 ? '+' : '') + delta.toFixed(1) + ' 米', note);
  }

  function median(values) {
    values.sort((a, b) => a - b);
    const n = values.length;
    return (values[Math.floor(n / 2)] + values[Math.floor((n - 1) / 2)]) / 2;
  }
  // 异地测试不能套用上海的经度比例。按首点纬度建局部球面近似，以米表示散布。
  function localPoints(points) {
    const { lat, lon } = points[0];
    const k = Math.PI / 180, meters = 6371008.8 * k;
    return points.map(p => [((p.lon - lon + 540) % 360 - 180) * meters * Math.cos(lat * k), (p.lat - lat) * meters]);
  }
  const mid = xy => [0, 1].map(i => median(xy.map(p => p[i])));
  const meters = n => n < .5 ? '不足 1 米' : Math.round(n) + ' 米';
  function finishStill(run, early) {
    const points = run.points, n = points.length;
    if (!n) return abort(run, '未取得有效定位。请检查定位权限并换到开阔处重试。');
    const span = (points[n - 1].time - points[0].time) / 1000;
    const accuracy = median(points.map(p => p.accuracy));
    const elapsed = Math.floor((Date.now() - run.start) / 1000);
    const title = (run.target?.name || '任意地点') + ' · 静置 ' + elapsed + ' 秒' + (early ? '（提前结束）' : '');
    const stats = n + ' 个样本，跨度 ' + Math.floor(span) + ' 秒\n设备自报精度中位数 ' + meters(accuracy);
    if (n < 5 || span < 12) return report(run, title, '样本不足', stats, '至少需要 5 个读数且跨 12 秒。请尝试静置 60 秒。');
    let xy = run.target && points.map(p => geo.project(p.lat, p.lon));
    // 超过地图适用半径只做异地散布统计，不给出远距离的场馆偏差。
    const outside = xy && Math.hypot(...mid(xy)) > 500;
    if (!xy || outside) xy = localPoints(points);
    const [x, y] = mid(xy);
    const spread = median(xy.map(([a, b]) => Math.hypot(a - x, b - y)));
    let primary = '散布中位数 ' + meters(spread), detail = stats;
    const notes = [];
    if (outside) notes.push('读数超出场馆地图范围，仅统计散布。');
    if (run.target && !outside) {
      const dx = x - run.target.pos[0], dy = y - run.target.pos[1], offset = Math.hypot(dx, dy);
      const bearing = geo.toTrue(Math.atan2(dx, -dy) * 180 / Math.PI);
      const direction = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'][Math.round(bearing / 45) % 8];
      detail = primary + '\n' + stats;
      primary = '中位位置偏差 ' + meters(offset);
      if (offset >= 1) {
        detail += '\n相对参考点偏' + direction + '，真方位 ' + (Math.round(bearing) % 360) + '°';
        const signed = d => (Math.round(d) > 0 ? '+' : '') + Math.round(d) + ' 米';
        detail += '\n图上偏移 x ' + signed(dx) + '，y ' + signed(dy);
      }
      if (offset > 150) notes.push('偏差很大，请核对馆号、楼层及站位。');
      notes.push('偏差包含站位和地图误差，地图预留约 ' + geo.uncertainty + ' 米。');
    } else notes.push('散布只反映读数波动，无法判断与真实位置的距离。');
    if (spread < .01) notes.unshift('多个读数重合，可能来自重复定位。');
    if (accuracy > 30 || spread > 20) notes.unshift('定位较粗或波动较大，请换点复测。');
    if (Date.now() - run.last > 8500) notes.unshift('结束前 8 秒没有新定位。');
    report(run, title, primary, detail, notes.join(''));
  }
  const options = { enableHighAccuracy: true, maximumAge: 0, timeout: 8000 };
  function failed(run, error) {
    if (active !== run) return;
    if (error?.code === 1 || ['NotAllowedError', 'SecurityError'].includes(error?.name)) {
      return abort(run, '未获定位权限。请检查 iPhone 定位服务和 Safari 的网站定位权限。');
    }
    run.ready = true;
    $('status').textContent = error?.code === 3 ? '定位超时，正在重试。' : '信号暂不可用，请保持静止。';
  }
  function sample(run, position) {
    if (active !== run || document.hidden) return;
    run.ready = true;
    const now = Date.now();
    const { latitude: lat, longitude: lon, accuracy } = position.coords || {};
    let time = position.timestamp;
    if (Number.isFinite(time) && Math.abs(time / 1000 - now) < 86400000) time /= 1000;
    if (![time, lat, lon, accuracy].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lon) > 180 ||
        accuracy <= 0 || time < run.requested || time > now + 1500 || now - time > 8500 || time <= run.last) return;
    if (run.start == null) run.start = now;
    run.points.push({ lat, lon, accuracy, time });
    run.last = time;
    run.next = now + 3000;
    $('status').textContent = '';
    stillTick(run, now);
  }
  function startStill(run) {
    run.target = targets.get($('target').value);
    run.duration = Number($('duration').value);
    run.points = [];
    run.last = 0;
    run.next = run.requested + 3000;
    show('等待定位', '允许精确定位后请保持静止。');
    try {
      run.api = navigator.geolocation;
      if (!run.api?.watchPosition) return abort(run, '浏览器没有提供定位接口，请用 iPhone 的 Safari 重试。');
      const watch = run.api.watchPosition(p => sample(run, p), e => failed(run, e), options);
      if (active === run) run.watch = watch;
      else run.api.clearWatch(watch);
    } catch (error) {
      abort(run, '无法启动定位，请检查 Safari 的网站定位权限。');
    }
  }
  function stillTick(run, now) {
    if (run.start != null) {
      const left = run.duration - Math.floor((now - run.start) / 1000);
      if (left <= 0) return finishStill(run, false);
      $('primary').textContent = '剩余 ' + left + ' 秒 · ' + run.points.length + ' 个样本';
      $('detail').textContent = '请保持静止。最近自报精度 ' + meters(run.points[run.points.length - 1].accuracy) + '。';
    } else if (now - run.requested >= 30000) return finishStill(run, true);
    // 等首次权限响应，静止时 watch 可能不更新。补取不能重叠，也不重复计算同一时刻的点。
    if (!run.ready || run.pending || now < run.next || !run.api.getCurrentPosition) return;
    run.next = now + 3000;
    run.pending = true;
    const last = run.last;
    function fail(error) {
      run.pending = false;
      if (run.last === last || error?.code === 1) failed(run, error);
    }
    try {
      run.api.getCurrentPosition(p => {
        run.pending = false;
        sample(run, p);
      }, fail, { ...options, timeout: 2500 });
    } catch (error) { fail(error); }
  }
  function hidden() {
    if (active) abort(active, '页面已切到后台，本轮作废。请重新开始。');
  }
  function start() {
    if (active || document.hidden) return;
    if (window.isSecureContext === false) return show('无法开始', '请在 Safari 中打开 HTTPS 版本。');
    const run = active = { requested: Date.now() };
    controls();
    $('copyStatus').textContent = '';
    run.timer = setInterval(() => {
      if (active !== run) return;
      if (document.hidden) return hidden();
      const now = Date.now();
      if (!walk) return stillTick(run, now);
      if (!run.detector) {
        if (now - run.requested > 30000) abort(run, '未收到运动权限响应，请重试。');
      } else if (now - (run.last ?? run.start) >= 8000) {
        abort(run, run.frames ? '运动数据已中断，请从起点重测。' : noMotion);
      } else if (now - run.start >= 180000) abort(run, '步测超过 3 分钟，请重新开始。');
    }, 500);
    if (walk) startWalk(run);
    else startStill(run);
  }
  $('walkMode').onclick = () => prepare(true);
  $('stillMode').onclick = () => prepare(false);
  for (const id of ['target', 'duration', 'distance']) $(id).onchange = () => prepare(walk);
  $('start').onclick = start;
  $('stop').onclick = () => {
    if (!active) return;
    if (walk) finishWalk(active);
    else finishStill(active, true);
  };
  $('cancel').onclick = () => { if (active) abort(active, '已取消本轮步测。'); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) hidden(); });
  window.addEventListener('pagehide', hidden);
  $('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText($('summary').textContent);
      $('copyStatus').textContent = '已复制，不含经纬度或设备标识。';
    } catch (_) {
      $('copyStatus').textContent = '无法自动复制，请长按上方摘要，选择全部并复制。';
    }
  };
  $('clear').onclick = () => {
    $('reports').hidden = true;
    $('summary').textContent = $('copyStatus').textContent = '';
    count = 0;
    prepare(walk);
  };
  prepare(true);
})();
