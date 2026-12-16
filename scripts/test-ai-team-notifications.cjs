'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const { showElaWamySystemNotification } = await import('../public/js/ai-team-notifications.js');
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
    body: 'راجع التحديث المقترح.',
    tag: 'proposal-123',
    url: '/ai-team-admin'
  });

  assert.deepEqual(result, { shown: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].title, 'اقتراح جديد من فريق العوامي');
  assert.equal(calls[0].options.body, 'راجع التحديث المقترح.');
  assert.equal(calls[0].options.tag, 'proposal-123');
  assert.equal(calls[0].options.data.url, '/ai-team-admin');
  assert.equal(calls[0].options.icon, '/favicon.ico');

  const denied = await showElaWamySystemNotification({
    serviceWorkerContainer: { ready: Promise.resolve(registration) },
    permission: 'denied',
    title: 'لا يجب أن يظهر'
  });
  assert.deepEqual(denied, { shown: false, reason: 'NOTIFICATION_PERMISSION_NOT_GRANTED' });
  assert.equal(calls.length, 1, 'Denied permission must not call showNotification.');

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

  assert.match(adminScript, /markTeamNotificationsEnabled\(\)/);
  assert.match(adminScript, /notifyEnableButton\.disabled = true/);
  assert.match(adminScript, /enableTeamPushNotifications\(\{ askPermission: false, sendTest: false \}\)/);
  assert.match(adminScript, /الإشعارات مفعّلة تلقائيًا/);
  assert.doesNotMatch(adminScript, /تجديد ربط إشعارات الهاتف/);
  assert.match(adminScript, /تفعيل إشعارات الهاتف مرة واحدة/);

  const workerScript = fs.readFileSync(path.join(__dirname, '../public/firebase-messaging-sw.js'), 'utf8');
  assert.match(workerScript, /self\.registration\.showNotification/);
  assert.match(workerScript, /notificationclick/);

  console.log('AI Team notification tests passed: Android service-worker display, permission guard, failure handling, click routing, and one-time activation with automatic renewal.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
