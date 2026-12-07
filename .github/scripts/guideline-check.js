'use strict';
const fs = require('fs');
const path = require('path');

function isoDateDaysAgo(days, now = new Date()) {
  const d = new Date(now.getTime() - days * 86400000);
  return d.toISOString().slice(0, 10);
}

function buildQueries(lookbackDays = 45, now = new Date()) {
  const from = isoDateDaysAgo(lookbackDays, now);
  const to = now.toISOString().slice(0, 10);
  const dateFilter = `FIRST_PDATE:[${from} TO ${to}]`;
  return [
    {
      topic: 'FOT / Respiratory Oscillometry Equations & Standards',
      query: `("respiratory oscillometry" OR "forced oscillation technique" OR "impulse oscillometry") AND ("reference equations" OR "reference values" OR "Antlia" OR "PulmoScan" OR "tremoflo" OR "Resmon" OR "technical standards" OR "bronchodilator response" OR "erratum") AND ${dateFilter}`
    },
    {
      topic: 'Spirometry / GLI / ATS-ERS / GOLD Guidelines',
      query: `("GLI Global" OR "ATS/ERS" OR "ERS/ATS" OR "Global Initiative for Chronic Obstructive Lung Disease") AND ("spirometry" OR "pulmonary function" OR "lung function") AND ("guideline" OR "technical standard" OR "interpretive" OR "reference") AND ${dateFilter}`
    }
  ];
}

async function fetchEuropePmc(query, fetchFn = fetch) {
  const url = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=' +
    encodeURIComponent(query) + '&format=json&resultType=core&pageSize=10&sort=P_PDATE_D%20desc';
  const res = await fetchFn(url, { headers: { 'User-Agent': 'FOT-Calculator-Guideline-Monitor' } });
  if (!res.ok) throw new Error(`EuropePMC HTTP ${res.status}`);
  const json = await res.json();
  return (json && json.resultList && json.resultList.result) || [];
}

function formatPaperLine(p) {
  const title = String(p.title || 'Untitled').replace(/\s+/g, ' ').trim();
  const journal = p.journalTitle || p.bookOrReportDetails?.publisher || 'Journal';
  const year = p.pubYear || '';
  const date = p.firstPublicationDate || year;
  const doiLink = p.doi ? `https://doi.org/${p.doi}` : null;
  const pmidLink = p.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${p.pmid}/` : null;
  const link = doiLink || pmidLink || '';
  return `- **${title}** — *${journal}* (${date})${link ? ` — [Link](${link})` : ''}`;
}

function formatReport(sections, now = new Date()) {
  const month = now.toISOString().slice(0, 7);
  const total = sections.reduce((acc, s) => acc + s.papers.length, 0);
  const lines = [
    `## Monthly FOT & Spirometry Guideline Checkup (${month})`,
    '',
    `Checked EuropePMC on **${now.toISOString().slice(0, 10)}** against current app baseline:`,
    '- FOT: Aggarwal 2023 (PulmoScan), De 2020 (Indian Pediatric & Adult Resmon Pro), Ducharme 2022/2025 corr. (Resmon Pro & tremoflo), Antlia approx., ERS 2020 standards.',
    '- Spirometry & Guidelines: GLI Global 2022, ATS/ERS 2022 interpretation, GOLD 2025.',
    ''
  ];
  for (const s of sections) {
    lines.push(`### ${s.topic} (${s.papers.length} found)`);
    if (s.error) {
      lines.push(`- Search error: ${s.error}`);
    } else if (!s.papers.length) {
      lines.push('- No new matching publications in this window.');
    } else {
      s.papers.forEach(p => lines.push(formatPaperLine(p)));
    }
    lines.push('');
  }
  lines.push('---');
  lines.push('Review any relevant papers above before updating `equations.js`, `spirometry.js`, or `guidelines.js`.');
  return { month, total, markdown: lines.join('\n') };
}

async function run({ lookbackDays = 45, outPath = null, fetchFn = fetch } = {}) {
  const now = new Date();
  const queries = buildQueries(lookbackDays, now);
  const sections = [];
  for (const q of queries) {
    try {
      const papers = await fetchEuropePmc(q.query, fetchFn);
      sections.push({ topic: q.topic, papers });
    } catch (e) {
      sections.push({ topic: q.topic, papers: [], error: e.message || String(e) });
    }
  }
  const report = formatReport(sections, now);
  if (outPath) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, report.markdown, 'utf8');
  }
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `total=${report.total}\nmonth=${report.month}\n`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, report.markdown + '\n');
  }
  return report;
}

if (require.main === module) {
  const outIdx = process.argv.indexOf('--out');
  const outPath = outIdx >= 0 ? process.argv[outIdx + 1] : null;
  run({ outPath }).then(r => {
    console.log(r.markdown);
  }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { isoDateDaysAgo, buildQueries, fetchEuropePmc, formatPaperLine, formatReport, run };
