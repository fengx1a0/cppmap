// Shared by the offline page and the CSV round-trip tests.
const Measure = (() => {
  const stalls = {booth:'摊位', biz:'展商', creator:'创作者', show:'活动区'};
  const services = {help:'咨询', entry:'入口', leave:'离场', gate:'通道口', bag:'寄包', dress:'更衣',
    medical:'医疗', stamp:'集章', food:'餐饮', store:'商店', wc:'卫生间'};
  const kinds = sized => sized ? {...stalls, ...services} : services;
  const reserved = new Set(['.', '..', 'me', 'prototype', ...Object.getOwnPropertyNames(Object.prototype)]);

  // The two sides of each wing have different cutouts. Test the actual outline, edges included.
  function contains(poly, x, y) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [a,b] = poly[i], [c,d] = poly[j];
      if (Math.abs((x-a)*(d-b) - (y-b)*(c-a)) < 1e-7 &&
          (x-a)*(x-c) <= 1e-7 && (y-b)*(y-d) <= 1e-7) return true;
      if ((b > y) !== (d > y) && x < (c-a)*(y-b)/(d-b) + a) inside = !inside;
    }
    return inside;
  }

  function validate(hall, {x,y,width,depth}) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw Error('请填中心 X 和 Y。');
    const sized = width !== undefined || depth !== undefined;
    if (sized && !hall.id) throw Error('广场只支持点位。');
    if (sized && ![width,depth].every(n => Number.isFinite(n) && n > 0)) {
      throw Error('宽和深都要大于 0，请选对角。');
    }
    if ([x,y,width,depth].some(n => n !== undefined && String(n).includes('e'))) {
      throw Error('数值超出范围，请按米填写普通小数。');
    }
    for (const dx of sized ? [-width/2, width/2] : [0]) {
      for (const dy of sized ? [-depth/2, depth/2] : [0]) {
        if (!contains(hall.poly, x+dx, y+dy)) {
          throw Error(hall.id ? '超出馆界，请检查四角和缺角。' : '广场坐标范围为 −359 至 359 米。');
        }
      }
    }
    return sized ? {x,y,width,depth} : {x,y};
  }

  // Clicks snap to centimetres. Integer arithmetic keeps half-centimetre midpoints exact.
  function measure(hall, a, b) {
    const [x,y] = a.map(v => Math.round(v*100));
    if (!b) return validate(hall, {x:x/100, y:y/100});
    const [u,v] = b.map(n => Math.round(n*100));
    return validate(hall, {x:(x+u)/200, y:(y+v)/200, width:Math.abs(x-u)/100, depth:Math.abs(y-v)/100});
  }

  function row(hall, box, {id,kind,name,code = ''}, ids) {
    const {x,y,width,depth} = validate(hall, box);
    if (!Object.hasOwn(kinds(!!width), kind)) throw Error('请为该尺寸选择适用的类型。');
    if (!id || !name) throw Error('填写 ID 和名称后可复制。');
    if (!/^[\p{L}\p{N}._-]{1,96}$/u.test(id) || reserved.has(id) || ids.has(id)) {
      throw Error('ID 无效或已占用，请换一个唯一标识。');
    }
    if ([...name].length>256 || [...code].length>2048 || /[\x00-\x1f\x7f]/.test(name+code)) {
      throw Error('名称或编号过长，或含有无效字符。');
    }
    const quote = v => /[,"\n\r]/.test(v) ? '"' + v.replaceAll('"', '""') + '"' : v;
    return [id,kind,name,hall.id,x,y,code,width,depth,'','',''].map(quote).join(',');
  }

  return {kinds, contains, validate, measure, row};
})();
if (typeof module !== 'undefined') module.exports = Measure;
