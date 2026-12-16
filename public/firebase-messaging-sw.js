// Register custom notification-click handling before Firebase Messaging, which may add its own listener.
self.addEventListener('notificationclick', event => {
  event.stopImmediatePropagation();
  event.notification.close();
  const notificationData = event.notification?.data || {};
  const fcmData = notificationData.FCM_MSG?.data || notificationData.data || {};
  const requested = String(notificationData.url || fcmData.url || '/ai-team-admin');
  const actionTaskId = String(notificationData.actionTaskId || fcmData.actionTaskId || '');
  const clickedAction = String(event.action || '');
  let destination = '/ai-team-admin';

  if (['approve', 'reject'].includes(clickedAction) && /^[A-Za-z0-9_-]{10,150}$/.test(actionTaskId)) {
    const query = new URLSearchParams({
      notificationTaskId: actionTaskId,
      notificationDecision: clickedAction
    });
    destination = '/ai-team-admin.html?' + query.toString();
  } else {
    try {
      const parsed = new URL(requested, self.location.origin);
      if (parsed.origin === self.location.origin) destination = parsed.pathname + parsed.search + parsed.hash;
    } catch {}
  }

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (client.url.startsWith(self.location.origin)) {
        await client.focus();
        if (typeof client.navigate === 'function') {
          await client.navigate(destination);
          return;
        }
      }
    }
    await self.clients.openWindow(destination);
  })());
});

importScripts('https://www.gstatic.com/firebasejs/12.1.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/12.1.0/firebase-messaging-compat.js');

const messagingReady = (async () => {
  const response = await fetch('/__/firebase/init.json', { cache: 'no-store' });
  if (!response.ok) throw new Error('Firebase web configuration is unavailable.');
  const firebaseConfig = await response.json();
  if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
  const messaging = firebase.messaging();
  messaging.onBackgroundMessage(payload => {
    // FCM displays notification-payload messages itself while the app is in the background.
    // Only data-only messages need a manually displayed notification here.
    if (payload.notification) return;
    const data = payload.data || {};
    const title = String(data.title || 'فريق العوامي').slice(0, 100);
    const body = String(data.body || 'يوجد تحديث جديد من فريق العوامي.').slice(0, 240);
    const url = String(data.url || '/ai-team-admin');
    const actionTaskId = String(data.actionTaskId || '');
    const hasProposalActions = data.category === 'proposals' &&
      /^[A-Za-z0-9_-]{10,150}$/.test(actionTaskId);
    return self.registration.showNotification(title, {
      body,
      tag: String(data.tag || 'elawamy-ai-team').slice(0, 100),
      icon: '/favicon.ico',
      badge: '/favicon.ico',
      ...(hasProposalActions ? {
        actions: [
          { action: 'approve', title: 'أيوه، نفّذ' },
          { action: 'reject', title: 'لا، متعملش' }
        ]
      } : {}),
      data: { url, ...(hasProposalActions ? { actionTaskId } : {}) }
    });
  });
  return true;
})();

self.addEventListener('install', event => {
  event.waitUntil(Promise.all([messagingReady, self.skipWaiting()]));
});

self.addEventListener('activate', event => {
  event.waitUntil(messagingReady.then(() => self.clients.claim()));
});
