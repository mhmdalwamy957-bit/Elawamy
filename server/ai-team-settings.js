const PROPOSAL_COUNTS = [5, 10];
const NOTIFICATION_TYPES = ['proposals', 'taskUpdates', 'deploymentUpdates'];
const DEFAULT_NOTIFICATIONS = Object.freeze({
  proposals: true,
  taskUpdates: true,
  deploymentUpdates: true
});

export function normalizeElaWamyAiTeamSettings(value = {}) {
  const rawCount = Number(value.proposalsPerDay ?? value.frequencyPerDay);
  // Older saved settings used 1–4 review slots. Migrate them safely to the new 5-idea default.
  const proposalsPerDay = PROPOSAL_COUNTS.includes(rawCount) ? rawCount : 5;
  const rawNotifications = value.notifications && typeof value.notifications === 'object'
    ? value.notifications
    : {};
  const notifications = Object.fromEntries(NOTIFICATION_TYPES.map(type => [
    type,
    typeof rawNotifications[type] === 'boolean' ? rawNotifications[type] : DEFAULT_NOTIFICATIONS[type]
  ]));
  return { proposalsPerDay, notifications };
}

export function validateElaWamyAiTeamSettings(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('AI_TEAM_SETTINGS_INVALID');
  }
  const rawCount = Number(value.proposalsPerDay ?? value.frequencyPerDay);
  const proposalsPerDay = PROPOSAL_COUNTS.includes(rawCount)
    ? rawCount
    : [1, 2, 3, 4].includes(rawCount) && value.proposalsPerDay === undefined
      ? 5
      : NaN;
  if (!PROPOSAL_COUNTS.includes(proposalsPerDay)) throw new Error('AI_TEAM_SETTINGS_COUNT_INVALID');
  if (!value.notifications || typeof value.notifications !== 'object' || Array.isArray(value.notifications)) {
    throw new Error('AI_TEAM_SETTINGS_NOTIFICATIONS_INVALID');
  }
  for (const type of NOTIFICATION_TYPES) {
    if (typeof value.notifications[type] !== 'boolean') {
      throw new Error('AI_TEAM_SETTINGS_NOTIFICATIONS_INVALID');
    }
  }
  return normalizeElaWamyAiTeamSettings({ proposalsPerDay, notifications: value.notifications });
}

// Ten Cairo-day slots are available. Five proposals use alternating slots for even spacing.
export function getElaWamyEnabledProposalSlots(proposalsPerDay) {
  const count = Number(proposalsPerDay);
  if (count === 10) return Array.from({ length: 10 }, (_, index) => index);
  return [0, 2, 4, 6, 8];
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
