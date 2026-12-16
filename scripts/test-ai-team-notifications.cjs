'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const {
    showElaWamySystemNotification,
    getElaWamyProposalNotificationActions
  } = await import('../public/js/ai-team-notifications.js');

  const expectedActions = [
    { action: 'approve', title: 'أيوه، نفّذ' },
    { action: 'reject', title: 'لا، متعملش' }
  ];
  assert.deepEqual(getElaWamyProposalNotificationActions('proposal-123'), expectedActions);
  assert.deepEqual(getElaWamyProposalNotificationActions('invalid'), []);

  const calls = [];
  const registration = {
    async showNotification(title, options) {
      calls.push({ title, options });
    }
  };

  const result = await showElaWamySystemNotification({
    serviceWorkerContainer: { ready: Promise.resolve(registration) },
    permission: 'granted',
    title: 'اقتراح جديد من فريق العوامي',
    body: 'راجع الخطة واختر تنفيذ أو رفض.',
    tag: 'proposal-123',
    url: '/ai-team-admin',
    actionTaskId: 'proposal-123'
  });

  assert.deepEqual(result, { shown: true, actions: 2 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].title, 'اقتراح جديد من فريق العوامي');
  assert.equal(calls[0].options.body, 'راجع الخطة واختر تنفيذ أو رفض.');
  assert.equal(calls[0].options.tag, 'proposal-123');
  assert.deepEqual(calls[0].options.actions, expectedActions);
  assert.equal(calls[0].options.data.url, '/ai-team-admin');
  assert.equal(calls[0].options.data.actionTaskId, 'proposal-123');
  assert.equal(calls[0].options.icon, '/favicon.ico');

  await showElaWamySystemNotification({
    serviceWorkerContainer: { ready: Promise.resolve(registration) },
    permission: 'granted',
    title: 'تحديث حالة',
    body: 'اكتمل فحص.',
    tag: 'status-update'
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.actions, undefined, 'Non-proposal notifications must not expose approve/reject buttons.');

  const denied = await showElaWamySystemNotification({
    serviceWorkerContainer: { ready: Promise.resolve(registration) },
    permission: 'denied',
    title: 'لا يجب أن يظهر'
  });
  assert.deepEqual(denied, { shown: false, reason: 'NOTIFICATION_PERMISSION_NOT_GRANTED' });
  assert.equal(calls.length, 2, 'Denied permission must not call showNotification.');

  await assert.rejects(
    () => showElaWamySystemNotification({ serviceWorkerContainer: null, permission: 'granted' }),
    /SERVICE_WORKER_NOT_READY/
  );
  await assert.rejects(
    () => showElaWamySystemNotification({
      serviceWorkerContainer: { ready: Promise.resolve({}) },
      permission: 'granted'
    }),
    /SERVICE_WORKER_NOTIFICATION_UNAVAILABLE/
  );

  const adminScript = fs.readFileSync(path.join(__dirname, '../public/js/ai-team-admin.js'), 'utf8');
  assert.match(adminScript, /showElaWamySystemNotification/);
  assert.doesNotMatch(adminScript, /new\s+Notification\s*\(/);
  assert.match(adminScript, /handlePendingNotificationDecision/);
  assert.match(adminScript, /notificationTaskId/);
  assert.match(adminScript, /notificationDecision/);
  assert.match(adminScript, /fromNotification: true/);
  assert.match(adminScript, /source !== 'scheduled_proposal'/);

  assert.match(adminScript, /markTeamNotificationsEnabled\(\)/);
  assert.match(adminScript, /notifyEnableButton\.disabled = true/);
  assert.match(adminScript, /enableTeamPushNotifications\(\{ askPermission: false, sendTest: false \}\)/);
  assert.match(adminScript, /الإشعارات مفعّلة تلقائيًا/);
  assert.doesNotMatch(adminScript, /تجديد ربط إشعارات الهاتف/);
  assert.match(adminScript, /تفعيل إشعارات الهاتف مرة واحدة/);

  const workerScript = fs.readFileSync(path.join(__dirname, '../public/firebase-messaging-sw.js'), 'utf8');
  assert.match(workerScript, /self\.registration\.showNotification/);
  assert.match(workerScript, /notificationclick/);
  assert.match(workerScript, /event\.action/);
  assert.match(workerScript, /notificationTaskId/);
  assert.match(workerScript, /notificationDecision/);
  assert.match(workerScript, /stopImmediatePropagation/);
  assert.match(workerScript, /أيوه، نفّذ/);
  assert.match(workerScript, /لا، متعملش/);

  const serverScript = fs.readFileSync(path.join(__dirname, '../server/server.js'), 'utf8');
  assert.match(serverScript, /actionTaskId:\s*taskRef\.id/);
  assert.match(serverScript, /actions:\s*proposalActions/);
  assert.match(serverScript, /proposalActionTaskId/);
  assert.match(serverScript, /category.*proposals/);

  console.log('AI Team notification tests passed: one-time activation, two proposal actions, FCM action payload, authenticated admin decision handoff, and non-actionable status notifications.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
