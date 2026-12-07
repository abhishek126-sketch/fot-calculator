const test = require('node:test'), assert = require('node:assert');
const C = require('../clinical.js');
const S = require('../storage.js');

test('feet/inches <-> cm', () => {
  assert.ok(Math.abs(C.feetInchesToCm(5, 7) - 170.18) < 0.01);
  const fi = C.cmToFeetInches(170.18);
  assert.equal(fi.ft, 5);
  assert.ok(Math.abs(fi.inch - 7) < 0.05);
  assert.ok(Math.abs(C.feetInchesToCm(fi.ft, fi.inch) - 170.18) < 0.05);
});

test('BMI Asian and WHO categories', () => {
  assert.equal(C.bmi(70, 170), 24.2);
  assert.equal(C.bmiCategoryAsian(22.9), 'Normal');
  assert.equal(C.bmiCategoryAsian(23), 'Overweight');
  assert.equal(C.bmiCategoryAsian(25), 'Obese');
  assert.equal(C.bmiCategoryAsian(18.4), 'Underweight');
  assert.equal(C.bmiCategoryWHO(24.2), 'Normal');
  assert.equal(C.bmiCategoryWHO(25), 'Overweight');
  assert.equal(C.bmiCategoryWHO(30), 'Obese');
  assert.match(C.BMI_SOURCES.asian, /Lancet 2004/);
});

test('cigarette pack-years', () => {
  const e = C.smokingExposure('current', [{ type: 'cigarette', perDay: 20, years: 10 }]);
  assert.equal(e.cigarettePackYears, 10);
  assert.equal(e.jointYears, 0);
});

test('bidi smoking index separate from pack-years', () => {
  const e = C.smokingExposure('current', [{ type: 'bidi', perDay: 10, years: 5 }]);
  assert.equal(e.cigarettePackYears, 0);
  assert.equal(e.bidiSmokingIndex, 50);
  assert.equal(e.tobaccoSmokingIndex, 50);
});

test('cannabis joint-years not mixed into pack-years', () => {
  const e = C.smokingExposure('former', [
    { type: 'cigarette', perDay: 10, years: 4 },
    { type: 'chillum', perDay: 2, years: 3 }
  ], 2020);
  assert.equal(e.cigarettePackYears, 2);
  assert.equal(e.jointYears, 6);
  assert.equal(e.quitYear, 2020);
  assert.ok(e.summaryLines.some(l => /joint-years/i.test(l)));
  assert.ok(!e.summaryLines.some(l => /pack-years: 8/.test(l)));
});

test('smokeless is note only', () => {
  const e = C.smokingExposure('current', [{ type: 'smokeless', perDay: 5, years: 2 }]);
  assert.equal(e.cigarettePackYears, 0);
  assert.equal(e.smokelessNote, true);
});

test('storage compare pct and delta z', () => {
  const prev = { testDate: '2024-01-01', measured: { r5: 5, x5: -1.5 }, z: { r5: 1.0, x5: -1.0 } };
  const curr = { testDate: '2025-01-01', measured: { r5: 4, x5: -1.0 }, z: { r5: 0.5, x5: -0.5 } };
  const c = S.compare(prev, curr);
  const r5 = c.rows.find(r => r.param === 'r5');
  assert.ok(Math.abs(r5.pctChange - (-20)) < 1e-9);
  assert.ok(Math.abs(r5.deltaZ - (-0.5)) < 1e-9);
  assert.match(c.note, /MCID/i);
});

test('storage patientKey prefers id', () => {
  assert.equal(S.patientKey('UH1', 'Bob'), 'uh1');
  assert.equal(S.patientKey('', 'Bob'), 'bob');
});

test('cmToFeetInches rolls 12.00 inches into next foot', () => {
  const fi = C.cmToFeetInches(182.87);
  assert.equal(fi.ft, 6);
  assert.equal(fi.inch, 0);
});

test('storage compare warns on device mismatch and tracks r5_19', () => {
  const prev = { devId: 'resmon_de', ped: true, refShort: 'De 2020', measured: { r5: 6, r5_19: 1.2 }, z: { r5: 1.1, r5_19: 0.8 } };
  const curr = { devId: 'tremoflo', ped: true, refShort: 'Ducharme 2022', measured: { r5: 6.5, r5_19: 1.5 }, z: { r5: 1.4, r5_19: 1.1 } };
  const c = S.compare(prev, curr);
  assert.equal(c.deviceMismatch, true);
  assert.equal(c.warnings.length, 1);
  assert.ok(c.rows.some(r => r.param === 'r5_19'));
});

test('storage setScope isolates users and saveTest updates same id without duplicating', () => {
  const mem = new Map();
  global.localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k)
  };
  try {
    S.setScope('dr_a');
    const saved = S.saveTest({ ptId: 'P1', ptName: 'Alice', testDate: '2026-12-01', measured: { r5: 4.1 } });
    S.saveTest({ id: saved.id, ptId: 'P1', ptName: 'Alice', testDate: '2026-12-01', measured: { r5: 4.3 } });
    assert.equal(S.listForPatient('P1', 'Alice').length, 1);
    assert.equal(S.listForPatient('P1', 'Alice')[0].measured.r5, 4.3);

    S.setScope('dr_b');
    assert.equal(S.listForPatient('P1', 'Alice').length, 0);
    S.setScope(null);
  } finally {
    delete global.localStorage;
  }
});

test('1c storage listMatchingPatient, deleteTest cleanup, clearAll, and Drive runtime clientId', () => {
  const mem = new Map();
  global.localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k)
  };
  global.sessionStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {}
  };
  global.document = { getElementById: () => null };
  try {
    S.setScope(null);
    const oldRec = S.saveTest({ ptId: '', ptName: 'Rajesh Kumar', testDate: '2026-01-05', measured: { r5: 5.0 } });
    const newRec = S.saveTest({ ptId: 'UH-42', ptName: 'Rajesh Kumar', testDate: '2026-12-01', measured: { r5: 4.1 } });
    const matches = S.listMatchingPatient('UH-42', 'Rajesh Kumar');
    assert.equal(matches.length, 2);
    assert.ok(matches.some(m => m.id === oldRec.id && m._matchedByName));
    S.deleteTest('', 'Rajesh Kumar', oldRec.id);
    assert.equal(S.listForPatient('', 'Rajesh Kumar').length, 0);
    assert.equal(S.listAllTests().length, 1);
    assert.equal(S.listAllTests()[0].record.id, newRec.id);
    S.clearAll();
    assert.equal(S.listAllTests().length, 0);

    const D = require('../drive-sync.js');
    assert.equal(D.isConfigured(), false);
    D.setClientId('12345-abc.apps.googleusercontent.com');
    assert.equal(D.isConfigured(), true);
    assert.equal(D.getClientId(), '12345-abc.apps.googleusercontent.com');
    D.setClientId('');
    assert.equal(D.isConfigured(), false);
  } finally {
    delete global.localStorage;
    delete global.sessionStorage;
    delete global.document;
  }
});
