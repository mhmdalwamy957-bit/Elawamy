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

export function sortElaWamyTeamTasks(tasks, mode = 'newest') {
  const source = Array.isArray(tasks) ? tasks : [];
  const decorated = source.map((task, index) => ({ task, index, score: readProposalScore(task) }));
  const safeMode = ['priority_high', 'priority_low', 'waiting_longest'].includes(mode) ? mode : 'newest';

  decorated.sort((a, b) => {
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
