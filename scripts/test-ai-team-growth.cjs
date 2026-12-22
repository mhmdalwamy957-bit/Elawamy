'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const { getElaWamyAiTeamGrowthMetrics } = await import('../server/ai-team-growth.js');
  const fixedNow = Date.parse('2026-12-22T08:00:00.000Z');
  const calls = [];
  const values = new Map([
    ['services|status|approved', 120],
    ['services|status|pending', 4],
    ['services|createdAt|>=', 8],
    ['orders|createdAt|>=', 19],
    ['orders|status|completed', 73]
  ]);

  function makeQuery(name, filters = []) {
    return {
      where(field, operator, value) {
        return makeQuery(name, [...filters, { field, operator, value }]);
      },
      count() {
        const stableFilters = filters.slice();
        calls.push({ name, filters: stableFilters });
        return {
          get: async () => {
            const item = stableFilters[0];
            const key = [name, item.field, item.value?.millis ? '>=' : item.value].join('|');
            const count = values.get(key);
            assert.notEqual(count, undefined, 'Unexpected aggregate query: ' + key);
            return { data: () => ({ count }) };
          }
        };
      }
    };
  }

  const db = {
    collection(name) {
      return makeQuery(name);
    }
  };

  const report = await getElaWamyAiTeamGrowthMetrics({
    db,
    timestampFromMillis: millis => ({ millis }),
    now: () => fixedNow
  });
  assert.equal(report.checkedAt, new Date(fixedNow).toISOString());
  assert.equal(report.windowDays, 7);
  assert.deepEqual(report.metrics, {
    approvedServices: 120,
    pendingServices: 4,
    newServicesLast7Days: 8,
    ordersLast7Days: 19,
    completedOrders: 73
  });
  assert.equal(report.limitations.pageViewsTracked, false);
  assert.equal(report.limitations.conversionRateAvailable, false);
  assert.equal(calls.length, 5);
  assert.ok(calls.every(call => call.filters.length === 1),
    'Use single-field count filters to avoid requiring compound indexes.');

  const server = fs.readFileSync(path.join(__dirname, '../server/server.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '../public/ai-team-admin.html'), 'utf8');
  const ui = fs.readFileSync(path.join(__dirname, '../public/js/ai-team-admin.js'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
  const workflow = fs.readFileSync(path.join(__dirname, '../.github/workflows/ai-team-ci.yml'), 'utf8');

  assert.match(server, /getElaWamyAiTeamGrowthMetrics/);
  assert.match(server, /'\/api\/ai\/team\/growth'/);
  assert.match(server, /req\.user\.admin !== true/);
  assert.match(html, /id="teamGrowthPanel"/);
  assert.match(html, /id="teamGrowthRefresh"/);
  assert.match(html, /id="teamGrowthGrid"/);
  assert.match(html, /لا نقيس زيارات الصفحات أو معدل التحويل/);
  assert.match(ui, /apiRequest\('\/api\/ai\/team\/growth'\)/);
  assert.match(ui, /teamGrowthGrid\.replaceChildren\(\)/);
  assert.match(pkg.scripts['test:growth-metrics'], /test-ai-team-growth\.cjs/);
  assert.match(workflow, /npm run test:growth-metrics/);

  console.log('AI Team growth metrics tests passed: aggregated counts, rolling seven-day window, no visitor tracking, admin-only endpoint, and dashboard wiring.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
