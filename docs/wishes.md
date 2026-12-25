# 接入 AisleMap 心愿模块

[store.js](../store.js) 管理清单、本机存储和可选备份。[wishes.js](../wishes.js) 在此基础上生成列表、编辑器和分享预览。两者是浏览器脚本，使用普通的 `<script>` 标签加载。只需要存储时，可单独加载前者。

**示例的 `CP33.W1.` 分享码与完整线上版不兼容。请勿用示例版生成线上分享码，也不要把线上分享码或真实凭证放进示例。** 本仓库的[示例白名单](../server/points.txt)只有九个虚构点位。同一个前缀只说明脚本沿用了相同格式，不能判断点位字典是否一致。

## 最小页面

在一个独立的静态目录中放入两个脚本，把下面内容保存为同目录的 `index.html`。在此目录运行 `python3 -m http.server 8181 --bind 127.0.0.1`，访问 `http://127.0.0.1:8181/`。选用从未运行过其他活动的本地端口，避免旧存储影响示例。点「收藏示例摊位」后即可编辑、标记已逛和分享。可在另一个干净的浏览器配置中打开同一页面，粘贴分享码并确认导入。

示例只演示心愿功能。「去这里」会显示起点和终点，接入地图时将 `plan` 改成自己的路线规划函数。默认隐藏备份入口，只有在配置好[同源备份服务](../server/README.md)后才将 `showBackup` 改为 `true`。隐藏按钮不影响已有凭证的自动同步，因此本地演示要使用独立来源。

```html
<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<title>心愿示例</title>
<button id="star" type="button">收藏示例摊位</button>
<p id="status" role="status"></p>
<main id="list"></main>
<script src="store.js"></script>
<script src="wishes.js"></script>
<script>
const showBackup = false;
const ids = [
  'DemoA01', 'DemoA02', 'DemoA03', 'DemoB01', 'DemoC01', 'DemoD01',
  'DemoEntry', 'DemoHall', 'DemoWC'
];
const index = Object.fromEntries(ids.map(id => {
  const h = ({A:1, B:2, C:3, D:4, H:3})[id[4]] || 0;
  const k = id === 'DemoHall' ? 'hall' : id === 'DemoWC' ? 'wc' : 'booth';
  return [id, {id, h, k, code:id, name:'示例地点 ' + id, sub:'公共服务'}];
}));
const M = {index, entry:index.DemoEntry, hallname:h => h + ' 馆', category:k => k};
const s = {mode:'list', page:1, wishHall:-1};
const list = document.getElementById('list');
const notify = text => { document.getElementById('status').textContent = text; };
const esc = value => String(value ?? '').replace(/[&<>"']/g, c =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
function btn(act, body, cls, id, label) {
  if (!showBackup && act === 'wishCloud') return '';
  const aria = label ? ' aria-label="' + esc(label) + '"' : '';
  return '<button type="button" class="' + esc(cls) + '" data-act="' + esc(act) +
    '" data-id="' + esc(id) + '"' + aria + '>' + body + '</button>';
}
const store = CPRecords.create(M, s, {
  notify, onChange() { if (s.mode !== 'wishEdit') render(); }
});
function back() { s.mode = 'list'; s.editWish = null; render(); }
function render() {
  list.innerHTML = s.mode === 'wishEdit' ? wishes.editor() : wishes.list();
}
const wishes = CPWish.create(M, s, {
  store, notify, render, back, esc, btn,
  wrap:html => html, ico:key => key === 'editWish' ? '编辑' : '',
  head:(title, _, act) => btn(act || 'back', '返回') + '<h2>' + esc(title) + '</h2>',
  section:title => '<h3>' + esc(title) + '</h3>',
  intro:text => '<p>' + esc(text) + '</p>',
  quick:(tags, item) => tags.map(item).join(''),
  bar:(items, act) => items.map(([id, text]) => btn(act, esc(text), '', id)).join(''),
  push() {}, overview() {},
  resetPage(mode) { s.mode = mode; s.page = 1; },
  readOrigin:() => M.entry,
  plan() { notify(s.from.id + ' → ' + s.to.id); }
});
document.getElementById('star').onclick = () => wishes.save(index.DemoA01);
list.addEventListener('click', event => {
  const button = event.target.closest('button[data-act]');
  if (!button) return;
  const {act, id} = button.dataset;
  if (act === 'back') return back();
  if (act === 'more') { s.page++; return render(); }
  if (act === 'choose') return notify(wishes.point(id).name);
  return wishes.action(act, id);
});
render();
</script>
</html>
```

## 存储接口

`CPRecords.create(M, s, {notify, onChange})` 同步读取本机清单，写入共享状态 `s.fav`（有序 ID 数组）、`s.done`、`s.notes`、`s.cpp`（按 ID 索引）和 `s.store`（本机可写）。通过接口修改记录。不要缓存数组或对象引用，发布变更时它们会被替换。

| 方法 | 用法 |
| --- | --- |
| `apply(ops, onConflict)` | 批量提交，返回发生修改的操作数。操作包含 `type` 和 `id`。`add` 可附 `note` 与 `done`，重复添加会跳过。`note`、`done` 设置 `value`，`remove` 删除。 |
| `version(id)` | 打开编辑器时获取版本快照，记录不存在时返回 `null`。提交时带上 `expected`，过期编辑会触发 `onConflict(reason, id)`。 |
| `edit(update)` | 尽可能串行执行标签页间的读写。把同步的检查、`apply` 和刷新放在回调中，回调可能延后执行。 |
| `status()` | 读取 `local`、`cloud`、`damaged`、`skipped`、`badDevice`、`backupIssue`。本机写入失败时修改可能仅在当前页面有效。 |
| `setCloud(on, renew = false)` | 开启或暂停备份，返回设置是否成功。凭证异常时只在用户明确要求新建备份后传入 `true, true`。 |
| `retry()` | 重读本机记录并重试保存，已开启备份时还会重新排队同步。 |

例如，用户打开备注框时记录版本，在保存按钮的回调中提交草稿。

```js
const id = 'DemoA01';
const expected = store.version(id);
function saveDraft(text) {
  store.edit(() => {
    store.apply([{type:'note', id, value:text, expected}],
      reason => notify('心愿已变更，请核对后重试（' + reason + '）'));
    render();
  });
}
```

`notify(message)` 接收警告。`onChange({data})` 用于监听跨标签页、重试和同步引起的刷新，`data` 指示清单是否更新。直接调用 `apply` 后要自行刷新。编辑中应保留草稿，避免异步通知替换正在输入的文本。

## 列表和编辑器

`CPWish.create(M, s, ui)` 与存储模块共享同一份 `M` 和 `s`。每页只创建一个实例，模块会在 `document` 上注册输入监听。每个点位的键与 `id` 必须一致，`h` 为数值馆号，公共区用 0。保留 `me` 和 `cpp:` 前缀供定位与历史记录使用。

- `list()` 和 `editor()` 生成 HTML。宿主负责挂载，以及 `back`、`choose`、`more` 操作。其余按钮将 `data-act` 和 `data-id` 传给 `action(act, id)`。宿主提供的 `esc` 需要同时处理文本和属性，`btn` 的正文参数是模块生成的 HTML。
- `save(point)` 收藏地点，再次点击打开备注。每页展示 30 个地点，`s.wishHall = -1` 表示全部。`point(id)` 查找有效地点，`products(data, compact)` 展示旧记录的本机附件，`storageNote()` 返回存储状态说明。
- 调用 `ui.plan()` 时，`s.from` 已设为 `readOrigin()` 或 `M.entry`，`s.to` 为目标点位。历史记录不会参与本场路线规划。

## 分享码与活动隔离

W1 根据 `Object.keys(M.index)` 过滤出键与 `id` 相同的点位，并按 JavaScript 默认字符串顺序排序。每项使用 15 位字典下标，最高位表示是否附带 UTF-8 备注。默认只分享本场地点，用户可以选择附上备注。分享码不含进度、展品或设备凭证。总长上限为 32,768 个字符，备注上限为 60 个 Unicode 码点。导入先预览再确认，已有地点保留原备注和进度。

校验值覆盖传输正文和解析出的 ID，不能证明来源或隐藏备注内容。不同字典可能恰好有部分相同下标和 ID，因此不能依靠校验值隔离活动。发布新活动时请在自己的分支逐项处理。

1. **区分分享格式。** 为每场活动和字典修订分配独立前缀，同步修改 `wishes.js` 的 `PREFIX`、解码时的场次与版本判断、界面文字和测试。保留旧字典只用于明确选择的迁移流程。不要给旧 ID 赋予新含义。
2. **统一字典。** 用同一份授权数据生成客户端索引和服务端白名单，确保 ID 唯一且不含换行。字典最多使用 32,768 个点位。分享编码器会缓存排序结果，在页面生命周期内保持字典稳定。
3. **隔离来源与 UID。** 使用独立 HTTPS 域名，例如 `spring.example` 和 `autumn.example`。同一域名下只改路径无法隔离浏览器存储。为每场活动更换 `store.js` 的 `PREFIX` 和旧键 `LEGACY`，同步调整测试。新活动须重新取得备份同意，由浏览器生成新 UID 和凭证。不要复制旧清单绑定、UID 或令牌。
4. **隔离服务和备份。** 每场活动使用各自的 `CPMAP_ORIGIN`、服务进程、白名单、`CPMAP_DB` 和快照目录。同步请求中没有活动字段，多个活动共用数据库会混淆记录。恢复前核对目标域名、活动与字典版本，禁止把线上数据库或凭证带入示例环境。
