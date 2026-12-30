const $ = id => document.getElementById(id);
const canvas = document.querySelector('canvas'), ctx = canvas.getContext('2d');
const ids = new Set(plan.ids), dimensions = ['x','y','width','depth'];
let hall, sized = true, first, box, picture;
let w, h, cx, cy, scale, fitScale;
const X = x => (x-cx)*scale + w/2, Y = y => (y-cy)*scale + h/2;
const local = ([x,y]) => [cx+(x-w/2)/scale, cy+(y-h/2)/scale];
const number = key => $(key).valueAsNumber;

function fit() {
  const bounds = axis => hall.poly.map(p => p[axis]);
  const left = Math.min(...bounds(0)), top = Math.min(...bounds(1));
  const width = Math.max(...bounds(0))-left, depth = Math.max(...bounds(1))-top;
  cx = left + width/2;
  cy = top + depth/2;
  scale = fitScale = Math.max(.1,Math.min((w-58)/width, (h-80)/depth));
  draw();
}

function line(x,y,u,v,color,width=1) {
  ctx.beginPath();
  ctx.moveTo(x,y);
  ctx.lineTo(u,v);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function label(text,x,y,color='#32627a',size=11) {
  ctx.font = '600 '+size+'px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text,x,y);
}

function outline(poly, fill, stroke) {
  ctx.beginPath();
  for (const [x,y] of poly) ctx.lineTo(X(x),Y(y));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = stroke;
  ctx.stroke();
}

function grid() {
  const step = [.5,1,2,5,10,20,50,100,200].find(n => n*scale >= 42) || 500;
  const [a,b] = local([0,0]);
  for (let x=Math.ceil(a/step)*step; X(x)<w; x+=step) {
    line(X(x),0,X(x),h,x ? '#65879425' : '#65879477');
    if (X(x)>32 && X(x)<w-15) label(x,X(x),12);
  }
  for (let y=Math.ceil(b/step)*step; Y(y)<h; y+=step) {
    line(0,Y(y),w,Y(y),y ? '#65879425' : '#65879477');
    if (Y(y)>24 && Y(y)<h-8) label(y,15,Y(y));
  }
  label('米',15,12);
}

function floor() {
  if (!hall.id) {
    for (const wing of hall.halls) {
      outline(wing.poly, wing.active ? '#c4e6f2a8' : '#dce3e7b0', wing.active ? '#517a90' : '#bac8cf');
      label(wing.label, X(wing.center[0]),Y(wing.center[1]),wing.active ? '#155777' : '#71848d',14);
    }
    return;
  }
  for (const [x,y,width,depth,code] of hall.stands) {
    const u = X(x), v = Y(y), a = width*scale, b = depth*scale;
    ctx.fillStyle = '#60b2cf66';
    ctx.fillRect(u,v,a,b);
    ctx.lineWidth = .8;
    ctx.strokeStyle = '#5298af';
    ctx.strokeRect(u,v,a,b);
    if (a>code.length*8 && b>14) label(code,u+a/2,v+b/2);
  }
  ctx.fillStyle = '#344f5f';
  for (const [x,y,a,b=a] of [...hall.cols,...hall.partitions]) {
    ctx.fillRect(X(x-a/2), Y(y-b/2), Math.max(1,a*scale), Math.max(1,b*scale));
  }
  for (const [id,x,y,dx,dy,width] of hall.portals) {
    const a = dx*width/2, b = dy*width/2;
    line(X(x-a),Y(y-b),X(x+a),Y(y+b),'#0f9a86',4);
    if (scale>1.4 || width>8) {
      label(String(id).padStart(2,'0'), X(x),Y(y)+(y<53 ? -11 : 11),'#08776a');
    }
  }
  const passageY = hall.portals.find(([id]) => id === 1)[2];
  label('馆间通道',X(134.5),Y(passageY)+(passageY ? 29 : -29),'#08776a');
}

function draw() {
  ctx.clearRect(0,0,w,h);
  outline(hall.poly,'#fff','#39657d');
  if (picture && number('span')>0) {
    const span = number('span')*scale;
    ctx.save();
    ctx.globalAlpha = number('opacity');
    ctx.translate(X(number('left')||0),Y(number('top')||0));
    ctx.rotate((number('angle')||0)*Math.PI/180);
    ctx.drawImage(picture,0,0,span,span*picture.naturalHeight/picture.naturalWidth);
    ctx.restore();
  }
  grid();
  floor();
  for (const [x,y,text] of hall.points) {
    ctx.fillStyle = '#c06831';
    ctx.fillRect(X(x)-2,Y(y)-2,4,4);
    if (scale>4 || !hall.id && (scale>1.8 || scale>.46 && Math.hypot(x,y)>225)) {
      label(text, X(x),Y(y)-10, '#985121');
    }
  }
  if (box?.width) {
    const x = X(box.x-box.width/2), y = Y(box.y-box.depth/2);
    ctx.fillStyle = '#ffd34766';
    ctx.strokeStyle = '#b95118';
    ctx.lineWidth = 2;
    ctx.fillRect(x,y,box.width*scale,box.depth*scale);
    ctx.strokeRect(x,y,box.width*scale,box.depth*scale);
  }
  const p = first || box;
  if (p) {
    const x = X(p.x), y = Y(p.y);
    for (const [color,n] of [['white',5],['#bb411b',2]]) {
      line(x-10,y,x+10,y,color,n);
      line(x,y-10,x,y+10,color,n);
    }
  }
}

function csv() {
  $('csv').value = '';
  $('copy').disabled = true;
  $('status').textContent = '先选位置或填写坐标。';
  if (!box) return;
  const info = {};
  for (const key of ['id','kind','name','code']) info[key] = $(key).value.trim();
  try {
    $('csv').value = Measure.row(hall, box, info, ids);
    $('copy').disabled = false;
    $('status').textContent = '已按标准表头排列，请核对位置。';
  } catch (e) { $('status').textContent = e.message; }
}

function update(next, tip) {
  box = next;
  for (const key of dimensions) $(key).value = box?.[key] ?? '';
  $('tip').textContent = tip;
  csv();
  draw();
}

function reset() {
  first = null;
  update(null, sized ? '点展位的第一个角，再点对角。' : '点选地点中心。' + (hall.id ? '' : '中央广场中心为 (0, 0)，广场只取点。'));
}

function mode(rectangle) {
  sized = rectangle && !!hall.id;
  $('rect').disabled = !hall.id;
  $('rect').setAttribute('aria-pressed',sized);
  $('point').setAttribute('aria-pressed',!sized);
  $('width').disabled = $('depth').disabled = !sized;
  $('kind').replaceChildren();
  for (const [key,name] of Object.entries(Measure.kinds(sized))) {
    $('kind').add(new Option(name + ' · ' + key,key));
  }
  reset();
}

function pick(pos) {
  try {
    const pt = local(pos);
    if (sized && !first) {
      first = Measure.measure(hall,pt);
      update(null,'已选 ('+first.x+', '+first.y+')，请点对角。');
    } else {
      const next = first ? Measure.measure(hall,[first.x,first.y],pt) : Measure.measure(hall,pt);
      first = null;
      update(next, '中心 ('+next.x+', '+next.y+')' + (sized ? ' · '+next.width+' × '+next.depth+' 米' : ''));
    }
  } catch (e) { update(null,e.message); }
}

$('dimensions').oninput = () => {
  first = box = null;
  try {
    box = Measure.validate(hall,{x:number('x'), y:number('y'),
      ...(sized && {width:number('width'),depth:number('depth')})});
    $('tip').textContent = '已按填写的米数更新标记。';
  } catch (e) { $('tip').textContent = e.message; }
  csv();
  if (!box) $('status').textContent = $('tip').textContent;
  draw();
};
$('info').oninput = csv;
$('copy').onclick = async () => {
  const text = $('csv').value;
  try {
    await navigator.clipboard.writeText(text);
    $('status').textContent = '已复制，请粘贴到 places.csv。';
  } catch {
    $('csv').focus();
    $('csv').select();
    $('status').textContent = '浏览器限制剪贴板，请手动复制选中内容。';
  }
};

// Pan and pinch share the same anchor. Moving the view must never count as picking a corner.
function zoom(factor, from=[w/2,h/2], to=from) {
  const [x,y] = local(from);
  scale = Math.min(240,Math.max(fitScale,scale*factor));
  cx = x - (to[0]-w/2)/scale;
  cy = y - (to[1]-h/2)/scale;
  draw();
}
function cursor(e) {
  const r = canvas.getBoundingClientRect();
  return [e.clientX-r.left, e.clientY-r.top];
}
const touches = new Map();
const distance = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]);
const middle = (a,b) => [(a[0]+b[0])/2,(a[1]+b[1])/2];
let start;
canvas.onpointerdown = e => {
  if (e.button || touches.size === 2) return;
  canvas.setPointerCapture(e.pointerId);
  touches.set(e.pointerId,cursor(e));
  start = touches.size === 1 ? cursor(e) : null;
};
canvas.onpointermove = e => {
  const pos = cursor(e), prev = touches.get(e.pointerId);
  if (!prev || (start && distance(start,pos)<5)) return;
  start = null;
  touches.delete(e.pointerId);
  const other = touches.values().next().value;
  if (other) {
    zoom(distance(pos,other)/Math.max(1,distance(prev,other)),middle(prev,other),middle(pos,other));
  } else zoom(1,prev,pos);
  touches.set(e.pointerId,pos);
};
canvas.onpointerup = e => {
  if (touches.delete(e.pointerId) && start && distance(start,cursor(e))<5) pick(cursor(e));
  start = null;
};
canvas.onlostpointercapture = canvas.onpointercancel = e => touches.delete(e.pointerId);
canvas.onwheel = e => {
  e.preventDefault();
  zoom(Math.exp(-e.deltaY*.002),cursor(e));
};
$('plus').onclick = () => zoom(1.6);
$('minus').onclick = () => zoom(1/1.6);
$('fit').onclick = fit;
$('clear').onclick = reset;
$('rect').onclick = () => mode(true);
$('point').onclick = () => mode(false);

function removeImage() {
  picture = null;
  $('file').value = '';
  $('overlay').hidden = true;
}
$('remove').onclick = () => { removeImage(); draw(); };
$('overlay').oninput = draw;
$('file').onchange = async () => {
  const file = $('file').files[0];
  if (!file) return;
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if ($('file').files[0] !== file) return;
    picture = img;
    $('left').value = $('top').value = hall.id ? 0 : -359;
    $('span').value = hall.id ? 269 : 718;
    $('angle').value = 0;
    $('opacity').value = .55;
    $('overlay').hidden = false;
    draw();
  } catch {
    if ($('file').files[0] === file) $('tip').textContent = '无法读取参考图，请换一张图片。';
  } finally { URL.revokeObjectURL(url); }
};

function resize() {
  const ratio = Math.min(2,window.devicePixelRatio||1);
  w = canvas.clientWidth;
  h = canvas.clientHeight;
  canvas.width = Math.round(w*ratio);
  canvas.height = Math.round(h*ratio);
  ctx.setTransform(ratio,0,0,ratio,0,0);
  fit();
}
$('event').textContent = plan.name;
for (const item of plan.halls) $('hall').add(new Option(item.label,item.id));
$('hall').onchange = () => {
  hall = plan.halls[$('hall').selectedIndex];
  $('legend').hidden = !hall.id;
  removeImage();
  resize();
  mode(!!hall.id);
};
$('hall').onchange();
new ResizeObserver(resize).observe(canvas);
