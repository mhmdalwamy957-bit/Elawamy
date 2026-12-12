'use strict';

const assert = require('node:assert/strict');

(async () => {
  const {
    buildElaWamyAutoRevisionPlan,
    getElaWamyMaxAutoRevisionAttempts
  } = await import('../server/ai-team-review-revision.js');

  const safeReports = [
    {
      groupId: 'frontend',
      groupName: 'مراجعة الواجهة',
      verdict: 'CHANGES_REQUIRED',
      findings: [
        { severity: 'low', path: 'public/js/admin-v6.js', issue: 'رسالة النجاح لا توضح ما تم نسخه.', recommendation: 'أضف رسالة نجاح واضحة.' },
        { severity: 'medium', path: 'public/js/admin-v6.js', issue: 'لا يوجد منع للنقر المتكرر أثناء النسخ.', recommendation: 'عطّل الزر مؤقتًا أثناء العملية.' }
      ]
    },
    {
      groupId: 'security',
      groupName: 'مراجعة الأمان',
      verdict: 'PASS',
      findings: []
    }
  ];
  const plan = buildElaWamyAutoRevisionPlan({ status: 'changes_required', reports: safeReports, attempts: 0 });
  assert.equal(plan.allowed, true);
  assert.equal(plan.attempts, 1);
  assert.equal(plan.maxAttempts, 2);
  assert.equal(plan.findingsCount, 2);
  assert.match(plan.note, /admin-v6\.js/);
  assert.match(plan.note, /المطلوب/);
  assert.equal(getElaWamyMaxAutoRevisionAttempts(), 2);

  assert.equal(
    buildElaWamyAutoRevisionPlan({ status: 'passed', reports: safeReports }).reason,
    'review_not_actionable'
  );
  assert.equal(
    buildElaWamyAutoRevisionPlan({ status: 'changes_required', reports: safeReports, attempts: 2 }).reason,
    'max_auto_revisions_reached'
  );
  assert.equal(
    buildElaWamyAutoRevisionPlan({
      status: 'changes_required',
      reports: [{ verdict: 'UNSURE', findings: [{ severity: 'low', issue: 'uncertain' }] }]
    }).reason,
    'review_contains_uncertainty'
  );
  assert.equal(
    buildElaWamyAutoRevisionPlan({
      status: 'changes_required',
      reports: [{ verdict: 'CHANGES_REQUIRED', findings: [{ severity: 'high', issue: 'critical authorization issue' }] }]
    }).reason,
    'high_risk_findings_need_human_review'
  );
  assert.equal(
    buildElaWamyAutoRevisionPlan({
      status: 'changes_required',
      reports: [{ verdict: 'CHANGES_REQUIRED', findings: [{ severity: 'info', issue: 'FYI only' }] }]
    }).reason,
    'no_safe_actionable_findings'
  );
  assert.equal(
    buildElaWamyAutoRevisionPlan({ status: 'changes_required', reports: [] }).reason,
    'review_reports_missing'
  );

  console.log('AI Team autonomous review-repair tests passed: safe low/medium remediation, uncertainty and high-risk stops, and two-attempt limit.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
