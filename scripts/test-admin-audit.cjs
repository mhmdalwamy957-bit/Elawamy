'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const {
    buildElaWamyAdminAuditEntry,
    sanitizeElaWamyAdminAuditDetails
  } = await import('../server/admin-audit.js');

  const entry = buildElaWamyAdminAuditEntry({
    actorUid: 'admin-uid',
    action: 'ai_task_final_approval_dispatched',
    targetType: 'ai_team_task',
    targetId: 'scheduled_2026-12-21_slot-1',
    details: {
      pullRequestNumber: 92,
      changedFileCount: 3,
      status: 'publish_dispatched',
      email: 'private@example.invalid',
      accessToken: 'must-not-be-kept',
      message: 'private text must not be kept',
      headSha: 'must-not-be-kept'
    }
  });

  assert.deepEqual(entry, {
    actorUid: 'admin-uid',
    action: 'ai_task_final_approval_dispatched',
    targetType: 'ai_team_task',
    targetId: 'scheduled_2026-12-21_slot-1',
    outcome: 'success',
    details: {
      status: 'publish_dispatched',
      pullRequestNumber: 92,
      changedFileCount: 3
    }
  });

  assert.deepEqual(sanitizeElaWamyAdminAuditDetails({
    wasDisabled: true,
    disabledFeatureCount: 3,
    featured: false,
    decision: 'approve',
    taskStatus: 'draft_pr_created',
    publishStatus: 'dispatched',
    errorCode: 'AI_PROVIDER_HTTP_429',
    notes: 'do not persist',
    phone: '+201000000000',
    token: 'do not persist',
    body: 'do not persist'
  }), {
    wasDisabled: true,
    disabledFeatureCount: 3,
    featured: false,
    decision: 'approve',
    taskStatus: 'draft_pr_created',
    publishStatus: 'dispatched',
    errorCode: 'AI_PROVIDER_HTTP_429'
  });

  assert.throws(() => buildElaWamyAdminAuditEntry({ actorUid: '', action: 'x', targetType: 'user', targetId: 'u' }), /ADMIN_AUDIT_ACTOR_INVALID/);
  assert.throws(() => buildElaWamyAdminAuditEntry({ actorUid: 'a', action: 'Admin Task', targetType: 'user', targetId: 'u' }), /ADMIN_AUDIT_ACTION_INVALID/);
  assert.throws(() => buildElaWamyAdminAuditEntry({ actorUid: 'a', action: 'valid_action', targetType: 'unknown', targetId: 'u' }), /ADMIN_AUDIT_TARGET_TYPE_INVALID/);
  assert.throws(() => buildElaWamyAdminAuditEntry({ actorUid: 'a', action: 'valid_action', targetType: 'user', targetId: 'u/../x' }), /ADMIN_AUDIT_TARGET_INVALID/);
  assert.throws(() => buildElaWamyAdminAuditEntry({ actorUid: 'a', action: 'valid_action', targetType: 'user', targetId: 'u', outcome: 'unknown' }), /ADMIN_AUDIT_OUTCOME_INVALID/);

  const serverSource = fs.readFileSync(path.join(__dirname, '../server/server.js'), 'utf8');
  const rulesSource = fs.readFileSync(path.join(__dirname, '../firestore.rules'), 'utf8');
  const adminHtml = fs.readFileSync(path.join(__dirname, '../public/ai-team-admin.html'), 'utf8');
  const adminUi = fs.readFileSync(path.join(__dirname, '../public/js/ai-team-admin.js'), 'utf8');

  const auditRouteStart = serverSource.indexOf("app.get('/api/admin/audit-logs'");
  assert.notEqual(auditRouteStart, -1, 'admin-only audit read route must exist');
  const auditRoute = serverSource.slice(auditRouteStart, serverSource.indexOf("\\napp.", auditRouteStart + 10));
  assert.match(auditRoute, /requireFirebaseUser/);
  assert.match(auditRoute, /req\.user\.admin !== true/);
  assert.match(auditRoute, /orderBy\('createdAt', 'desc'\)/);
  assert.match(rulesSource, /match \/adminUserAccessLogs\/\{logId\}[\s\S]*?allow read, create, update, delete: if false;/);
  assert.match(adminHtml, /id="teamAuditPanel"/);
  assert.match(adminUi, /apiRequest\('\/api\/admin\/audit-logs\?limit=50'\)/);
  assert.match(adminUi, /title\.textContent = TEAM_AUDIT_ACTION_LABELS/);

  console.log('Admin audit tests passed: schema validation, allowlisted redaction, admin-only API, server-only Firestore rules, and safe dashboard rendering.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
