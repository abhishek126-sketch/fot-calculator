const test = require('node:test'), assert = require('node:assert');
const G = require('../guidelines.js');
const E = require('../equations.js');
const S = require('../spirometry.js');

test('returns null when neither FOT nor spirometry measurements exist', () => {
  assert.equal(G.suggest({ age: 40, sex: 'male', fot: { rows: [] }, spiro: null }), null);
});

test('FOT-only peripheral dysfunction + EFL + BDR + QC alert', () => {
  const rows = [
    { name: 'R5', z: 2.3, interp: 'Above ULN (abnormal)', severity: 'abnormal' },
    { name: 'R5-19', z: 2.1, interp: 'Above ULN (abnormal)', severity: 'abnormal' },
    { name: 'X5', z: -2.0, interp: 'Below LLN (more negative, abnormal)', severity: 'abnormal' }
  ];
  const bdr = E.evaluateBDR({ r5: 6.0, x5: -2.5 }, { r5post: 3.3, x5post: -1.0 }, { x5: -2.5 }, { x5post: -1.0 });
  const efl = E.evaluateEFL(-0.5, -3.5);
  const qc = E.evaluateQC(12.5, 45);
  const fotSummary = E.summarizeFOT({ rows, bdr, efl, qc });
  const res = G.suggest({
    age: 45,
    sex: 'male',
    bmiInfo: { value: 27.5, asian: 'Obese', who: 'Overweight', child: false },
    smoke: { status: 'current', cigarettePackYears: 15, tobaccoSmokingIndex: 300 },
    fot: { rows, bdr, efl, qc, fotSummary, approx: false, warnings: [], cautions: [], unitWarn: [] },
    spiro: null
  });
  assert.match(res.headline, /peripheral|small/i);
  assert.match(res.headline, /expiratory flow limitation/i);
  assert.ok(res.cautions.some(c => /CoV of R5/.test(c)));
  assert.ok(res.considerations.some(c => /Peripheral \/ small-airway dysfunction/.test(c)));
  assert.ok(res.considerations.some(c => /Tidal EFL/.test(c)));
  assert.ok(res.considerations.some(c => /bronchodilator reversibility/i.test(c)));
  assert.ok(res.considerations.some(c => /Elevated BMI/.test(c)));
  assert.ok(res.considerations.some(c => /Active smoker/.test(c)));
  assert.ok(res.nextSteps.some(n => /smoking cessation/i.test(n)));
});

test('Discordant normal spirometry + abnormal FOT suggests early small-airway evaluation', () => {
  const P = S.predict('female', 30, 162);
  const spiro = S.interpret({ sex: 'female', age: 30, height: 162, pre: { fev1: P.fev1.pred, fvc: P.fvc.pred } });
  const rows = [
    { name: 'R5', z: 1.9, interp: 'Above ULN (abnormal)', severity: 'abnormal' },
    { name: 'R5-19', z: 2.2, interp: 'Above ULN (abnormal)', severity: 'abnormal' }
  ];
  const fotSummary = E.summarizeFOT({ rows });
  const res = G.suggest({
    age: 30,
    sex: 'female',
    fot: { rows, bdr: [], efl: null, qc: null, fotSummary },
    spiro
  });
  assert.match(res.headline, /Normal spirometry with abnormal oscillometry/);
  assert.ok(res.considerations.some(c => /Discordant normal spirometry \+ abnormal oscillometry/.test(c)));
  assert.ok(res.nextSteps.some(n => /bronchial challenge|FeNO/i.test(n)));
});

test('Spirometry obstruction with reversible post-BD normalization vs GOLD/LLN disagreement', () => {
  const P = S.predict('male', 28, 175);
  const fvc = P.fvc.pred;
  const spiroRev = S.interpret({
    sex: 'male', age: 28, height: 175,
    pre: { fev1: fvc * 0.62, fvc },
    post: { fev1: fvc * P.ratio.pred, fvc }
  });
  const resRev = G.suggest({ age: 28, sex: 'male', spiro: spiroRev });
  assert.ok(resRev.considerations.some(c => /reversed to normal post-bronchodilator/i.test(c)));

  // Older adult: post-BD ratio 0.68 (<0.70 GOLD) but >= LLN
  const Po = S.predict('male', 85, 170);
  const spiroOld = S.interpret({
    sex: 'male', age: 85, height: 170,
    pre: { fev1: Po.fvc.pred * 0.68, fvc: Po.fvc.pred },
    post: { fev1: Po.fvc.pred * 0.68, fvc: Po.fvc.pred }
  });
  const resOld = G.suggest({ age: 85, sex: 'male', spiro: spiroOld });
  assert.ok(resOld.considerations.some(c => /over-diagnosis in older adults/i.test(c)));
});

test('Restrictive / low FVC and PRISm patterns recommend TLC and DLCO', () => {
  const P = S.predict('male', 50, 170);
  const atZ = (ref, z) => ref.M * Math.pow(1 + z * ref.L * ref.S, 1 / ref.L);
  const fvcLow = atZ(P.fvc, -2.2);
  const spiroRestr = S.interpret({
    sex: 'male', age: 50, height: 170,
    pre: { fev1: fvcLow * P.ratio.pred, fvc: fvcLow }
  });
  const res = G.suggest({ age: 50, sex: 'male', spiro: spiroRestr });
  assert.match(res.headline, /Low FVC with preserved ratio/);
  assert.ok(res.nextSteps.some(n => /Total Lung Capacity \(TLC\)/i.test(n)));
  assert.ok(res.summaryText.includes('Clinical considerations:'));
});
