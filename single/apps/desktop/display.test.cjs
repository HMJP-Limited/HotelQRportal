const test = require('node:test');
const assert = require('node:assert/strict');
const { terminalZoom } = require('./display.cjs');
test('the till uses native size at baseline, windowed baseline and larger', () => {
  for (const [w, h] of [
    [1024, 768],
    [1024, 697],
    [800, 600],
    [1920, 1080],
    [2560, 1440],
  ])
    assert.equal(terminalZoom(w, h), 1);
});
test('fit the compact till inside scaled Windows work areas', () => {
  for (const [w, h] of [
    [819, 555],
    [683, 462],
    [800, 529],
    [600, 430],
    [720, 640],
  ]) {
    const z = terminalZoom(w, h);
    assert.ok(w / z >= 799.99 && h / z >= 599.99 && z < 1);
  }
  assert.equal(terminalZoom(0, 0), 1);
});
