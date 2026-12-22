'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const {
    saveElaWamyServiceDraft,
    loadElaWamyServiceDraft,
    clearElaWamyServiceDraft,
    getElaWamyServiceDraftMaxAgeMs
  } = await import('../public/js/service-draft.js');

  const records = new Map();
  const storage = {
    getItem(key) { return records.has(key) ? records.get(key) : null; },
    setItem(key, value) { records.set(key, String(value)); },
    removeItem(key) { records.delete(key); }
  };
  const now = Date.parse('2026-12-22T08:00:00.000Z');
  const payload = {
    fields: { name: 'تصميم شعار', description: 'وصف الخدمة المحفوظ محليًا' },
    requirements: [{ question: 'ما الألوان المطلوبة؟', required: true }],
    extras: [],
    faq: []
  };

  const saved = saveElaWamyServiceDraft({ uid: 'user-a', payload, storage, now: () => now });
  assert.equal(saved.savedAt, now);
  assert.equal(saved.expiresAt, now + 7 * 24 * 60 * 60 * 1000);
  assert.deepEqual(loadElaWamyServiceDraft({ uid: 'user-a', storage, now: () => now }).payload, payload);
  assert.equal(loadElaWamyServiceDraft({ uid: 'user-b', storage, now: () => now }), null,
    'A draft must never appear for another signed-in user.');
  assert.equal(getElaWamyServiceDraftMaxAgeMs(), 7 * 24 * 60 * 60 * 1000);

  assert.equal(loadElaWamyServiceDraft({
    uid: 'user-a', storage, now: () => saved.expiresAt + 1
  }), null, 'Expired drafts must be removed.');
  assert.equal(records.size, 0);

  saveElaWamyServiceDraft({ uid: 'user-a', payload, storage, now: () => now });
  assert.equal(clearElaWamyServiceDraft({ uid: 'user-a', storage }), true);
  assert.equal(records.size, 0);

  assert.throws(() => saveElaWamyServiceDraft({
    uid: '', payload, storage, now: () => now
  }), /SERVICE_DRAFT_USER_INVALID/);
  assert.throws(() => saveElaWamyServiceDraft({
    uid: 'user-a', payload: [], storage, now: () => now
  }), /SERVICE_DRAFT_PAYLOAD_INVALID/);
  assert.throws(() => saveElaWamyServiceDraft({
    uid: 'user-a', payload: { text: 'x'.repeat(61_000) }, storage, now: () => now
  }), /SERVICE_DRAFT_TOO_LARGE/);

  records.set('elawamy:service-draft:v1:user-a', '{broken-json');
  assert.equal(loadElaWamyServiceDraft({ uid: 'user-a', storage, now: () => now }), null);
  assert.equal(records.has('elawamy:service-draft:v1:user-a'), false);

  const page = fs.readFileSync(path.join(__dirname, '../public/add-service.html'), 'utf8');
  const ui = fs.readFileSync(path.join(__dirname, '../public/js/add-service.js'), 'utf8');
  assert.match(page, /id="restoreServiceDraft"/);
  assert.match(page, /id="clearServiceDraft"/);
  assert.match(page, /id="serviceDraftStatus"/);
  assert.match(page, /هذا الجهاز فقط/);
  assert.match(ui, /saveElaWamyServiceDraft/);
  assert.match(ui, /loadElaWamyServiceDraft/);
  assert.match(ui, /clearElaWamyServiceDraft/);
  assert.match(ui, /navigator\.onLine/);
  assert.match(ui, /restoreServiceDraft/);
  assert.match(ui, /createService\(/);

  const packageJson = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
  assert.match(packageJson.scripts['test:offline-drafts'], /test-service-draft\.cjs/);
  const workflow = fs.readFileSync(path.join(__dirname, '../.github/workflows/ai-team-ci.yml'), 'utf8');
  assert.match(workflow, /npm run test:offline-drafts/);

  console.log('Offline service draft tests passed: per-user isolation, seven-day expiry, size cap, corrupt record cleanup, and UI wiring.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
