'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const {
    normalizeElaWamyAiTeamSettings,
    validateElaWamyAiTeamSettings,
    getElaWamyEnabledProposalSlots,
    getElaWamyCairoDateKey,
    isElaWamyAiTeamNotificationEnabled
  } = await import('../server/ai-team-settings.js');

  assert.deepEqual(normalizeElaWamyAiTeamSettings({}), {
    proposalsPerDay: 5,
    notifications: { proposals: true, taskUpdates: true, deploymentUpdates: true }
  });
  assert.deepEqual(normalizeElaWamyAiTeamSettings({ frequencyPerDay: 2 }).proposalsPerDay, 5);
  assert.deepEqual(normalizeElaWamyAiTeamSettings({ proposalsPerDay: 10 }).proposalsPerDay, 10);
  assert.deepEqual(getElaWamyEnabledProposalSlots(5), [0, 2, 4, 6, 8]);
  assert.deepEqual(getElaWamyEnabledProposalSlots(10), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

  const scheduleWorkflow = fs.readFileSync(
    path.join(__dirname, '../.github/workflows/ai-team-proactive-proposals.yml'),
    'utf8'
  );
  const cronEntries = [...scheduleWorkflow.matchAll(/^\s+- cron: '([^']+)'$/gm)].map(match => match[1]);
  assert.deepEqual(cronEntries, [],
    'proactive proposal cron schedules must stay paused until Gemini Free Tier eligibility is confirmed');
  assert.match(scheduleWorkflow, /repository_dispatch:/,
    'manual admin proposal dispatch must remain available');
  assert.match(scheduleWorkflow, /workflow_dispatch:/,
    'manual workflow dispatch must remain available');
  assert.doesNotMatch(scheduleWorkflow, /^\s+- cron:/m,
    'no automatic proposal jobs may run while free-tier eligibility is unknown');

  const serverSource = fs.readFileSync(path.join(__dirname, '../server/server.js'), 'utf8');
  const aiChatStart = serverSource.indexOf("app.post(" + String.fromCharCode(10) + "  '/api/ai/chat',");
  assert.ok(aiChatStart >= 0, 'the AI chat route must exist');
  const draftsRouteStart = serverSource.indexOf("app.get(" + String.fromCharCode(10) + "  '/api/ai/drafts'", aiChatStart);
  assert.ok(draftsRouteStart > aiChatStart, 'the AI chat route boundary must be found');
  const aiChatSource = serverSource.slice(aiChatStart, draftsRouteStart);
  const freeTierGuardPosition = aiChatSource.indexOf("ELAWAMY_GEMINI_FREE_TIER_CONFIRMED !== 'true'");
  const geminiRequestPosition = aiChatSource.indexOf('generativelanguage.googleapis.com');
  assert.ok(freeTierGuardPosition >= 0 && geminiRequestPosition > freeTierGuardPosition,
    'customer AI chat must stop before any Gemini request unless project Free Tier eligibility is explicitly confirmed');
  assert.match(aiChatSource, /AI_FREE_TIER_NOT_CONFIRMED/,
    'the AI chat route must explain that the AI feature is paused while the free tier is unconfirmed');

  const valid = validateElaWamyAiTeamSettings({
    proposalsPerDay: 10,
    notifications: { proposals: false, taskUpdates: true, deploymentUpdates: false }
  });
  assert.equal(valid.proposalsPerDay, 10);
  assert.equal(isElaWamyAiTeamNotificationEnabled(valid, 'proposals'), false);
  assert.equal(isElaWamyAiTeamNotificationEnabled(valid, 'taskUpdates'), true);
  assert.equal(isElaWamyAiTeamNotificationEnabled(valid, 'deploymentUpdates'), false);
  assert.equal(isElaWamyAiTeamNotificationEnabled(valid, 'test'), true);
  assert.equal(typeof getElaWamyCairoDateKey(new Date('2026-12-10T21:00:00.000Z')), 'string');
  assert.match(getElaWamyCairoDateKey(new Date('2026-12-10T21:00:00.000Z')), /^2026-12-10$/);

  assert.equal(validateElaWamyAiTeamSettings({
    frequencyPerDay: 3,
    notifications: { proposals: true, taskUpdates: true, deploymentUpdates: true }
  }).proposalsPerDay, 5);
  assert.throws(() => validateElaWamyAiTeamSettings({
    proposalsPerDay: 4,
    notifications: { proposals: true, taskUpdates: true, deploymentUpdates: true }
  }), /AI_TEAM_SETTINGS_COUNT_INVALID/);
  assert.throws(() => validateElaWamyAiTeamSettings({
    proposalsPerDay: 5,
    notifications: { proposals: true, taskUpdates: 'yes', deploymentUpdates: true }
  }), /AI_TEAM_SETTINGS_NOTIFICATIONS_INVALID/);

  console.log('AI Team admin settings tests passed: 5/10 daily proposal caps, alternating schedule slots, legacy settings migration, Cairo day keys, and notification preferences.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
