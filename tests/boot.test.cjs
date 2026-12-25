const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');

const source = readFileSync(require.resolve('../boot.js'), 'utf8');
function page() {
  const elements = {}, listeners = {};
  const events = {
    addEventListener(name, fn) { listeners[name] = fn },
    removeEventListener(name, fn) { if (listeners[name] === fn) delete listeners[name] }
  };
  const element = () => ({
    hidden: false, style: {}, classList: new Set(),
    setAttribute(name, value) { this[name] = value },
    appendChild(child) {
      assert.ok(!elements[child.id], 'duplicate ' + child.id);
      elements[child.id] = child;
    },
    querySelectorAll() { return [] }
  });
  for (const id of ['loading', 'loadtext', 'readybar', 'reloadMap', 'app', 'panel']) elements[id] = element();
  elements.reloadMap.parentNode = element();
  elements.reloadMap.hidden = elements.app.hidden = true;
  elements.app.style.position = 'fixed';
  elements.panel.style.position = 'absolute';
  const root = { style: { getPropertyValue: name => name === '--ink' ? '#182e3c' : '' } };
  const window = { ...events };
  const document = { ...events, documentElement: root, createElement: element, getElementById: id => elements[id] };
  runInNewContext(source, {
    window, document, getComputedStyle: node => node.style,
    setTimeout(fn) { listeners.timeout = fn },
    clearTimeout() { delete listeners.timeout },
    location: { reload() { window.reloaded = true } }
  });
  return { elements, window, root, listeners, boot: window.CPBoot };
}

test('正在绘制首帧时不误报，非脚本错误、仅报告的策略和启动后的异常不影响正常界面', () => {
  const { elements: el, listeners, boot } = page();
  el.readybar.style.width = '20%';
  listeners.DOMContentLoaded();
  listeners.error({ target: { tagName: 'IMG' } });
  listeners.securitypolicyviolation({ effectiveDirective: 'worker-src' });
  listeners.securitypolicyviolation({ effectiveDirective: 'script-src', disposition: 'report' });
  assert.ok(el.reloadMap.hidden);
  el.app.hidden = false;
  boot.finish();
  boot.failed();
  assert.deepEqual(listeners, {});
  assert.ok(el.loading.hidden && !el.app.hidden && !el.openGuide);
});

test('主脚本缺失、被阻止、运行异常或主程序报告画布不可用时，立即提供重试和独立简版', () => {
  for (const trigger of [
    p => p.listeners.DOMContentLoaded(),
    p => p.listeners.error({ target: { tagName: 'SCRIPT' } }),
    p => p.listeners.error({ target: p.window }),
    p => p.listeners.securitypolicyviolation({ effectiveDirective: 'script-src-elem', disposition: 'enforce' }),
    p => p.boot.failed()
  ]) {
    const p = page(), el = p.elements;
    trigger(p);
    assert.ok(el.app.hidden && !el.loading.hidden && !el.reloadMap.hidden && el.simpleGuide.hidden);
    assert.deepEqual(p.listeners, {});
    el.openGuide.onclick();
    p.boot.failed();
    assert.equal(el.openGuide['aria-expanded'], 'true');
    assert.ok(!el.simpleGuide.hidden);
    el.openGuide.onclick();
    assert.ok(el.simpleGuide.hidden);
    el.reloadMap.onclick();
    assert.ok(p.window.reloaded);
  }
});

test('主样式缺失或截断时，即使进度达到 100% 也不显示损坏的地图', () => {
  for (const part of ['root', 'panel', 'app']) {
    const { root, elements: el, boot } = page();
    if (part === 'root') root.style.getPropertyValue = () => '';
    else el[part].style.position = 'static';
    el.readybar.style.width = '100%';
    el.app.hidden = false;
    boot.finish();
    assert.ok(el.app.hidden && !el.reloadMap.hidden && el.openGuide);
    assert.match(el.loadtext.textContent, /样式/);
  }
});

test('后台页面超时后正常完成，已展开的简版保持可读，用户可以返回地图', () => {
  const { elements: el, listeners, boot } = page();
  listeners.timeout();
  el.openGuide.onclick();
  el.app.hidden = false;
  boot.finish();
  assert.ok(el.app.hidden && !el.simpleGuide.hidden);
  assert.equal(el.openGuide.textContent, '打开地图');
  el.openGuide.onclick();
  assert.ok(el.loading.hidden && !el.app.hidden);
});

test('独立指引覆盖本届所有票种和入口、八馆、医疗、寄存及通行限制', () => {
  const { elements: el, listeners } = page();
  listeners.DOMContentLoaded();
  const guide = el.simpleGuide.innerHTML;
  const window = {};
  runInNewContext(readFileSync(require.resolve('../event.js'), 'utf8'), { window });
  for (const [ticket, destination] of Object.values(window.CPEvent.accessTypes)) {
    const line = guide.split('<br>').find(item => item.includes(ticket + ' · '));
    assert.ok(line?.includes(destination), ticket);
  }
  for (let i = 1; i <= 8; i++) assert.ok(guide.includes(i + '.1'));
  assert.match(guide, /医疗点.*3.1 与 4.1 馆间通道.*人工寄存.*6.1 馆寄包处/);
  assert.match(guide, /7.1 馆单向.*01 门.*西步道 15:00.*现场为准/);
});
