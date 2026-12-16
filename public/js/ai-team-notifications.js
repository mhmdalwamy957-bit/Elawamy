export function getElaWamyProposalNotificationActions(taskId) {
  const safeTaskId = String(taskId || '');
  if (!/^[A-Za-z0-9_-]{10,150}$/.test(safeTaskId)) return [];
  return [
    { action: 'approve', title: 'أيوه، نفّذ' },
    { action: 'reject', title: 'لا، متعملش' }
  ];
}

export async function showElaWamySystemNotification({
  serviceWorkerContainer,
  permission,
  title,
  body,
  tag = 'elawamy-ai-team',
  url = '/ai-team-admin',
  actionTaskId = ''
} = {}) {
  if (permission !== 'granted') {
    return { shown: false, reason: 'NOTIFICATION_PERMISSION_NOT_GRANTED' };
  }
  if (!serviceWorkerContainer || !serviceWorkerContainer.ready) {
    throw new Error('SERVICE_WORKER_NOT_READY');
  }

  const registration = await serviceWorkerContainer.ready;
  if (!registration || typeof registration.showNotification !== 'function') {
    throw new Error('SERVICE_WORKER_NOTIFICATION_UNAVAILABLE');
  }

  const requestedUrl = String(url || '/ai-team-admin');
  const safeUrl = requestedUrl.startsWith('/') && !requestedUrl.startsWith('//')
    ? requestedUrl
    : '/ai-team-admin';
  const safeTaskId = String(actionTaskId || '');
  const actions = getElaWamyProposalNotificationActions(safeTaskId);

  await registration.showNotification(
    String(title || 'فريق العوامي').slice(0, 100),
    {
      body: String(body || 'يوجد تحديث جديد من فريق العوامي.').slice(0, 240),
      tag: String(tag || (safeTaskId ? 'elawamy-proposal-' + safeTaskId : 'elawamy-ai-team')).slice(0, 100),
      icon: '/favicon.ico',
      badge: '/favicon.ico',
      ...(actions.length ? { actions } : {}),
      data: {
        url: safeUrl,
        ...(actions.length ? { actionTaskId: safeTaskId } : {})
      }
    }
  );

  return { shown: true, actions: actions.length };
}
