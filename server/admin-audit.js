const DETAIL_FIELDS = Object.freeze({
  status: value => typeof value === 'string' && /^[a-z0-9_-]{1,40}$/i.test(value) ? value : undefined,
  wasDisabled: value => typeof value === 'boolean' ? value : undefined,
  disabledFeatureCount: value => Number.isInteger(value) && value >= 0 && value <= 30 ? value : undefined,
  featured: value => typeof value === 'boolean' ? value : undefined,
  decision: value => ['approve', 'reject', 'retry'].includes(value) ? value : undefined,
  taskStatus: value => typeof value === 'string' && /^[a-z0-9_-]{1,50}$/i.test(value) ? value : undefined,
  pullRequestNumber: value => Number.isSafeInteger(value) && value > 0 && value <= 100_000_000 ? value : undefined,
  changedFileCount: value => Number.isInteger(value) && value >= 0 && value <= 100 ? value : undefined,
  publishStatus: value => ['dispatched', 'pre_dispatch_failed', 'dispatch_unknown', 'deployed', 'deployment_failed', 'verification_failed', 'outcome_unknown'].includes(value) ? value : undefined,
  errorCode: value => typeof value === 'string' && /^[A-Z0-9_]{1,64}$/.test(value) ? value : undefined
});

const ACTION_PATTERN = /^[a-z][a-z0-9_]{2,63}$/;
const TARGET_TYPES = new Set(['user', 'service', 'ai_team_task', 'platform']);

export function sanitizeElaWamyAdminAuditDetails(details = {}) {
  const source = details && typeof details === 'object' && !Array.isArray(details) ? details : {};
  const safe = {};
  for (const [key, validator] of Object.entries(DETAIL_FIELDS)) {
    if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
    const value = validator(source[key]);
    if (value !== undefined) safe[key] = value;
  }
  return safe;
}

export function buildElaWamyAdminAuditEntry({
  actorUid,
  action,
  targetType,
  targetId,
  outcome = 'success',
  details = {}
} = {}) {
  const safeActorUid = String(actorUid || '').trim();
  const safeAction = String(action || '').trim();
  const safeTargetType = String(targetType || '').trim();
  const safeTargetId = String(targetId || '').trim();
  const safeOutcome = String(outcome || '').trim();

  if (!safeActorUid || safeActorUid.length > 256) throw new Error('ADMIN_AUDIT_ACTOR_INVALID');
  if (!ACTION_PATTERN.test(safeAction)) throw new Error('ADMIN_AUDIT_ACTION_INVALID');
  if (!TARGET_TYPES.has(safeTargetType)) throw new Error('ADMIN_AUDIT_TARGET_TYPE_INVALID');
  if (!safeTargetId || safeTargetId.length > 256 || safeTargetId.includes('/') || safeTargetId.includes(String.fromCharCode(92)) || Array.from(safeTargetId).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) {
    throw new Error('ADMIN_AUDIT_TARGET_INVALID');
  }
  if (!['success', 'failed'].includes(safeOutcome)) throw new Error('ADMIN_AUDIT_OUTCOME_INVALID');

  return {
    actorUid: safeActorUid,
    action: safeAction,
    targetType: safeTargetType,
    targetId: safeTargetId,
    outcome: safeOutcome,
    details: sanitizeElaWamyAdminAuditDetails(details)
  };
}
