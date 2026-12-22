const SERVICE_DRAFT_VERSION = 1;
const SERVICE_DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const SERVICE_DRAFT_MAX_SERIALIZED_CHARS = 60_000;

function getServiceDraftStorage(storage) {
  const target = storage || globalThis.localStorage;
  if (!target || typeof target.getItem !== 'function' ||
      typeof target.setItem !== 'function' || typeof target.removeItem !== 'function') {
    throw new Error('SERVICE_DRAFT_STORAGE_UNAVAILABLE');
  }
  return target;
}

function getServiceDraftKey(uid) {
  const userId = String(uid || '').trim();
  if (!userId || userId.length > 256) throw new Error('SERVICE_DRAFT_USER_INVALID');
  return 'elawamy:service-draft:v1:' + encodeURIComponent(userId);
}

export function saveElaWamyServiceDraft({ uid, payload, storage, now = Date.now } = {}) {
  const target = getServiceDraftStorage(storage);
  const key = getServiceDraftKey(uid);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('SERVICE_DRAFT_PAYLOAD_INVALID');
  }

  const savedAt = Number(now());
  if (!Number.isFinite(savedAt) || savedAt <= 0) throw new Error('SERVICE_DRAFT_CLOCK_INVALID');
  const record = {
    version: SERVICE_DRAFT_VERSION,
    uid: String(uid).trim(),
    savedAt,
    expiresAt: savedAt + SERVICE_DRAFT_MAX_AGE_MS,
    payload
  };
  const serialized = JSON.stringify(record);
  // Keep well below common localStorage quotas and avoid saving unusually large data.
  if (serialized.length > SERVICE_DRAFT_MAX_SERIALIZED_CHARS) {
    throw new Error('SERVICE_DRAFT_TOO_LARGE');
  }

  target.setItem(key, serialized);
  return { savedAt, expiresAt: record.expiresAt };
}

export function loadElaWamyServiceDraft({ uid, storage, now = Date.now } = {}) {
  const target = getServiceDraftStorage(storage);
  const key = getServiceDraftKey(uid);
  const serialized = target.getItem(key);
  if (!serialized) return null;

  let record;
  try {
    record = JSON.parse(serialized);
  } catch {
    target.removeItem(key);
    return null;
  }

  const currentTime = Number(now());
  const valid = record?.version === SERVICE_DRAFT_VERSION &&
    record?.uid === String(uid).trim() &&
    Number.isFinite(Number(record?.savedAt)) &&
    Number.isFinite(Number(record?.expiresAt)) &&
    record?.payload && typeof record.payload === 'object' &&
    !Array.isArray(record.payload);

  if (!valid || !Number.isFinite(currentTime) || Number(record.expiresAt) <= currentTime ||
      Number(record.savedAt) > currentTime + 5 * 60_000 ||
      Number(record.expiresAt) - Number(record.savedAt) > SERVICE_DRAFT_MAX_AGE_MS) {
    target.removeItem(key);
    return null;
  }

  return {
    payload: record.payload,
    savedAt: Number(record.savedAt),
    expiresAt: Number(record.expiresAt)
  };
}

export function clearElaWamyServiceDraft({ uid, storage } = {}) {
  const target = getServiceDraftStorage(storage);
  target.removeItem(getServiceDraftKey(uid));
  return true;
}

export function getElaWamyServiceDraftMaxAgeMs() {
  return SERVICE_DRAFT_MAX_AGE_MS;
}
