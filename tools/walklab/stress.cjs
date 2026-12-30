'use strict';

// node tools/walklab/stress.cjs [导出文件.json]，默认读取标准输入。仅输出汇总数字。
// 与 replay.js 一样使用正式跟踪器和直廊，仅依赖屏蔽前的坐标配准，不读取导出的回放结论。
const {readFileSync, createReadStream} = require('node:fs');
const {join} = require('node:path');
const WalkStats = require('./stats.js');
const window = {};
for (const name of ['floor', 'map', 'geo', 'tracker'])
  Function('window', readFileSync(join(__dirname, '../..', name + '.js'), 'utf8'))(window);
const {MapCP, HallKit, CPTracker, CPGeo} = window;
MapCP.nav.init();
const route = MapCP.nav.route('hub', 'cos');
const epoch = 1e9, rad = Math.PI / 180;
const wrap = angle => (angle % 360 + 360) % 360;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const median3 = values => values.sort((a,b) => a-b)[1];
const center = fixes => ({x:median3(fixes.map(f => f.x)), y:median3(fixes.map(f => f.y))});

// 首尾各三点的中位数。预热阶段必须有足够位移，且明显绕行或跳点时不推定直线。
// 这只是对齐模拟通道的启发式规则，不能从手机自报半径推出真实路线。
function projection(before) {
  const fixes = [];
  let latest = -Infinity;
  for (const e of before) {
    if (e.type !== 'fix' || e.age > 8500 || e.t-e.age <= latest) continue;
    latest = e.t-e.age;
    if (e.accuracy <= 20) fixes.push(e);
  }
  if (fixes.length < 6) return null;
  const a = center(fixes.slice(0,3)), b = center(fixes.slice(-3));
  const path = fixes.slice(2,-1).reduce((sum,f,i) => sum + distance(fixes[i+1], f), 0);
  if (distance(a,b) < 4 || distance(a,b) < .75 * path) return null;
  const [ox,oy] = CPTracker.along(route,20);
  const angle = Math.atan2(b.y-a.y,b.x-a.x);
  const c = Math.cos(angle), s = Math.sin(angle);
  // hub → cos 为图上向右，x 东、y 北。保持横向偏差和米制尺度。
  const turn = CPGeo.toTrue(90) - Math.atan2(b.x-a.x,b.y-a.y) / rad;
  return e => {
    const at = e.t + epoch;
    if (e.type === 'step') return {at, meters:e.meters, confidence:e.confidence,
      heading:e.angle == null ? null : wrap(e.angle + turn - CPGeo.declination)};
    const x = e.x-a.x, y = e.y-a.y;
    const [latitude,longitude] = CPGeo.unproject(ox+c*x+s*y, oy+s*x-c*y);
    return {at, timestamp:at-e.age, coords:{latitude,longitude,accuracy:e.accuracy,
      speed:e.speed, heading:e.course == null ? null : wrap(e.course + turn)}};
  };
}

function trial(events, from, to, restarting=false) {
  const before = events.filter(e => e.t < from);
  const project = projection(before);
  if (!project) return {skip:'insufficientAlignment'};
  const during = events.filter(e => from <= e.t && e.t < to);
  const times = [from, ...during.filter(e => e.type === 'step').map(e => e.t), to];
  // 折返另测。允许停稳后再起步，绝不对中途的漏采补步。
  if (restarting && times.length < 5) return {skip:'insufficientSteps'};
  if (times.some((t,i) => i && !(restarting && i === 1) && t-times[i-1] > 2500))
    return {skip:'interruptedSteps'};
  const samples = events.map(project);
  const begin = from + epoch, end = to + epoch;
  function replay(mask, strip, holdAfterStop=false) {
    const tracker = CPTracker.create(MapCP, HallKit, CPGeo);
    tracker.useRoute(route,samples[0].at);
    const state = tracker.state;
    let lastStep=null, holdSince=null, heldSteps=0;
    function feed(e) {
      tracker.tick(e.at);
      if (e.coords) {
        const used=tracker.fix(e,e.at);
        if (used && holdSince!==null && e.timestamp>=holdSince) holdSince=null;
        return used;
      }
      // 步伐方向可能由系统定位融合得出。保留组仅用于敏感性比较。
      const step=strip && e.at >= begin ? {...e,heading:null,confidence:0} : e;
      if (holdAfterStop) {
        // 仅用于实验。干预组和对照组共用此前的状态。试验窗口内只看已收到的步伐和定位。
        // 长停后可能转身，方向未知时不沿规划方向外推。重新取得方向或新定位才继续。
        if (Number.isFinite(step.heading) && step.confidence>=.52) holdSince=null;
        else if (e.at>=begin && lastStep!==null && e.at-lastStep>=4000) holdSince=e.at;
        lastStep=e.at;
        if (holdSince!==null) { heldSteps++; return false; }
      }
      const used=tracker.step(step);
      if (!used && state.holding && e.at>=begin && e.at<end) heldSteps++;
      return used;
    }
    for (const e of samples) if (e.at < begin) feed(e);
    tracker.tick(begin);
    if (!state.p || state.lost || state.paused || state.route !== route) return null;
    const origin = state.p, startProgress = state.progress;
    let accepted = 0, steps = 0, uncertain = 0;
    for (const e of samples) {
      if (e.at < begin || e.at >= end || mask && e.coords) continue;
      if (!feed(e)) continue;
      if (e.coords) accepted++;
      else { steps++; if (state.uncertain) uncertain++; }
    }
    tracker.tick(end);
    const result = {accepted, steps, heldSteps, uncertain, lost:state.lost, paused:state.paused, rerouted:state.route !== route,
      displacementM:state.paused ? null : Math.hypot(state.p[0]-origin[0],state.p[1]-origin[1]),
      progressM:state.paused || state.route !== route ? null : state.progress-startProgress,
      point:state.paused ? null : state.p.slice(), recoveryMs:null};
    // 屏蔽结束时先记位置。解除后仍丢弃测量时间早于解除时刻的缓存回调。
    if (mask) for (const e of samples) {
      if (e.at < end || e.coords && e.timestamp < end) continue;
      if (feed(e) && e.coords && !state.paused && !state.lost) {
        result.recoveryMs = e.at-end;
        break;
      }
    }
    return result;
  }
  const normal = replay(false,false);
  if (!normal) return {skip:'noAnchor'};
  if (!normal.accepted) return {skip:'noAcceptedControlFix'};
  if (normal.paused || normal.rerouted) return {skip:'controlLeftCorridor'};
  function compare(strip, holdAfterStop=false) {
    const run=replay(true,strip,holdAfterStop);
    if (!run) throw new Error('Inconsistent shared pre-window state');
    const {point,...out} = run;
    out.separationM = point ? Math.hypot(point[0]-normal.point[0],point[1]-normal.point[1]) : null;
    return out;
  }
  return {steps:times.length-2, controlFixes:normal.accepted, controlProgressM:normal.progressM,
    retained:compare(false), stripped:compare(true), guarded:compare(true,true)};
}

// 模拟沿一条通道规划直行，但使用者自行掉头。去程与回程共用一套坐标，
// 屏蔽前不提供未来的转向信息，终点也不做重新对齐。
function turnStress(run) {
  const stats = WalkStats.analyze(run);
  if (run.mode !== 'return' || !stats.complete || stats.interrupted || !stats.turnDetected)
    return {skip:'noObservedTurn'};
  const ordered = run.events.slice().sort((a,b) => a.t-b.t);
  const mark = id => ordered.find(e => e.type==='mark' && e.id===id).t;
  const start=mark('start'), turn=mark('turn'), stop=mark('end');
  const events=ordered.filter(e => e.t < stop && (e.type==='step' && e.t >= start ||
    e.type==='fix' && e.t-e.age >= start));
  const first=events.find(e=>e.type==='step' && e.t > turn);
  if (!first) return {skip:'noReturnSteps'};
  // 首个回程步伐前至多三秒开始屏蔽。用事后时间戳选片段，跟踪器看不到打点。
  const from=Math.max(turn,first.t-3000);
  const windows=[10,15,20].map(seconds=>{
    const to=from+seconds*1000;
    if (stop-to<1000) return {seconds,skip:'insufficientTime'};
    const result=trial(events,from,to,true);
    if(result.skip) return {seconds,...result};
    if (!(result.controlProgressM < 0)) return {seconds,skip:'controlDidNotReverse'};
    return {seconds,...result};
  });
  return {note:'转身前后另外对照，不并入直行统计。路线进度正为向前，负为回走。guarded 为长停后缺方向时暂停推算的实验策略。',
    from,windows};
}

function range(values) {
  const numbers = values.filter(Number.isFinite);
  return numbers.length ? [Math.min(...numbers),Math.max(...numbers)].map(n => +n.toFixed(3)) : null;
}
function summarize(rows, key) {
  const cases = rows.map(row => row[key]);
  return {separationM:range(cases.map(c => c.separationM)), recoveryMs:range(cases.map(c => c.recoveryMs)),
    lostAtEnd:cases.filter(c => c.lost).length,
    heldSteps:cases.reduce((n,c)=>n+(c.heldSteps??0),0),
    unrecovered:cases.filter(c => c.recoveryMs === null).length, paused:cases.filter(c => c.paused).length,
    missedSteps:rows.reduce((n,row) => n+row.steps-row[key].steps-row[key].heldSteps,0),
    uncertainSteps:cases.reduce((n,c) => n+c.uncertain,0)};
}

function stress(run) {
  const stats = WalkStats.analyze(run);
  if (!stats.complete || run.mode === 'free') return {skip:'missingStraightLeg'};
  const ordered = run.events.slice().sort((a,b) => a.t-b.t);
  const mark = id => ordered.findIndex(e => e.type === 'mark' && e.id === id);
  return stats.legs.map(leg => {
    const left = mark(leg.id === 'back' ? 'turn' : 'start');
    const right = mark(leg.id === 'out' && run.mode === 'return' ? 'turn' : 'end');
    const id = leg.id;
    if (leg.interrupted || left < 0 || right <= left) return {id,skip:'interrupted'};
    const events = ordered.slice(left+1,right).filter(e => e.type === 'step' ||
      e.type === 'fix' && e.t-e.age >= ordered[left].t);
    const first = events.find(e => e.type === 'step')?.t;
    if (first == null) return {id,skip:'noSteps'};
    // 首个确认步伐后预热至少 5 秒，每 2.5 秒移动窗口，段尾留至少 1 秒观察恢复。
    // 重叠窗口属于同一次走测，不能当成独立样本。
    const windows = [5,10,15,20].map(seconds => {
      const rows = [], skipped = {};
      for (let from = first+5000; from+seconds*1000+1000 <= ordered[right].t; from += 2500) {
        const result = trial(events,from,from+seconds*1000);
        if (result.skip) skipped[result.skip] = (skipped[result.skip] ?? 0)+1;
        else rows.push(result);
      }
      if (!rows.length && !Object.keys(skipped).length) skipped.insufficientTime = true;
      if (!rows.length) return {seconds,valid:0,skipped};
      return {seconds,valid:rows.length,skipped,steps:range(rows.map(r => r.steps)),
        controlFixes:range(rows.map(r => r.controlFixes)),
        retained:summarize(rows,'retained'), stripped:summarize(rows,'stripped'),
        guarded:summarize(rows,'guarded')};
    });
    return {id,windows};
  });
}

async function main(args) {
  if (args.length > 1 || !args.length && process.stdin.isTTY) throw new Error();
  const chunks = [];
  let bytes = 0;
  for await (const chunk of args.length ? createReadStream(args[0]) : process.stdin) {
    if ((bytes += chunk.length) > 16 * 1024 * 1024) throw new Error();
    chunks.push(chunk);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (Object.hasOwn(data,'schema') && (data.schema !== 'aislemap.walklab.v1' ||
      !Object.keys(data).every(k => ['schema','version','run','stats','replay'].includes(k)))) throw new Error();
  const run=data.schema ? data.run : data;
  console.log(JSON.stringify({note:'重叠窗口，共用已确认步伐。stripped 去除屏蔽起至恢复的步伐方向，retained 保留可能含定位的融合朝向。guarded 另测停步至少四秒后无方向则等新定位的策略。separationM 为与正常回放的间距，不能代表精度。recoveryMs 为重新采纳新定位所需时间。',legs:stress(run),turn:turnStress(run)},null,2));
}
if (require.main === module) main(process.argv.slice(2)).catch(() => {
  console.error('请提供走测导出的 JSON 文件或标准输入，最大 16 MiB。');
  process.exitCode = 1;
});
module.exports = {stress,trial,turnStress};
