const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const libs = {};
require('../tools/load-event.cjs').loadEvent(libs);
for (const name of ['floor.js', 'map.js', 'routing.js', 'tools/field/doors.js']) {
  Function('window', readFileSync(join(__dirname, '..', name), 'utf8'))(libs);
}

test('独立自测页的 24 个门中心和地图逐一重合', () => {
  const doors = libs.CPFieldDoors;
  assert.equal(doors.length, 24);
  for (const { hall, id, pos } of doors) {
    const gate = libs.MapCP.H[hall].portals.find(g => g.id === id);
    assert(gate.inner && gate.main);
    assert(libs.MapCP.distance(gate.pos, pos) < 1e-5);
  }
});
