const test = require('node:test'), assert = require('node:assert');
const G = require('../.github/scripts/guideline-check.js');

test('buildQueries builds valid 45-day EuropePMC date range queries', () => {
  const now = new Date('2026-12-08T00:00:00.000Z');
  const qs = G.buildQueries(45, now);
  assert.equal(qs.length, 2);
  assert.match(qs[0].query, /FIRST_PDATE:\[2026-10-24 TO 2026-12-08\]/);
  assert.match(qs[1].query, /GLI Global/);
});

test('formatReport summarizes mocked EuropePMC papers and handles errors gracefully', async () => {
  const mockFetch = async () => ({
    ok: true,
    json: async () => ({
      resultList: {
        result: [{
          title: 'New Indian adult FOT reference equations',
          journalTitle: 'Lung India',
          firstPublicationDate: '2026-11-20',
          doi: '10.4103/example.123'
        }]
      }
    })
  });
  const res = await G.run({ lookbackDays: 45, fetchFn: mockFetch });
  assert.equal(res.total, 2);
  assert.match(res.markdown, /New Indian adult FOT reference equations/);
  assert.match(res.markdown, /https:\/\/doi\.org\/10\.4103\/example\.123/);

  const failFetch = async () => ({ ok: false, status: 503 });
  const errRes = await G.run({ lookbackDays: 45, fetchFn: failFetch });
  assert.equal(errRes.total, 0);
  assert.match(errRes.markdown, /EuropePMC HTTP 503/);
});
