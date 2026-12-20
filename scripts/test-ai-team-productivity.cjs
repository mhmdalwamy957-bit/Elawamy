'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const {
    sortElaWamyTeamTasks,
    summarizeElaWamyDailyActivity,
    isElaWamyHighPriorityTeamTask,
    isElaWamyOverdueTeamTask,
    buildElaWamyTaskDecisionBrief,
    buildElaWamyTeamTasksCsv
  } = await import('../public/js/ai-team-dashboard.js');

  const now = Date.parse('2026-12-20T12:00:00.000Z');
  const oldProposal = {
    id: 'proposal-old',
    source: 'scheduled_proposal',
    status: 'pending_review',
    createdAt: '2026-12-18T12:00:00.000Z',
    proposal: {
      title: '=HYPERLINK("https://example.com","عرض")',
      opportunity: 'تأخر وصول إشعار الاقتراح إلى لوحة الأدمن.',
      benefit: 'تسريع مراجعة الاقتراحات المهمة.',
      whySelected: 'ظهر التأخير في متابعة الإشعارات وحالة المهام.',
      riskLevel: 'low',
      acceptanceCriteria: ['يصل إشعار واحد لكل اقتراح', 'لا يتكرر القرار'],
      testPlan: ['اختبار تكرار الإشعار', 'اختبار فتح رابط القرار'],
      priorityScore: { total: 70, userImpact: 4, feasibility: 4 }
    }
  };
  const recentHigh = {
    id: 'proposal-new',
    source: 'scheduled_proposal',
    status: 'pending_review',
    createdAt: '2026-12-20T11:30:00.000Z',
    proposal: {
      title: 'تحسين ملخص الإشعارات',
      opportunity: 'المستخدم يحتاج إلى رؤية سياق الاقتراح بسرعة.',
      benefit: 'يسهل اتخاذ القرار من الهاتف.',
      riskLevel: 'low',
      priorityScore: { total: 91, userImpact: 5, feasibility: 5 }
    }
  };
  const ordinaryToday = {
    id: 'task-today',
    source: 'admin_request',
    status: 'pending_review',
    createdAt: '2026-12-19T23:30:00.000Z',
    task: 'مراجعة دعم الهاتف'
  };
  const tasks = [recentHigh, oldProposal, ordinaryToday];

  assert.equal(isElaWamyHighPriorityTeamTask(recentHigh), true);
  assert.equal(isElaWamyHighPriorityTeamTask(oldProposal), false);
  assert.equal(isElaWamyOverdueTeamTask(oldProposal, now), true);
  assert.equal(isElaWamyOverdueTeamTask(recentHigh, now), false);
  assert.deepEqual(
    sortElaWamyTeamTasks(tasks, 'urgent_first', now).map(task => task.id),
    ['proposal-old', 'proposal-new', 'task-today']
  );

  const daily = summarizeElaWamyDailyActivity(tasks, now);
  assert.equal(daily.dateKey, '2026-12-20');
  assert.equal(daily.newTasks, 2);
  assert.equal(daily.newProposals, 1);
  assert.equal(daily.pendingProposals, 2);
  assert.equal(daily.highPriorityPending, 1);
  assert.equal(daily.overduePending, 1);

  const brief = buildElaWamyTaskDecisionBrief(oldProposal);
  assert.match(brief, /ملخص قرار فريق العوامي/);
  assert.match(brief, /معايير القبول/);
  assert.match(brief, /خطة الاختبار/);
  assert.match(brief, /تأخر وصول إشعار الاقتراح/);

  const csv = buildElaWamyTeamTasksCsv([oldProposal]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /'=HYPERLINK/);
  assert.ok(csv.includes('""https://example.com""'));
  assert.match(csv, /رقم Pull Request/);

  const admin = fs.readFileSync(path.join(__dirname, '../public/js/ai-team-admin.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '../public/ai-team-admin.html'), 'utf8');
  assert.match(admin, /data-team-quick-view/);
  assert.match(admin, /buildElaWamyTaskDecisionBrief\(task\)/);
  assert.match(admin, /buildElaWamyTeamTasksCsv\(filtered\)/);
  assert.match(html, /id="teamDailyDigestPanel"/);
  assert.match(html, /data-team-quick-view="overdue"/);
  assert.match(html, /id="teamExportTasksButton"/);
  assert.match(html, /value="urgent_first"/);

  console.log('AI Team productivity tests passed: urgent sorting, Cairo daily digest, decision brief, safe CSV export, and admin controls.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
