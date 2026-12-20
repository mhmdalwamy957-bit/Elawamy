'use strict';

const assert = require('node:assert/strict');

(async () => {
  const {
    sortElaWamyTeamTasks,
    summarizeElaWamyTeamTasks
  } = await import('../public/js/ai-team-dashboard.js');

  const recentLow = {
    id: 'proposal-low',
    source: 'scheduled_proposal',
    status: 'pending_review',
    createdAt: '2026-12-20T10:00:00.000Z',
    proposal: {
      title: 'اقتراح بتقييم متوسط',
      riskLevel: 'low',
      priorityScore: { total: 62, userImpact: 3, feasibility: 4 }
    }
  };
  const olderHigh = {
    id: 'proposal-high',
    source: 'scheduled_proposal',
    status: 'pending_review',
    createdAt: '2026-12-19T10:00:00.000Z',
    proposal: {
      title: 'اقتراح عالي القيمة',
      riskLevel: 'low',
      priorityScore: { total: 88, userImpact: 5, feasibility: 4 }
    }
  };
  const published = {
    id: 'proposal-done',
    source: 'scheduled_proposal',
    status: 'publish_deployed',
    createdAt: { seconds: 1797580000 },
    proposal: {
      title: 'اقتراح منشور',
      priorityScore: { total: 92, userImpact: 5, feasibility: 5 }
    }
  };
  const ordinaryTask = {
    id: 'task-ordinary',
    source: 'admin_request',
    status: 'pending_review',
    createdAt: '2026-12-20T11:00:00.000Z',
    task: 'مهمة أدمن عادية'
  };
  const tasks = [recentLow, ordinaryTask, olderHigh, published];

  assert.deepEqual(
    sortElaWamyTeamTasks(tasks, 'priority_high').map(task => task.id),
    ['proposal-done', 'proposal-high', 'proposal-low', 'task-ordinary']
  );
  assert.deepEqual(
    sortElaWamyTeamTasks(tasks, 'priority_low').map(task => task.id),
    ['proposal-low', 'proposal-high', 'proposal-done', 'task-ordinary']
  );
  assert.deepEqual(
    sortElaWamyTeamTasks(tasks, 'newest').map(task => task.id),
    ['task-ordinary', 'proposal-low', 'proposal-high', 'proposal-done']
  );
  assert.deepEqual(sortElaWamyTeamTasks(tasks, 'unknown'), sortElaWamyTeamTasks(tasks, 'newest'));
  assert.deepEqual(tasks.map(task => task.id), ['proposal-low', 'task-ordinary', 'proposal-high', 'proposal-done']);

  const summary = summarizeElaWamyTeamTasks(tasks);
  assert.equal(summary.totalTasks, 4);
  assert.equal(summary.totalProposals, 3);
  assert.equal(summary.pendingProposals, 2);
  assert.equal(summary.highPriorityPending, 1);
  assert.equal(summary.averagePriority, 81);
  assert.equal(summary.publishedTasks, 1);
  assert.deepEqual(summary.topPendingProposal, {
    id: 'proposal-high',
    title: 'اقتراح عالي القيمة',
    score: 88,
    userImpact: 5,
    feasibility: 4,
    riskLevel: 'low'
  });

  assert.equal(summarizeElaWamyTeamTasks([]).averagePriority, null);
  assert.equal(summarizeElaWamyTeamTasks([]).topPendingProposal, null);
  assert.equal(summarizeElaWamyTeamTasks(null).totalTasks, 0);
  assert.deepEqual(sortElaWamyTeamTasks(null), []);

  console.log('AI Team priority center tests passed: sorting, weighted priority summaries, pending recommendation, and empty/invalid inputs.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
