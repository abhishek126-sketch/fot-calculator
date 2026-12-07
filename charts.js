/* FOT & Spirometry Curves & Diagrams (SVG for screen + native vector drawing for jsPDF).
 * Zero external dependencies; works offline in browser and Electron.
 * Spirometry Volume-Time and Flow-Volume curves are clearly labelled as modeled reconstructions
 * anchored to entered summary indices (FEV1, FVC, PEF, FEF25-75) and GLI Global 2022 predicted values. */
(function (root) {
  'use strict';

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

  /* ---------- Data builders (pure, unit-testable) ---------- */

  function buildFOTZData(r) {
    if (!r || !r.rows) return [];
    return r.rows
      .filter(x => x.z != null && !Number.isNaN(x.z))
      .map(x => ({
        name: x.name,
        z: x.z,
        kind: x.name === 'X5' ? 'x' : 'r',
        severity: x.severity || 'normal',
        limitZ: x.name === 'X5' ? -1.645 : 1.645
      }));
  }

  function buildFOTFreqData(r) {
    if (!r || !r.measuredRaw) return null;
    const raw = r.measuredRaw;
    const hasAny = raw.r5 != null || raw.rhi != null || raw.x5 != null || raw.ax != null || raw.fres != null;
    if (!hasAny) return null;
    const fHi = r.hiName === 'R20' ? 20 : 19;
    const pred = (r.weight || (r.dev && r.dev.needsWeight === false)) && r.dev && r.dev.predict
      ? r.dev.predict(r.sex, r.age, r.height, r.weight || 0, r.eth)
      : null;
    const uid = r.unitId || 'cmh2o';
    const cv = v => (v == null || Number.isNaN(v) ? null : (root.FOTUNITS ? root.FOTUNITS.fromCm(v, uid) : v));
    const hiKey = pred ? (pred.r20 ? 'r20' : (pred.r19 ? 'r19' : null)) : null;

    return {
      unitName: (r.unit && r.unit.ascii) || 'cmH2O.s/L',
      axUnit: (r.unit && r.unit.axAscii) || 'cmH2O/L',
      fHi,
      hiName: r.hiName || 'R19',
      r5: raw.r5,
      rhi: raw.rhi,
      r5post: raw.r5post,
      x5: raw.x5,
      x5post: raw.x5post,
      x5insp: raw.x5insp,
      x5exp: raw.x5exp,
      ax: raw.ax,
      axpost: raw.axpost,
      fres: raw.fres,
      pred: pred ? {
        r5: pred.r5 ? { pred: cv(pred.r5.pred), lln: cv(pred.r5.lln), uln: cv(pred.r5.uln) } : null,
        rhi: hiKey && pred[hiKey] ? { pred: cv(pred[hiKey].pred), lln: cv(pred[hiKey].lln), uln: cv(pred[hiKey].uln) } : null,
        x5: pred.x5 ? { pred: cv(pred.x5.pred), lln: cv(pred.x5.lln), uln: cv(pred.x5.uln) } : null
      } : null
    };
  }

  function buildSingleSpiroCurve(fev1, fvc, pefIn, fefIn, predRatio) {
    if (!(fev1 > 0 && fvc > 0)) return null;
    const rRaw = fev1 / fvc;
    const rSafe = clamp(rRaw, 0.08, 0.995);
    const k = -Math.log(1 - rSafe);
    const pefEstimated = !(pefIn > 0);
    const pef = pefIn > 0 ? pefIn : Math.max(fev1 * 2.15, fvc * k * 1.12, 1.5);
    const vPeak = clamp(0.14 * fvc, 0.08, 0.55);

    // Exponent alpha controls descending-limb concavity (1.05 normal, >1.5 obstructive scoop)
    let alpha = 1.05;
    if (fefIn > 0 && fefIn < pef && fvc * 0.5 > vPeak) {
      const uMid = (0.5 * fvc - vPeak) / (fvc - vPeak);
      if (uMid > 0 && uMid < 1) {
        alpha = clamp(Math.log(fefIn / pef) / Math.log(1 - uMid), 0.75, 4.5);
      }
    } else if (predRatio > 0 && rSafe < predRatio) {
      alpha = clamp(1.05 + 3.2 * (predRatio - rSafe), 1.05, 3.8);
    }

    const vt = [];
    for (let i = 0; i <= 48; i++) {
      const t = (i / 48) * 6.0;
      const v = fvc * (1 - Math.exp(-k * t));
      vt.push({ t, v });
    }

    const fv = [];
    const nRise = 10;
    for (let i = 0; i <= nRise; i++) {
      const frac = i / nRise;
      const vol = vPeak * frac;
      const flow = pef * Math.sin((frac * Math.PI) / 2);
      fv.push({ v: vol, f: flow });
    }
    const nDesc = 36;
    for (let i = 1; i <= nDesc; i++) {
      const u = i / nDesc;
      const vol = vPeak + (fvc - vPeak) * u;
      const flow = pef * Math.pow(Math.max(0, 1 - u), alpha);
      fv.push({ v: vol, f: flow });
    }

    return { fev1, fvc, pef, pefEstimated, alpha, vt, fv };
  }

  function buildSpiroCurveData(r) {
    const sp = r && r.spiro;
    if (!sp || !sp.ref) return null;
    const preOk = sp.pre && sp.pre.fev1 > 0 && sp.pre.fvc > 0;
    const postOk = sp.post && sp.post.fev1 > 0 && sp.post.fvc > 0;
    if (!preOk && !postOk) return null;

    const predFev1 = sp.ref.fev1.pred;
    const predFvc = sp.ref.fvc.pred;
    const predRatio = sp.ref.ratio.pred;
    const pred = buildSingleSpiroCurve(predFev1, predFvc, null, null, predRatio);
    const pre = preOk ? buildSingleSpiroCurve(sp.pre.fev1, sp.pre.fvc, numOrNull(r, 'pef'), numOrNull(r, 'fef2575'), predRatio) : null;
    const post = postOk ? buildSingleSpiroCurve(sp.post.fev1, sp.post.fvc, numOrNull(r, 'pefpost'), numOrNull(r, 'fef2575post'), predRatio) : null;

    const zRows = [];
    [['FEV1', 'fev1'], ['FVC', 'fvc'], ['FEV1/FVC', 'ratio']].forEach(([label, key]) => {
      const pz = sp.pre && sp.pre.z && sp.pre.z[key] != null ? sp.pre.z[key] : null;
      const bz = sp.post && sp.post.z && sp.post.z[key] != null ? sp.post.z[key] : null;
      if (pz != null || bz != null) zRows.push({ label, preZ: pz, postZ: bz });
    });

    return { pred, pre, post, zRows };
  }

  function numOrNull(r, key) {
    if (r && r.spiroExtras && r.spiroExtras[key] != null) return r.spiroExtras[key];
    if (typeof document !== 'undefined') {
      const el = document.getElementById(key);
      if (el) {
        const v = parseFloat(el.value);
        return Number.isFinite(v) && v > 0 ? v : null;
      }
    }
    return null;
  }

  /* ---------- SVG Builders (for screen display) ---------- */

  function renderFOTZSvg(zRows) {
    if (!zRows || !zRows.length) return '';
    const W = 760, rowH = 32, padT = 36, padB = 34, padL = 105, padR = 85;
    const H = padT + zRows.length * rowH + padB;
    const plotW = W - padL - padR;
    const zMin = -4.5, zMax = 4.5;
    const mapX = z => padL + ((clamp(z, zMin, zMax) - zMin) / (zMax - zMin)) * plotW;
    const xLln = mapX(-1.645), xUln = mapX(1.645), xZero = mapX(0);

    let out = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;background:#fff;border:1px solid #cbd5e1;border-radius:10px;" xmlns="http://www.w3.org/2000/svg">`;
    out += `<text x="12" y="20" font-size="13" font-weight="700" fill="#1e3a8a">FOT Z-Score Profile (ERS 2020 one-sided limits ±1.645)</text>`;
    // Normal band
    out += `<rect x="${xLln.toFixed(1)}" y="${padT - 4}" width="${(xUln - xLln).toFixed(1)}" height="${zRows.length * rowH + 6}" fill="#ecfdf5" />`;
    [-4, -3, -2, -1.645, 0, 1.645, 2, 3, 4].forEach(t => {
      const x = mapX(t);
      const isLim = Math.abs(Math.abs(t) - 1.645) < 0.01;
      const isZero = t === 0;
      out += `<line x1="${x.toFixed(1)}" y1="${padT - 4}" x2="${x.toFixed(1)}" y2="${H - padB + 4}" stroke="${isLim ? '#059669' : isZero ? '#64748b' : '#e2e8f0'}" stroke-width="${isLim || isZero ? 1.3 : 1}" ${isLim ? 'stroke-dasharray="4 3"' : ''}/>`;
      if (t !== -2 && t !== 2) {
        const lbl = isLim ? (t < 0 ? '-1.65' : '+1.65') : String(t);
        out += `<text x="${x.toFixed(1)}" y="${H - 10}" font-size="10" text-anchor="middle" fill="${isLim ? '#047857' : '#64748b'}">${lbl}</text>`;
      }
    });

    zRows.forEach((row, idx) => {
      const cy = padT + idx * rowH + rowH / 2;
      out += `<text x="${padL - 8}" y="${cy + 4}" font-size="11.5" font-weight="600" text-anchor="end" fill="#1e293b">${esc(row.name)}</text>`;
      out += `<line x1="${padL}" y1="${cy}" x2="${W - padR}" y2="${cy}" stroke="#f1f5f9" stroke-width="1"/>`;
      // Disease threshold marker for this specific row
      const limX = mapX(row.limitZ);
      out += `<line x1="${limX.toFixed(1)}" y1="${cy - 8}" x2="${limX.toFixed(1)}" y2="${cy + 8}" stroke="#b91c1c" stroke-width="1.6"/>`;
      const cx = mapX(row.z);
      const col = row.severity === 'abnormal' ? '#b91c1c' : row.severity === 'caution' ? '#64748b' : '#047857';
      out += `<line x1="${xZero.toFixed(1)}" y1="${cy}" x2="${cx.toFixed(1)}" y2="${cy}" stroke="${col}" stroke-width="2.5" stroke-opacity="0.45"/>`;
      out += `<circle cx="${cx.toFixed(1)}" cy="${cy}" r="5.5" fill="${col}" stroke="#fff" stroke-width="1.5"/>`;
      const zTxt = (row.z >= 0 ? '+' : '') + row.z.toFixed(2) + (Math.abs(row.z) > 4.5 ? ' *' : '');
      out += `<text x="${W - padR + 8}" y="${cy + 4}" font-size="11" font-weight="700" fill="${col}">${esc(zTxt)}</text>`;
    });
    out += `<text x="${W - 10}" y="20" font-size="10" text-anchor="end" fill="#64748b">Green band: normal | Red tick: disease threshold</text>`;
    out += `</svg>`;
    return out;
  }

  function renderFOTFreqSvg(fd) {
    if (!fd) return '';
    const W = 760, H = 265;
    const p1 = { x: 56, y: 38, w: 300, h: 175 };
    const p2 = { x: 424, y: 38, w: 312, h: 175 };
    const fMaxR = fd.fHi + 2;
    const mapFR = f => p1.x + ((f - 3) / (fMaxR - 3)) * p1.w;

    const rVals = [0, fd.r5, fd.rhi, fd.r5post,
      fd.pred && fd.pred.r5 && fd.pred.r5.uln, fd.pred && fd.pred.rhi && fd.pred.rhi.uln].filter(v => v != null && Number.isFinite(v));
    const rMax = Math.max(1, ...rVals) * 1.18;
    const mapR = v => p1.y + p1.h - (clamp(v, 0, rMax) / rMax) * p1.h;

    const fMaxX = Math.max(24, (fd.fres || 15) + 4);
    const mapFX = f => p2.x + ((f - 3) / (fMaxX - 3)) * p2.w;
    const xVals = [0, fd.x5, fd.x5post, fd.x5insp, fd.x5exp,
      fd.pred && fd.pred.x5 && fd.pred.x5.lln, fd.pred && fd.pred.x5 && fd.pred.x5.uln].filter(v => v != null && Number.isFinite(v));
    const xMin = Math.min(-0.5, ...xVals) * 1.2;
    const xMax = Math.max(0.4, ...xVals, Math.abs(xMin) * 0.25);
    const mapXVal = v => p2.y + p2.h - ((clamp(v, xMin, xMax) - xMin) / (xMax - xMin)) * p2.h;

    let out = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;background:#fff;border:1px solid #cbd5e1;border-radius:10px;margin-top:10px;" xmlns="http://www.w3.org/2000/svg">`;
    out += `<text x="12" y="20" font-size="13" font-weight="700" fill="#1e3a8a">FOT Impedance–Frequency Profile (${esc(fd.unitName)})</text>`;
    out += `<text x="${W - 12}" y="20" font-size="10" text-anchor="end" fill="#64748b">Schematic curve anchored to entered parameters</text>`;

    // Panel 1: Resistance
    out += `<rect x="${p1.x}" y="${p1.y}" width="${p1.w}" height="${p1.h}" fill="#f8fafc" stroke="#cbd5e1"/>`;
    out += `<text x="${p1.x + p1.w / 2}" y="${p1.y - 6}" font-size="11" font-weight="700" text-anchor="middle" fill="#334155">Resistance Rrs (Hz)</text>`;
    for (let i = 0; i <= 4; i++) {
      const val = (rMax * i) / 4;
      const y = mapR(val);
      out += `<line x1="${p1.x}" y1="${y.toFixed(1)}" x2="${p1.x + p1.w}" y2="${y.toFixed(1)}" stroke="#e2e8f0"/>`;
      out += `<text x="${p1.x - 6}" y="${y + 3}" font-size="9.5" text-anchor="end" fill="#64748b">${val.toFixed(rMax < 2 ? 2 : 1)}</text>`;
    }
    [5, fd.fHi].forEach(f => {
      const x = mapFR(f);
      out += `<line x1="${x.toFixed(1)}" y1="${p1.y}" x2="${x.toFixed(1)}" y2="${p1.y + p1.h}" stroke="#e2e8f0"/>`;
      out += `<text x="${x.toFixed(1)}" y="${p1.y + p1.h + 14}" font-size="10" text-anchor="middle" fill="#64748b">${f} Hz</text>`;
    });
    if (fd.pred && fd.pred.r5) {
      const x5 = mapFR(5);
      if (fd.pred.rhi) {
        const xH = mapFR(fd.fHi);
        out += `<polygon points="${x5},${mapR(fd.pred.r5.uln)} ${xH},${mapR(fd.pred.rhi.uln)} ${xH},${mapR(fd.pred.rhi.lln)} ${x5},${mapR(fd.pred.r5.lln)}" fill="#dcfce7" fill-opacity="0.6"/>`;
        out += `<line x1="${x5}" y1="${mapR(fd.pred.r5.pred)}" x2="${xH}" y2="${mapR(fd.pred.rhi.pred)}" stroke="#059669" stroke-width="1.5" stroke-dasharray="4 3"/>`;
      } else {
        out += `<line x1="${x5 - 10}" y1="${mapR(fd.pred.r5.uln)}" x2="${x5 + 10}" y2="${mapR(fd.pred.r5.uln)}" stroke="#059669" stroke-width="1.5" stroke-dasharray="3 2"/>`;
        out += `<circle cx="${x5}" cy="${mapR(fd.pred.r5.pred)}" r="3" fill="#059669"/>`;
      }
    }
    if (fd.r5 != null && fd.rhi != null) {
      out += `<line x1="${mapFR(5)}" y1="${mapR(fd.r5)}" x2="${mapFR(fd.fHi)}" y2="${mapR(fd.rhi)}" stroke="#1e3a8a" stroke-width="2.5"/>`;
    }
    if (fd.r5 != null) out += `<circle cx="${mapFR(5)}" cy="${mapR(fd.r5)}" r="4.5" fill="#1e3a8a"/><text x="${mapFR(5) + 6}" y="${mapR(fd.r5) - 5}" font-size="10" font-weight="700" fill="#1e3a8a">R5</text>`;
    if (fd.rhi != null) out += `<circle cx="${mapFR(fd.fHi)}" cy="${mapR(fd.rhi)}" r="4.5" fill="#1e3a8a"/><text x="${mapFR(fd.fHi) - 6}" y="${mapR(fd.rhi) - 6}" font-size="10" font-weight="700" text-anchor="end" fill="#1e3a8a">${esc(fd.hiName)}</text>`;
    if (fd.r5post != null) out += `<circle cx="${mapFR(5)}" cy="${mapR(fd.r5post)}" r="4.5" fill="#0284c7" stroke="#fff" stroke-width="1.2"/><text x="${mapFR(5) + 6}" y="${mapR(fd.r5post) + 11}" font-size="9.5" font-weight="700" fill="#0284c7">Post R5</text>`;

    // Panel 2: Reactance & AX
    out += `<rect x="${p2.x}" y="${p2.y}" width="${p2.w}" height="${p2.h}" fill="#f8fafc" stroke="#cbd5e1"/>`;
    out += `<text x="${p2.x + p2.w / 2}" y="${p2.y - 6}" font-size="11" font-weight="700" text-anchor="middle" fill="#334155">Reactance Xrs &amp; Area AX (Hz)</text>`;
    const y0 = mapXVal(0);
    out += `<line x1="${p2.x}" y1="${y0.toFixed(1)}" x2="${p2.x + p2.w}" y2="${y0.toFixed(1)}" stroke="#475569" stroke-width="1.2"/>`;
    out += `<text x="${p2.x - 5}" y="${y0 + 3}" font-size="9.5" text-anchor="end" fill="#475569">0</text>`;
    [xMin, xMin / 2].forEach(v => {
      const y = mapXVal(v);
      out += `<line x1="${p2.x}" y1="${y.toFixed(1)}" x2="${p2.x + p2.w}" y2="${y.toFixed(1)}" stroke="#e2e8f0"/>`;
      out += `<text x="${p2.x - 5}" y="${y + 3}" font-size="9.5" text-anchor="end" fill="#64748b">${v.toFixed(Math.abs(xMin) < 1.5 ? 2 : 1)}</text>`;
    });
    const x5Fx = mapFX(5);
    out += `<text x="${x5Fx.toFixed(1)}" y="${p2.y + p2.h + 14}" font-size="10" text-anchor="middle" fill="#64748b">5 Hz</text>`;
    if (fd.fres != null && fd.fres > 5) {
      const fFx = mapFX(fd.fres);
      out += `<line x1="${fFx.toFixed(1)}" y1="${p2.y}" x2="${fFx.toFixed(1)}" y2="${p2.y + p2.h}" stroke="#e2e8f0"/>`;
      out += `<text x="${fFx.toFixed(1)}" y="${p2.y + p2.h + 14}" font-size="10" text-anchor="middle" fill="#b45309">Fres ${fd.fres.toFixed(1)}</text>`;
      if (fd.x5 != null) {
        const yX5 = mapXVal(fd.x5);
        out += `<polygon points="${x5Fx},${y0} ${x5Fx},${yX5} ${fFx},${y0}" fill="#fde68a" fill-opacity="0.55"/>`;
        out += `<line x1="${x5Fx}" y1="${yX5}" x2="${fFx}" y2="${y0}" stroke="#d97706" stroke-width="2"/>`;
        const midX = (x5Fx * 2 + fFx) / 3, midY = (y0 * 2 + yX5) / 3;
        out += `<text x="${midX.toFixed(1)}" y="${midY.toFixed(1)}" font-size="10" font-weight="700" fill="#92400e">AX${fd.ax != null ? ' ' + fd.ax : ''}</text>`;
      }
      out += `<circle cx="${fFx}" cy="${y0}" r="4" fill="#d97706"/>`;
    }
    if (fd.pred && fd.pred.x5) {
      out += `<line x1="${x5Fx - 10}" y1="${mapXVal(fd.pred.x5.lln)}" x2="${x5Fx + 10}" y2="${mapXVal(fd.pred.x5.lln)}" stroke="#b91c1c" stroke-width="1.5" stroke-dasharray="3 2"/>`;
      out += `<circle cx="${x5Fx}" cy="${mapXVal(fd.pred.x5.pred)}" r="3.5" fill="#059669"/>`;
    }
    if (fd.x5insp != null && fd.x5exp != null) {
      const yi = mapXVal(fd.x5insp), ye = mapXVal(fd.x5exp);
      out += `<line x1="${x5Fx - 7}" y1="${yi}" x2="${x5Fx - 7}" y2="${ye}" stroke="#7c3aed" stroke-width="2"/>`;
      out += `<circle cx="${x5Fx - 7}" cy="${yi}" r="3" fill="#7c3aed"/><circle cx="${x5Fx - 7}" cy="${ye}" r="3" fill="#7c3aed"/>`;
    }
    if (fd.x5 != null) out += `<circle cx="${x5Fx}" cy="${mapXVal(fd.x5)}" r="4.5" fill="#1e3a8a"/><text x="${x5Fx + 6}" y="${mapXVal(fd.x5) + 4}" font-size="10" font-weight="700" fill="#1e3a8a">X5</text>`;
    if (fd.x5post != null) out += `<circle cx="${x5Fx}" cy="${mapXVal(fd.x5post)}" r="4.5" fill="#0284c7" stroke="#fff" stroke-width="1.2"/><text x="${x5Fx + 6}" y="${mapXVal(fd.x5post) - 5}" font-size="9.5" font-weight="700" fill="#0284c7">Post X5</text>`;

    // Legend
    out += `<text x="14" y="${H - 12}" font-size="10" fill="#334155">Blue solid: Pre-BD | Teal dot: Post-BD | Green dashed/band: Predicted &amp; LLN–ULN | Amber: AX / Fres | Purple bar: X5insp–X5exp</text>`;
    out += `</svg>`;
    return out;
  }

  function renderSpiroSvg(sd) {
    if (!sd) return '';
    const W = 760;
    const zH = sd.zRows.length ? (56 + sd.zRows.length * 28) : 0;
    const cTop = zH + 14;
    const cH = 225;
    const H = cTop + cH + 30;

    let out = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;background:#fff;border:1px solid #cbd5e1;border-radius:10px;margin-top:10px;" xmlns="http://www.w3.org/2000/svg">`;

    // Part 1: GLI Z-score bands
    if (sd.zRows.length) {
      const padL = 95, padR = 90, plotW = W - padL - padR;
      const zMin = -5.0, zMax = 3.0;
      const mapZ = z => padL + ((clamp(z, zMin, zMax) - zMin) / (zMax - zMin)) * plotW;
      out += `<text x="12" y="18" font-size="13" font-weight="700" fill="#1e3a8a">Spirometry GLI Global 2022 Z-Score &amp; Severity Profile</text>`;
      const topY = 26, bandH = sd.zRows.length * 28;
      // Severity zones
      out += `<rect x="${mapZ(-5)}" y="${topY}" width="${mapZ(-4) - mapZ(-5)}" height="${bandH}" fill="#fee2e2"/>`;
      out += `<rect x="${mapZ(-4)}" y="${topY}" width="${mapZ(-2.5) - mapZ(-4)}" height="${bandH}" fill="#ffedd5"/>`;
      out += `<rect x="${mapZ(-2.5)}" y="${topY}" width="${mapZ(-1.645) - mapZ(-2.5)}" height="${bandH}" fill="#fef9c3"/>`;
      out += `<rect x="${mapZ(-1.645)}" y="${topY}" width="${mapZ(3) - mapZ(-1.645)}" height="${bandH}" fill="#ecfdf5"/>`;
      [-4, -2.5, -1.645, 0, 2].forEach(t => {
        const x = mapZ(t);
        out += `<line x1="${x.toFixed(1)}" y1="${topY}" x2="${x.toFixed(1)}" y2="${topY + bandH}" stroke="${t === -1.645 ? '#059669' : '#cbd5e1'}" stroke-width="${t === -1.645 ? 1.5 : 1}" ${t === -1.645 ? 'stroke-dasharray="4 3"' : ''}/>`;
        out += `<text x="${x.toFixed(1)}" y="${topY + bandH + 12}" font-size="9.5" text-anchor="middle" fill="#64748b">${t === -1.645 ? 'LLN (-1.65)' : t}</text>`;
      });
      sd.zRows.forEach((row, i) => {
        const cy = topY + i * 28 + 14;
        out += `<text x="${padL - 8}" y="${cy + 4}" font-size="11" font-weight="600" text-anchor="end" fill="#1e293b">${esc(row.label)}</text>`;
        if (row.preZ != null) {
          const col = row.preZ < -1.645 ? '#b91c1c' : '#047857';
          out += `<circle cx="${mapZ(row.preZ).toFixed(1)}" cy="${cy}" r="5" fill="${col}" stroke="#fff" stroke-width="1.3"/>`;
        }
        if (row.postZ != null) {
          const colP = row.postZ < -1.645 ? '#ea580c' : '#0284c7';
          out += `<polygon points="${mapZ(row.postZ)},${cy - 5} ${mapZ(row.postZ) - 5},${cy + 4} ${mapZ(row.postZ) + 5},${cy + 4}" fill="${colP}" stroke="#fff" stroke-width="1"/>`;
        }
        const txt = (row.preZ != null ? 'Pre ' + (row.preZ >= 0 ? '+' : '') + row.preZ.toFixed(2) : '') +
          (row.postZ != null ? (row.preZ != null ? ' / ' : '') + 'Post ' + (row.postZ >= 0 ? '+' : '') + row.postZ.toFixed(2) : '');
        out += `<text x="${W - padR + 8}" y="${cy + 4}" font-size="10" font-weight="600" fill="#334155">${esc(txt)}</text>`;
      });
    }

    // Part 2: Flow-Volume & Volume-Time Modeled Curves
    const p1 = { x: 56, y: cTop + 26, w: 300, h: cH - 36 };
    const p2 = { x: 424, y: cTop + 26, w: 312, h: cH - 36 };
    const curves = [sd.pred, sd.pre, sd.post].filter(Boolean);
    const maxV = Math.max(1.5, ...curves.map(c => c.fvc)) * 1.12;
    const maxF = Math.max(2.0, ...curves.map(c => c.pef)) * 1.15;

    // Flow-Volume (Left)
    const mapFVx = v => p1.x + (clamp(v, 0, maxV) / maxV) * p1.w;
    const mapFVy = f => p1.y + p1.h - (clamp(f, 0, maxF) / maxF) * p1.h;
    out += `<text x="12" y="${cTop + 12}" font-size="13" font-weight="700" fill="#1e3a8a">Modeled Flow–Volume &amp; Volume–Time Curves (from entered indices)</text>`;
    out += `<rect x="${p1.x}" y="${p1.y}" width="${p1.w}" height="${p1.h}" fill="#f8fafc" stroke="#cbd5e1"/>`;
    out += `<text x="${p1.x + p1.w / 2}" y="${p1.y - 5}" font-size="10.5" font-weight="700" text-anchor="middle" fill="#334155">Expiratory Flow–Volume (L/s vs L)</text>`;
    for (let i = 1; i <= 3; i++) {
      const f = (maxF * i) / 4;
      const y = mapFVy(f);
      out += `<line x1="${p1.x}" y1="${y.toFixed(1)}" x2="${p1.x + p1.w}" y2="${y.toFixed(1)}" stroke="#e2e8f0"/>`;
      out += `<text x="${p1.x - 5}" y="${y + 3}" font-size="9" text-anchor="end" fill="#64748b">${f.toFixed(1)}</text>`;
    }
    for (let i = 1; i <= 4; i++) {
      const v = (maxV * i) / 4;
      const x = mapFVx(v);
      out += `<line x1="${x.toFixed(1)}" y1="${p1.y}" x2="${x.toFixed(1)}" y2="${p1.y + p1.h}" stroke="#e2e8f0"/>`;
      out += `<text x="${x.toFixed(1)}" y="${p1.y + p1.h + 13}" font-size="9" text-anchor="middle" fill="#64748b">${v.toFixed(1)}L</text>`;
    }
    const drawFV = (c, stroke, dash) => {
      if (!c) return;
      const pts = c.fv.map(pt => `${mapFVx(pt.v).toFixed(1)},${mapFVy(pt.f).toFixed(1)}`).join(' ');
      out += `<polyline fill="none" stroke="${stroke}" stroke-width="${dash ? 1.8 : 2.5}" ${dash ? `stroke-dasharray="${dash}"` : ''} points="${pts}"/>`;
    };
    drawFV(sd.pred, '#94a3b8', '5 4');
    drawFV(sd.pre, '#1e3a8a', '');
    drawFV(sd.post, '#0284c7', '6 3');

    // Volume-Time (Right)
    const mapVTx = t => p2.x + (clamp(t, 0, 6) / 6) * p2.w;
    const mapVTy = v => p2.y + p2.h - (clamp(v, 0, maxV) / maxV) * p2.h;
    out += `<rect x="${p2.x}" y="${p2.y}" width="${p2.w}" height="${p2.h}" fill="#f8fafc" stroke="#cbd5e1"/>`;
    out += `<text x="${p2.x + p2.w / 2}" y="${p2.y - 5}" font-size="10.5" font-weight="700" text-anchor="middle" fill="#334155">Volume–Time (L vs seconds)</text>`;
    for (let i = 1; i <= 3; i++) {
      const v = (maxV * i) / 4;
      const y = mapVTy(v);
      out += `<line x1="${p2.x}" y1="${y.toFixed(1)}" x2="${p2.x + p2.w}" y2="${y.toFixed(1)}" stroke="#e2e8f0"/>`;
      out += `<text x="${p2.x - 5}" y="${y + 3}" font-size="9" text-anchor="end" fill="#64748b">${v.toFixed(1)}</text>`;
    }
    [0, 1, 2, 3, 4, 5, 6].forEach(t => {
      const x = mapVTx(t);
      out += `<line x1="${x.toFixed(1)}" y1="${p2.y}" x2="${x.toFixed(1)}" y2="${p2.y + p2.h}" stroke="${t === 1 ? '#cbd5e1' : '#e2e8f0'}" ${t === 1 ? 'stroke-dasharray="3 3"' : ''}/>`;
      out += `<text x="${x.toFixed(1)}" y="${p2.y + p2.h + 13}" font-size="9" text-anchor="middle" fill="#64748b">${t}s</text>`;
    });
    const drawVT = (c, stroke, dash) => {
      if (!c) return;
      const pts = c.vt.map(pt => `${mapVTx(pt.t).toFixed(1)},${mapVTy(pt.v).toFixed(1)}`).join(' ');
      out += `<polyline fill="none" stroke="${stroke}" stroke-width="${dash ? 1.8 : 2.5}" ${dash ? `stroke-dasharray="${dash}"` : ''} points="${pts}"/>`;
    };
    drawVT(sd.pred, '#94a3b8', '5 4');
    drawVT(sd.pre, '#1e3a8a', '');
    drawVT(sd.post, '#0284c7', '6 3');
    if (sd.pre) {
      const x1 = mapVTx(1), y1 = mapVTy(sd.pre.fev1);
      out += `<circle cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="4" fill="#1e3a8a"/>`;
      out += `<text x="${x1 + 5}" y="${y1 + 10}" font-size="9" font-weight="700" fill="#1e3a8a">FEV1 ${sd.pre.fev1.toFixed(2)}L</text>`;
    }
    if (sd.post) {
      const x1p = mapVTx(1), y1p = mapVTy(sd.post.fev1);
      out += `<circle cx="${x1p.toFixed(1)}" cy="${y1p.toFixed(1)}" r="4" fill="#0284c7"/>`;
    }

    out += `<text x="14" y="${H - 8}" font-size="9.5" fill="#475569">Solid blue: Pre-BD | Dashed teal: Post-BD | Dashed grey: GLI Predicted | Modeled shapes — not raw sensor traces</text>`;
    out += `</svg>`;
    return out;
  }

  /* ---------- Native jsPDF Vector Renderers (synchronous, crisp print quality) ---------- */

  function drawPdfPolyline(doc, pts, closed) {
    if (!pts || pts.length < 2) return;
    for (let i = 0; i < pts.length - 1; i++) {
      doc.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    }
    if (closed && pts.length > 2) {
      doc.line(pts[pts.length - 1][0], pts[pts.length - 1][1], pts[0][0], pts[0][1]);
    }
  }

  function drawPdfFOTDiagrams(doc, r, y, o) {
    const zRows = buildFOTZData(r);
    const fd = buildFOTFreqData(r);
    if (!zRows.length && !fd) return y;
    const { M, W, H, blue } = o;
    const ensure = need => { if (y + need > H - 20) { doc.addPage(); y = 20; } };

    if (zRows.length) {
      const blockH = 18 + zRows.length * 7;
      ensure(blockH);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...blue);
      doc.text('FOT Z-Score Profile (ERS 2020 ±1.645)', M, y);
      y += 4;
      const padL = M + 22, padR = M + 18, plotW = W - padL - padR;
      const mapX = z => padL + ((clamp(z, -4.5, 4.5) + 4.5) / 9) * plotW;
      const topY = y, hBox = zRows.length * 7;
      doc.setFillColor(236, 253, 245);
      doc.rect(mapX(-1.645), topY, mapX(1.645) - mapX(-1.645), hBox, 'F');
      doc.setDrawColor(203, 213, 225); doc.rect(padL, topY, plotW, hBox, 'S');
      doc.setDrawColor(148, 163, 184); doc.line(mapX(0), topY, mapX(0), topY + hBox);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(100, 116, 139);
      [-4, -1.645, 0, 1.645, 4].forEach(t => doc.text(String(t === -1.645 ? '-1.65' : t === 1.645 ? '+1.65' : t), mapX(t), topY + hBox + 3.5, { align: 'center' }));
      zRows.forEach((row, i) => {
        const cy = topY + i * 7 + 3.8;
        doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(30, 41, 59);
        doc.text(row.name, padL - 2, cy + 1, { align: 'right' });
        doc.setDrawColor(185, 28, 28); doc.line(mapX(row.limitZ), cy - 2, mapX(row.limitZ), cy + 2);
        const col = row.severity === 'abnormal' ? [185, 28, 28] : row.severity === 'caution' ? [100, 116, 139] : [4, 120, 87];
        doc.setFillColor(...col); doc.setDrawColor(...col);
        doc.circle(mapX(row.z), cy, 1.4, 'F');
        doc.setTextColor(...col);
        doc.text((row.z >= 0 ? '+' : '') + row.z.toFixed(2), padL + plotW + 2, cy + 1);
      });
      doc.setTextColor(0);
      y = topY + hBox + 9;
    }

    if (fd) {
      ensure(54);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...blue);
      doc.text(`FOT Impedance Profile (${fd.unitName})`, M, y);
      y += 4;
      const boxW = (W - 2 * M - 8) / 2, boxH = 38;
      const p1 = { x: M + 8, y, w: boxW - 8, h: boxH };
      const p2 = { x: M + boxW + 14, y, w: boxW - 6, h: boxH };

      const rMax = Math.max(1, fd.r5 || 0, fd.rhi || 0, fd.r5post || 0, (fd.pred && fd.pred.r5 && fd.pred.r5.uln) || 0) * 1.2;
      const mapFR = f => p1.x + ((f - 3) / (fd.fHi - 1)) * p1.w;
      const mapR = v => p1.y + p1.h - (clamp(v, 0, rMax) / rMax) * p1.h;
      doc.setDrawColor(203, 213, 225); doc.setFillColor(248, 250, 252);
      doc.rect(p1.x, p1.y, p1.w, p1.h, 'FD');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(51, 65, 85);
      doc.text('Resistance Rrs (5-' + fd.fHi + ' Hz)', p1.x + p1.w / 2, p1.y + 4, { align: 'center' });
      doc.setFont('helvetica', 'normal'); doc.setFontSize(7);
      doc.text(rMax.toFixed(1), p1.x - 1, p1.y + 3, { align: 'right' });
      doc.text('0', p1.x - 1, p1.y + p1.h, { align: 'right' });
      if (fd.pred && fd.pred.r5) {
        doc.setFillColor(5, 150, 105); doc.circle(mapFR(5), mapR(fd.pred.r5.pred), 1, 'F');
        if (fd.pred.rhi) {
          doc.setDrawColor(5, 150, 105);
          doc.line(mapFR(5), mapR(fd.pred.r5.pred), mapFR(fd.fHi), mapR(fd.pred.rhi.pred));
        }
      }
      if (fd.r5 != null && fd.rhi != null) {
        doc.setDrawColor(30, 58, 138); doc.setLineWidth(0.7);
        doc.line(mapFR(5), mapR(fd.r5), mapFR(fd.fHi), mapR(fd.rhi));
        doc.setLineWidth(0.2);
      }
      doc.setFillColor(30, 58, 138);
      if (fd.r5 != null) doc.circle(mapFR(5), mapR(fd.r5), 1.3, 'F');
      if (fd.rhi != null) doc.circle(mapFR(fd.fHi), mapR(fd.rhi), 1.3, 'F');
      if (fd.r5post != null) { doc.setFillColor(2, 132, 199); doc.circle(mapFR(5), mapR(fd.r5post), 1.3, 'F'); }

      const fMaxX = Math.max(24, (fd.fres || 15) + 4);
      const xVals = [fd.x5, fd.x5post, fd.x5insp, fd.x5exp, fd.pred && fd.pred.x5 && fd.pred.x5.lln].filter(v => v != null);
      const xMin = Math.min(-0.5, ...xVals) * 1.2, xMax = Math.max(0.4, Math.abs(xMin) * 0.25);
      const mapFX = f => p2.x + ((f - 3) / (fMaxX - 3)) * p2.w;
      const mapXVal = v => p2.y + p2.h - ((clamp(v, xMin, xMax) - xMin) / (xMax - xMin)) * p2.h;
      doc.setDrawColor(203, 213, 225); doc.setFillColor(248, 250, 252);
      doc.rect(p2.x, p2.y, p2.w, p2.h, 'FD');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(51, 65, 85);
      doc.text('Reactance Xrs & AX', p2.x + p2.w / 2, p2.y + 4, { align: 'center' });
      const y0 = mapXVal(0);
      doc.setDrawColor(71, 85, 105); doc.line(p2.x, y0, p2.x + p2.w, y0);
      if (fd.fres != null && fd.fres > 5 && fd.x5 != null) {
        doc.setDrawColor(217, 119, 6); doc.setLineWidth(0.6);
        doc.line(mapFX(5), mapXVal(fd.x5), mapFX(fd.fres), y0);
        doc.setLineWidth(0.2);
        doc.setFillColor(217, 119, 6); doc.circle(mapFX(fd.fres), y0, 1.1, 'F');
      }
      if (fd.x5 != null) { doc.setFillColor(30, 58, 138); doc.circle(mapFX(5), mapXVal(fd.x5), 1.3, 'F'); }
      if (fd.x5post != null) { doc.setFillColor(2, 132, 199); doc.circle(mapFX(5), mapXVal(fd.x5post), 1.3, 'F'); }
      doc.setTextColor(100, 116, 139); doc.setFont('helvetica', 'normal'); doc.setFontSize(7);
      doc.text('Blue: Pre-BD | Teal: Post-BD | Green: Predicted | Amber: AX/Fres slope', M, y + boxH + 4);
      doc.setTextColor(0);
      y += boxH + 8;
    }
    return y;
  }

  function drawPdfSpiroCurves(doc, r, y, o) {
    const sd = buildSpiroCurveData(r);
    if (!sd) return y;
    const { M, W, H, blue } = o;
    const ensure = need => { if (y + need > H - 20) { doc.addPage(); y = 20; } };
    ensure(56);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...blue);
    doc.text('Modeled Spirometry Curves (Flow-Volume & Volume-Time)', M, y);
    y += 4;
    const boxW = (W - 2 * M - 10) / 2, boxH = 40;
    const p1 = { x: M + 6, y, w: boxW - 6, h: boxH };
    const p2 = { x: M + boxW + 14, y, w: boxW - 4, h: boxH };
    const curves = [sd.pred, sd.pre, sd.post].filter(Boolean);
    const maxV = Math.max(1.5, ...curves.map(c => c.fvc)) * 1.12;
    const maxF = Math.max(2.0, ...curves.map(c => c.pef)) * 1.15;

    doc.setDrawColor(203, 213, 225); doc.setFillColor(248, 250, 252);
    doc.rect(p1.x, p1.y, p1.w, p1.h, 'FD');
    doc.rect(p2.x, p2.y, p2.w, p2.h, 'FD');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(51, 65, 85);
    doc.text('Flow-Volume (L/s vs L)', p1.x + p1.w / 2, p1.y + 3.8, { align: 'center' });
    doc.text('Volume-Time (L vs s)', p2.x + p2.w / 2, p2.y + 3.8, { align: 'center' });

    const drawSet = (c, rgb, lw) => {
      if (!c) return;
      doc.setDrawColor(...rgb); doc.setLineWidth(lw);
      drawPdfPolyline(doc, c.fv.map(pt => [p1.x + (pt.v / maxV) * p1.w, p1.y + p1.h - (pt.f / maxF) * p1.h]));
      drawPdfPolyline(doc, c.vt.map(pt => [p2.x + (pt.t / 6) * p2.w, p2.y + p2.h - (pt.v / maxV) * p2.h]));
    };
    drawSet(sd.pred, [148, 163, 184], 0.45);
    drawSet(sd.pre, [30, 58, 138], 0.75);
    drawSet(sd.post, [2, 132, 199], 0.65);
    doc.setLineWidth(0.2);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(100, 116, 139);
    doc.text('Blue: Pre-BD | Teal: Post-BD | Grey: GLI Predicted (modeled curves from entered values)', M, y + boxH + 4);
    doc.setTextColor(0);
    return y + boxH + 8;
  }

  function renderAllHtml(r) {
    const fotZ = renderFOTZSvg(buildFOTZData(r));
    const fotF = renderFOTFreqSvg(buildFOTFreqData(r));
    const spSvg = renderSpiroSvg(buildSpiroCurveData(r));
    if (!fotZ && !fotF && !spSvg) return '';
    return `<div style="margin:12px 0;">
      <h3 style="font-size:14px;margin:0 0 6px;color:var(--accent);">Curves &amp; Visual Diagrams</h3>
      ${fotZ}${fotF}${spSvg}
    </div>`;
  }

  function renderComparisonSvg(cmp) {
    if (!cmp || !cmp.rows) return '';
    const zRows = cmp.rows.filter(r => r.prevZ != null && r.currZ != null);
    if (!zRows.length) return '';
    const labels = { r5: 'R5', rhi: 'R19/R20', r5_19: 'R5-R19/20', x5: 'X5', ax: 'AX', fres: 'Fres', fev1: 'FEV1', fvc: 'FVC', fev1fvc: 'FEV1/FVC' };
    const W = 720, rowH = 30, padT = 34, padB = 30, padL = 92, padR = 95;
    const H = padT + zRows.length * rowH + padB, plotW = W - padL - padR;
    const mapX = z => padL + ((clamp(z, -4.5, 4.5) + 4.5) / 9) * plotW;
    let out = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;background:#fff;border:1px solid #cbd5e1;border-radius:10px;margin-top:10px;" xmlns="http://www.w3.org/2000/svg">`;
    out += `<text x="12" y="20" font-size="12.5" font-weight="700" fill="#1e3a8a">Visit-to-Visit Z-Score Trajectory (Prev → Curr)</text>`;
    out += `<rect x="${mapX(-1.645).toFixed(1)}" y="${padT - 4}" width="${(mapX(1.645) - mapX(-1.645)).toFixed(1)}" height="${zRows.length * rowH + 6}" fill="#ecfdf5"/>`;
    [-4, -1.645, 0, 1.645, 4].forEach(t => {
      const x = mapX(t);
      out += `<line x1="${x.toFixed(1)}" y1="${padT - 4}" x2="${x.toFixed(1)}" y2="${H - padB + 4}" stroke="${Math.abs(Math.abs(t) - 1.645) < 0.01 ? '#059669' : '#cbd5e1'}" stroke-dasharray="${Math.abs(Math.abs(t) - 1.645) < 0.01 ? '4 3' : ''}"/>`;
      out += `<text x="${x.toFixed(1)}" y="${H - 9}" font-size="9.5" text-anchor="middle" fill="#64748b">${Math.abs(Math.abs(t) - 1.645) < 0.01 ? (t < 0 ? '-1.65' : '+1.65') : t}</text>`;
    });
    zRows.forEach((r, i) => {
      const cy = padT + i * rowH + rowH / 2;
      const x1 = mapX(r.prevZ), x2 = mapX(r.currZ);
      out += `<text x="${padL - 8}" y="${cy + 4}" font-size="11" font-weight="600" text-anchor="end" fill="#1e293b">${esc(labels[r.param] || r.param)}</text>`;
      out += `<line x1="${x1.toFixed(1)}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${cy}" stroke="#0284c7" stroke-width="2.2"/>`;
      out += `<circle cx="${x1.toFixed(1)}" cy="${cy}" r="4.2" fill="#fff" stroke="#64748b" stroke-width="2"/>`;
      out += `<circle cx="${x2.toFixed(1)}" cy="${cy}" r="4.8" fill="#1e3a8a" stroke="#fff" stroke-width="1.2"/>`;
      const dz = r.deltaZ >= 0 ? ('+' + r.deltaZ.toFixed(2)) : r.deltaZ.toFixed(2);
      out += `<text x="${W - padR + 8}" y="${cy + 4}" font-size="10.5" font-weight="700" fill="#1e293b">Δz ${esc(dz)}</text>`;
    });
    out += `<text x="${W - 10}" y="20" font-size="9.5" text-anchor="end" fill="#64748b">Hollow: Prev | Solid blue: Curr</text>`;
    out += `</svg>`;
    return out;
  }

  const api = {
    buildFOTZData, buildFOTFreqData, buildSingleSpiroCurve, buildSpiroCurveData,
    renderFOTZSvg, renderFOTFreqSvg, renderSpiroSvg, renderComparisonSvg, renderAllHtml,
    drawPdfFOTDiagrams, drawPdfSpiroCurves
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FOTCHARTS = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
