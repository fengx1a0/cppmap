// 一层通道侧主门，坐标以米计。门牌中心只供验证，开放情况依现场。
// 模型的 110 米径向起点与 30 米馆间通道均为近似值。
(function () {
  'use strict';
  const doors = [];
  const rotation = [-45, -135, 135, 45];
  for (let hall = 1; hall <= 8; hall++) {
    const angle = rotation[Math.floor((hall - 1) / 2)] * Math.PI / 180;
    const u = Math.cos(angle), v = Math.sin(angle);
    const y = hall % 2 ? 15 : -15;
    const inward = hall <= 2 ? [[1,5.19], [5,98.30], [8,188.38]] : [[1,9.35], [4,99.27], [7,189]];
    for (const [id, offset] of inward) {
      const x = 110 + offset;
      doors.push({ hall, id, pos: [x * u - y * v, x * v + y * u] });
    }
  }
  window.CPFieldDoors = doors;
})();
