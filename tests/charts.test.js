const test = require('node:test'), assert = require('node:assert');
const C = require('../charts.js');
const E = require('../equations.js');
const S = require('../spirometry.js');

test('modeled spirometry Volume-Time hits exact FEV1 at t=1s and handles edge inputs safely', () => {
  const c = C.buildSingleSpiroCurve(2.8, 3.6, 7.2, 2.5, 0.81);
  assert.ok(c);
  assert.equal(c.vt[0].t, 0);
  assert.equal(c.vt[0].v, 0);
  const at1s = c.vt.find(p => Math.abs(p.t - 1.0) < 1e-9);
  assert.ok(at1s);
  assert.ok(Math.abs(at1s.v - 2.8) < 1e-9, `V(1s) expected 2.8, got ${at1s.v}`);
  assert.equal(c.fv[0].f, 0);
  assert.ok(Math.max(...c.fv.map(p => p.f)) <= 7.2 + 1e-9);
  assert.ok(Math.abs(c.fv[c.fv.length - 1].v - 3.6) < 1e-9);
  assert.ok(Math.abs(c.fv[c.fv.length - 1].f) < 1e-9);

  // Obstructive curve should scoop more (higher alpha) than normal
  const norm = C.buildSingleSpiroCurve(3.3, 4.0, null, null, 0.82);
  const obst = C.buildSingleSpiroCurve(1.8, 4.0, null, null, 0.82);
  assert.ok(obst.alpha > norm.alpha);

  // Invalid FEV1 > FVC should never produce NaN
  const swapped = C.buildSingleSpiroCurve(3.5, 3.0, null, null, 0.80);
  assert.ok(swapped.vt.every(p => Number.isFinite(p.v)));
  assert.ok(swapped.fv.every(p => Number.isFinite(p.f)));
});

test('FOT and Spirometry SVG diagrams render cleanly without NaN', () => {
  const dev = E.ADULT_DEVICES.de_lungindia;
  const pred = dev.predict('male', 40, 170, 70);
  const rows = [
    { name: 'R5', unit: 'cmH2O.s/L', meas: 5.5, pred: pred.r5.pred, z: pred.r5.z(5.5), severity: 'abnormal', dp: 2 },
    { name: 'R19', unit: 'cmH2O.s/L', meas: 3.1, pred: pred.r19.pred, z: pred.r19.z(3.1), severity: 'normal', dp: 2 },
    { name: 'X5', unit: 'cmH2O.s/L', meas: -2.1, pred: pred.x5.pred, z: pred.x5.z(-2.1), severity: 'abnormal', dp: 2 }
  ];
  const sp = S.interpret({
    sex: 'male', age: 40, height: 170,
    pre: { fev1: 2.5, fvc: 3.8, fef2575: 1.8, pef: 6.2 },
    post: { fev1: 3.0, fvc: 4.0, fef2575: 2.4, pef: 7.0 }
  });
  const r = {
    sex: 'male', age: 40, height: 170, weight: 70, dev, unitId: 'cmh2o',
    unit: { ascii: 'cmH2O.s/L', axAscii: 'cmH2O/L' }, hiName: 'R19',
    measuredRaw: { r5: 5.5, rhi: 3.1, r5post: 4.0, x5: -2.1, x5post: -1.2, x5insp: -0.9, x5exp: -3.9, ax: 14.0, fres: 19.5 },
    rows, spiro: sp,
    spiroExtras: { pef: 6.2, fef2575: 1.8, pefpost: 7.0, fef2575post: 2.4 }
  };
  const html = C.renderAllHtml(r);
  assert.match(html, /FOT Z-Score Profile/);
  assert.match(html, /FOT Impedance/);
  assert.match(html, /Modeled Flow–Volume/);
  assert.ok(!/NaN/.test(html), 'SVG output must not contain NaN');

  // Verify PDF vector drawing helpers execute cleanly with finite coordinates
  const mockDoc = {
    calls: 0,
    addPage() {},
    setFont() {}, setFontSize() {}, setTextColor() {}, setDrawColor() {}, setFillColor() {}, setLineWidth() {},
    text() { this.calls++; },
    rect(x, y, w, h) { assert.ok([x, y, w, h].every(Number.isFinite)); this.calls++; },
    line(x1, y1, x2, y2) { assert.ok([x1, y1, x2, y2].every(Number.isFinite)); this.calls++; },
    circle(x, y, rad) { assert.ok([x, y, rad].every(Number.isFinite)); this.calls++; }
  };
  const y1 = C.drawPdfFOTDiagrams(mockDoc, r, 40, { M: 14, W: 210, H: 297, blue: [30, 58, 138] });
  const y2 = C.drawPdfSpiroCurves(mockDoc, r, y1, { M: 14, W: 210, H: 297, blue: [30, 58, 138] });
  assert.ok(y2 > y1 && mockDoc.calls > 20);

  const cmpSvg = C.renderComparisonSvg({
    rows: [
      { param: 'r5', prevZ: 2.1, currZ: 0.9, deltaZ: -1.2 },
      { param: 'fev1', prevZ: -2.0, currZ: -1.1, deltaZ: 0.9 }
    ]
  });
  assert.match(cmpSvg, /Visit-to-Visit Z-Score Trajectory/);
  assert.ok(!/NaN/.test(cmpSvg));
});
