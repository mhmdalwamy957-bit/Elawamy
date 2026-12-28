const ONLINE_WINDOW_MS = 100000;

export function networkTimestampMs(value) {
  if (value && typeof value.toMillis === 'function') return value.toMillis();
  if (value instanceof Date) return value.getTime();
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

export function isNetworkMemberOnline(member, now = Date.now()) {
  const seenAt = networkTimestampMs(member?.lastSeen);
  return seenAt > 0 && now >= seenAt - 30000 && now - seenAt <= ONLINE_WINDOW_MS;
}

export function normalizeNetworkSearch(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase('ar')
    .replace(/[\\u064B-\\u065F\\u0670\\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .trim();
}

export function filterNetworkMembers(members, { search = '', onlineOnly = false, now = Date.now() } = {}) {
  const needle = normalizeNetworkSearch(search);
  return [...(Array.isArray(members) ? members : [])]
    .filter(member => {
      if (!needle) return true;
      const searchable = normalizeNetworkSearch(
        String(member?.displayName || '') + ' ' + String(member?.bio || '')
      );
      return searchable.includes(needle);
    })
    .filter(member => !onlineOnly || isNetworkMemberOnline(member, now))
    .sort((a, b) =>
      Number(isNetworkMemberOnline(b, now)) - Number(isNetworkMemberOnline(a, now))
      || networkTimestampMs(b?.lastSeen) - networkTimestampMs(a?.lastSeen)
    );
}

export function networkPresenceLabel(member, now = Date.now()) {
  const seenAt = networkTimestampMs(member?.lastSeen);
  if (!seenAt) return 'لم يتصل بعد';
  const age = Math.max(0, now - seenAt);
  if (isNetworkMemberOnline(member, now)) return 'متصل الآن';
  if (age < 3600000) return 'آخر ظهور منذ ' + Math.max(1, Math.floor(age / 60000)) + ' دقيقة';
  if (age < 86400000) return 'آخر ظهور منذ ' + Math.floor(age / 3600000) + ' ساعة';
  return 'آخر ظهور ' + new Date(seenAt).toLocaleDateString('ar-EG');
}

export function escapeNetworkText(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));
}
