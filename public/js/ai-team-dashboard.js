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

export function sortElaWamyTeamTasks(tasks, mode = 'newest') {
  const source = Array.isArray(tasks) ? tasks : [];
  const decorated = source.map((task, index) => ({ task, index, score: readProposalScore(task) }));
  const safeMode = ['priority_high', 'priority_low'].includes(mode) ? mode : 'newest';

  decorated.sort((a, b) => {
    if (safeMode !== 'newest') {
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

export function summarizeElaWamyTeamTasks(tasks) {
  const list = Array.isArray(tasks) ? tasks.filter(task => task && typeof task === 'object') : [];
  const proposals = list.filter(isProposal);
  const scored = proposals
    .map(task => ({ task, score: readProposalScore(task) }))
    .filter(item => item.score !== null);
  const pending = proposals.filter(task => task.status === 'pending_review');
  const pendingScored = pending
    .map(task => ({ task, score: readProposalScore(task) }))
    .filter(item => item.score !== null)
    .sort((a, b) => b.score - a.score || readCreatedAt(b.task) - readCreatedAt(a.task));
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
