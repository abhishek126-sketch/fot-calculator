/* FOT reference equations by device. Every coefficient below is copied from the
 * printed table cited next to it. Do not edit without re-checking the source.
 * App units: resistance/reactance cmH2O/L/s, AX cmH2O/L, Fres Hz.
 * 1 kPa = 10.1972 cmH2O (used for Ducharme 2022 equations, which are in kPa). */
(function (root) {
  'use strict';
  const K = 10.1972, Z = 1.645;

  // Linear model in app units: pred +/- Z*sd
  const lin = (mu, sd, k = 1) => ({ pred: mu * k, lln: (mu - Z * sd) * k, uln: (mu + Z * sd) * k,
    z: m => (m / k - mu) / sd });
  // ln-transformed model (Ducharme: ln(Rrs) ~ N(mu, sigma)); pred = median exp(mu)
  const logm = (mu, sd, k = 1) => ({ pred: Math.exp(mu) * k, lln: Math.exp(mu - Z * sd) * k,
    uln: Math.exp(mu + Z * sd) * k, z: m => (m > 0 ? (Math.log(m / k) - mu) / sd : NaN) });
  // sqrt-transformed model (Ducharme: sqrt(AX) linear, SEE)
  const sqrtm = (mu, sd, k = 1) => ({ pred: mu * mu * k, lln: Math.max(0, mu - Z * sd) ** 2 * k,
    uln: (mu + Z * sd) ** 2 * k, z: m => (m >= 0 ? (Math.sqrt(m / k) - mu) / sd : NaN) });
  const q = (a, b, c, h) => a + b * h + c * h * h;

  const DEVICES = {
    pulmoscan: {
      label: 'PulmoScan (Cognita Labs / CSIR-IGIB handheld FOT)',
      ref: 'Aggarwal M, Garg NM, Agrawal A, Sardana V. Indian J Pediatr 2023;90(1):61-68. doi:10.1007/s12098-022-04176-2 (Table 2, p.67)',
      short: 'Aggarwal et al. 2023 (Indian, PulmoScan)',
      age: [9, 19], height: null, rLabel: 'R20', needsEthnicity: true, needsWeight: true,
      params: ['r5', 'r20', 'x5'],
      predict(sex, age, ht, wt, eth) {
        const DR = eth === 'dravidian' ? 1 : 0, MD = eth === 'mixed' ? 1 : 0;
        if (sex === 'female') return {
          r5: lin(8.8344827 - 0.1137591 * age - 1.6881474 * DR - 0.8102314 * MD, 1.483),
          r20: lin(20.73084363 - 0.20055837 * age - 0.07730760 * ht + 0.03110263 * wt - 0.29523585 * DR - 1.54658968 * MD, 1.828),
          x5: lin(-16.38333893 + 0.07841934 * ht - 1.03452124 * DR + 2.03995200 * MD, 1.434) };
        return {
          r5: lin(18.48199557 - 0.08317625 * age - 0.07854747 * ht + 0.03745560 * wt - 1.17853282 * DR - 1.07899031 * MD, 1.329),
          r20: lin(24.90873346 - 0.21488111 * age - 0.10401326 * ht + 0.03282684 * wt - 0.08969708 * DR - 1.56407450 * MD, 1.488),
          x5: lin(-21.6628413 + 0.1184544 * ht - 0.0259044 * wt - 0.6991041 * DR + 1.4647050 * MD, 1.216) };
      }
    },
    resmon_de: {
      label: 'Resmon Pro Full (Restech/MGC) - Indian children',
      ref: 'De S, Banerjee N, Tiwari RR. Indian J Pediatr 2020;87(3):192-199. doi:10.1007/s12098-019-03116-x (Table 2, p.196; whole-breath, SEE)',
      short: 'De et al. 2020 (Indian, Resmon Pro Full)',
      age: [5, 17], height: [96, 178], rLabel: 'R19', needsEthnicity: false, needsWeight: true,
      params: ['r5', 'r19', 'r5_19', 'x5'],
      predict(sex, age, ht, wt) {
        if (sex === 'female') return {
          r5: lin(18.025 - 0.072 * ht - 0.171 * age, 1.491),
          r19: lin(14.194 - 0.050 * ht - 0.163 * age, 1.102),
          r5_19: lin(4.699 - 0.028 * ht, 1.013),
          x5: lin(-6.544 + 0.035 * ht, 0.743) };
        return {
          r5: lin(18.683 - 0.09 * ht, 1.288),
          r19: lin(13.233 - 0.044 * ht - 0.161 * age, 0.932),
          r5_19: lin(6.077 - 0.046 * ht + 0.073 * age + 0.013 * wt, 0.644),
          x5: lin(-6.182 + 0.039 * ht - 0.074 * age, 0.619) };
      }
    },
    resmon_ducharme: {
      label: 'Resmon Pro Full (5-11-19 Hz) - Canadian multi-ethnic children',
      ref: 'Ducharme FM, Smyrnova A, Lawson CC, Miles LM. Pediatr Pulmonol 2022;57:2092-2102. doi:10.1002/ppul.25984 (Table 2, p.2097; GAMLSS mu/sigma, kPa)',
      short: 'Ducharme et al. 2022 (Canadian, Resmon Pro Full)',
      age: [3, 17], height: [100, 189], rLabel: 'R19', needsEthnicity: false, needsWeight: false,
      params: ['r5', 'r19', 'r5_19', 'x5'],
      predict(sex, age, h) {
        return {
          r5: logm(q(-0.1509337, 0.0080947, -0.0000824, h), 0.2686874 - 0.0011421 * h, K),
          r19: logm(q(0.1562894, -0.0032993, -0.0000289, h), 0.2308085 - 0.0010078 * h, K),
          r5_19: lin(0.5082932 - 0.0028301 * h, 0.2117816 - 0.0009223 * h, K),
          x5: lin(q(-1.2117906, 0.0106890, -0.0000240, h), 0.2143459 - 0.0010743 * h, K) };
      }
    },
    tremoflo: {
      label: 'tremoflo C-100 (Thorasys), 5-37 Hz - Canadian multi-ethnic children',
      ref: 'Ducharme FM et al. Pediatr Pulmonol 2022;57:2092-2102. doi:10.1002/ppul.25984, Table 3 as corrected in Pediatr Pulmonol 2025;60:e27409 (doi:10.1002/ppul.27409); GAMLSS mu/sigma, kPa',
      short: 'Ducharme et al. 2022/2024 corr. (Canadian, tremoflo C-100)',
      age: [3, 17], height: [100, 189], rLabel: 'R19', needsEthnicity: false, needsWeight: false,
      params: ['r5', 'r19', 'r5_19', 'x5', 'ax', 'fres'],
      predict(sex, age, h) {
        return {
          r5: logm(q(-0.0251772, 0.0080913, -0.0000817, h), 0.3131217 - 0.0013188 * h, K),
          r19: logm(q(0.4188948, -0.0049662, -0.0000246, h), 0.2632939 - 0.0011178 * h, K),
          r5_19: lin(0.5829830 - 0.0031635 * h, 0.2520296 - 0.0011147 * h, K),
          x5: lin(q(-1.1334595, 0.0084314, -0.0000149, h), 0.2105421 - 0.0009932 * h, K),
          ax: sqrtm(4.2293625 - 0.0201357 * h, 0.378, K),
          fres: lin(q(12.1902218, 0.3074905, -0.0016839, h), 3.5470232 + 0.0081112 * h) };
      }
    },
    antlia: {
      label: 'Antlia FOT (Icaltech, India) — approximate mapping',
      ref: 'No Antlia-specific reference equations published. Mapped to De et al. Indian J Pediatr 2020;87:192-199 Table 2 (Resmon Pro Full, Indian children). Device identified in Mandal et al. Lung India 2025;42:87-90 (doi:10.4103/lungindia.lungindia_413_24) as Antlia FOT (Icaltech, India); that study reported R5, R20, R5-R20, X5, AX, Fres in cmH2O·s/L but used fixed cut-offs, not Antlia-derived predicted equations. APPROXIMATE: not derived on Antlia; Antlia reports R20 while De predicts R19.',
      short: 'Antlia (approx. De et al. 2020 Indian Resmon pediatric)',
      age: [5, 17], height: [96, 178], rLabel: 'R20', needsEthnicity: false, needsWeight: true,
      approx: true,
      approxNote: 'Antlia FOT (Icaltech, India): no device-specific equations found. Using De et al. 2020 Indian Resmon Pro Full pediatric equations as an approximate population match. Antlia outputs R20; this equation set predicts R19 — interpret high-frequency R with caution. Z-scores remain one-sided (ERS).',
      params: ['r5', 'r19', 'r5_19', 'x5'],
      predict(sex, age, ht, wt) {
        // Same coefficients as resmon_de (De 2020 Table 2). Do not invent Antlia coeffs.
        return DEVICES.resmon_de.predict(sex, age, ht, wt);
      }
    }
  };

  // De S, Banerjee N, Kushwah GDS, Dharwey D. Lung India 2020;37:30-36 (doi:10.4103/lungindia.lungindia_260_19),
  // Table 2, whole-breath, SEE. 253 never-smoking healthy adults aged 18-81 y (only 22 aged > 60 y: the paper says
  // equations for > 60 y "must be interpreted cautiously"). R19 and R5-19 added from the same table (update 2.0).
  const ADULT = {
    label: 'Indian adult (Resmon Pro Full) — De et al., Lung India 2020;37:30-36', short: 'Indian Adult (De et al., Lung India 2020;37:30-36)',
    age: [18, 81], height: null, oldAgeCaution: 60,
    params: ['r5', 'r19', 'r5_19', 'x5'],
    predict(sex, age, ht, wt) {
      if (sex === 'male') return { r5: lin(10.035 - 0.057 * ht + 0.036 * wt + 0.008 * age, 0.961),
        r19: lin(8.077 - 0.040 * ht + 0.02 * wt, 0.639),
        r5_19: lin(2.685 - 0.02 * ht + 0.012 * wt + 0.004 * age, 0.399),
        x5: lin(-3.334 + 0.018 * ht - 0.009 * wt - 0.004 * age, 0.529) };
      return { r5: lin(9.697 - 0.046 * ht + 0.033 * wt, 0.991),
        r19: lin(8.683 - 0.038 * ht + 0.019 * wt, 0.745),
        r5_19: lin(2.158 - 0.013 * ht + 0.009 * wt, 0.527),
        x5: lin(-4.40 + 0.020 * ht, 0.646) };
    }
  };


  const Z_CUT = 1.645;
  /** One-sided disease rules (ERS/King 2020): R/AX/Fres abnormal if z>+1.645; X5 if z<-1.645. */
  function interpretZ(kind, z) {
    if (z === null || z === undefined || Number.isNaN(z)) return { interp: 'No reference', severity: 'muted' };
    if (kind === 'x') {
      if (z < -Z_CUT) return { interp: 'Below LLN (more negative, abnormal)', severity: 'abnormal' };
      if (z > Z_CUT) return { interp: 'Above ULN (less negative), not an obstruction sign', severity: 'caution' };
      return { interp: 'Normal', severity: 'normal' };
    }
    // resistance, AX, Fres (with equation)
    if (z > Z_CUT) return { interp: 'Above ULN (abnormal)', severity: 'abnormal' };
    if (z < -Z_CUT) return { interp: 'Below LLN', severity: 'caution' };
    return { interp: 'Normal', severity: 'normal' };
  }

  function rangeWarnings(dev, age, ht) {
    const w = [];
    if (dev.age && (age < dev.age[0] || age > dev.age[1]))
      w.push(`Age ${age} y is outside the study range (${dev.age[0]}-${dev.age[1]} y).`);
    if (dev.height && (ht < dev.height[0] || ht > dev.height[1]))
      w.push(`Height ${ht} cm is outside the study range (${dev.height[0]}-${dev.height[1]} cm).`);
    return w;
  }

  /** Cautions that are not out-of-range (e.g. few older subjects in the study). */
  function rangeCautions(dev, age) {
    const c = [];
    if (dev.oldAgeCaution && age > dev.oldAgeCaution && (!dev.age || age <= dev.age[1]))
      c.push(`Age over ${dev.oldAgeCaution} y: few subjects of this age in the reference study (22 of 253); the authors advise interpreting predicted values cautiously.`);
    return c;
  }

  /** FOT devices may report kPa·s/L; this app needs cmH2O·s/L (= hPa·s/L). Resistances below 1 cmH2O·s/L are not
   * physiological (healthy tall adults are about 2-3), so such a value is almost certainly in kPa·s/L. */
  function unitWarnings(m) {
    const low = ['r5', 'rhi'].filter(k => m[k] != null && m[k] > 0 && m[k] < 1);
    return low.length ? [`Resistance below 1 cmH2O·s/L looks like a value in kPa·s/L. This calculator needs cmH2O·s/L (kPa × 10.2). Please check the units on the device printout before using these results.`] : [];
  }


  const ADULT_DEVICES = {
    de_lungindia: Object.assign({}, ADULT, {
      id: 'de_lungindia', rLabel: 'R19',
      ref: 'De S, Banerjee N, Kushwah GDS, Dharwey D. Lung India 2020;37:30-36. doi:10.4103/lungindia.lungindia_260_19 (Table 2, whole-breath, SEE; Resmon Pro Full, Indian adults 18-81 y)',
      approx: false,
      approxNote: ''
    }),
    antlia: {
      id: 'antlia',
      label: 'Antlia FOT (Icaltech, India) — approximate mapping to De Lung India 2020',
      short: 'Antlia adult (approx. De et al., Lung India 2020)',
      ref: 'Approximate mapping to De et al., Lung India 2020;37:30-36 (Resmon Pro Full). Antlia FOT (Icaltech, India) described in Mandal et al. Lung India 2025;42:87-90 (doi:10.4103/lungindia.lungindia_413_24). No Antlia-derived predicted equations published.',
      params: ['r5', 'r19', 'r5_19', 'x5'], rLabel: 'R20',
      age: ADULT.age, height: null, oldAgeCaution: ADULT.oldAgeCaution,
      approx: true,
      approxNote: 'Antlia FOT (Icaltech, India): no Antlia-specific adult reference equations published (PubMed/EuropePMC search empty for Antlia equations). Using De et al., Lung India 2020;37:30-36 (Resmon Pro Full, Indian adults) as an approximate population match. Not derived on Antlia — interpret with caution. Device parameters in clinical use include R5, R20, X5, AX, Fres (Mandal et al. 2025).',
      predict: ADULT.predict
    }
  };

  /**
   * Evaluate FOT bronchodilator response (King et al. ERJ 2020):
   * R5 decrease >= 40%, X5 increase >= 50% (of |baseline|), AX decrease >= 80%.
   * Flags near-zero/non-negative baseline X5 (< 0.5 cmH2O.s/L magnitude or >= 0) where % change is unstable.
   */
  function evaluateBDR(preRaw, postRaw, preCm, postCm) {
    const out = [];
    if (preRaw.r5 != null && postRaw.r5post != null && preRaw.r5 !== 0) {
      const c = (postRaw.r5post - preRaw.r5) / preRaw.r5 * 100;
      out.push({ param: 'R5', pre: preRaw.r5, post: postRaw.r5post, pct: c, rule: 'Decrease >= 40%', positive: c <= -40, caution: null });
    }
    if (preRaw.x5 != null && postRaw.x5post != null && preRaw.x5 !== 0) {
      const c = (postRaw.x5post - preRaw.x5) / Math.abs(preRaw.x5) * 100;
      const xPreCm = preCm && preCm.x5 != null ? preCm.x5 : preRaw.x5;
      const nearZero = Math.abs(xPreCm) < 0.5 || xPreCm >= 0;
      const dCm = postCm && postCm.x5post != null && preCm && preCm.x5 != null ? (postCm.x5post - preCm.x5) : null;
      out.push({
        param: 'X5', pre: preRaw.x5, post: postRaw.x5post, pct: c, rule: 'Increase >= 50%',
        positive: c >= 50,
        caution: nearZero ? 'Baseline X5 is near zero or non-negative — relative % change in X5 can be inflated by small absolute shifts; correlate with absolute ΔX5 and R5/AX.' : null,
        deltaCm: dCm
      });
    }
    if (preRaw.ax != null && postRaw.axpost != null && preRaw.ax !== 0) {
      const c = (postRaw.axpost - preRaw.ax) / preRaw.ax * 100;
      out.push({ param: 'AX', pre: preRaw.ax, post: postRaw.axpost, pct: c, rule: 'Decrease >= 80%', positive: c <= -80, caution: null });
    }
    return out;
  }

  /**
   * Within-breath tidal expiratory flow limitation (Dellaca et al. ERJ 2004; King et al. ERJ 2020):
   * ΔX5 = X5_insp - X5_exp >= 2.8 cmH2O.s/L indicates tidal EFL.
   */
  function evaluateEFL(x5InspCm, x5ExpCm) {
    if (x5InspCm == null || x5ExpCm == null || Number.isNaN(x5InspCm) || Number.isNaN(x5ExpCm)) return null;
    const deltaCm = x5InspCm - x5ExpCm;
    return { deltaCm, thresholdCm: 2.8, positive: deltaCm >= 2.8 };
  }

  /** ERS 2020 quality control: CoV of R5 < 10% adults / < 15% children (<18 y). */
  function evaluateQC(covR5, age) {
    if (covR5 == null || Number.isNaN(covR5)) return null;
    const limit = age != null && age < 18 ? 15 : 10;
    return { covR5, limit, acceptable: covR5 < limit };
  }

  /** Synthesize FOT pattern from z-scored rows and optional EFL / BDR. */
  function summarizeFOT({ rows, bdr, efl, qc }) {
    const refRows = (rows || []).filter(r => r.z != null && !Number.isNaN(r.z));
    if (!refRows.length && !efl && !(bdr && bdr.length)) return null;
    const byKey = {};
    refRows.forEach(r => {
      if (r.name === 'R5') byKey.r5 = r;
      else if (/^R5-/.test(r.name)) byKey.rDiff = r;
      else if (r.name === 'X5') byKey.x5 = r;
      else if (r.name === 'AX') byKey.ax = r;
      else if (r.name === 'Fres') byKey.fres = r;
    });
    const r5High = !!(byKey.r5 && byKey.r5.z > Z_CUT);
    const rDiffHigh = !!(byKey.rDiff && byKey.rDiff.z > Z_CUT);
    const x5Low = !!(byKey.x5 && byKey.x5.z < -Z_CUT);
    const axHigh = !!(byKey.ax && byKey.ax.z > Z_CUT);
    const fresHigh = !!(byKey.fres && byKey.fres.z > Z_CUT);
    const periphAbn = rDiffHigh || x5Low || axHigh || fresHigh;
    const abnormal = r5High || periphAbn || !!(efl && efl.positive);

    let pattern = null;
    if (refRows.length) {
      if (!r5High && !periphAbn) {
        pattern = 'Normal respiratory oscillometry (all referenced impedance indices within normal limits)';
      } else if ((r5High || rDiffHigh) && (x5Low || axHigh || fresHigh)) {
        pattern = 'Elevated resistance with abnormal reactance/frequency-dependence — consistent with peripheral (small) and/or total airway dysfunction';
      } else if (r5High && rDiffHigh) {
        pattern = 'Elevated total resistance (R5) with frequency dependence — consistent with small/peripheral airway heterogeneity';
      } else if (r5High && !periphAbn) {
        pattern = 'Elevated total resistance (R5) without abnormal R5–Rxx or X5 — favours proximal/central airway resistance (or upper airway contribution)';
      } else if (rDiffHigh) {
        pattern = 'Normal total R5 with elevated R5–Rxx — isolated frequency dependence suggesting mild peripheral airway heterogeneity';
      } else {
        pattern = 'Normal R5 with reduced X5 / elevated AX — altered respiratory compliance or peripheral airway closure (correlate with lung volumes and BMI)';
      }
    }
    const bdrPos = (bdr || []).filter(b => b.positive).map(b => b.param);
    return {
      abnormal,
      pattern,
      bdrPositive: bdrPos.length > 0,
      bdrParams: bdrPos,
      efl,
      qc
    };
  }

  /** Cross-modality synthesis when both FOT and Spirometry are available. */
  function correlateFOTAndSpirometry(fotSummary, spiro) {
    if (!fotSummary || !fotSummary.pattern || !spiro || !spiro.patternKey || spiro.patternKey === 'incomplete') return null;
    const spiroAbn = spiro.patternKey !== 'normal';
    const fotAbn = !!fotSummary.abnormal;
    if (!spiroAbn && fotAbn) {
      return 'FOT–Spirometry correlation: Normal spirometry with abnormal oscillometry — consider early small-airway dysfunction or occult airway disease not yet captured by spirometry.';
    }
    if (spiroAbn && !fotAbn) {
      return 'FOT–Spirometry correlation: Abnormal spirometry with normal referenced oscillometry — consider effort-dependent spirometry, parenchymal/volume effects, or unreferenced FOT indices.';
    }
    if (spiroAbn && fotAbn) {
      return 'FOT–Spirometry correlation: Concordant abnormalities on both oscillometry and spirometry.';
    }
    return 'FOT–Spirometry correlation: Concordant normal oscillometry and spirometry.';
  }

  /** Eligible reference sets for a given age. */
  function eligibleSets(age) {
    if (age == null || Number.isNaN(age)) return [];
    if (age < 18) {
      return Object.keys(DEVICES).map(id => ({ id, source: 'ped', dev: DEVICES[id] }));
    }
    const list = Object.keys(ADULT_DEVICES).map(id => ({ id, source: 'adult', dev: ADULT_DEVICES[id] }));
    if (age <= 19) {
      list.push({ id: 'pulmoscan', source: 'ped', dev: DEVICES.pulmoscan });
    }
    return list;
  }

  const api = {
    DEVICES, ADULT, ADULT_DEVICES, K, Z_CUT,
    interpretZ, rangeWarnings, rangeCautions, unitWarnings,
    evaluateBDR, evaluateEFL, evaluateQC, summarizeFOT, correlateFOTAndSpirometry, eligibleSets
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FOTEQ = api;
})(this);
