'use strict';

// node tools/walklab/analyze.cjs [--json] [--replay] [导出文件.json]，省略文件时从标准输入读取。
const { join } = require("node:path");
const { createReadStream, readFileSync } = require('node:fs');
const WalkStats = require('./stats.js');

async function main(args) {
  const json = args.includes('--json'), compare = args.includes('--replay');
  args = args.filter(x => x !== '--json' && x !== '--replay');
  if (args.length > 1 || !args.length && process.stdin.isTTY) {
    console.error('用法  node tools/walklab/analyze.cjs [--json] [--replay] [导出文件.json]');
    process.exitCode = 1;
    return;
  }
  const source = args.length ? createReadStream(args[0]) : process.stdin;
  const chunks = [];
  let size = 0;
  for await (const chunk of source) {
    size += chunk.length;
    if (size > 16 * 1024 * 1024) throw new Error();
    chunks.push(chunk);
  }
  const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  let run = input;
  if (Object.hasOwn(input, 'schema')) {
    const allowed = ['schema', 'version', 'run', 'stats', 'replay'];
    if (input.schema !== 'aislemap.walklab.v1' || !Object.keys(input).every(k => allowed.includes(k)))
      throw new Error();
    // 不信任导出文件里的统计和回放文字，只复算相对事件。
    run = input.run;
  }
  const stats = WalkStats.analyze(run);
  let replay;
  if (compare) {
    // 仅载入本项目的固定模块。用户文件只作为通过白名单验证的数据。
    const window = {};
    for (const name of ['floor', 'map', 'geo', 'tracker', 'tools/walklab/replay']) {
      const code = readFileSync(join(__dirname, '../..', name + '.js'), 'utf8');
      Function('window', code)(window);
    }
    window.MapCP.nav.init();
    replay = window.WalkReplay.compare(run);
  }
  if (json) console.log(JSON.stringify(compare ? { stats, replay } : stats, null, 2));
  else console.log(WalkStats.summary(run, stats) + (compare ? '\n\n断讯对照\n' + replay.text : ''));
}

main(process.argv.slice(2)).catch(() => {
  // 解析器的报错可能包含文件路径或原始字段，勿原样打印。
  console.error('无法读取走测数据。请检查导出的 JSON 格式和文件大小（上限 16 MiB）。');
  process.exitCode = 1;
});
