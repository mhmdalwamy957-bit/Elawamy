function readProposalScore(task) {
  const value = Number(task?.proposal?.priorityScore?.total);
  return Number.isInteger(value) && value >= 0 && value <= 100 ? value : null;
}

function readCreatedAt(task) {
  const value = task?.createdAt;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (value && typeof value === 'object') {
    if (typeof value.toDate === 'function') {
      const date = value.toDate();
      return date instanceof Date ? date.getTime() : 0;
    }
    const seconds = Number(value.seconds ?? value._seconds);
    if (Number.isFinite(seconds)) return seconds * 1000;
  }
  return 0;
}

function isProposal(task) {
  return task?.source === 'scheduled_proposal' || readProposalScore(task) !== null;
}

function isPendingProposal(task) {
  return task?.status === 'pending_review' && isProposal(task);
}

function getPendingWaitHours(task, nowMs) {
  if (!isPendingProposal(task)) return null;
  const createdAt = readCreatedAt(task);
  if (!createdAt) return null;
  return Math.max(0, (nowMs - createdAt) / 3600000);
}

function normalizeNow(now) {
  if (now instanceof Date) return now.getTime();
  const value = Number(now);
  return Number.isFinite(value) ? value : Date.now();
}

export function sortElaWamyTeamTasks(tasks, mode = 'newest', now = Date.now()) {
  const source = Array.isArray(tasks) ? tasks : [];
  const nowMs = normalizeNow(now);
  const decorated = source.map((task, index) => ({ task, index, score: readProposalScore(task) }));
  const safeMode = ['priority_high', 'priority_low', 'waiting_longest', 'urgent_first'].includes(mode) ? mode : 'newest';

  decorated.sort((a, b) => {
    if (safeMode === 'urgent_first') {
      const aPending = isPendingProposal(a.task);
      const bPending = isPendingProposal(b.task);
      if (aPending !== bPending) return aPending ? -1 : 1;
      if (aPending && bPending) {
        const aWait = getPendingWaitHours(a.task, nowMs) ?? 0;
        const bWait = getPendingWaitHours(b.task, nowMs) ?? 0;
        const aUrgency = (a.score ?? 0) + Math.min(aWait, 48) * 0.75;
        const bUrgency = (b.score ?? 0) + Math.min(bWait, 48) * 0.75;
        if (aUrgency !== bUrgency) return bUrgency - aUrgency;
      }
    }

    if (safeMode === 'waiting_longest') {
      const aPending = isPendingProposal(a.task);
      const bPending = isPendingProposal(b.task);
      if (aPending !== bPending) return aPending ? -1 : 1;
      if (aPending && bPending) {
        const aCreated = readCreatedAt(a.task);
        const bCreated = readCreatedAt(b.task);
        if (aCreated && bCreated && aCreated !== bCreated) return aCreated - bCreated;
        if (aCreated && !bCreated) return -1;
        if (!aCreated && bCreated) return 1;
      }
    }

    if (safeMode === 'priority_high' || safeMode === 'priority_low') {
      if (a.score === null && b.score !== null) return 1;
      if (a.score !== null && b.score === null) return -1;
      if (a.score !== null && b.score !== null && a.score !== b.score) {
        return safeMode === 'priority_high' ? b.score - a.score : a.score - b.score;
      }
    }
    const dateDifference = readCreatedAt(b.task) - readCreatedAt(a.task);
    return dateDifference || a.index - b.index;
  });

  return decorated.map(item => item.task);
}

export function summarizeElaWamyTeamTasks(tasks, now = Date.now()) {
  const list = Array.isArray(tasks) ? tasks.filter(task => task && typeof task === 'object') : [];
  const nowMs = normalizeNow(now);
  const proposals = list.filter(isProposal);
  const scored = proposals
    .map(task => ({ task, score: readProposalScore(task) }))
    .filter(item => item.score !== null);
  const pending = proposals.filter(task => task.status === 'pending_review');
  const pendingScored = pending
    .map(task => ({ task, score: readProposalScore(task) }))
    .filter(item => item.score !== null)
    .sort((a, b) => b.score - a.score || readCreatedAt(b.task) - readCreatedAt(a.task));
  const pendingAges = pending
    .map(task => ({ task, waitHours: getPendingWaitHours(task, nowMs) }))
    .filter(item => item.waitHours !== null)
    .sort((a, b) => b.waitHours - a.waitHours);
  const publishedCount = list.filter(task =>
    ['deployed', 'publish_deployed'].includes(String(task.status || ''))
  ).length;

  return {
    totalTasks: list.length,
    totalProposals: proposals.length,
    pendingProposals: pending.length,
    highPriorityPending: pendingScored.filter(item => item.score >= 75).length,
    averagePriority: scored.length
      ? Math.round(scored.reduce((sum, item) => sum + item.score, 0) / scored.length)
      : null,
    publishedTasks: publishedCount,
    overduePendingProposals: pendingAges.filter(item => item.waitHours >= 24).length,
    averagePendingWaitHours: pendingAges.length
      ? Math.round(pendingAges.reduce((sum, item) => sum + item.waitHours, 0) / pendingAges.length)
      : null,
    oldestPendingProposal: pendingAges.length ? {
      id: String(pendingAges[0].task.id || ''),
      title: String(pendingAges[0].task.proposal?.title || pendingAges[0].task.task || 'اقتراح بدون عنوان'),
      waitHours: Math.round(pendingAges[0].waitHours * 10) / 10,
      createdAt: readCreatedAt(pendingAges[0].task)
    } : null,
    topPendingProposal: pendingScored.length ? {
      id: String(pendingScored[0].task.id || ''),
      title: String(pendingScored[0].task.proposal?.title || pendingScored[0].task.task || 'اقتراح بدون عنوان'),
      score: pendingScored[0].score,
      userImpact: Number(pendingScored[0].task.proposal?.priorityScore?.userImpact) || null,
      feasibility: Number(pendingScored[0].task.proposal?.priorityScore?.feasibility) || null,
      riskLevel: String(pendingScored[0].task.proposal?.riskLevel || 'غير محدد')
    } : null
  };
}


function getElaWamyCairoDayKey(timestamp) {
  if (!Number.isFinite(Number(timestamp)) || Number(timestamp) <= 0) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date(Number(timestamp)));
  const values = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  return values.year + '-' + values.month + '-' + values.day;
}

export function isElaWamyHighPriorityTeamTask(task) {
  return isPendingProposal(task) && (readProposalScore(task) ?? 0) >= 75;
}

export function isElaWamyOverdueTeamTask(task, now = Date.now()) {
  const waitHours = getPendingWaitHours(task, normalizeNow(now));
  return waitHours !== null && waitHours >= 24;
}

export function summarizeElaWamyDailyActivity(tasks, now = Date.now()) {
  const list = Array.isArray(tasks) ? tasks.filter(task => task && typeof task === 'object') : [];
  const nowMs = normalizeNow(now);
  const dateKey = getElaWamyCairoDayKey(nowMs);
  const createdToday = list.filter(task => {
    const createdAt = readCreatedAt(task);
    return createdAt > 0 && getElaWamyCairoDayKey(createdAt) === dateKey;
  });
  const proposals = list.filter(isProposal);
  const pending = proposals.filter(task => task.status === 'pending_review');
  return {
    dateKey,
    newTasks: createdToday.length,
    newProposals: createdToday.filter(isProposal).length,
    pendingProposals: pending.length,
    highPriorityPending: pending.filter(task => isElaWamyHighPriorityTeamTask(task)).length,
    overduePending: pending.filter(task => isElaWamyOverdueTeamTask(task, nowMs)).length
  };
}

function briefText(value, maxLength = 700) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, maxLength);
}

export function buildElaWamyTaskDecisionBrief(task = {}) {
  const proposal = task && typeof task.proposal === 'object' ? task.proposal : {};
  const score = readProposalScore(task);
  const statuses = {
    pending_review: 'بانتظار قرار الأدمن',
    rejected: 'مرفوض',
    deployed: 'منشور',
    publish_deployed: 'تم الدمج والنشر',
    awaiting_final_approval: 'بانتظار الموافقة النهائية',
    draft_pr_created: 'طلب مراجعة مسودة',
    final_review_checks_failed: 'فشل فحص CI',
    ai_review_changes_required: 'يحتاج مراجعة بشرية'
  };
  const sources = {
    scheduled_proposal: 'اقتراح يومي تلقائي',
    admin_request: 'طلب أدمن',
    hermes_agent: 'طلب Hermes Agent'
  };
  const lines = [
    'ملخص قرار فريق العوامي',
    'العنوان: ' + briefText(proposal.title || task.task || 'مهمة بدون عنوان', 180),
    'رقم المهمة: ' + briefText(task.id || 'غير متاح', 160),
    'المصدر: ' + (sources[String(task.source || '')] || 'مهمة فريق'),
    'الحالة: ' + (statuses[String(task.status || '')] || briefText(task.status || 'غير معروفة', 80)),
    'تاريخ الإنشاء: ' + (readCreatedAt(task) ? new Date(readCreatedAt(task)).toLocaleString('ar-EG') : 'غير متاح'),
    'الأولوية: ' + (score === null ? 'غير مقيمة' : score + '/100'),
    'مستوى المخاطر: ' + briefText(proposal.riskLevel || 'غير محدد', 60)
  ];
  const fields = [
    ['المشكلة أو الفرصة', proposal.opportunity || proposal.problem],
    ['الفائدة المتوقعة', proposal.benefit],
    ['سبب اختيار الاقتراح', proposal.whySelected],
    ['معايير القبول', proposal.acceptanceCriteria],
    ['خطة الاختبار', proposal.testPlan],
    ['الملفات المقترحة', proposal.files],
    ['ملاحظة الأدمن', task.decisionNote]
  ];
  for (const [label, value] of fields) {
    if (Array.isArray(value) && value.length) {
      lines.push(label + ': ' + value.map(item => briefText(item, 260)).join('؛ '));
    } else if (value && !Array.isArray(value)) {
      lines.push(label + ': ' + briefText(value, 700));
    }
  }
  if (Array.isArray(proposal.alternativesConsidered) && proposal.alternativesConsidered.length) {
    lines.push('البدائل التي تمت دراستها: ' + proposal.alternativesConsidered.map(item => briefText(item, 260)).join('؛ '));
  }
  if (Array.isArray(proposal.evidence) && proposal.evidence.length) {
    lines.push('الأدلة: ' + proposal.evidence.map(item => {
      const path = briefText(item?.path, 180);
      const detail = briefText(item?.detail, 260);
      return [path, detail].filter(Boolean).join(' — ');
    }).join('؛ '));
  }
  if (task.pullRequestUrl && /^https:\/\/github\.com\//i.test(String(task.pullRequestUrl))) {
    lines.push('Pull Request: ' + String(task.pullRequestUrl));
  }
  return lines.join('\n').slice(0, 8000);
}

function csvCell(value) {
  let text = String(value ?? '').replace(/\u0000/g, '');
  if (/^[\s]*[=+\-@]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

export function buildElaWamyTeamTasksCsv(tasks) {
  const headers = [
    'رقم المهمة', 'العنوان', 'المصدر', 'الحالة', 'تاريخ الإنشاء',
    'الأولوية', 'المخاطر', 'المشكلة أو الفرصة', 'الفائدة',
    'رقم Pull Request', 'رابط Pull Request'
  ];
  const rows = [headers];
  for (const task of (Array.isArray(tasks) ? tasks : [])) {
    const proposal = task?.proposal && typeof task.proposal === 'object' ? task.proposal : {};
    const createdAt = readCreatedAt(task);
    rows.push([
      task?.id,
      proposal.title || task?.task,
      task?.source,
      task?.status,
      createdAt ? new Date(createdAt).toISOString() : '',
      readProposalScore(task) ?? '',
      proposal.riskLevel,
      proposal.opportunity || proposal.problem,
      proposal.benefit,
      task?.pullRequestNumber,
      task?.pullRequestUrl
    ]);
  }
  return '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n');
}
