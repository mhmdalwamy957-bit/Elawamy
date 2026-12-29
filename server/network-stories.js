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
  const units = { hours: 'ساعة', days: 'يوم', months: 'شهر' };
  if (!Number.isSafeInteger(value) || value < 1 || !units[durationUnit]) return '';
  const label = units[durationUnit];
  const plural = durationUnit === 'hours'
    ? value === 2 ? 'ساعتين' : value >= 3 && value <= 10 ? 'ساعات' : 'ساعة'
    : durationUnit === 'days'
      ? value === 2 ? 'يومين' : value >= 3 && value <= 10 ? 'أيام' : 'يوم'
      : value === 2 ? 'شهرين' : value >= 3 && value <= 10 ? 'أشهر' : 'شهر';
  return (value === 1 ? label : plural) + (durationUnit === 'months' ? ' (الشهر = 30 يومًا)' : '');
}
