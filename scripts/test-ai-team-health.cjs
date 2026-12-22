'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const { getElaWamyAiTeamHealth } = await import('../server/ai-team-health.js');
  const baseTime = Date.parse('2026-12-22T08:00:00.000Z');
  let tick = 0;
  const now = () => baseTime + tick++ * 7;
  const firestore = {
    collection(name) {
      assert.equal(name, '_systemHealth');
      return {
        doc(id) {
          assert.equal(id, 'read-only-probe');
          return { get: async () => ({ exists: false }) };
        }
      };
    }
  };
  const supabase = {
    storage: {
      getBucket: async name => {
        assert.equal(name, 'elawamy-files');
        return { data: { name }, error: null };
      }
    }
  };

  const healthy = await getElaWamyAiTeamHealth({
    firestore, supabase,
    env: { GEMINI_API_KEY: 'configured', OPENROUTER_API_KEY: 'configured', FCM_VAPID_KEY: 'configured' },
    now
  });
  assert.equal(healthy.overallStatus, 'healthy');
  assert.equal(healthy.services.backend.status, 'ok');
  assert.equal(healthy.services.firestore.status, 'ok');
  assert.equal(healthy.services.supabaseStorage.status, 'ok');
  assert.equal(healthy.services.gemini.status, 'configured');
  assert.equal(healthy.services.openRouter.status, 'configured');
  assert.equal(healthy.services.webPush.status, 'configured');
  assert.ok(Number.isFinite(healthy.services.firestore.latencyMs));
  assert.ok(Number.isFinite(Date.parse(healthy.checkedAt)));

  const failing = await getElaWamyAiTeamHealth({
    firestore: { collection: () => ({ doc: () => ({ get: async () => { throw new Error('private firestore project and token'); } }) }) },
    supabase: { storage: { getBucket: async () => ({ data: null, error: new Error('private storage url and service key') }) } },
    env: {}, now
  });
  assert.equal(failing.overallStatus, 'degraded');
  assert.equal(failing.services.firestore.status, 'error');
  assert.equal(failing.services.supabaseStorage.status, 'error');
  assert.equal(failing.services.gemini.status, 'missing');
  assert.equal(failing.services.openRouter.status, 'missing');
  assert.equal(failing.services.webPush.status, 'default');
  assert.doesNotMatch(JSON.stringify(failing), /private firestore project|private storage url|service key/);

  const attention = await getElaWamyAiTeamHealth({ firestore, supabase, env: {}, now });
  assert.equal(attention.overallStatus, 'attention');
  assert.equal(attention.services.firestore.status, 'ok');

  const server = fs.readFileSync(path.join(__dirname, '../server/server.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '../public/ai-team-admin.html'), 'utf8');
  const ui = fs.readFileSync(path.join(__dirname, '../public/js/ai-team-admin.js'), 'utf8');
  const packageJson = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));

  assert.match(server, /getElaWamyAiTeamHealth/);
  assert.match(server, /'\/api\/ai\/team\/health'/);
  assert.match(server, /req\.user\.admin !== true/);
  assert.match(html, /id="teamHealthPanel"/);
  assert.match(html, /id="teamHealthRefreshButton"/);
  assert.match(html, /id="teamHealthGrid"/);
  assert.match(ui, /apiRequest\('\/api\/ai\/team\/health'\)/);
  assert.match(ui, /teamHealthGrid\.replaceChildren\(\)/);
  assert.match(ui, /teamHealthStatus\.textContent/);
  assert.match(packageJson.scripts['test:ai-team'], /test-ai-team-health\.cjs/);

  console.log('AI Team health tests passed: read-only probes, bounded latency, private error redaction, configuration status, admin-only route, and dashboard wiring.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
