export const NETWORK_STORY_DURATION_LIMITS = Object.freeze({
  hours: Object.freeze({ min: 1, max: 24, hoursPerUnit: 1 }),
  days: Object.freeze({ min: 1, max: 30, hoursPerUnit: 24 }),
  months: Object.freeze({ min: 1, max: 12, hoursPerUnit: 24 * 30 })
});

export const NETWORK_STORY_BACKGROUNDS = Object.freeze([
  'emerald',
  'ocean',
  'sunset',
  'violet',
  'rose',
  'midnight'
]);

export function normalizeNetworkStory(input = {}) {
  const text = String(input.text ?? '').trim();
  const durationUnit = String(input.durationUnit ?? '');
  const durationValue = Number(input.durationValue);
  const rule = NETWORK_STORY_DURATION_LIMITS[durationUnit];

  if (!text || text.length > 500 || !rule
    || !Number.isSafeInteger(durationValue)
    || durationValue < rule.min || durationValue > rule.max) {
    return null;
  }

  const background = NETWORK_STORY_BACKGROUNDS.includes(input.background)
    ? input.background
    : 'emerald';

  return {
    text,
    durationUnit,
    durationValue,
    durationHours: durationValue * rule.hoursPerUnit,
    background
  };
}

export function networkStoryExpiryMs(durationHours, nowMs = Date.now()) {
  const hours = Number(durationHours);
  const now = Number(nowMs);
  if (!Number.isSafeInteger(hours) || hours < 1 || hours > 24 * 30 * 12
    || !Number.isFinite(now) || now < 0) {
    throw new Error('INVALID_NETWORK_STORY_DURATION');
  }
  return now + hours * 60 * 60 * 1000;
}

export function networkStoryDurationLabel(durationUnit, durationValue) {
  const value = Number(durationValue);
  if (!Number.isSafeInteger(value) || value < 1 || !NETWORK_STORY_DURATION_LIMITS[durationUnit]) return '';
  let label = '';
  if (durationUnit === 'hours') label = value === 1 ? 'ساعة واحدة' : value === 2 ? 'ساعتين' : value >= 3 && value <= 10 ? value + ' ساعات' : value + ' ساعة';
  if (durationUnit === 'days') label = value === 1 ? 'يوم واحد' : value === 2 ? 'يومين' : value >= 3 && value <= 10 ? value + ' أيام' : value + ' يومًا';
  if (durationUnit === 'months') label = value === 1 ? 'شهر واحد' : value === 2 ? 'شهرين' : value >= 3 && value <= 10 ? value + ' أشهر' : value + ' شهرًا';
  return label + (durationUnit === 'months' ? ' (الشهر = 30 يومًا)' : '');
}

export async function cleanupExpiredNetworkStories(db, limit = 250) {
  const boundedLimit = Number.isSafeInteger(limit) ? Math.min(500, Math.max(1, limit)) : 250;
  const expired = await db.collection('networkStories')
    .where('expiresAt', '<=', new Date())
    .limit(boundedLimit)
    .get();

  if (!expired.size) return 0;
  const batch = db.batch();
  expired.docs.forEach(snapshot => batch.delete(snapshot.ref));
  await batch.commit();
  return expired.size;
}
