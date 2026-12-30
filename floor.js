// 国家会展中心（上海）一层平面图。原点在中央广场，向图右为 x 正向，向图下为 y 正向，单位为米。
(function () {
  'use strict';

  const { PI, sin, cos, abs, min, max, hypot, floor, ceil } = Math;
  const rad = PI / 180, eighth = PI / 4, turn45 = Math.SQRT1_2;
  const sides = [-1, 1];
  const lerp = (a, b, t) => a + (b - a) * t;
  const rotate = (a, x, y) => [cos(a) * x - sin(a) * y, sin(a) * x + cos(a) * y];
  const polar = (r, a) => [r * cos(a), r * sin(a)];
  const wings = [
    { a: -45 * rad, left: 2, right: 1, name: '东北' },
    { a: -135 * rad, left: 4, right: 3, name: '西北' },
    { a: 135 * rad, left: 6, right: 5, name: '西南' },
    { a: 45 * rad, left: 8, right: 7, name: '东南' }
  ];
  const axes = [{ a: PI / 2, name: '南' }, { a: PI, name: '西' }, { a: -PI / 2, name: '北' }, { a: 0, name: '东' }];

  function sideDoors(a) {
    return [1, -1].map(s => axes.find(axis => cos(axis.a - a - s * eighth) > .9999));
  }

  const { flow, halls: eventHalls } = window.CPEvent;
  const inactive = new Set(eventHalls.flatMap((h, id) => id && !h.active ? [id] : []));
  const isClosedHall = id => inactive.has(id);
  // 西步道按本场设定的北京时间分流，午夜恢复。两侧固定隔墙始终保留。
  const time = flow.westClose;
  const [hours, minutes] = time ? time.split(':').map(Number) : [];
  const closeAt = time == null ? null : (hours * 60 + minutes) * 60000;
  const westFlow = {
    enabled: time != null, time, closeAt,
    outer: 209, inner: 114, side: 16.55, gate: -86.25, half: 17.55,
    closed() { return this.enabled && (Date.now() + 28800000) % 86400000 >= closeAt; },
    crosses(a, b) {
      if (!this.enabled || (a[0] < this.gate) === (b[0] < this.gate)) return false;
      return abs(a[1] + (b[1] - a[1]) * (this.gate - a[0]) / (b[0] - a[0])) <= this.half + .55;
    },
    near(x, y, r) { return this.enabled && abs(x - this.gate) < r + .105 && abs(y) < this.half + r; },
    seam(d) { return !!d && (d.edge >= 3 || d.edge === 2 && d.u < 105); }
  };

  // 绘制、栅格寻路和精确线段检查共享同一组足迹。按 14 米网格索引附近的障碍。
  const obstacles = [], cells = new Map();
  const cell = v => floor(v / 14);
  function addObstacle(q) {
    const points = q.rect || [q.a, q.b], pad = q.rect ? .5 : q.r + .5;
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    q.loX = min(...xs) - pad;
    q.hiX = max(...xs) + pad;
    q.loY = min(...ys) - pad;
    q.hiY = max(...ys) + pad;
    obstacles.push(q);
    for (let x = cell(q.loX); x <= cell(q.hiX); x++) {
      for (let y = cell(q.loY); y <= cell(q.hiY); y++) {
        const key = x + y * 8192;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(q);
      }
    }
  }
  function clear(x, y, r = .265) {
    if (inactive.size && isClosedHall(zoneAt(x, y))) return false;
    if (bodyAt(x, y) || westFlow.near(x, y, r) && westFlow.closed()) return false;
    const nearby = cells.get(cell(x) + cell(y) * 8192);
    if (!nearby) return true;
    for (const q of nearby) {
      if (x < q.loX || x > q.hiX || y < q.loY || y > q.hiY) continue;
      const dx = x - q.a[0], dy = y - q.a[1];
      if (q.rect) {
        if (abs(dx * q.tx + dy * q.ty) < q.w + r && abs(dy * q.tx - dx * q.ty) < q.d + r) return false;
      } else {
        const t = min(1, max(0, (dx * q.dx + dy * q.dy) * q.inv));
        if ((dx - q.dx * t) ** 2 + (dy - q.dy * t) ** 2 < (r + q.r) ** 2) return false;
      }
    }
    return true;
  }

  // 展馆成对分布，局部坐标可沿馆间通道镜像。矩形记录半宽和半深，圆柱为零长度线段。
  class Plan {
    constructor(origin, u, v) {
      this.origin = origin;
      this.u = u;
      this.v = v;
    }
    offset(x, y) {
      return [this.u[0] * x + this.v[0] * y, this.u[1] * x + this.v[1] * y];
    }
    point(x, y) {
      const [dx, dy] = this.offset(x, y);
      return [dx + this.origin[0], dy + this.origin[1]];
    }
    local(x, y, angle = 0, side = 1) {
      const c = cos(angle), s = sin(angle);
      return new Plan(this.point(x, y), this.offset(c, s), this.offset(-s * side, c * side));
    }
    along(a, b, fn) {
      const x = b[0] - a[0], y = b[1] - a[1];
      fn(this.local((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.atan2(y, x)), hypot(x, y));
    }
    line(p, q, r) {
      const a = this.point(...p), b = this.point(...q), dx = b[0] - a[0], dy = b[1] - a[1];
      addObstacle({ a, b, r, dx, dy, inv: 1 / (dx * dx + dy * dy || 1) });
    }
    post(x, y, r) {
      this.line([x, y], [x, y], r);
    }
    rect(x, y, width, depth) {
      const w = width / 2, d = depth / 2;
      const rect = [this.point(x - w, y - d), this.point(x + w, y - d),
        this.point(x + w, y + d), this.point(x - w, y + d)];
      addObstacle({ rect, a: this.point(x, y), w, d, tx: this.u[0], ty: this.u[1] });
    }
  }
  const world = new Plan([0, 0], [1, 0], [0, 1]);

  // 从馆间通道侧开始，沿每条墙顺次量取门中心位置。端墙装卸门不作为观众出入口。
  const wcCenters = [null,
    [25.4, 85.7, 111.6, 175.5, 201.4, 261.2], [25.5, 85.4, 111.7, 175.2, 201.2, 261.1],
    [26, 80.5, 115.3, 169.8, 207.2, 254.1], [26.9, 79.5, 118.3, 169.5, 208.2, 256.1],
    [26.1, 79.3, 117.1, 168.7, 208.3, 255.3], [26.5, 79.2, 118.9, 169.2, 208.8, 255.2],
    [26.3, 79.7, 118.9, 169.3, 208.3, 255.9], [26.9, 79.7, 118.7, 169.5, 208.6, 256]
  ];
  function openings(id) {
    const east = id < 3, first = east ? 14 : 15;
    const centers = east ? [5.19, 19.95, 40.7, 65.35, 98.3, 131.26, 155.48, 188.38, 221.32, 245.31, 266.61]
      : [9.35, 40.52, 68.23, 99.27, 129.9, 158.4, 189, 219.9, 247.5, 266.6];
    const inner = centers.map((x, i) => {
      const main = east ? [0, 4, 7].includes(i) : [0, 3, 6].includes(i);
      const w = east ? (i === 0 ? 8.6 : main ? 16 : 3.96) : main ? 15.936 : i === 9 ? 3.192 : 6.94;
      return { x, id: i + 1, w, main };
    });
    const end = [22, 48, 58, 85].map((x, i) => ({ x, w: i === 0 || i === 3 ? 7 : 5.6 }));
    // 馆方一层成果图中，外侧大门与内侧大门近似对齐。开口宽度沿用场地图，
    // 建筑图中的门扇排列不能用来推断活动当日的通行净宽或实际开放情况。
    const outer = [23, 49, 80, 112, 139, 170].map((x, i) => ({
      x, id: first + i, w: (i === 1 || i === 4) ? 12.8 : 6.9, main: i === 2 || i === 5
    }));
    const edges = [inner, end, outer, [{ x: 29.5, id: first + 6, w: 6.8 }], [], [{ x: 10, id: first + 7, w: 8.71 }], []];
    function wc(edge, x, female, both = false) {
      const w = both ? 2.76 : !edge && east ? 1.56 : 1.85;
      edges[edge].push({ x, w, wc: true, female, both });
    }
    wcCenters[id].forEach((x, i) => wc(0, x, i % 2 === 1));
    wc(1, east ? 28.9 : 41.25, !east);
    wc(1, east ? 91.35 : 64.75, east);
    if (id === 3) wc(1, 99.05, true);
    for (const x of east ? [34.55, 126.7] : [36.58, 126.46]) wc(2, x, false, true);
    return edges;
  }

  // 隔墙从两侧外墙向场内延伸，各段按起点、终点、宽度、横向偏移记录。
  const wallOffsets = [null, null, null, null, [1.95, 5.22, 9.83], [0, 5.46, 10.01],
    [1.85, 5.27, 9.82], [0, 5.58, 10.61], [0, 5.60, 10.11]];
  function partitions(id) {
    if (id === 3) return [];
    if (id <= 2) {
      const steps = [[0, 1.37, .38, 0], [7.47, 8.54, .97, 0], [8.54, 25.51, .39, 0]];
      return [[72, steps], [180, steps]];
    }
    const [from, to, end] = wallOffsets[id];
    return [
      [90.55, [[0, from, .39, 0], [from, to, 1.19, -.40], [to, 25.5, .39, 0]]],
      [197.45, [[0, end, 1.59, .60], [end, 25.5, .39, 0]]]
    ];
  }

  const halls = [null], diamonds = [null];
  function contains(h, x, y, b = 0) {
    return x > b && x < 269 - b && y > b && y < 106 - b &&
      (y < h.cut - b || x > 19.7 + b && x - y > 10 - h.cut + b * 1.414214);
  }
  function profile(m) {
    const { id, s, cut } = m;
    const outline = [[0, 0], [269, 0], [269, 106], [116 - cut, 106], [19.7, cut + 9.7], [19.7, cut], [0, cut]];
    const h = halls[id] = { id, s, cut, outline, edges: openings(id), walls: partitions(id) };
    diamonds[id] = diamond(h, m.a);
    m.partitions = [];
    m.washrooms = [];
    h.edges.forEach((doors, edge) => {
      const a = outline[edge], b = outline[(edge + 1) % outline.length];
      const len = hypot(b[0] - a[0], b[1] - a[1]), du = (b[0] - a[0]) / len, dy = (b[1] - a[1]) / len;
      for (const d of doors) {
        d.w = min(d.w, 2 * (len - d.x - .42), 2 * (d.x - .42));
        const y = a[1] + dy * d.x;
        const p = { u: a[0] + du * d.x, v: s === 1 ? y : 106 - y, edge, inner: edge === 0, w: d.w,
          id: d.id, main: d.main, du, dv: s * dy, female: d.female, both: d.both };
        if (d.wc) m.washrooms.push(p);
        else if (edge !== 1) m.portals.push(p);
      }
      doors.sort((a, b) => a.x - b.x);
    });
    for (const side of sides) for (const [x, steps] of h.walls) {
      for (const [a, b, width, dx] of steps) {
        const y = (a + b) / 2;
        if (b - a > .01) m.partitions.push([x + dx, side === s ? 106 - y : y, width + .075, b - a]);
      }
    }
    if (id === 3) return;
    const columns = id <= 2 ? [27, 72, 108, 144, 180, 216, 252] : [18, 54, 90, 126, 162, 198, 234];
    for (const y of [26, 53, 80]) for (const x of columns) {
      if (contains(h, x, y, 1.15) && !(id <= 2 && x === 108 && y !== 53)) m.cols.push([x, y, 1.71]);
    }
    if (id <= 2) {
      for (const x of [21, 108, 144, 216, 252, 261]) for (const y of [8, 98]) {
        if (contains(h, x, y, 1.15)) m.cols.push([x, y, 1.2]);
      }
      for (const y of [26, 53, 80]) m.cols.push([261, y, 1.2]);
    }
  }

  // 展位与柱或隔墙相交时，保留可用面积最大的矩形。
  function fitBooth(o, p) {
    if (p.fit === false) return;
    let l = p.u - p.w * .5, r = l + p.w, t = p.v - p.d * .5, b = t + p.d;
    for (const [x, y, width, depth = width] of o.cols.concat(o.partitions)) {
      const w = width / 2 + .11, d = depth / 2 + .11;
      if (l >= x + w || r <= x - w || t >= y + d || b <= y - d) continue;
      const cases = [[l, x - w, t, b], [x + w, r, t, b], [l, r, t, y - d], [l, r, y + d, b]];
      let best = 0;
      for (const c of cases) {
        const W = c[1] - c[0], D = c[3] - c[2];
        if (W < .86 || D < .58) continue;
        const area = W * D * min(1, W / 1.7, D / 1.4);
        if (area > best) {
          best = area;
          [l, r, t, b] = c;
        }
      }
    }
    p.u = (l + r) * .5;
    p.v = (t + b) * .5;
    p.w = r - l;
    p.d = b - t;
  }

  function washroom(p, edge, both) {
    if (edge) {
      const width = both ? 8.28 : 5.28;
      p.rect(0, -2.32, width, .22);
      for (const s of sides) p.rect(s * (width / 2 - .118), -1.16, .23, 2.32);
    } else {
      p.line([-3.5, -5.43], [3.5, -5.43], .18);
      for (const s of sides) p.line([s * 3.38, 0], [s * 3.38, -5.43], .15);
      p.line([-1.34, -2.82], [3.28, -2.82], .12);
      p.line([-1.45, -4.75], [3.2, -4.75], .45);
    }
  }
  function partitionDoors(p) {
    const start = 1.37, end = 7.47, width = (end - start) / 3;
    for (let i = 0; i <= 3; i++) p.rect(0, start + i * width, .51, .095);
    // 三组双扇门，中间一组开启。
    for (let k = -1; k <= 1; k++) for (const s of sides) {
      const span = width / 2 - .067, axis = (start + end) / 2 + k * width + s * span;
      p.local(0, axis, k === 0 ? -s * PI / 2 : 0).rect(0, -s * span / 2, .13, span);
    }
  }
  function hallObstacles(m) {
    const h = halls[m.id], p = world.local(0, 0, m.a).local(110, 15 * h.s, 0, h.s);
    h.edges.forEach((doors, edge) => {
      p.along(h.outline[edge], h.outline[(edge + 1) % h.outline.length], (wall, len) => {
        let cursor = 0;
        function block(end) {
          if (end > cursor + .001) wall.line([cursor - len / 2, 0], [end - len / 2, 0], .295);
        }
        for (const d of doors) {
          block(d.x - d.w / 2);
          const door = wall.local(d.x - len / 2, 0);
          if (d.wc) washroom(door, edge, d.both);
          else if (edge === 1) door.line([-d.w / 2, 0], [d.w / 2, 0], .145);
          cursor = d.x + d.w / 2;
        }
        block(len);
      });
    });
    for (const [x, y, width] of m.cols) p.post(x, y, (width === 1.2 ? 1.12 : 1.58) * .61);
    for (const side of sides) for (const [x, steps] of h.walls) {
      const wall = p.local(x, side === 1 ? 106 : 0, 0, -side);
      for (const [a, b, width, dx] of steps) {
        if (b - a >= .01) wall.rect(dx, (a + b) / 2, width + .075, b - a);
      }
      if (m.id <= 2) partitionDoors(wall);
    }

    // 摊位使用分馆图坐标，纵轴始终朝图纸下方。
    const sheet = world.local(...rotate(m.a, 110, m.s > 0 ? 15 : -121), m.a);
    for (const barrier of m.barriers || []) sheet.rect(...barrier);
    for (const r of m.racks) {
      const angle = r.hor ? (r.dir > 0 ? 0 : PI) : -r.dir * PI / 2;
      sheet.local(r.x, r.y, angle).rect(0, -(r.offset ?? .834), r.d, r.depth ?? 2.26);
    }
    for (const b of m.stands) {
      const dx = m.ca * b.at[0] + m.sa * b.at[1] - 110 - b.u;
      const dy = -m.sa * b.at[0] + m.ca * b.at[1] - (m.s > 0 ? 15 : -121) - b.v;
      const turned = abs(dx) > b.w / 2;
      const angle = turned ? (dx > 0 ? -PI / 2 : PI / 2) : (dy < 0 ? PI : 0);
      sheet.local(b.u, b.v, angle).rect(0, 0, (turned ? b.d : b.w) - .12 + .1, (turned ? b.w : b.d) - .12 + .1);
    }
    m.queueRails = [];
    if (flow.queues.includes(m.id)) {
      // 检票与蛇形排队区，在柱位处断开。
      for (let j = 0; j < 17; j++) {
        const x = 98 + 5.35 * j;
        for (const [start, end] of [[9, 45], [62, 97]]) {
          const a = start + (j % 2) * 3.7, b = end - (1 - j % 2) * 3.7;
          if (m.cols.some(([u, v]) => abs(x - u) < 1.6 && v >= a && v <= b)) continue;
          const rail = [x, (a + b) / 2, .205, b - a];
          m.queueRails.push(rail);
          sheet.rect(...rail);
        }
      }
      for (let i = 0; i < 12; i++) {
        const y = 12 + i * 7.45;
        sheet.rect(76, y, 4.7, 1.23);
        sheet.rect(62, y, 1.87, .68);
      }
    }
  }

  const byLandmark = new Map(), retailBays = [], cores = [];
  const courtBay = 13.2 * rad, gateHalf = courtBay * 7 / 12;
  const dRadius = 85.75, dLength = 34.4, rRadius = 68.1;
  function diamond(h, a) {
    const limit = 15 + h.cut, corner = 226 - h.cut;
    const at = (r, sign) => rotate(PI / 8, r, sign * dLength / 2);
    const back = dRadius + 8.82;
    const body = [at(back, -1), [101.58, 15], [110, 15], [110, limit], [101.58, limit], at(back, 1)];
    const outline = [at(dRadius, -1), ...body, at(dRadius, 1)].map(([x, y]) => rotate(a, x, y * h.s));
    return { body, outline, corner };
  }

  // 外圈按沿街长度比例划分，内圈按圆心角划分。店号与 CPPlan.fixtures 对齐。
  function retail() {
    const wc = ['wc', 'WC', '洗手间 厕所 电梯 直梯 卫生间 WC'];
    const outer = [
      [[.59, wc], [1.3, [106, 'YU XING JI']], [1], [.87]],
      [[1.07, [109, 'ZKUNGFU']], [1, [110, 'TANG ZHEN LU']], [1.06, [111, 'LAO NIANG JIU']], [.59, wc]],
      [[.59, wc], [1.29], [1.68]],
      [[1.73, [114, 'KFC', '炸鸡 汉堡 肯爷爷']], [.59, wc], [1.08, [115, 'MUSKCAT COFFEE']]],
      [[1.08], [.59, wc], [1, [117, 'dicos']], [.89, [118, 'DEYI KITCHEN']]],
      [[1.63, [119, 'YUE NONG YUE HAO']], [1.28, [120, 'COSTA COFFEE', 'Costa']], [.59, wc]],
      [[.59, wc], [1.16, [101, 'Tims', 'Tim Hortons']], [1, [102, 'LIHUA FAST FOOD']], [.92, [103, 'XIN SHI JIE']]],
      [[1.35, [104, 'STARBUCKS', '星巴克咖啡 星冰乐 星爸爸']], [1.63], [.59, wc]]
    ];
    const inner = [
      [[108, 'SHANGHAI SNACK BAR', '上海特色小吃'], null, null, [109, 'CHINA POST', '邮局', 'service'], wc, null, null],
      [null, null, wc, [113, 'belray'], null, null, [115, 'CCB', '建行 银行', 'service']],
      [[116, 'SUBWAY', '三明治'], null, wc, [101, 'C-STORE', '便利店', 'shop'], null, [102, 'NECC GIFTS', '纪念品', 'shop'], null],
      [null, null, null, [106, '7-ELEVEN', '7-11 711 便利店 柒一拾壹', 'shop'], wc, null, null]
    ];
    function bay(i, item, outer, angle, front, width, depth, back) {
      const normal = angle + (outer ? PI : 0), p = world.local(...front, normal - PI / 2);
      const footprint = [p.point(-width / 2, 0), p.point(width / 2, 0), p.point(back / 2, -depth), p.point(-back / 2, -depth)];
      const b = { outer, i, front, normal, width, depth, back, footprint, plain: !item };
      retailBays.push(b);
      if (!item) return;
      const [code, en, tags = '', kind = 'dining'] = item;
      const toilet = item === wc, prefix = outer ? 'D' : 'R';
      const id = toilet ? 'wc-' + prefix + '1-' + i : prefix + '-L' + code;
      const [x, y] = polar(toilet ? 1.55 : 1.72, normal);
      const at = [front[0] + x, front[1] + y, 0];
      b.kind = toilet ? 'toilet' : kind;
      byLandmark.set(id, { id, en, tags, normal, at, area: outer ? '钻石楼' : '圆楼' });
    }
    outer.forEach((row, i) => {
      const a = (i + .5) * eighth, total = row.reduce((sum, [weight]) => sum + weight, 0);
      let start = 0;
      for (const [weight, item] of row) {
        const end = start + weight / total, width = dLength * (end - start);
        bay(i, item, true, a, rotate(a, dRadius, (start + end - 1) * dLength / 2), width, 8.82, width);
        start = end;
      }
      if (i % 2 === 0) return;
      const q = (i - 1) / 2;
      const bounds = [-32.8, -20.6, -12.2, q === 3 ? -5.4 : -6.3, q === 3 ? 6.2 : 5.7, 12.2, 21.3, 32.8];
      inner[q].forEach((item, j) => {
        const angle = i * eighth + rad * (bounds[j] + bounds[j + 1]) / 2;
        const half = rad * (bounds[j + 1] - bounds[j]) / 2, r = rRadius * cos(half);
        bay(i, item, false, angle, polar(r, angle), 2 * rRadius * sin(half), 6.27, 2 * (r - 6.27) * Math.tan(half));
      });
    });
  }

  // 连接商铺后墙与中央广场弧墙，广场仅在四个正方向开口。
  function courtCores() {
    for (let i = 0; i < 4; i++) {
      const a = i * PI / 2, back = [];
      for (const b of retailBays) if (!b.outer && b.i === 1 + 2 * i) {
        back.push(b.footprint[2], b.footprint[3]);
      }
      const left = [rotate(a, 49.17, 6.815), rotate(a, 54.32, 6.815), back[0]];
      const right = [rotate(a, 6.815, 49.17), rotate(a, 6.815, 54.32), back[back.length - 1]];
      const plan = [left[0], left[1], ...back, right[1], right[0]];
      function arc(r, start, end, n) {
        for (let j = 0; j <= n; j++) plan.push(polar(r, a + lerp(start, end, j / n)));
      }
      arc(49.75, PI / 2 - gateHalf, PI / 2 - courtBay, 5);
      arc(48.19, PI / 2 - courtBay, eighth + courtBay, 16);
      arc(49.75, eighth + courtBay, eighth - courtBay, 24);
      arc(48.19, eighth - courtBay, courtBay, 16);
      arc(49.75, courtBay, gateHalf, 5);
      cores.push({ plan, left, right });
    }
  }

  function shopObstacles(b) {
    const { width: w, back, depth: d } = b;
    const p = world.local(...b.front, b.normal - PI / 2);
    for (const s of sides) {
      p.along([s * (w / 2 - .064), 0], [s * (back / 2 - .064), -d], (wall, len) => wall.rect(0, 0, len, .128));
    }
    p.rect(0, -d, back, .178);
    if (b.plain) {
      p.line([-(w - .11) / 2, 0], [(w - .11) / 2, 0], .1);
      return;
    }
    if (b.kind === 'toilet') {
      const door = min(2.41, w * .46);
      for (const s of sides) p.rect((w + door) / 4 * s, 0, (w - door) / 2, .283);
      p.rect(0, .18 - d, w - .22, .4);
      p.local(-w / 2 + .205, -3.12, -PI / 2).rect(0, .04, 2.24, .252);
      return;
    }
    const door = min(3.54, max(2.27, w * .3));
    for (const s of sides) p.local((w + door) / 4 * s, 0).rect(0, 0, (w - door) / 2, .151);
    p.rect(0, .38 - d, back - .12, .84);
    p.rect(0, -d + 2.32, min(7.4, back * .61) + .177, 1.145);
    if (b.kind === 'dining' && w >= 8.2) for (const s of sides) {
      const x = (min(w, back) / 2 - 1.54) * s;
      p.local(x, -1.71, PI / 2).rect(0, 0, .935, 1.84);
      if (w > 10.9 && d > 7) p.local(x, -3.53, PI / 2).rect(0, 0, .935, 1.84);
    }
  }

  function returnWall(p, a, b) {
    p.along(a, b, (wall, len) => wall.rect(0, 0, len + .1, .32));
  }
  function courtObstacles() {
    for (let i = 0; i < 8; i++) {
      const p = world.local(0, 0, i * eighth);
      const rim = t => polar(48.19, lerp(courtBay, eighth - courtBay, t));
      for (let k = 0; k < 16; k++) p.line(rim(k / 16), rim((k + 1) / 16), .125);
      for (const side of sides) p.local(0, 0, side * courtBay).line([48.19, 0], [50.09, 0], .09);
      for (let j = 0; j < 24; j++) {
        const a = lerp(-courtBay, courtBay, j / 24), b = lerp(-courtBay, courtBay, (j + 1) / 24);
        if (i % 2 === 0 && abs((a + b) / 2) < gateHalf) continue;
        p.line(polar(49.75, a), polar(49.75, b), .12);
        if (j % 4 === 0) p.local(...polar(49.75 - .31, a), a).rect(0, 0, .58, .53);
      }
      if (i % 2 === 0) {
        const gate = p.local(49.1, 0, PI / 2);
        for (const s of sides) gate.rect(s * 6.815, 0, .44, 2.71);
      }
      for (const s of sides) for (const r of [70.3, 83.3]) {
        p.post(...polar(r, s * (r < 80 ? 13.04 : 10.26) * rad), .586);
      }
    }
    for (const b of retailBays) shopObstacles(b);
    for (const core of cores) for (const wall of [core.left, core.right]) {
      returnWall(world, wall[0], wall[1]);
      returnWall(world, wall[1], wall[2]);
      world.post(...wall[1], .271);
      world.post(...wall[2], .271);
    }
    for (const axis of axes) for (const s of sides) world.local(0, 0, axis.a).rect(52.18, s * 6.52, 4.24, .31);
  }

  const shoulder = [(209 + 18.5) * turn45, (209 - 18.5) * turn45];
  const widthAt = u => 18.5 + (u - 209) * .803;
  function gallery(wing) {
    const p = world.local(0, 0, wing.a);
    for (const s of sides) for (const x of [113, 144, 188, 231, 276, 321, 368]) p.post(x, s * 9.21, .48);
    p.local(379 - .28, 0, PI / 2).line([-15.05, 0], [15.05, 0], .1);
    for (const s of sides) for (const x of [162, 255, 347.5]) {
      p.local(x, 12.46 * s, s < 0 ? 0 : PI).line([-.91, 0], [.91, 0], 1.975);
    }
    for (const s of sides) {
      const hall = p.local(0, 0, 0, s), d = diamonds[s === 1 ? wing.right : wing.left];
      for (const i of [0, 1, 3, 4]) returnWall(hall, d.body[i], d.body[i + 1]);
      const edge = [shoulder, [d.corner, 132], [379, 132], [379, 121]];
      for (let j = 1; j < edge.length; j++) hall.along(edge[j - 1], edge[j], (wall, len) => {
        wall.line([-len / 2, 0], [len / 2, 0], .245);
        const n = ceil(len / 11.92);
        for (let k = 0; k <= n; k++) wall.post(len * (k / n - .5), 0, .489);
      });
    }
  }
  function lobby(axis) {
    const p = world.local(0, 0, axis.a);
    for (const s of sides) {
      for (const x of [113, 147, 176, 204]) p.post(x, s * 13.4, 1.1 * .61);
      for (const x of [118, 166, 188]) p.local(x, s * 15.39, s > 0 ? PI : 0).line([-1.02, 0], [1.02, 0], .296);
    }
    if (axis.name === '西') {
      const w = westFlow, len = w.outer - w.inner;
      for (const s of sides) p.rect(w.inner + len / 2, s * w.side, len, .24);
    }
    const end = 304, half = widthAt(end);
    for (const s of sides) p.along([209, 18.5 * s], [end, half * s], (wall, len) => {
      for (let j = 0; j <= 10; j++) wall.post(len * (j / 10 - .5), 0, .57);
      wall.line([-len / 2, 0], [len / 2, 0], .095);
    });
    p.local(end, 0, PI / 2).line([-half, 0], [half, 0], .1);
    for (let i = 0; i < 7; i++) for (const s of sides) {
      const x = 213 + i * 13.5, y = s * (widthAt(x) - 6);
      if (abs(y) >= 30) p.post(x, y, 1.38 * .61);
    }
  }

  function inside(poly, x, y) {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
    }
    return hit;
  }
  function quadrant(x, y) {
    return x >= 0 ? (y < 0 ? 0 : 3) : (y < 0 ? 1 : 2);
  }
  function hallId(q, ax, ay) {
    const right = q === 0 || q === 2 ? ax >= ay : ay >= ax;
    return right ? wings[q].right : wings[q].left;
  }
  function bodyAt(x, y) {
    const r2 = x * x + y * y;
    if (r2 < 47.9 ** 2 || r2 > 130 ** 2) return false;
    if (r2 < 63 ** 2) {
      const core = cores[x >= 0 ? y >= 0 ? 0 : 3 : y >= 0 ? 1 : 2];
      return inside(core.plan, x, y);
    }
    if (r2 < 94 ** 2) return false;
    const ax = abs(x), ay = abs(y), u = (ax + ay) * turn45, v = abs(ax - ay) * turn45;
    if (u < 80 || u > 110 || v < 15 || v > 67) return false;
    return inside(diamonds[hallId(quadrant(x, y), ax, ay)].body, u, v);
  }
  // 区号与半米路网一致。1–8 展馆，9 广场及商业回廊，10–13 馆间通道，14–17 步道和登录厅。
  function zoneAt(x, y) {
    if (bodyAt(x, y)) return -1;
    if (x * x + y * y < 92 ** 2) return 9;
    const ax = abs(x), ay = abs(y), u = (ax + ay) * turn45, v = abs(ax - ay) * turn45;
    const q = quadrant(x, y), id = hallId(q, ax, ay);
    if (contains(halls[id], u - 110, v - 15)) return id;
    const long = max(ax, ay), short = min(ax, ay);
    const axis = ax > ay ? x > 0 ? 3 : 1 : y > 0 ? 0 : 2;
    if (long >= 209 && long <= 303.56 && short < widthAt(long) - .08) return 14 + axis;
    if (u > 379 - .10) return -1;
    if (v < 15 + .006) return 10 + q;
    if (long < 209) return 14 + axis;
    const corner = diamonds[id].corner;
    if (u >= corner) {
      if (v <= 132 - .08) return 10 + q;
    } else if (u >= shoulder[0] && v < lerp(shoulder[1], 132, (u - shoulder[0]) / (corner - shoulder[0]))) {
      return 14 + axis;
    }
    return -1;
  }

  retail();
  courtCores();
  function prepare(H) {
    obstacles.length = 0;
    cells.clear();
    H.slice(1).forEach(hallObstacles);
    courtObstacles();
    wings.forEach(gallery);
    axes.forEach(lobby);
  }
  function walkableWorld(x, y) {
    const zone = zoneAt(x, y);
    return zone > 0 && !isClosedHall(zone);
  }
  window.HallKit = {
    profile, fitBooth, prepare, axes, wings, sideDoors, westFlow, cores, diamonds, retailBays, byLandmark,
    ground: { obstacles, clear }, zoneAt, walkableWorld, isClosedHall
  };
})();
