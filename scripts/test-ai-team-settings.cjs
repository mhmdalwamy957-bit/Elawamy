'use strict';

const assert = require('node:assert/strict');

(async () => {
  const {
    normalizeElaWamyAiTeamSettings,
    validateElaWamyAiTeamSettings,
    getElaWamyEnabledProposalSlots,
    getElaWamyCairoDateKey,
    isElaWamyAiTeamNotificationEnabled
  } = await import('../server/ai-team-settings.js');

  assert.deepEqual(normalizeElaWamyAiTeamSettings({}), {
    frequencyPerDay: 1,
    notifications: { proposals: true, taskUpdates: true, deploymentUpdates: true }
  });
  assert.deepEqual(getElaWamyEnabledProposalSlots(1), [0]);
  assert.deepEqual(getElaWamyEnabledProposalSlots(2), [0, 2]);
  assert.deepEqual(getElaWamyEnabledProposalSlots(3), [0, 1, 2]);
  assert.deepEqual(getElaWamyEnabledProposalSlots(4), [0, 1, 2, 3]);

  const valid = validateElaWamyAiTeamSettings({
    frequencyPerDay: 3,
    notifications: { proposals: false, taskUpdates: true, deploymentUpdates: false }
  });
  assert.equal(valid.frequencyPerDay, 3);
  assert.equal(isElaWamyAiTeamNotificationEnabled(valid, 'proposals'), false);
  assert.equal(isElaWamyAiTeamNotificationEnabled(valid, 'taskUpdates'), true);
  assert.equal(isElaWamyAiTeamNotificationEnabled(valid, 'deploymentUpdates'), false);
  assert.equal(isElaWamyAiTeamNotificationEnabled(valid, 'test'), true);
  assert.equal(typeof getElaWamyCairoDateKey(new Date('2026-12-10T21:00:00.000Z')), 'string');
  assert.match(getElaWamyCairoDateKey(new Date('2026-12-10T21:00:00.000Z')), /^2026-12-10$/);

  assert.throws(() => validateElaWamyAiTeamSettings({
    frequencyPerDay: 5,
    notifications: { proposals: true, taskUpdates: true, deploymentUpdates: true }
  }), /AI_TEAM_SETTINGS_FREQUENCY_INVALID/);
  assert.throws(() => validateElaWamyAiTeamSettings({
    frequencyPerDay: 2,
    notifications: { proposals: true, taskUpdates: 'yes', deploymentUpdates: true }
  }), /AI_TEAM_SETTINGS_NOTIFICATIONS_INVALID/);

  console.log('AI Team admin settings tests passed: frequency limits, Cairo day keys, slot selection, and per-category notification preferences.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
