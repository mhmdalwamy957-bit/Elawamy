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
  assert.deepEqual(cronEntries, [
    '17 1 * * *', '17 3 * * *', '17 5 * * *', '17 7 * * *', '17 9 * * *',
    '17 11 * * *', '17 13 * * *', '17 15 * * *', '17 17 * * *', '17 19 * * *'
  ]);
  const scheduleRunner = fs.readFileSync(
    path.join(__dirname, 'run-ai-team-proactive-proposal.mjs'),
    'utf8'
  );
  const mappedSlots = [...scheduleRunner.matchAll(/^\s*\['([^']+)', '([0-9]+)'\],?$/gm)]
    .map(match => [match[1], Number(match[2])]);
  assert.deepEqual(mappedSlots, cronEntries.map((cron, index) => [cron, index]));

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
