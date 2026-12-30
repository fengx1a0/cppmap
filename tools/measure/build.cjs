'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {parseArgs} = require('node:util');
const {createHash} = require('node:crypto');
const {spawnSync} = require('node:child_process');
const {readEvent, mapFor, root} = require('../load-event.cjs');
const {checkData} = require('../check-data.cjs');

const marker = '<!doctype html>\n<!-- cpmap:measure -->';
const read = file => fs.readFileSync(path.join(__dirname, file), 'utf8').replace(/\r\n/g, '\n');

// Bake just the drawing into the file. The browser needs no route grid or event runtime.
function drawing(pack) {
  const {MapCP: M, CPEvent: event} = mapFor(pack);
  const points = list => list.filter(p => !p.w && !['hall','area','row'].includes(p.k)).map(p => {
    const [x,y] = p.h ? M.uv(p.h, p.p) : p.p;
    return [x, y, p.k === 'wc' ? 'WC' : p.code || p.name];
  });
  const plaza = {
    id: 0, label: '广场 · 全局', poly: [[-359,-359],[359,-359],[359,359],[-359,359]],
    points: points(M.points.filter(p => !p.h)),
    halls: M.H.slice(1).map(h => ({
      label: M.labels[h.id], active: h.active, center: h.center.slice(0,2),
      poly: h.poly.map(([x,y]) => M.world(h.id, x, y).slice(0,2))
    }))
  };
  const halls = M.activeHalls.map(h => ({
    id: h.id, label: [...new Set([M.hallname(h.id), event.halls[h.id].name])].join(' · '), poly: h.poly,
    portals: h.portals.map(({id,u,v,du,dv,w}) => [id,u,v,du,dv,w]),
    cols: h.cols, partitions: h.partitions, points: points(h.points),
    // Map blocks already include fitted stands and the offset footprint of each row.
    stands: h.blocks.filter(b => typeof b[4] === 'object').map(([l,t,r,b,p]) =>
      [l,t,r-l,b-t,p.row || p.code || p.name])
  }));
  return {name: event.brand, halls: [...halls, plaza], ids: Object.keys(M.index)};
}

function render(slug = 'cp33') {
  const pack = readEvent(slug);
  checkData(pack, slug);
  const data = JSON.stringify(drawing(pack)).replaceAll('<', '\\u003c');
  const script = ["'use strict';", 'const plan = ' + data + ';', read('model.js'), read('app.js')].join('\n');
  const hash = createHash('sha256').update(script).digest('base64');
  return marker + '\n' + read('page.html').replace('{{hash}}', hash)
    .replace('{{style}}', () => read('style.css')).replace('{{script}}', () => script);
}

function build(slug, out = path.join(root, 'dist/measure/index.html')) {
  const file = path.resolve(out);
  if (!/\.html$/i.test(file)) throw Error('--out 应指向独立的 .html 文件');
  const text = render(slug);
  const dir = path.dirname(file);
  fs.mkdirSync(dir, {recursive: true});
  const dest = path.join(fs.realpathSync(dir), path.basename(file));
  const rel = path.relative(root, dest);
  if (!rel.startsWith('..' + path.sep) && fs.existsSync(path.join(root,'.git'))) {
    const git = spawnSync('git', ['--literal-pathspecs','ls-files','--',rel], {cwd: root});
    if (git.status !== 0 || git.stdout.length) throw Error('不能写入项目跟踪的文件 ' + rel);
  }
  const old = fs.lstatSync(dest, {throwIfNoEntry: false});
  if (old && (!old.isFile() || !fs.readFileSync(dest, 'utf8').startsWith(marker))) {
    throw Error('不会覆盖其他文件，请另选 --out 路径');
  }
  // Replace only a previous generated copy. Never follow a link or truncate the old file.
  const tmp = fs.mkdtempSync(path.join(dir, '.measure-'));
  try {
    const next = path.join(tmp, 'index.html');
    fs.writeFileSync(next, text);
    fs.renameSync(next, dest);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
  return file;
}

if (require.main === module) {
  try {
    const {values, positionals} = parseArgs({allowPositionals: true, options: {
      out: {type:'string'}, help: {type:'boolean', short:'h'}
    }});
    const usage = 'node tools/measure/build.cjs [场次目录名，默认 cp33] [--out 文件.html]';
    if (positionals.length > 1) throw Error(usage);
    console.log(values.help ? usage : '请在本机打开 ' + build(positionals[0], values.out));
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}

module.exports = {build, drawing, render};
