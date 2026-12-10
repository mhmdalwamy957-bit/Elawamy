const FREQUENCIES = [1, 2, 3, 4];
const NOTIFICATION_TYPES = ['proposals', 'taskUpdates', 'deploymentUpdates'];
const DEFAULT_NOTIFICATIONS = Object.freeze({
  proposals: true,
  taskUpdates: true,
  deploymentUpdates: true
});

export function normalizeElaWamyAiTeamSettings(value = {}) {
  const rawFrequency = Number(value.frequencyPerDay);
  const frequencyPerDay = FREQUENCIES.includes(rawFrequency) ? rawFrequency : 1;
  const rawNotifications = value.notifications && typeof value.notifications === 'object'
    ? value.notifications
    : {};
  const notifications = Object.fromEntries(NOTIFICATION_TYPES.map(type => [
    type,
    typeof rawNotifications[type] === 'boolean' ? rawNotifications[type] : DEFAULT_NOTIFICATIONS[type]
  ]));
  return { frequencyPerDay, notifications };
}

export function validateElaWamyAiTeamSettings(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('AI_TEAM_SETTINGS_INVALID');
  }
  const frequencyPerDay = Number(value.frequencyPerDay);
  if (!FREQUENCIES.includes(frequencyPerDay)) throw new Error('AI_TEAM_SETTINGS_FREQUENCY_INVALID');
  if (!value.notifications || typeof value.notifications !== 'object' || Array.isArray(value.notifications)) {
    throw new Error('AI_TEAM_SETTINGS_NOTIFICATIONS_INVALID');
  }
  for (const type of NOTIFICATION_TYPES) {
    if (typeof value.notifications[type] !== 'boolean') {
      throw new Error('AI_TEAM_SETTINGS_NOTIFICATIONS_INVALID');
    }
  }
  return normalizeElaWamyAiTeamSettings({ frequencyPerDay, notifications: value.notifications });
}

// GitHub Actions calls four Cairo-friendly daily slots. Two runs are spaced across the day.
export function getElaWamyEnabledProposalSlots(frequencyPerDay) {
  const slotsByFrequency = {
    1: [0],
    2: [0, 2],
    3: [0, 1, 2],
    4: [0, 1, 2, 3]
  };
  const count = Number(frequencyPerDay);
  return [...(slotsByFrequency[count] || slotsByFrequency[1])];
}

export function getElaWamyCairoDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  return values.year + '-' + values.month + '-' + values.day;
}

export function isElaWamyAiTeamNotificationEnabled(settings, category) {
  if (category === 'test') return true;
  if (!NOTIFICATION_TYPES.includes(category)) return true;
  const normalized = normalizeElaWamyAiTeamSettings(settings || {});
  return normalized.notifications[category] === true;
}
