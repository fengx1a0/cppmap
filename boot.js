// Keep this first script ES5 and independent of the map, its data and CSS.
(function () {
  'use strict';
  var loading = document.getElementById('loading');
  var app = document.getElementById('app');
  var message = document.getElementById('loadtext');
  var button = document.getElementById('reloadMap');
  var toggle, guide;
  var timer = setTimeout(function () { failed('地图加载时间较长，可先查看简版指引。') }, 12000);

  function stopWatching() {
    clearTimeout(timer);
    window.removeEventListener('error', scriptError, true);
    document.removeEventListener('securitypolicyviolation', blocked);
    document.removeEventListener('DOMContentLoaded', checkStart);
  }
  function scriptError(event) {
    if (event.target === window || event.target.tagName === 'SCRIPT') failed();
  }
  function blocked(event) {
    if (event.disposition !== 'report' && /^script-src(-elem)?$/.test(event.effectiveDirective)) failed();
  }
  function checkStart() {
    // The parser-blocking app sets progress before its first animation frame.
    // An absent or empty script fires neither error nor a CSP violation.
    if (!document.getElementById('readybar').style.width) failed();
  }
  function failed(reason) {
    if (loading.hidden) return;
    stopWatching();
    app.hidden = true;
    message.textContent = reason || '地图未加载完整，可重试或查看简版指引。';
    if (guide) return;
    loading.classList.add('failed');
    loading.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);' +
      'width:94%;max-width:410px;max-height:90%;box-sizing:border-box;overflow:auto;' +
      '-webkit-overflow-scrolling:touch;padding:16px 10px;background:#f4f8f8;color:#182e3c;' +
      'pointer-events:auto;text-align:center;font:15px/1.65 sans-serif';
    var progress = loading.querySelectorAll('svg,.bar,.progressSteps,#ratio');
    for (var i = 0; i < progress.length; i++) progress[i].style.display = 'none';
    var key = 'font:600 15px sans-serif;color:#182e3c;border:0;border-radius:10px;' +
      'margin:12px 4px;padding:0 16px;min-height:44px;background:';
    button.style.cssText = key + '#ffd347';
    button.hidden = false;
    toggle = document.createElement('button');
    toggle.id = 'openGuide';
    toggle.textContent = '简版指引';
    toggle.style.cssText = key + '#d8e9ec';
    toggle.setAttribute('aria-controls', 'simpleGuide');
    toggle.setAttribute('aria-expanded', 'false');
    button.parentNode.appendChild(toggle);
    guide = document.createElement('section');
    guide.id = 'simpleGuide';
    guide.hidden = true;
    guide.style.cssText = 'text-align:left;padding:0 8px;-webkit-user-select:text;user-select:text';
    guide.innerHTML = '<strong>按票种入场</strong><p>常服普票 · 经南广场到 7.1 馆普票入口<br>' +
      'COS · 东登录厅<br>VIP · 1.1 与 2.1 馆间<br>摊主 · 北登录厅 NH<br>' +
      '展商 · 3.1 与 4.1 馆间<br>邀请函 / 专业观众 · 2.1 馆货区（北侧）</p>' +
      '<strong>馆号索引</strong><p>东北 · 1.1 壹、2.1 贰（同人）<br>西北 · 3.1 叁、4.1 肆（同人）<br>' +
      '西南 · 5.1 伍、6.1 陆（企业）<br>东南 · 7.1 入场缓冲区、8.1 捌（同人）</p>' +
      '<strong>服务与通行</strong><p>医疗点 · 3.1 与 4.1 馆间通道<br>人工寄存 · 6.1 馆寄包处</p>' +
      '<p>7.1 馆单向通行，检票后从中央广场侧 01 门出馆。西步道 15:00 起分流，请走侧道。门禁和分流以现场为准。</p>';
    loading.appendChild(guide);
    toggle.onclick = function () {
      guide.hidden = !guide.hidden;
      toggle.textContent = guide.hidden ? '简版指引' : '收起指引';
      toggle.setAttribute('aria-expanded', String(!guide.hidden));
    };
  }
  function showMap() {
    app.hidden = false;
    loading.hidden = true;
  }
  function finish() {
    var panel = document.getElementById('panel');
    if (!panel || !getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() ||
        getComputedStyle(panel).position !== 'absolute' || getComputedStyle(app).position !== 'fixed') {
      failed('地图样式未加载完整，可重试或查看简版指引。');
      return;
    }
    stopWatching();
    // A slow or backgrounded page can finish while the visitor reads the guide.
    if (guide && !guide.hidden) {
      app.hidden = true;
      message.textContent = '地图已就绪。';
      toggle.textContent = '打开地图';
      toggle.onclick = showMap;
    } else showMap();
  }
  button.onclick = function () { location.reload() };
  window.addEventListener('error', scriptError, true);
  document.addEventListener('securitypolicyviolation', blocked);
  document.addEventListener('DOMContentLoaded', checkStart);
  window.CPBoot = {finish: finish, failed: failed};
})();
