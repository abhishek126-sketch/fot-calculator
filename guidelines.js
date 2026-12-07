/* Guideline-based clinical decision support for FOT (ERS 2020) + Spirometry (ATS/ERS 2022, GOLD 2025).
 * Generates structured physiological impressions, differential considerations, and suggested next steps
 * strictly from entered measurements. For clinical decision support only — not a standalone diagnosis. */
(function (root) {
  'use strict';

  function hasValidFOT(fot) {
    if (!fot) return false;
    return !!((fot.rows && fot.rows.length) || (fot.bdr && fot.bdr.length) || fot.efl || fot.qc);
  }

  function hasValidSpiro(spiro) {
    return !!(spiro && spiro.rows && spiro.rows.length);
  }

  function buildHeadline(hasFOT, fot, hasSpiro, spiro) {
    const parts = [];
    if (hasSpiro) {
      const pk = spiro.patternKey;
      const sev = spiro.severity && spiro.severity !== 'normal' ? ` (${spiro.severity})` : '';
      if (pk === 'normal') parts.push('Normal spirometry');
      else if (pk === 'obstruction') parts.push(`Obstructive ventilatory defect${sev}`);
      else if (pk === 'mixed') parts.push(`Obstruction with low FVC${sev}`);
      else if (pk === 'restrictive') parts.push(`Low FVC with preserved ratio / possible restriction${sev}`);
      else if (pk === 'prism') parts.push(`PRISm pattern${sev}`);
      else parts.push('Incomplete spirometry');
      if (spiro.bdrPositive) parts.push('with significant spirometric BDR');
      if (spiro.gold && spiro.gold.below) parts.push(`(GOLD ${spiro.gold.grade || ''} fixed ratio < 0.70)`.trim());
    }
    if (hasFOT) {
      const sum = fot.fotSummary;
      if (sum && sum.pattern) {
        if (!hasSpiro) {
          parts.push(sum.pattern);
        } else if (sum.abnormal && spiro.patternKey === 'normal') {
          parts.push('with abnormal oscillometry (small-airway / impedance dysfunction)');
        } else if (sum.abnormal) {
          parts.push('and concordant oscillometric abnormality');
        } else if (spiro.patternKey !== 'normal') {
          parts.push('with normal referenced oscillometry');
        } else {
          parts.push('and normal oscillometry');
        }
      }
      if (sum && sum.bdrPositive && !(spiro && spiro.bdrPositive)) {
        parts.push('with significant FOT bronchodilator response');
      }
      if (fot.efl && fot.efl.positive) {
        parts.push('and tidal expiratory flow limitation');
      }
    }
    if (!parts.length) return 'Enter FOT and/or spirometry measurements to generate guideline-based suggestions.';
    return parts.join(' ').replace(/\s+/g, ' ').trim() + '.';
  }

  /**
   * Generate guideline-anchored clinical suggestions from evaluated FOT + Spirometry + context.
   * Returns null if neither FOT nor Spirometry measurements were entered.
   */
  function suggest(ctx) {
    const c = ctx || {};
    const fot = c.fot || null;
    const spiro = c.spiro || null;
    const hasFOT = hasValidFOT(fot);
    const hasSpiro = hasValidSpiro(spiro);
    if (!hasFOT && !hasSpiro) return null;

    const findings = [];
    const considerations = [];
    const nextSteps = [];
    const cautions = [];
    const guidelines = [];

    if (hasFOT) guidelines.push('ERS 2020 (King et al., Eur Respir J 2020;55:1900753)');
    if (hasSpiro) {
      guidelines.push('ATS/ERS 2022 (Stanojevic et al., Eur Respir J 2022;60:2101499)');
      guidelines.push('GLI Global 2022 (Bowerman et al., AJRCCM 2023;207:768-774)');
      if (spiro.gold) guidelines.push('GOLD 2025');
    }

    // ---- 1. Quality & input-plausibility gates ----
    if (hasFOT) {
      if (fot.qc && !fot.qc.acceptable) {
        cautions.push(`FOT quality alert (ERS 2020): CoV of R5 is ${fot.qc.covR5.toFixed(1)}% (target < ${fot.qc.limit}%). Repeat measurements if possible before acting on borderline values.`);
        nextSteps.push('Verify ≥ 3 artifact-free oscillometry breaths with CoV of R5 within ERS 2020 target.');
      }
      if (fot.unitWarn && fot.unitWarn.length) {
        cautions.push('Input unit mismatch suspected — verify whether the device printed kPa·s/L vs cmH₂O·s/L / hPa·s/L.');
      }
      if (fot.approx) {
        cautions.push('Approximate FOT reference set selected (not derived on this device) — interpret borderline z-scores cautiously.');
      }
      if ((fot.warnings && fot.warnings.length) || (fot.cautions && fot.cautions.length)) {
        cautions.push('Patient anthropometry is outside or in a sparse age tail of the FOT reference cohort — interpret extrapolated z-scores cautiously.');
      }
    }
    if (hasSpiro && spiro.warnings && spiro.warnings.length) {
      spiro.warnings.forEach(w => cautions.push(`Spirometry alert: ${w}`));
    }

    // ---- 2. Detailed findings ----
    if (hasFOT) {
      const refRows = (fot.rows || []).filter(r => r.z != null && !Number.isNaN(r.z));
      const abnRows = refRows.filter(r => r.severity === 'abnormal');
      if (abnRows.length) {
        findings.push('Abnormal FOT indices: ' + abnRows.map(r => `${r.name} (z = ${r.z >= 0 ? '+' : ''}${r.z.toFixed(2)}, ${r.interp})`).join('; ') + '.');
      } else if (refRows.length) {
        findings.push('All referenced FOT parameters are within normal limits (z within ±1.645 disease limits).');
      }
      if (fot.fotSummary && fot.fotSummary.pattern) {
        findings.push(`FOT physiological pattern: ${fot.fotSummary.pattern}.`);
      }
      if (fot.efl) {
        findings.push(fot.efl.positive
          ? `Tidal expiratory flow limitation (EFL) present: ΔX5 = ${fot.efl.deltaCm.toFixed(2)} cmH₂O·s/L (≥ 2.8 cmH₂O·s/L threshold).`
          : `No tidal expiratory flow limitation: ΔX5 = ${fot.efl.deltaCm.toFixed(2)} cmH₂O·s/L (< 2.8 cmH₂O·s/L).`);
      }
      if (fot.bdr && fot.bdr.length) {
        const posBdr = fot.bdr.filter(b => b.positive);
        if (posBdr.length) {
          findings.push('FOT bronchodilator response: SIGNIFICANT in ' + posBdr.map(b => `${b.param} (${b.pct >= 0 ? '+' : ''}${b.pct.toFixed(1)}%)`).join(', ') + ' (ERS 2020).');
        } else {
          findings.push('FOT bronchodilator response: Not significant (' + fot.bdr.map(b => `${b.param} ${b.pct >= 0 ? '+' : ''}${b.pct.toFixed(1)}%`).join(', ') + ').');
        }
        fot.bdr.forEach(b => { if (b.caution) cautions.push(`${b.param} BDR caution: ${b.caution}`); });
      }
    }

    if (hasSpiro) {
      findings.push(`Spirometry pattern (ATS/ERS 2022, ${spiro.patternFrom}): ${spiro.pattern}.`);
      if (spiro.severityLabel) findings.push(`Impairment severity (ATS/ERS 2022): ${spiro.severityLabel}.`);
      if (spiro.bdr && spiro.bdr.length) {
        const posS = spiro.bdr.filter(b => b.positive);
        findings.push(posS.length
          ? 'Spirometry BDR (ATS/ERS 2022, > 10% predicted): SIGNIFICANT in ' + posS.map(b => `${b.name} (+${b.pctPred.toFixed(1)}% pred)`).join(' and ') + '.'
          : 'Spirometry BDR (ATS/ERS 2022, > 10% predicted): Not significant.');
      }
      if (spiro.gold) {
        findings.push(spiro.gold.below
          ? `GOLD 2025 post-BD fixed ratio: FEV1/FVC = ${spiro.gold.ratio.toFixed(2)} (< 0.70), GOLD ${spiro.gold.grade} (post-BD FEV1 ${spiro.gold.fev1pp.toFixed(0)}% pred).`
          : `GOLD 2025 post-BD fixed ratio: FEV1/FVC = ${spiro.gold.ratio.toFixed(2)} (≥ 0.70, no persistent airflow limitation by fixed ratio).`);
      }
    }

    // ---- 3. Guideline-based clinical considerations & next steps ----
    const anyBdrPos = !!((fot && fot.fotSummary && fot.fotSummary.bdrPositive) || (spiro && spiro.bdrPositive));

    if (hasFOT && !hasSpiro) {
      const byName = {};
      (fot.rows || []).forEach(r => { byName[r.name] = r; });
      const r5High = !!(byName.R5 && byName.R5.z > 1.645);
      const rDiffRow = (fot.rows || []).find(r => /^R5-/.test(r.name) && r.z != null);
      const rDiffHigh = !!(rDiffRow && rDiffRow.z > 1.645);
      const x5Low = !!(byName.X5 && byName.X5.z < -1.645);
      const axHigh = !!(byName.AX && byName.AX.z > 1.645);
      const fresHigh = !!(byName.Fres && byName.Fres.z > 1.645);
      const sum = fot.fotSummary;

      if (sum && !sum.abnormal && !anyBdrPos) {
        considerations.push('Normal resting oscillometry does not exclude variable airway disease (e.g., intermittent asthma) or mild parenchymal disease.');
        nextSteps.push('If respiratory symptoms persist, perform spirometry with bronchodilator reversibility or bronchial provocation testing.');
      } else {
        if (rDiffHigh || axHigh || fresHigh || (r5High && x5Low)) {
          considerations.push('Peripheral / small-airway dysfunction pattern: commonly seen in asthma, early or established COPD, small-airway disease, or post-infectious airway injury.');
        } else if (r5High && !rDiffHigh && !x5Low && !axHigh) {
          considerations.push('Isolated R5 elevation without frequency dependence or abnormal reactance favours central/proximal airway narrowing or upper-airway/cheek-shunt artefact.');
          nextSteps.push('Confirm firm cheek support and neutral neck/tongue position during tidal breathing.');
        } else if (!r5High && (x5Low || axHigh)) {
          considerations.push('Reduced reactance (X5) with normal total resistance (R5) suggests decreased respiratory compliance (restrictive/parenchymal/chest-wall process or obesity) or distal airway closure.');
          nextSteps.push('Correlate with spirometry and static lung volumes (TLC) to evaluate for restriction.');
        }
        if (fot.efl && fot.efl.positive) {
          considerations.push('Tidal EFL (ΔX5 ≥ 2.8 cmH₂O·s/L) indicates dynamic expiratory airway compression and air trapping, typically seen in moderate–severe COPD, severe asthma, or severe obesity.');
        }
        if (anyBdrPos) {
          considerations.push('Significant oscillometric bronchodilator reversibility supports active bronchospasm / variable airway obstruction (e.g., asthma or bronchodilator-responsive COPD).');
        } else if (sum && sum.abnormal && !(fot.bdr && fot.bdr.length)) {
          nextSteps.push('Perform post-bronchodilator oscillometry and/or spirometry to assess airway reversibility.');
        }
        nextSteps.push('Pair oscillometry findings with spirometry (pre- and post-bronchodilator) for formal diagnostic classification (ATS/ERS 2022 / GOLD).');
      }
    }

    if (hasSpiro) {
      const pk = spiro.patternKey;
      const preRatioLow = spiro.pre && spiro.pre.z && spiro.pre.z.ratio != null && spiro.pre.z.ratio < -1.645;
      const postRatioNorm = spiro.post && spiro.post.z && spiro.post.z.ratio != null && spiro.post.z.ratio >= -1.645;

      if (pk === 'normal') {
        if (hasFOT && fot.fotSummary && fot.fotSummary.abnormal) {
          considerations.push('Discordant normal spirometry + abnormal oscillometry: FOT is more sensitive to peripheral/small-airway dysfunction and early airway disease before FEV1/FVC falls below LLN (e.g., mild/early asthma or early smoking-related small-airway disease).');
          nextSteps.push('Consider post-bronchodilator oscillometry/spirometry, FeNO, or bronchial challenge testing if asthma is suspected.');
        } else if (anyBdrPos) {
          considerations.push('Normal baseline spirometry with significant bronchodilator response supports variable airflow limitation (consistent with asthma).');
        } else {
          considerations.push('Normal ventilatory function on spirometry. If episodic wheeze, cough, or dyspnoea persists, normal baseline spirometry does not rule out asthma.');
          nextSteps.push('Consider PEF diary or methacholine/exercise challenge testing if clinical suspicion of asthma remains high.');
        }
      } else if (pk === 'obstruction') {
        if (preRatioLow && postRatioNorm) {
          considerations.push('Airflow obstruction reversed to normal post-bronchodilator (FEV1/FVC ≥ LLN) — strongly favours asthma over fixed COPD.');
        } else if (anyBdrPos) {
          considerations.push('Airflow obstruction with significant bronchodilator response — compatible with asthma, or asthma–COPD overlap if post-BD obstruction persists with relevant exposure.');
        } else if (spiro.gold && spiro.gold.below) {
          considerations.push('Persistent post-BD airflow limitation (FEV1/FVC < 0.70) — supports a diagnosis of COPD only in the presence of compatible symptoms and risk exposure (smoking/biomass).');
          nextSteps.push('If COPD is diagnosed, assess symptoms (mMRC/CAT) and exacerbation history for GOLD ABE staging.');
        } else {
          considerations.push('Airflow obstruction on baseline spirometry (FEV1/FVC < LLN).');
        }
        if (spiro.pre && spiro.pre.z && spiro.pre.z.fev1 >= -1.645) {
          considerations.push('FEV1 remains within normal limits (z ≥ -1.645) despite low FEV1/FVC — differentiate early airflow obstruction from physiological dysanapsis (especially in asymptomatic individuals with large FVC).');
        }
        if (!spiro.post) {
          nextSteps.push('Obtain post-bronchodilator spirometry (ATS/ERS 2022 BDR and GOLD 2025 persistent obstruction assessment).');
        }
      } else if (pk === 'mixed') {
        considerations.push('Obstruction with low FVC may reflect severe airflow obstruction with air trapping (pseudorestriction) OR a true combined obstructive–restrictive disorder (ATS/ERS 2022).');
        nextSteps.push('Measure static lung volumes (TLC, RV, RV/TLC) and DLCO to distinguish air trapping from true restriction.');
        if (!spiro.post) nextSteps.push('Obtain post-bronchodilator spirometry (FVC rise after BD suggests air trapping rather than true restriction).');
      } else if (pk === 'restrictive') {
        considerations.push('Low FVC with normal FEV1/FVC suggests possible restriction, a non-specific ventilatory pattern, or incomplete expiration — spirometry alone cannot confirm restriction (ATS/ERS 2022).');
        nextSteps.push('Measure Total Lung Capacity (TLC) and DLCO (plus chest imaging as clinically indicated) to confirm or exclude true restriction.');
      } else if (pk === 'prism') {
        considerations.push('PRISm (low FEV1 with normal FEV1/FVC and normal FVC) is a heterogeneous state linked to obesity, early/small-airway disease, or evolving obstruction/restriction.');
        nextSteps.push('Evaluate with static lung volumes (TLC), oscillometry (R5–R19/AX), and repeat spirometry on follow-up.');
      } else if (pk === 'incomplete') {
        nextSteps.push('Enter both FEV1 and FVC (pre-BD) to classify the ATS/ERS 2022 ventilatory pattern.');
      }

      if (spiro.gold && spiro.post && spiro.post.z && spiro.post.z.ratio != null) {
        const llnLow = spiro.post.z.ratio < -1.645;
        if (spiro.gold.below && !llnLow) {
          considerations.push('GOLD fixed ratio (< 0.70) is positive while GLI LLN is normal — common physiological over-diagnosis in older adults; avoid labelling COPD without clinical correlation.');
        } else if (!spiro.gold.below && llnLow) {
          considerations.push('GLI LLN indicates obstruction while fixed ratio (≥ 0.70) is negative — fixed ratio can under-diagnose obstruction in younger adults; favour LLN with clinical correlation.');
        }
      }

      if (hasFOT && fot.fotSummary && !fot.fotSummary.abnormal && pk !== 'normal' && pk !== 'incomplete') {
        considerations.push('Discordant abnormal spirometry + normal referenced oscillometry: may reflect effort-dependent manoeuvre issues, parenchymal/volume restriction, or regional obstruction not altering resting tidal impedance.');
      }
    }

    // ---- 4. Anthropometric & Smoking exposure context ----
    const bmi = c.bmiInfo;
    if (bmi && !bmi.child && bmi.value >= 25) {
      const cat = bmi.who === 'Obese' ? 'WHO obesity (≥ 30 kg/m²)' : 'Asian/Indian obesity (≥ 25 kg/m²)';
      considerations.push(`Elevated BMI (${bmi.value} kg/m², ${cat}) reduces FRC/ERV, can make X5 more negative, elevate R5/AX, and predispose to tidal EFL or a PRISm/low-FVC pattern.`);
    }
    const smoke = c.smoke;
    if (smoke && smoke.status && smoke.status !== 'never') {
      const heavy = (smoke.cigarettePackYears >= 10) || (smoke.tobaccoSmokingIndex >= 100);
      if (smoke.status === 'current') {
        considerations.push(`Active smoker (${smoke.cigarettePackYears ? smoke.cigarettePackYears.toFixed(1) + ' pack-years; ' : ''}${smoke.tobaccoSmokingIndex ? 'SI ' + smoke.tobaccoSmokingIndex.toFixed(0) : 'exposure recorded'}) — increases risk of small-airway inflammation, COPD, and accelerated lung function decline.`);
        nextSteps.push('Provide structured tobacco/smoking cessation counselling and pharmacotherapy support.');
      } else if (heavy) {
        considerations.push(`Substantial former smoking history (${smoke.cigarettePackYears ? smoke.cigarettePackYears.toFixed(1) + ' pack-years' : 'SI ' + smoke.tobaccoSmokingIndex.toFixed(0)}) — maintain clinical vigilance for COPD and small-airway disease.`);
      }
    }

    // Deduplicate while preserving order
    const uniq = arr => Array.from(new Set(arr));
    const res = {
      headline: buildHeadline(hasFOT, fot, hasSpiro, spiro),
      findings: uniq(findings),
      considerations: uniq(considerations),
      nextSteps: uniq(nextSteps),
      cautions: uniq(cautions),
      guidelines: uniq(guidelines)
    };
    res.summaryText = formatSummaryText(res);
    return res;
  }

  function formatSummaryText(s) {
    if (!s) return '';
    const lines = [s.headline];
    if (s.cautions.length) lines.push('Cautions: ' + s.cautions.join(' '));
    if (s.considerations.length) lines.push('Clinical considerations: ' + s.considerations.join(' '));
    if (s.nextSteps.length) lines.push('Suggested next steps: ' + s.nextSteps.join(' '));
    lines.push('(Guideline-based clinical decision support only — correlate with history and examination.)');
    return lines.join('\n');
  }

  const api = { suggest, formatSummaryText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FOTGUIDELINES = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
