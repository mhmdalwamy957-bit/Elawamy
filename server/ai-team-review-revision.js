const MAX_AUTO_REVISION_ATTEMPTS = 2;

function clean(value, max = 260) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function buildElaWamyAutoRevisionPlan({
  status,
  reports,
  attempts = 0,
  maxAttempts = MAX_AUTO_REVISION_ATTEMPTS
} = {}) {
  const currentAttempts = Math.max(0, Math.floor(Number(attempts) || 0));
  const limit = Math.max(0, Math.min(3, Math.floor(Number(maxAttempts) || MAX_AUTO_REVISION_ATTEMPTS)));

  if (status !== 'changes_required') {
    return { allowed: false, reason: 'review_not_actionable', attempts: currentAttempts, maxAttempts: limit };
  }
  if (currentAttempts >= limit) {
    return { allowed: false, reason: 'max_auto_revisions_reached', attempts: currentAttempts, maxAttempts: limit };
  }

  const reviewReports = Array.isArray(reports) ? reports : [];
  if (!reviewReports.length) {
    return { allowed: false, reason: 'review_reports_missing', attempts: currentAttempts, maxAttempts: limit };
  }

  const uncertain = reviewReports.find(report =>
    String(report?.verdict || '').toUpperCase() === 'UNSURE' ||
    !['PASS', 'CHANGES_REQUIRED'].includes(String(report?.verdict || '').toUpperCase())
  );
  if (uncertain) {
    return { allowed: false, reason: 'review_contains_uncertainty', attempts: currentAttempts, maxAttempts: limit };
  }

  const allFindings = reviewReports.flatMap(report =>
    (Array.isArray(report?.findings) ? report.findings : []).map(finding => ({
      groupName: clean(report?.groupName || report?.groupId || 'مراجع الفريق', 100),
      severity: clean(finding?.severity || '').toLowerCase(),
      path: clean(finding?.path || 'مسار غير محدد', 180),
      issue: clean(finding?.issue || '', 380),
      recommendation: clean(finding?.recommendation || '', 380)
    }))
  );

  const blocking = allFindings.filter(finding =>
    ['critical', 'high'].includes(finding.severity) ||
    !['critical', 'high', 'medium', 'low', 'info'].includes(finding.severity)
  );
  if (blocking.length) {
    return {
      allowed: false,
      reason: 'high_risk_findings_need_human_review',
      attempts: currentAttempts,
      maxAttempts: limit,
      blockingFindings: blocking.length
    };
  }

  const actionable = allFindings.filter(finding =>
    ['medium', 'low'].includes(finding.severity) && (finding.issue || finding.recommendation)
  );
  const unique = [...new Map(actionable.map(finding => [
    [finding.path, finding.severity, finding.issue, finding.recommendation].join('|'),
    finding
  ])).values()].slice(0, 12);

  if (!unique.length) {
    return { allowed: false, reason: 'no_safe_actionable_findings', attempts: currentAttempts, maxAttempts: limit };
  }

  const lines = unique.map((finding, index) =>
    (index + 1) + '. [' + finding.severity + '] ' + finding.path +
    (finding.issue ? ' — الملاحظة: ' + finding.issue : '') +
    (finding.recommendation ? ' — المطلوب: ' + finding.recommendation : '')
  );
  const note = [
    'إصلاح تلقائي لملاحظات مراجعة الكود رقم ' + (currentAttempts + 1) + ' من ' + limit + '.',
    'هذه الملاحظات صادرة من مراجعة التخصصات الثمانين، ويجب إصلاحها في الكود الفعلي وليس الاكتفاء بتعديل التقرير.',
    ...lines,
    'حافظ على نطاق المهمة والملفات المسموح بها. لا تضف ميزات جانبية، ولا تعدّل قواعد Firestore أو الأسرار أو إعدادات النشر أو الدفع أو البيانات المالية.',
    'إذا كان أي إصلاح يتطلب صلاحيات أوسع أو تغييرًا حساسًا، أوقف التعديل ووضّح السبب بدل تجاوز الحماية.'
  ].join('\n').slice(0, 1900);

  return {
    allowed: true,
    reason: 'safe_findings_ready_for_auto_revision',
    attempts: currentAttempts + 1,
    maxAttempts: limit,
    findingsCount: unique.length,
    note
  };
}

export function getElaWamyMaxAutoRevisionAttempts() {
  return MAX_AUTO_REVISION_ATTEMPTS;
}
