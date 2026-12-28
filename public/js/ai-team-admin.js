import { app, auth, onAuthStateChanged, getIdToken } from './firebase.js';
import { showElaWamySystemNotification } from './ai-team-notifications.js';
import { sortElaWamyTeamTasks, summarizeElaWamyTeamTasks, summarizeElaWamyDailyActivity, buildElaWamyTaskDecisionBrief, buildElaWamyTeamTasksCsv } from './ai-team-dashboard.js';

const API_BASE = 'https://elawamy-file-server.vercel.app';
const authStatus = document.getElementById('teamAuthStatus');
const githubStatus = document.getElementById('teamGithubStatus');
const form = document.getElementById('teamTaskForm');
const taskInput = document.getElementById('teamTaskInput');
const runButton = document.getElementById('teamRunButton');
const refreshButton = document.getElementById('teamRefreshButton');
const tasksList = document.getElementById('teamTasksList');
const newResult = document.getElementById('teamNewResult');
const providerStatus = document.getElementById('teamProviderStatus');
const notifyEnableButton = document.getElementById('teamNotifyEnable');
const notificationStatus = document.getElementById('teamNotificationStatus');
const notificationFeed = document.getElementById('teamNotificationFeed');
const userSearchInput = document.getElementById('teamUserSearch');
const userSearchButton = document.getElementById('teamUserSearchButton');
const accountsStatus = document.getElementById('teamAccountsStatus');
const accountsList = document.getElementById('teamAccountsList');
const accountDetails = document.getElementById('teamAccountDetails');
const teamAuditStatus = document.getElementById('teamAuditStatus');
const teamAuditList = document.getElementById('teamAuditList');
const teamAuditRefreshButton = document.getElementById('teamAuditRefreshButton');
const teamGrowthStatus = document.getElementById('teamGrowthStatus');
const teamGrowthGrid = document.getElementById('teamGrowthGrid');
const teamGrowthRefresh = document.getElementById('teamGrowthRefresh');
const teamHealthStatus = document.getElementById('teamHealthStatus');
const teamHealthGrid = document.getElementById('teamHealthGrid');
const teamHealthRefreshButton = document.getElementById('teamHealthRefreshButton');
const tasksLastUpdated = document.getElementById('teamTasksLastUpdated');
const proposalFrequencySelect = document.getElementById('teamProposalFrequency');
const settingsSaveButton = document.getElementById('teamSettingsSave');
const settingsStatus = document.getElementById('teamSettingsStatus');
const proposalNowButton = document.getElementById('teamProposalRunNow');
const proposalNowStatus = document.getElementById('teamProposalNowStatus');
const teamTaskSearchInput = document.getElementById('teamTaskSearchInput');
const teamTaskStatusFilter = document.getElementById('teamTaskStatusFilter');
const teamTaskSourceFilter = document.getElementById('teamTaskSourceFilter');
const teamTaskSortSelect = document.getElementById('teamTaskSortSelect');
const teamInsightsPanel = document.getElementById('teamInsightsPanel');
const teamDailyDigestPanel = document.getElementById('teamDailyDigestPanel');
const teamExportTasksButton = document.getElementById('teamExportTasksButton');
const teamQuickViewButtons = [...document.querySelectorAll('[data-team-quick-view]')];
if (teamTaskSortSelect && ![...teamTaskSortSelect.options].some(option => option.value === 'waiting_longest')) {
  const waitingOption = document.createElement('option');
  waitingOption.value = 'waiting_longest';
  waitingOption.textContent = 'الأكثر انتظارًا أولًا';
  teamTaskSortSelect.appendChild(waitingOption);
}
let allTeamTasks = [];

const teamAiInsightsButton = document.getElementById('teamAiInsightsButton');
const teamAiInsightsResult = document.getElementById('teamAiInsightsResult');

if (teamAiInsightsButton && teamAiInsightsResult) {
  teamAiInsightsButton.addEventListener('click', () => {
    teamAiInsightsButton.disabled = true;
    teamAiInsightsResult.classList.remove('team-hidden');
    teamAiInsightsResult.textContent = 'جاري تحليل مهام واقتراحات فريق الذكاء الاصطناعي...';
    window.setTimeout(() => {
      try {
        const total = allTeamTasks.length;
        const pending = allTeamTasks.filter(t => t.status === 'pending_review').length;
        const approved = allTeamTasks.filter(t => t.status === 'approved').length;
        const deployed = allTeamTasks.filter(t => /^publish_|deployed/i.test(t.status)).length;
        const proposals = allTeamTasks.filter(t => t.source === 'scheduled_proposal').length;
        
        const healthScore = total > 0 ? Math.min(100, Math.round(((approved + deployed * 1.5) / total) * 100)) : 100;
        
        let report = `📊 تقرير التحليل الذكي لفريق العوامي AI\n`;
        report += `• إجمالي المهام والاقتراحات المسجلة: ${total}\n`;
        report += `• اقتراحات قيد المراجعة والانتظار: ${pending}\n`;
        report += `• مهام معتمدة تنتظر النشر: ${approved}\n`;
        report += `• مهام تم نشرها بنجاح: ${deployed}\n`;
        report += `• الاقتراحات المجدولة: ${proposals}\n`;
        report += `• مؤشر كفاءة وجاهزية الفريق: ${healthScore}%\n\n`;
        
        if (pending > 3) {
          report += `💡 تنبيه: لديك ${pending} اقتراحاً ينتظر مراجعتك. يُنصح بمراجعتها والضغط على "أيوه، نفّذ" أو "لا، ارفض".\n`;
        } else if (total === 0) {
          report += `💡 ملاحظة: لا توجد مهام حالياً. يمكنك استخدام زر "شغّل اقتراحًا جديدًا الآن" لبدء توليد مقترحات جديدة.\n`;
        } else {
          report += `✨ الحالة مستقرة والعمليات تسير بسلاسة.\n`;
        }
        
        teamAiInsightsResult.textContent = report;
      } catch (err) {
        teamAiInsightsResult.textContent = 'تعذر توليد التحليل الذكي: ' + (err?.message || err);
      } finally {
        teamAiInsightsButton.disabled = false;
      }
    }, 400);
  });
}
const notificationPreferenceInputs = {
  proposals: document.getElementById('teamNotifyProposals'),
  taskUpdates: document.getElementById('teamNotifyTaskUpdates'),
  deploymentUpdates: document.getElementById('teamNotifyDeploymentUpdates')
};
let notificationPreferences = { proposals: true, taskUpdates: true, deploymentUpdates: true };
let currentUser = null;

function filterTeamTaskItems(tasks, { query = '', status = 'all', source = 'all', quickView = 'all', now = Date.now() } = {}) {
  const normalizedQuery = String(query || '').trim().toLocaleLowerCase();
  const normalizedStatus = String(status || 'all');
  const normalizedSource = String(source || 'all');
  const normalizedQuickView = String(quickView || 'all');
  const nowMs = Number(now) || Date.now();
  return (Array.isArray(tasks) ? tasks : []).filter(task => {
    const title = String(task?.proposal?.title || task?.task || '').toLocaleLowerCase();
    const id = String(task?.id || '').toLocaleLowerCase();
    const taskStatus = String(task?.status || '');
    const taskSource = String(task?.source || 'admin_request');
    const score = Number(task?.proposal?.priorityScore?.total);
    const isProposal = taskSource === 'scheduled_proposal' || (Number.isFinite(score) && score >= 0 && score <= 100);
    const isPendingProposal = taskStatus === 'pending_review' && isProposal;
    const createdValue = task?.createdAt;
    let createdAt = 0;
    if (createdValue instanceof Date) createdAt = createdValue.getTime();
    else if (typeof createdValue === 'number' && Number.isFinite(createdValue)) createdAt = createdValue;
    else if (createdValue && typeof createdValue.toDate === 'function') {
      const date = createdValue.toDate();
      createdAt = date instanceof Date ? date.getTime() : 0;
    } else if (createdValue && typeof createdValue === 'object') {
      const seconds = Number(createdValue.seconds ?? createdValue._seconds);
      if (Number.isFinite(seconds)) createdAt = seconds * 1000;
    } else {
      const parsed = Date.parse(String(createdValue || ''));
      createdAt = Number.isFinite(parsed) ? parsed : 0;
    }
    const overdue = isPendingProposal && createdAt > 0 && nowMs - createdAt >= 24 * 60 * 60 * 1000;
    const quickViewMatches =
      normalizedQuickView === 'all' ||
      (normalizedQuickView === 'pending' && taskStatus === 'pending_review') ||
      (normalizedQuickView === 'high' && isPendingProposal && Number.isFinite(score) && score >= 75) ||
      (normalizedQuickView === 'overdue' && overdue) ||
      (normalizedQuickView === 'published' && ['deployed', 'publish_deployed'].includes(taskStatus)) ||
      (normalizedQuickView === 'rejected' && taskStatus === 'rejected');
    return quickViewMatches &&
      (!normalizedQuery || title.includes(normalizedQuery) || id.includes(normalizedQuery)) &&
      (normalizedStatus === 'all' || taskStatus === normalizedStatus) &&
      (normalizedSource === 'all' || taskSource === normalizedSource);
  });
}

let activeTeamQuickView = 'all';

function getFilteredTeamTasks() {
  return sortElaWamyTeamTasks(filterTeamTaskItems(allTeamTasks, {
    query: teamTaskSearchInput?.value || '',
    status: teamTaskStatusFilter?.value || 'all',
    source: teamTaskSourceFilter?.value || 'all',
    quickView: activeTeamQuickView
  }), teamTaskSortSelect?.value || 'newest');
}

function setTeamQuickView(view, render = true) {
  const allowed = ['all', 'pending', 'high', 'overdue', 'published', 'rejected'];
  activeTeamQuickView = allowed.includes(String(view)) ? String(view) : 'all';
  if (teamTaskStatusFilter) teamTaskStatusFilter.value = 'all';
  if (teamTaskSourceFilter) teamTaskSourceFilter.value = 'all';
  for (const button of teamQuickViewButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.teamQuickView === activeTeamQuickView));
  }
  if (render) filterAndRenderTeamTasks();
}

function filterAndRenderTeamTasks() {
  if (!tasksList) return;
  renderTeamInsights(allTeamTasks);
  const filtered = getFilteredTeamTasks();

  tasksList.replaceChildren();
  if (!filtered.length) {
    const emptyEl = document.createElement('div');
    emptyEl.className = 'team-muted';
    emptyEl.textContent = allTeamTasks.length
      ? 'لا توجد مهام أو اقتراحات مطابقة لخيارات البحث والتصفية.'
      : 'لا توجد مهام أو اقتراحات حتى الآن.';
    tasksList.appendChild(emptyEl);
    return;
  }

  for (const task of filtered) {
    tasksList.appendChild(makeTaskCard(task));
  }
}

function focusTeamTask(taskId, sortMode = 'newest') {
  if (teamTaskSearchInput) teamTaskSearchInput.value = '';
  if (teamTaskStatusFilter) teamTaskStatusFilter.value = 'all';
  if (teamTaskSourceFilter) teamTaskSourceFilter.value = 'all';
  setTeamQuickView('all', false);
  if (teamTaskSortSelect) teamTaskSortSelect.value = sortMode;
  filterAndRenderTeamTasks();
  const target = [...tasksList.querySelectorAll('[data-task-id]')]
    .find(element => element.dataset.taskId === taskId);
  if (target) {
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }
}

function formatTeamWaitDuration(waitHours) {
  const safeHours = Math.max(0, Math.floor(Number(waitHours) || 0));
  const days = Math.floor(safeHours / 24);
  const hours = safeHours % 24;
  return days ? `منذ ${days} يوم و${hours} ساعة` : `منذ ${hours} ساعة`;
}

function renderTeamInsights(tasks) {
  if (teamDailyDigestPanel) {
    const daily = summarizeElaWamyDailyActivity(tasks);
    teamDailyDigestPanel.replaceChildren();
    const heading = document.createElement('h3');
    heading.textContent = 'ملخص نشاط اليوم · القاهرة · ' + daily.dateKey;
    const grid = document.createElement('div');
    grid.className = 'team-insights-grid';
    const metrics = [
      ['مهام جديدة اليوم', daily.newTasks],
      ['اقتراحات جديدة اليوم', daily.newProposals],
      ['بانتظار قرارك الآن', daily.pendingProposals],
      ['اقتراحات متأخرة', daily.overduePending]
    ];
    for (const [labelText, value] of metrics) {
      const tile = document.createElement('div');
      tile.className = 'team-insight-card';
      const label = document.createElement('span'); label.textContent = labelText;
      const number = document.createElement('strong'); number.textContent = String(value);
      tile.append(label, number);
      grid.appendChild(tile);
    }
    const note = document.createElement('p');
    note.className = 'team-meta';
    note.textContent = daily.newTasks
      ? 'الإحصاءات محسوبة حسب يوم القاهرة من تاريخ إنشاء المهام المحفوظ.'
      : 'لا توجد مهام جديدة اليوم؛ ما زال الفريق يتابع الاقتراحات والقرارات السابقة.';
    teamDailyDigestPanel.append(heading, grid, note);
  }
  if (!teamInsightsPanel) return;
  const summary = summarizeElaWamyTeamTasks(tasks);
  teamInsightsPanel.replaceChildren();

  const grid = document.createElement('div');
  grid.className = 'team-insights-grid';
  const metrics = [
    ['اقتراحات تنتظر قرارك', summary.pendingProposals],
    ['اقتراحات بأولوية عالية', summary.highPriorityPending],
    ['متوسط الأولوية', summary.averagePriority === null ? '—' : summary.averagePriority + '/100'],
    ['تحديثات منشورة', summary.publishedTasks],
    ['قرارات متأخرة (+24 ساعة)', summary.overduePendingProposals],
    ['متوسط الانتظار (ساعة)', summary.averagePendingWaitHours === null ? '—' : summary.averagePendingWaitHours]
  ];
  for (const [labelText, value] of metrics) {
    const tile = document.createElement('div');
    tile.className = 'team-insight-card';
    const label = document.createElement('span'); label.textContent = labelText;
    const valueText = document.createElement('strong'); valueText.textContent = String(value);
    tile.append(label, valueText);
    grid.appendChild(tile);
  }
  teamInsightsPanel.appendChild(grid);

  const oldest = summary.oldestPendingProposal;
  if (oldest) {
    const waiting = document.createElement('div');
    waiting.className = 'team-insight-featured';
    const heading = document.createElement('h3'); heading.textContent = 'أقدم اقتراح ينتظر قرارك';
    const title = document.createElement('strong'); title.textContent = oldest.title;
    const details = document.createElement('p');
    details.textContent = formatTeamWaitDuration(oldest.waitHours) + ' · إجمالي الانتظار: ' + oldest.waitHours.toLocaleString('ar-EG') + ' ساعة';
    const open = document.createElement('button');
    open.type = 'button'; open.className = 'team-button secondary';
    open.textContent = 'فتح أقدم اقتراح';
    open.addEventListener('click', () => focusTeamTask(oldest.id, 'waiting_longest'));
    waiting.append(heading, title, details, open);
    teamInsightsPanel.appendChild(waiting);
  }

  const top = summary.topPendingProposal;
  if (!top) {
    const empty = document.createElement('p');
    empty.className = 'team-status';
    empty.textContent = 'لا يوجد اقتراح ينتظر قرارك الآن. سيظهر هنا أعلى اقتراح حسب تقييم الفريق عندما يصل اقتراح جديد.';
    teamInsightsPanel.appendChild(empty);
    return;
  }

  const featured = document.createElement('div');
  featured.className = 'team-insight-featured';
  const heading = document.createElement('h3'); heading.textContent = 'أفضل اقتراح ينتظر قرارك';
  const title = document.createElement('strong'); title.textContent = top.title;
  const details = document.createElement('p');
  details.textContent = 'الأولوية ' + top.score + '/100 · أثر المستخدم ' + (top.userImpact || '—') + '/5 · سهولة التنفيذ ' + (top.feasibility || '—') + '/5 · المخاطر ' + top.riskLevel;
  const open = document.createElement('button');
  open.type = 'button'; open.className = 'team-button secondary';
  open.textContent = 'عرض الاقتراح الأعلى أولوية';
  open.addEventListener('click', () => focusTeamTask(top.id, 'priority_high'));
  featured.append(heading, title, details, open);
  teamInsightsPanel.appendChild(featured);
}

if (teamTaskSearchInput) teamTaskSearchInput.addEventListener('input', filterAndRenderTeamTasks);
if (teamTaskStatusFilter) teamTaskStatusFilter.addEventListener('change', filterAndRenderTeamTasks);
if (teamTaskSourceFilter) teamTaskSourceFilter.addEventListener('change', filterAndRenderTeamTasks);
if (teamTaskSortSelect) teamTaskSortSelect.addEventListener('change', filterAndRenderTeamTasks);
for (const button of teamQuickViewButtons) {
  button.addEventListener('click', () => setTeamQuickView(button.dataset.teamQuickView));
}
teamExportTasksButton?.addEventListener('click', () => {
  const filtered = getFilteredTeamTasks();
  if (!filtered.length) {
    if (tasksLastUpdated) tasksLastUpdated.textContent = 'لا توجد نتائج مطابقة لتصديرها. غيّر التصفية أولًا.';
    return;
  }
  const blob = new Blob([buildElaWamyTeamTasksCsv(filtered)], { type: 'text/csv;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = 'elawamy-ai-team-' + new Date().toISOString().slice(0, 10) + '.csv';
  link.hidden = true;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
});
let busy = false;

async function copyTextToClipboard(text, buttonEl) {
  const value = String(text ?? '');
  let copied = false;
  if (window.isSecureContext && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
    } catch {
      // Clipboard permission can be denied; try the legacy selection fallback below.
    }
  }
  if (!copied) {
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.inset = '0 auto auto 0';
    textarea.style.width = '1px';
    textarea.style.height = '1px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    try {
      textarea.focus();
      textarea.select();
      textarea.setSelectionRange(0, textarea.value.length);
      copied = typeof document.execCommand === 'function' && document.execCommand('copy') === true;
    } finally {
      textarea.remove();
    }
  }
  if (!copied) {
    window.alert('تعذر النسخ تلقائيًا. حدّد النص وانسخه يدويًا.');
    return false;
  }
  const originalText = buttonEl.textContent;
  buttonEl.textContent = '✅ تم النسخ';
  buttonEl.disabled = true;
  window.setTimeout(() => {
    if (!buttonEl.isConnected) return;
    buttonEl.textContent = originalText;
    buttonEl.disabled = false;
  }, 1800);
  return true;
}
let canRunTeam = false;
let notificationBaselineReady = false;
let tasksLoaded = false;
let tasksLoadInProgress = false;
let initializedAdminUid = '';
let foregroundMessageUnsubscribe = null;
let messagingInstance = null;
let fcmVapidKey = '';
let teamPushNotificationsRegistered = false;
let observedTaskStatuses = new Map();
let teamNotificationHistory = [];
let cachedAdminUsers = null;
let teamActionInFlight = new Set();

const USER_FEATURES = [
  ['buying', 'الشراء'], ['barberBooking', 'حجوزات الحلاق'], ['payments', 'الدفع'],
  ['cancelOrder', 'إلغاء الطلب'], ['selling', 'البيع'], ['createService', 'إنشاء خدمة'],
  ['editService', 'تعديل خدمة'], ['serviceStatus', 'حالة الخدمة'], ['portfolio', 'معرض الأعمال'],
  ['orderActions', 'إجراءات الطلبات'], ['chat', 'المحادثة'], ['orderChat', 'محادثة الطلبات'],
  ['customOffers', 'العروض الخاصة'], ['reviews', 'التقييمات'], ['files', 'الملفات'],
  ['wallet', 'المحفظة'], ['paymentProfile', 'بيانات الدفع'], ['withdraw', 'السحب'],
  ['affiliate', 'التسويق بالعمولة'], ['community', 'المجتمع'], ['support', 'الدعم'],
  ['disputes', 'النزاعات'], ['favorites', 'المفضلة'], ['favoriteGroups', 'مجموعات المفضلة'],
  ['follow', 'المتابعة'], ['serviceRequests', 'طلبات الخدمات'], ['notifications', 'الإشعارات'],
  ['profileEdit', 'تعديل الملف الشخصي'], ['verification', 'التوثيق']
];

const TEAM_AUDIT_ACTION_LABELS = {
  view_account_details: 'عرض تفاصيل حساب',
  account_status_changed: 'تغيير حالة حساب',
  account_feature_controls_updated: 'تعديل صلاحيات حساب',
  service_featured: 'تمييز خدمة',
  service_unfeatured: 'إلغاء تمييز خدمة',
  ai_task_rejected: 'رفض اقتراح من الفريق',
  ai_task_approved: 'الموافقة على مهمة وتجهيز مسودة',
  ai_task_retried: 'إعادة محاولة تجهيز مسودة',
  ai_task_implementation_failed: 'فشل تجهيز مسودة',
  ai_task_final_approval_dispatched: 'اعتماد نهائي وإرسال طلب النشر',
  ai_task_final_approval_failed: 'فشل الاعتماد النهائي'
};

function formatAuditTargetType(value) {
  return ({
    user: 'حساب مستخدم',
    service: 'خدمة',
    ai_team_task: 'مهمة فريق العوامي',
    platform: 'المنصة'
  })[String(value || '')] || 'عنصر';
}

function renderAdminAuditLogs(logs) {
  if (!teamAuditList) return;
  teamAuditList.replaceChildren();
  const items = Array.isArray(logs) ? logs : [];
  if (!items.length) {
    const empty = document.createElement('p');
    empty.className = 'team-muted';
    empty.textContent = 'لا توجد أحداث تدقيق مسجلة في آخر السجلات.';
    teamAuditList.appendChild(empty);
    return;
  }

  for (const log of items) {
    const card = document.createElement('article');
    card.className = 'team-notification';
    const title = document.createElement('strong');
    title.textContent = TEAM_AUDIT_ACTION_LABELS[log.action] || 'إجراء إداري مسجل';
    const meta = document.createElement('p');
    meta.className = 'team-meta';
    const actor = String(log.actorUid || '');
    const target = String(log.targetId || '');
    const parsedDate = Date.parse(String(log.createdAt || ''));
    const dateLabel = Number.isFinite(parsedDate)
      ? new Date(parsedDate).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' })
      : 'وقت غير متاح';
    meta.textContent = [
      formatAuditTargetType(log.targetType),
      target ? 'المعرف: ' + target.slice(0, 18) : '',
      actor ? 'المنفذ: ' + actor.slice(0, 12) : '',
      dateLabel,
      log.outcome === 'failed' ? 'النتيجة: فشل' : 'النتيجة: سُجلت'
    ].filter(Boolean).join(' · ');

    const details = log.details && typeof log.details === 'object' ? log.details : {};
    const detailParts = [];
    if (details.status) detailParts.push('الحالة: ' + details.status);
    if (details.decision) detailParts.push('القرار: ' + details.decision);
    if (details.featured !== undefined) detailParts.push(details.featured ? 'الخدمة مميزة' : 'الخدمة غير مميزة');
    if (Number.isInteger(details.disabledFeatureCount)) detailParts.push('عدد الميزات المتوقفة: ' + details.disabledFeatureCount);
    if (Number.isInteger(details.pullRequestNumber)) detailParts.push('PR #' + details.pullRequestNumber);
    if (Number.isInteger(details.changedFileCount)) detailParts.push('ملفات متغيرة: ' + details.changedFileCount);
    if (details.publishStatus) detailParts.push('النشر: ' + details.publishStatus);
    if (details.errorCode) detailParts.push('رمز الخطأ: ' + details.errorCode);

    card.append(title, meta);
    if (detailParts.length) {
      const summary = document.createElement('p');
      summary.className = 'team-muted';
      summary.textContent = detailParts.join(' · ');
      card.appendChild(summary);
    }
    teamAuditList.appendChild(card);
  }
}

async function loadAdminAuditLogs() {
  if (!teamAuditStatus || !teamAuditList) return;
  if (teamAuditRefreshButton) teamAuditRefreshButton.disabled = true;
  teamAuditStatus.textContent = 'جارٍ تحميل آخر أحداث التدقيق…';
  try {
    const result = await apiRequest('/api/admin/audit-logs?limit=50');
    renderAdminAuditLogs(result.logs);
    teamAuditStatus.textContent = 'تم تحميل ' + Number(result.count || 0) + ' حدثًا من سجل التدقيق.';
  } catch (error) {
    teamAuditStatus.textContent = error.message || 'تعذر تحميل سجل التدقيق.';
  } finally {
    if (teamAuditRefreshButton) teamAuditRefreshButton.disabled = false;
  }
}

const TEAM_HEALTH_SERVICES = [
  { key: 'backend', label: 'خادم Vercel', ok: 'يعمل' },
  { key: 'firestore', label: 'اتصال Firestore', ok: 'متصل' },
  { key: 'serviceCatalog', label: 'كتالوج الخدمات', ok: 'قابل للقراءة' },
  { key: 'orders', label: 'بيانات الطلبات', ok: 'قابلة للقراءة' },
  { key: 'pointsLedger', label: 'دفتر معاملات النقاط', ok: 'قابل للقراءة' },
  { key: 'pointsPlatformWallet', label: 'محفظة المنصة', ok: 'قابلة للقراءة' },
  { key: 'supabaseStorage', label: 'تخزين الملفات', ok: 'متصل' },
  { key: 'gemini', label: 'إعداد Gemini', ok: 'الإعداد موجود', missing: 'غير مضبوط' },
  { key: 'openRouter', label: 'إعداد OpenRouter', ok: 'الإعداد موجود', missing: 'غير مضبوط' },
  { key: 'webPush', label: 'إشعارات الهاتف', ok: 'الإعداد موجود', default: 'يستخدم إعداد المشروع الافتراضي' }
];

function renderTeamHealth(report) {
  if (!teamHealthGrid || !teamHealthStatus) return;
  teamHealthGrid.replaceChildren();
  for (const item of TEAM_HEALTH_SERVICES) {
    const service = report.services?.[item.key] || {};
    const status = String(service.status || 'unknown');
    const card = document.createElement('article');
    card.className = 'team-health-card';
    card.dataset.healthStatus = status;
    const label = document.createElement('span');
    label.textContent = item.label;
    const value = document.createElement('strong');
    value.textContent = status === 'ok' || status === 'configured'
      ? item.ok
      : status === 'missing'
        ? (item.missing || 'غير متاح')
        : status === 'default'
          ? (item.default || 'الإعداد الافتراضي')
          : 'يحتاج فحصًا';
    const details = document.createElement('small');
    details.textContent = Number.isFinite(Number(service.latencyMs))
      ? 'زمن الفحص: ' + Math.max(0, Number(service.latencyMs)) + ' مللي ثانية'
      : item.key === 'gemini' || item.key === 'openRouter'
        ? 'حالة إعداد المفتاح فقط، وليست اختبارًا لاتصال المزود.'
        : item.key === 'webPush'
          ? 'حالة الإعداد المحلي فقط.'
          : status === 'error'
            ? 'تعذر الوصول إلى الخدمة في هذا الفحص.'
            : 'تم فحص الخدمة.';
    card.append(label, value, details);
    teamHealthGrid.appendChild(card);
  }
  const statusLabels = {
    healthy: 'الخدمات الأساسية تعمل وإعدادات الذكاء الاصطناعي موجودة.',
    attention: 'الخدمات الأساسية تستجيب، لكن يوجد إعداد ذكاء اصطناعي ناقص.',
    degraded: 'يوجد تعذر في الوصول إلى خدمة أساسية.'
  };
  const checkedAt = Date.parse(report.checkedAt || '');
  const checkedLabel = Number.isFinite(checkedAt)
    ? new Date(checkedAt).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' })
    : 'وقت الفحص غير متاح';
  teamHealthStatus.textContent = (statusLabels[report.overallStatus] || 'تم استلام تقرير الصحة.') + ' آخر فحص: ' + checkedLabel;
}

async function loadTeamHealth() {
  if (!teamHealthStatus || !teamHealthGrid) return;
  if (teamHealthRefreshButton) teamHealthRefreshButton.disabled = true;
  teamHealthStatus.textContent = 'جارٍ فحص الخدمات الأساسية…';
  try {
    const report = await apiRequest('/api/ai/team/health');
    renderTeamHealth(report);
  } catch (error) {
    teamHealthStatus.textContent = error.message || 'تعذر تحميل حالة الخدمات. جرّب الفحص مرة أخرى.';
  } finally {
    if (teamHealthRefreshButton) teamHealthRefreshButton.disabled = false;
  }
}

const TEAM_GROWTH_METRICS = [
  { key: 'approvedServices', label: 'الخدمات المعتمدة', note: 'المعروضة للبيع حاليًا' },
  { key: 'pendingServices', label: 'خدمات تنتظر المراجعة', note: 'تحتاج قرار الإدارة' },
  { key: 'newServicesLast7Days', label: 'خدمات جديدة', note: 'خلال آخر 7 أيام' },
  { key: 'ordersLast7Days', label: 'طلبات جديدة', note: 'خلال آخر 7 أيام' },
  { key: 'completedOrders', label: 'طلبات مكتملة', note: 'الإجمالي المسجل' }
];

function renderTeamGrowth(report) {
  if (!teamGrowthGrid || !teamGrowthStatus) return;
  teamGrowthGrid.replaceChildren();
  for (const metric of TEAM_GROWTH_METRICS) {
    const card = document.createElement('article');
    card.className = 'team-growth-card';
    const label = document.createElement('span');
    label.textContent = metric.label;
    const value = document.createElement('strong');
    const rawCount = Number(report.metrics?.[metric.key]);
    value.textContent = Number.isSafeInteger(rawCount) && rawCount >= 0
      ? rawCount.toLocaleString('ar-EG')
      : '—';
    const note = document.createElement('small');
    note.textContent = metric.note;
    card.append(label, value, note);
    teamGrowthGrid.appendChild(card);
  }
  const checkedAt = Date.parse(report.checkedAt || '');
  const timestamp = Number.isFinite(checkedAt)
    ? new Date(checkedAt).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' })
    : 'وقت الفحص غير متاح';
  teamGrowthStatus.textContent = 'تم تحديث المؤشرات. آخر فحص: ' + timestamp +
    '. الأرقام مجمعة ولا تتضمن مشاهدات أو بيانات زوار.';
}

async function loadTeamGrowthMetrics() {
  if (!teamGrowthGrid || !teamGrowthStatus) return;
  if (teamGrowthRefresh) teamGrowthRefresh.disabled = true;
  teamGrowthStatus.textContent = 'جارٍ تحميل الأرقام المجمعة من قاعدة البيانات…';
  try {
    const report = await apiRequest('/api/ai/team/growth');
    renderTeamGrowth(report);
  } catch (error) {
    teamGrowthStatus.textContent = error.message || 'تعذر تحميل مؤشرات النمو.';
  } finally {
    if (teamGrowthRefresh) teamGrowthRefresh.disabled = false;
  }
}

async function apiRequest(path, options = {}) {
  if (!currentUser) throw new Error('سجّل الدخول بحساب الأدمن أولًا.');
  const token = await getIdToken(currentUser, true);
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${token}`,
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 403) throw new Error('هذا الحساب لا يحمل صلاحية الأدمن في Firebase.');
    if (response.status === 401) throw new Error('انتهت جلسة الدخول. سجّل الدخول مرة أخرى.');
    throw new Error(data.message || data.error || 'تعذر تنفيذ الطلب.');
  }
  return data;
}


function addTeamNotification(title, body, { showSystem = true, category = 'taskUpdates', actionTaskId = '' } = {}) {
  const safeActionTaskId = /^[A-Za-z0-9_-]{10,150}$/.test(String(actionTaskId || '')) ? String(actionTaskId) : '';
  const dedupeKey = safeActionTaskId ? 'proposal:' + safeActionTaskId : '';
  if (dedupeKey && teamNotificationHistory.some(entry => entry.dedupeKey === dedupeKey)) return;
  const item = {
    title: String(title || 'تحديث من فريق العوامي'),
    body: String(body || ''),
    time: new Date(),
    ...(dedupeKey ? { dedupeKey } : {})
  };
  teamNotificationHistory.unshift(item);
  teamNotificationHistory = teamNotificationHistory.slice(0, 15);
  if (notificationFeed) {
    notificationFeed.replaceChildren();
    for (const entry of teamNotificationHistory) {
      const block = document.createElement('div');
      block.className = 'team-notification';
      const heading = document.createElement('strong'); heading.textContent = entry.title;
      const message = document.createElement('p'); message.textContent = entry.body;
      const time = document.createElement('small'); time.className = 'team-meta'; time.textContent = entry.time.toLocaleTimeString('ar-EG');
      block.append(heading, message, time);
      notificationFeed.appendChild(block);
    }
  }
  if (showSystem && notificationPreferences[category] !== false && 'Notification' in window && Notification.permission === 'granted') {
    showElaWamySystemNotification({
      serviceWorkerContainer: navigator.serviceWorker,
      permission: Notification.permission,
      title: item.title,
      body: item.body,
      tag: safeActionTaskId ? 'elawamy-proposal-' + safeActionTaskId : 'elawamy-ai-team',
      url: '/ai-team-admin',
      actionTaskId: safeActionTaskId
    }).catch(error => {
      console.error('ELAWAMY SYSTEM NOTIFICATION DISPLAY ERROR:', error?.message || error);
      if (notificationStatus) {
        notificationStatus.textContent = 'وصل التحديث إلى لوحة الفريق، لكن تعذر إظهار إشعار أندرويد. تأكد من السماح بإشعارات Chrome وتفعيل إشعارات الموقع من إعدادات أندرويد، ثم أعد فتح اللوحة ليُجدّد الموقع الربط تلقائيًا.';
      }
    });
  }
}

function trackTeamNotifications(tasks) {
  const next = new Map();
  const list = Array.isArray(tasks) ? tasks : [];
  if (!notificationBaselineReady) {
    for (const task of list) next.set(String(task.id), String(task.status || ''));
    observedTaskStatuses = next;
    notificationBaselineReady = true;
    return;
  }
  for (const task of list) {
    const id = String(task.id || '');
    const status = String(task.status || '');
    const previous = observedTaskStatuses.get(id);
    next.set(id, status);
    if (!previous) {
      const category = task.source === 'scheduled_proposal' ? 'proposals' : 'taskUpdates';
      addTeamNotification(
        task.source === 'scheduled_proposal' ? 'اقتراح جديد من فريق العوامي' : 'مهمة جديدة في فريق العوامي',
        String(task.proposal?.title || task.task || 'تمت إضافة مهمة جديدة.').slice(0, 180),
        {
          category,
          actionTaskId: task.source === 'scheduled_proposal' && status === 'pending_review' ? id : ''
        }
      );
    } else if (previous !== status) {
      const [label] = statusLabel(status);
      const category = /^publish_|deployed/i.test(status) ? 'deploymentUpdates' : 'taskUpdates';
      addTeamNotification(
        'تغيّرت حالة مهمة',
        String(task.task || 'مهمة فريق العوامي').slice(0, 100) + ' — ' + label,
        { category }
      );
    }
  }
  observedTaskStatuses = next;
}

async function loadAdminUsers() {
  accountsStatus.textContent = 'جارٍ تحميل قائمة الحسابات من Firebase…';
  accountsList.replaceChildren();
  try {
    if (!Array.isArray(cachedAdminUsers)) {
      const data = await apiRequest('/api/admin/users');
      cachedAdminUsers = Array.isArray(data.users) ? data.users : [];
    }
    const query = String(userSearchInput?.value || '').trim().toLowerCase();
    const matches = cachedAdminUsers.filter(user => !query || [user.email, user.displayName, user.uid].some(value => String(value || '').toLowerCase().includes(query))).slice(0, 60);
    accountsStatus.textContent = 'عدد الحسابات المطابقة: ' + matches.length + ' من ' + cachedAdminUsers.length + (matches.length === 60 ? ' — اعرض بحثًا أدق' : '');
    if (!matches.length) { accountsList.textContent = 'لا توجد حسابات مطابقة.'; return; }
    for (const user of matches) {
      const row = document.createElement('div'); row.className = 'team-account-row';
      const details = document.createElement('div');
      const name = document.createElement('strong'); name.textContent = user.displayName || user.email || user.uid;
      const meta = document.createElement('p'); meta.className = 'team-meta';
      meta.textContent = [user.email, user.uid, user.disabled ? 'موقوف' : 'نشط', user.isAdmin ? 'أدمن محمي' : 'مستخدم'].filter(Boolean).join(' · ');
      details.append(name, meta);
      const open = document.createElement('button'); open.type = 'button'; open.className = 'team-button secondary'; open.textContent = 'عرض الحساب';
      open.addEventListener('click', () => loadAdminUserDetails(user.uid));
      row.append(details, open); accountsList.appendChild(row);
    }
  } catch (error) {
    accountsStatus.textContent = error.message || 'تعذر تحميل الحسابات.';
  }
}

async function loadAdminUserDetails(userId) {
  accountDetails.textContent = 'جارٍ تحميل ملخص الحساب…';
  try {
    const data = await apiRequest('/api/admin/users/' + encodeURIComponent(userId));
    renderAdminUserDetails(data);
  } catch (error) {
    accountDetails.textContent = error.message || 'تعذر تحميل الحساب.';
  }
}

function renderAdminUserDetails(data) {
  accountDetails.replaceChildren();
  const auth = data.auth || {};
  const card = document.createElement('section'); card.className = 'team-card';
  const title = document.createElement('h3'); title.textContent = auth.displayName || auth.email || auth.uid || data.userId;
  const summary = document.createElement('p'); summary.className = 'team-meta';
  summary.textContent = [auth.email, auth.phoneNumber, auth.disabled ? 'الحساب موقوف' : 'الحساب نشط', auth.emailVerified ? 'البريد موثّق' : 'البريد غير موثّق'].filter(Boolean).join(' · ');
  const uid = document.createElement('p'); uid.className = 'team-meta'; uid.textContent = 'UID: ' + String(auth.uid || data.userId || '');
  const metrics = document.createElement('div'); metrics.className = 'team-account-metrics';
  for (const [name, value] of Object.entries(data.counts || {}).slice(0, 16)) {
    const metric = document.createElement('div'); metric.className = 'team-account-metric';
    metric.textContent = name + ': ' + Number(value || 0); metrics.appendChild(metric);
  }
  card.append(title, summary, uid, metrics);
  if (auth.customClaims?.admin === true) {
    const protectedNote = document.createElement('p'); protectedNote.className = 'team-status';
    protectedNote.textContent = 'هذا حساب أدمن. يمكن عرض ملخصه، لكن تغيير حسابات الأدمن أو إيقافها غير مسموح من لوحة إدارة المستخدمين.';
    card.appendChild(protectedNote);
  } else {
    const statusTitle = document.createElement('h4'); statusTitle.textContent = 'حالة الحساب';
    const statusSelect = document.createElement('select'); statusSelect.setAttribute('aria-label', 'حالة حساب المستخدم');
    for (const [value, label] of [['active', 'نشط'], ['blocked', 'إيقاف الحساب']]) {
      const option = document.createElement('option'); option.value = value; option.textContent = label; statusSelect.appendChild(option);
    }
    statusSelect.value = auth.disabled ? 'blocked' : 'active';
    const statusSave = document.createElement('button'); statusSave.type = 'button'; statusSave.className = 'team-button'; statusSave.textContent = 'حفظ حالة الحساب';
    statusSave.addEventListener('click', async () => {
      const status = statusSelect.value;
      if (status === 'blocked' && !window.confirm('هل تريد إيقاف هذا الحساب وإبطال جلساته الحالية؟')) return;
      try {
        await apiRequest('/api/admin/users/status', { method: 'POST', body: JSON.stringify({ userId: auth.uid, status }) });
        addTeamNotification('تم تحديث حساب مستخدم', (auth.email || auth.uid) + ' — ' + (status === 'blocked' ? 'موقوف' : 'نشط'));
        cachedAdminUsers = null; await loadAdminUsers(); await loadAdminUserDetails(auth.uid);
      } catch (error) { window.alert(error.message || 'تعذر تحديث حالة الحساب.'); }
    });
    card.append(statusTitle, statusSelect, statusSave);

    const controlsTitle = document.createElement('h4'); controlsTitle.textContent = 'التحكم في ميزات الحساب';
    const reason = document.createElement('input'); reason.type = 'text'; reason.maxLength = 500; reason.placeholder = 'سبب إداري مختصر (اختياري)'; reason.setAttribute('aria-label', 'سبب تعديل الميزات'); reason.value = data.controls?.reason || '';
    const features = document.createElement('div'); features.className = 'team-account-features';
    const disabled = new Set(Array.isArray(data.controls?.disabledFeatures) ? data.controls.disabledFeatures : []);
    for (const [permission, labelText] of USER_FEATURES) {
      const label = document.createElement('label'); label.className = 'team-account-feature';
      const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.checked = disabled.has(permission); checkbox.dataset.feature = permission;
      const text = document.createElement('span'); text.textContent = 'إيقاف ' + labelText;
      label.append(checkbox, text); features.appendChild(label);
    }
    const saveControls = document.createElement('button'); saveControls.type = 'button'; saveControls.className = 'team-button'; saveControls.textContent = 'حفظ صلاحيات الميزات';
    saveControls.addEventListener('click', async () => {
      const disabledFeatures = [...features.querySelectorAll('input[data-feature]:checked')].map(input => input.dataset.feature);
      try {
        await apiRequest('/api/admin/users/controls', { method: 'POST', body: JSON.stringify({ userId: auth.uid, disabledFeatures, reason: reason.value.trim() }) });
        addTeamNotification('تم تحديث ميزات حساب', auth.email || auth.uid);
        await loadAdminUserDetails(auth.uid);
      } catch (error) { window.alert(error.message || 'تعذر حفظ صلاحيات الميزات.'); }
    });
    card.append(controlsTitle, reason, features, saveControls);
  }
  accountDetails.appendChild(card);
}

function statusLabel(status) {
  if (status === 'pending_review') return ['بانتظار قرارك', 'pending'];
  if (status === 'revising') return ['الفريق ينفذ تعديلك', 'pending'];
  if (status === 'revision_failed') return ['تعذر تنفيذ التعديل', 'rejected'];
  if (status === 'ai_review_changes_required') return ['المراجعة اكتشفت ملاحظات — يلزم تعديل', 'rejected'];
  if (status === 'preparing_pr') return ['الفريق يجهز فرعًا وطلب مراجعة', 'approved'];
  if (status === 'draft_pr_created') return ['تم إنشاء Pull Request مسودة', 'approved'];
  if (status === 'preparing_final_review') return ['جارٍ تجهيز المراجعة النهائية', 'approved'];
  if (status === 'final_review_preparation_failed') return ['تعذر تجهيز المراجعة النهائية', 'rejected'];
  if (status === 'final_review_checks_pending') return ['بانتظار اكتمال CI على main', 'pending'];
  if (status === 'final_review_checks_failed') return ['فشل فحص CI — لا يمكن النشر', 'rejected'];
  if (status === 'awaiting_final_review') return ['بانتظار فحوص CI', 'pending'];
  if (status === 'awaiting_final_approval') return ['نجح CI — بانتظار موافقتك النهائية', 'approved'];
  if (status === 'final_review_stale') return ['تغيرت نسخة PR — يلزم فحص جديد', 'rejected'];
  if (status === 'publish_dispatching') return ['أُرسل الطلب أو يجري تأكيده — ننتظر تقرير GitHub الموقّع', 'pending'];
  if (status === 'publish_dispatched') return ['استلم GitHub الطلب — بانتظار النتيجة الموثّقة', 'approved'];
  if (status === 'publish_pre_dispatch_failed') return ['لم يُرسل الطلب إلى GitHub — راجع السبب قبل موافقة جديدة', 'rejected'];
  if (status === 'publish_dispatch_unknown') return ['نتيجة إرسال GitHub غير محسومة — ممنوع تكرار الإرسال', 'pending'];
  if (status === 'publish_verification_failed') return ['أوقف GitHub التحقق قبل الدمج — راجع Actions قبل موافقة جديدة', 'rejected'];
  if (status === 'publish_deployment_failed') return ['تم الدمج لكن النشر أو فحص الصحة فشل — يلزم فحص يدوي', 'rejected'];
  if (status === 'publish_deployed') return ['اكتمل الدمج والنشر وفحص الصحة', 'approved'];
  if (status === 'publish_result_unknown') return ['نتيجة الدمج أو النشر غير مؤكدة — لا تكرر المحاولة', 'pending'];
  if (status === 'publish_dispatch_failed') return ['حالة إرسال قديمة غير محسومة — افحص GitHub Actions ولا تكرر الإرسال', 'pending'];
  if (status === 'implementation_failed') return ['تعذر تجهيز التغيير — يمكن إعادة المحاولة', 'rejected'];
  if (status === 'approved_for_manual_implementation') return ['موافق عليه للتنفيذ اليدوي', 'approved'];
  if (status === 'rejected') return ['مرفوض', 'rejected'];
  return [status || 'غير معروف', ''];
}

function appendProposalPlan(card, proposal) {
  const panel = document.createElement('section');
  panel.className = 'team-proposal-plan';
  const heading = document.createElement('h4');
  heading.textContent = 'الخطة التي يقترح الفريق تنفيذها بعد موافقتك';
  panel.appendChild(heading);

  const addLine = (label, value) => {
    const block = document.createElement('div');
    block.className = 'team-proposal-field';
    const title = document.createElement('strong');
    title.textContent = label;
    const text = document.createElement('p');
    text.textContent = String(value || 'غير متاح');
    block.append(title, text);
    panel.appendChild(block);
  };
  addLine('فرصة التطوير التي رصدها الفريق', proposal.opportunity || proposal.problem);
  addLine('الفائدة المتوقعة', proposal.benefit);
  addLine('لماذا اختير هذا الاقتراح', proposal.whySelected);
  addLine('مستوى المخاطر المقترح', proposal.riskLevel === 'low' ? 'منخفض' : 'متوسط');
  const score = proposal.priorityScore || {};
  addLine('تقييم الأولوية (من 5)', [
    'قيمة للمستخدم: ' + (score.userImpact || '—'),
    'الجِدّة: ' + (score.novelty || '—'),
    'قابلية التنفيذ: ' + (score.feasibility || '—'),
    'قوة الدليل: ' + (score.confidence || '—'),
    'المجموع: ' + (score.total || '—') + '/100'
  ].join(' · '));

  const addList = (label, items) => {
    if (!Array.isArray(items) || !items.length) return;
    const block = document.createElement('div');
    block.className = 'team-proposal-field';
    const title = document.createElement('strong');
    title.textContent = label;
    const list = document.createElement('ol');
    for (const item of items) {
      const li = document.createElement('li');
      li.textContent = typeof item === 'string' ? item : String(item?.path || '') + ': ' + String(item?.detail || '');
      list.appendChild(li);
    }
    block.append(title, list);
    panel.appendChild(block);
  };
  addList('أفكار أخرى قارنها الفريق قبل الاختيار', proposal.candidateIdeas);
  addList('خطوات التنفيذ بالتحديد', proposal.steps);
  addList('الملفات التي راجعها الفريق', proposal.files);
  addList('الافتراضات التي تحتاج تحققًا', proposal.assumptions);
  addList('المقايضات والآثار المحتملة', proposal.tradeoffs);
  addList('الأدلة من الكود', proposal.evidence);
  addList('شروط قبول التحديث', proposal.acceptanceCriteria);
  addList('الاختبارات المطلوبة', proposal.testPlan);
  const note = document.createElement('p');
  note.className = 'team-status';
  note.textContent = 'لم يتم تعديل أي ملف حتى الآن. زر الموافقة سينشئ فرعًا وPull Request مسودة فقط؛ الدمج والنشر يحتاجان موافقتك النهائية المنفصلة.';
  panel.appendChild(note);
  card.appendChild(panel);
}

function makeTaskCard(task) {
  const card = document.createElement('article');
  card.className = 'team-card';
  card.dataset.taskId = String(task.id || '');
  card.dataset.source = String(task.source || 'admin_request');
  if (teamActionInFlight.has(String(task.id || ''))) card.setAttribute('aria-busy', 'true');
  const isProactiveProposal = task.source === 'scheduled_proposal';
  const isHermesRequest = task.source === 'hermes_agent';
  const title = document.createElement('h3');
  title.textContent = task.proposal?.title || task.task || 'مهمة بدون عنوان';
  const meta = document.createElement('p');
  meta.className = 'team-meta';
  let [label, stateClass] = statusLabel(task.status);
  if (isProactiveProposal && task.status === 'pending_review') label = 'اقتراح تلقائي — بانتظار قرارك';
  if (isHermesRequest && task.status === 'pending_review') label = 'طلب Hermes — بانتظار قرارك';
  const sourceLabel = isProactiveProposal ? 'اقتراح استباقي من الفريق' : isHermesRequest ? 'طلب من Hermes Agent' : 'مهمة أدمن';
  meta.textContent = `${sourceLabel} · ${new Date(task.createdAt || Date.now()).toLocaleString('ar-EG')} · ${task.reviewer || 'لا توجد مراجعة ثانية'}`;
  const chip = document.createElement('span');
  chip.className = `team-chip ${stateClass}`;
  chip.textContent = label;
  const report = document.createElement('div');
  report.className = 'team-report';
  report.textContent = task.report || 'لا يوجد تقرير.';
  const reportCopyButton = document.createElement('button');
  reportCopyButton.type = 'button';
  reportCopyButton.className = 'team-button secondary';
  reportCopyButton.style.cssText = 'min-height:46px;margin-top:10px;';
  reportCopyButton.textContent = '📋 نسخ تقرير الفريق';
  reportCopyButton.setAttribute('aria-label', 'نسخ تقرير فريق العوامي');
  reportCopyButton.addEventListener('click', () => copyTextToClipboard(report.textContent, reportCopyButton));
  const decisionBriefButton = document.createElement('button');
  decisionBriefButton.type = 'button';
  decisionBriefButton.className = 'team-button secondary';
  decisionBriefButton.style.cssText = 'min-height:46px;margin-top:10px;margin-inline-start:8px;';
  decisionBriefButton.textContent = '🧾 نسخ ملخص القرار';
  decisionBriefButton.setAttribute('aria-label', 'نسخ ملخص قرار هذه المهمة');
  decisionBriefButton.addEventListener('click', () => copyTextToClipboard(
    buildElaWamyTaskDecisionBrief(task),
    decisionBriefButton
  ));
  card.append(title, meta, chip);
  if (isProactiveProposal && task.proposal) appendProposalPlan(card, task.proposal);
  if (task.aiReviewStatus) {
    const reviewSummary = document.createElement('p');
    reviewSummary.className = 'team-meta';
    reviewSummary.textContent = 'مراجعة المساعدين: ' + (task.aiReviewStatus === 'passed' ? 'نجحت المجموعات الثماني على نسخة الكود نفسها' : task.aiReviewStatus === 'changes_required' ? 'توجد ملاحظات أو مراجعات غير محسومة' : 'لم تكتمل بعد');
    card.appendChild(reviewSummary);
  }
  if (Number(task.autoRevisionAttempts || 0) > 0) {
    const autoRevision = document.createElement('p');
    autoRevision.className = 'team-meta';
    autoRevision.textContent = 'إصلاحات المراجعة التلقائية: ' + Number(task.autoRevisionAttempts) + ' من 2 محاولتين.';
    card.appendChild(autoRevision);
  }
  if (task.autoRevisionStopReason) {
    const autoStop = document.createElement('p');
    autoStop.className = 'team-meta';
    const stopLabels = {
      max_auto_revisions_reached: 'وصل الفريق للحد الأقصى من محاولات الإصلاح؛ يلزم قرار بشري.',
      high_risk_findings_need_human_review: 'توجد ملاحظة عالية الخطورة؛ أوقف الفريق الإصلاح التلقائي لحماية الموقع.',
      review_contains_uncertainty: 'المراجعة غير حاسمة؛ أوقف الفريق الإصلاح التلقائي لحين مراجعة الأدلة.',
      no_safe_actionable_findings: 'لم يجد الفريق إصلاحًا منخفض أو متوسط الخطورة يمكنه تنفيذه بأمان.',
      review_reports_missing: 'تقارير المراجعة غير مكتملة؛ أوقف الفريق التنفيذ.',
      review_not_actionable: 'نتيجة المراجعة لا تسمح بالإصلاح التلقائي.'
    };
    autoStop.textContent = 'سبب إيقاف الإصلاح الذاتي: ' + (stopLabels[task.autoRevisionStopReason] || task.autoRevisionStopReason);
    card.appendChild(autoStop);
  }
  if (Array.isArray(task.aiReviewReports) && task.aiReviewReports.length) {
    const reviews = document.createElement('details');
    reviews.className = 'team-review-details';
    const summary = document.createElement('summary'); summary.textContent = 'تقارير مراجعة المجموعات الثماني (80 تخصصًا)';
    reviews.appendChild(summary);
    for (const item of task.aiReviewReports) {
      const block = document.createElement('section'); block.className = 'team-review-item';
      const heading = document.createElement('strong'); heading.textContent = (item.groupName || item.groupId || 'مجموعة') + ' — ' + (item.verdict || 'UNSURE');
      const text = document.createElement('p'); text.textContent = item.summary || 'لا يوجد ملخص.';
      block.append(heading, text);
      for (const finding of (Array.isArray(item.findings) ? item.findings : [])) {
        const line = document.createElement('p'); line.textContent = '[' + (finding.severity || 'info') + '] ' + (finding.path || '') + ': ' + (finding.issue || '') + ' — ' + (finding.recommendation || '');
        block.appendChild(line);
      }
      reviews.appendChild(block);
    }
    card.appendChild(reviews);
  }
  if (task.repository) {
    const repoMeta = document.createElement('p');
    repoMeta.className = 'team-meta';
    repoMeta.textContent = `GitHub: ${task.repository.name || 'المستودع'} · الفرع ${task.repository.baseBranch || 'غير معروف'} · تمت قراءة ${task.repository.reviewedFiles || 0} ملفًا من أصل ${task.repository.totalFiles || 0}`;
    card.appendChild(repoMeta);
    if (Array.isArray(task.repository.reviewedPaths) && task.repository.reviewedPaths.length) {
      const paths = document.createElement('p');
      paths.className = 'team-meta';
      paths.textContent = `مسارات تمت مراجعتها: ${task.repository.reviewedPaths.join('، ')}`;
      card.appendChild(paths);
    }
  }
  card.append(reportCopyButton, decisionBriefButton, report);
  if (task.lastCommitSha) {
    const sha = document.createElement('p');
    sha.className = 'team-meta';
    sha.textContent = `نسخة الكود: ${task.lastCommitSha}`;
    card.appendChild(sha);
  }
  if (task.pullRequestUrl && /^https:\/\/github\.com\//i.test(task.pullRequestUrl)) {
    const prLink = document.createElement('a');
    prLink.href = task.pullRequestUrl;
    prLink.target = '_blank';
    prLink.rel = 'noopener noreferrer';
    prLink.textContent = `فتح Pull Request${task.pullRequestNumber ? ` #${task.pullRequestNumber}` : ''}`;
    card.appendChild(prLink);
    const previewBox = document.createElement('details');
    previewBox.className = 'team-preview';
    const previewSummary = document.createElement('summary'); previewSummary.textContent = 'معاينة الكود بأسلوب Acode — الملفات والفروق';
    const previewBody = document.createElement('div'); previewBody.className = 'team-preview-body';
    previewBody.textContent = 'اضغط لعرض فرق الكود المحفوظ في Pull Request.';
    previewBox.append(previewSummary, previewBody);
    previewBox.addEventListener('toggle', () => { if (previewBox.open && previewBody.dataset.loaded !== 'true') loadTaskPreview(task.id, previewBody); });
    card.appendChild(previewBox);
    const tests = document.createElement('p');
    tests.className = 'team-meta';
    tests.textContent = task.testsStatus === 'passed' ? 'الاختبارات نجحت' : 'حالة الاختبارات: لم تُشغّل بواسطة خادم العوامي؛ راجع خطة الاختبارات داخل Pull Request.';
    card.appendChild(tests);
    if (Array.isArray(task.changedFiles) && task.changedFiles.length) {
      const changed = document.createElement('p');
      changed.className = 'team-meta';
      changed.textContent = `الملفات المقترح تعديلها: ${task.changedFiles.map(file => file.path).join('، ')}`;
      card.appendChild(changed);
    }
  }
  if (task.implementationError) {
    const failure = document.createElement('p');
    failure.className = 'team-meta';
    failure.textContent = `سبب التعذر: ${task.implementationError}`;
    card.appendChild(failure);
  }
  if (['pending_review','draft_pr_created','ai_review_changes_required','final_review_checks_failed','final_review_preparation_failed','awaiting_final_approval','revision_failed'].includes(task.status)) {
    const revise = document.createElement('button'); revise.type = 'button'; revise.className = 'team-button secondary';
    revise.textContent = 'اطلب تعديلًا من فريق العوامي';
    revise.addEventListener('click', () => requestTaskRevision(task.id));
    const revisionRow = document.createElement('div'); revisionRow.className = 'team-card-actions'; revisionRow.appendChild(revise);
    card.appendChild(revisionRow);
  }
  if (task.status === 'pending_review' || task.status === 'implementation_failed') {
    const actions = document.createElement('div');
    actions.className = 'team-card-actions';
    if (task.status === 'pending_review') {
      const approve = document.createElement('button');
      approve.type = 'button'; approve.className = 'team-button'; approve.textContent = isProactiveProposal ? 'أيوه، نفّذ الخطة' : 'موافقة وإنشاء Pull Request مسودة';
      approve.addEventListener('click', () => decideTask(task.id, 'approve'));
      const reject = document.createElement('button');
      reject.type = 'button'; reject.className = 'team-button reject'; reject.textContent = isProactiveProposal ? 'لا، ارفض ولا تنفذ' : 'رفض المقترح';
      reject.addEventListener('click', () => decideTask(task.id, 'reject'));
      actions.append(approve, reject);
    } else {
      const retry = document.createElement('button');
      retry.type = 'button'; retry.className = 'team-button secondary'; retry.textContent = 'إعادة تجهيز Pull Request';
      retry.addEventListener('click', () => decideTask(task.id, 'retry'));
      actions.append(retry);
    }
    card.appendChild(actions);
  }
  const reviewStatuses = ['draft_pr_created','final_review_preparation_failed','final_review_checks_pending','final_review_checks_failed','awaiting_final_review'];
  const approvalStatuses = ['awaiting_final_approval','publish_pre_dispatch_failed','publish_verification_failed'];
  if (reviewStatuses.includes(task.status) || approvalStatuses.includes(task.status)) {
    const finalActions=document.createElement('div'); finalActions.className='team-card-actions';
    if(reviewStatuses.includes(task.status)) {
      const review=document.createElement('button'); review.type='button'; review.className='team-button secondary';
      review.textContent=['draft_pr_created','final_review_preparation_failed'].includes(task.status)?'تجهيز PR النهائي وفحص CI':'تحديث حالة فحوص CI';
      review.addEventListener('click',()=>prepareFinalReview(task.id)); finalActions.appendChild(review);
    }
    if(approvalStatuses.includes(task.status)) {
      const approve=document.createElement('button'); approve.type='button'; approve.className='team-button';
      approve.textContent=task.status==='awaiting_final_approval'?'موافقة نهائية على الدمج والنشر':'إصدار موافقة جديدة بعد مراجعة فشل GitHub Actions';
      approve.addEventListener('click',()=>approveFinalPublish(task.id,task.finalReviewHeadSha || task.lastCommitSha,task.status)); finalActions.appendChild(approve);
    }
    card.appendChild(finalActions);
  }
  if (task.publishWorkflowRunId && /^\d{1,20}$/.test(String(task.publishWorkflowRunId))) {
    const runLink=document.createElement('a');
    runLink.href=`https://github.com/mhmdalwamy957-bit/Elawamy/actions/runs/${encodeURIComponent(task.publishWorkflowRunId)}`;
    runLink.target='_blank'; runLink.rel='noopener noreferrer';
    runLink.textContent=`فتح سجل GitHub Actions${task.publishWorkflowRunAttempt ? ` · المحاولة ${task.publishWorkflowRunAttempt}` : ''}`;
    card.appendChild(runLink);
  }
  if (task.publishMergeSha && /^[a-f0-9]{40}$/i.test(task.publishMergeSha)) {
    const merge=document.createElement('p'); merge.className='team-meta'; merge.textContent=`نسخة الدمج: ${task.publishMergeSha}`; card.appendChild(merge);
  }
  if(task.finalReviewError || task.publishError) {
    const line=document.createElement('p'); line.className='team-meta';
    line.textContent='آخر خطأ: ' + (task.finalReviewError || task.publishError); card.appendChild(line);
  }
  if (task.decisionNote) {
    const note = document.createElement('p');
    note.className = 'team-meta';
    note.textContent = `ملاحظة الأدمن: ${task.decisionNote}`;
    card.appendChild(note);
  }
  if (teamActionInFlight.has(String(task.id || ''))) {
    card.querySelectorAll('button').forEach(button => { button.disabled = true; });
  }
  return card;
}


async function loadTaskPreview(taskId, container) {
  container.textContent = 'جارٍ تحميل فروق الكود من GitHub…';
  try {
    const data = await apiRequest('/api/ai/team/tasks/' + encodeURIComponent(taskId) + '/preview');
    container.replaceChildren();
    const info = document.createElement('p'); info.className = 'team-meta';
    info.textContent = 'PR #' + data.pullRequestNumber + ' · ' + data.totalFiles + ' ملف · SHA ' + data.headSha + (data.truncated ? ' · المعاينة تعرض أول 40 ملفًا' : '');
    container.appendChild(info);
    for (const file of data.files || []) {
      const section = document.createElement('section'); section.className = 'team-code-file';
      const heading = document.createElement('h4'); heading.textContent = file.path + ' · ' + file.status + ' · +' + file.additions + ' / -' + file.deletions;
      const copyBtn = document.createElement('button'); copyBtn.type = 'button'; copyBtn.className = 'team-button secondary'; copyBtn.style.cssText = 'padding:6px 12px;font-size:12px;min-height:44px;margin:6px 0;'; copyBtn.textContent = '📋 نسخ كود الملف';
      copyBtn.setAttribute('aria-label', 'نسخ كود ' + file.path);
      copyBtn.addEventListener('click', () => copyTextToClipboard(file.patch || '', copyBtn));
      const pre = document.createElement('pre'); pre.className = 'team-code';
      pre.textContent = file.patch || 'لم يوفر GitHub نص فرق لهذا الملف (قد يكون ملفًا ثنائيًا أو تغييرًا كبيرًا). افتح Pull Request لفحصه.';
      section.append(heading, copyBtn, pre); container.appendChild(section);
    }
    container.dataset.loaded = 'true';
  } catch (error) { container.textContent = error.message || 'تعذر تحميل المعاينة.'; }
}

function requestTaskRevision(taskId) {
  const card = tasksList.querySelector('[data-task-id="' + String(taskId).replace(/[^A-Za-z0-9_-]/g, '') + '"]');
  if (!card) return;
  const existing = card.querySelector('.team-revision-editor');
  if (existing) { existing.remove(); return; }
  const editor = document.createElement('div'); editor.className = 'team-revision-editor';
  const label = document.createElement('label'); label.textContent = 'اكتب التعديل المطلوب من الفريق';
  const textarea = document.createElement('textarea'); textarea.maxLength = 2000; textarea.placeholder = 'اكتب ما تريد تغييره في الكود أو الواجهة…';
  const actions = document.createElement('div'); actions.className = 'team-card-actions';
  const send = document.createElement('button'); send.type = 'button'; send.className = 'team-button'; send.textContent = 'إرسال التعديل للفريق';
  const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'team-button secondary'; cancel.textContent = 'إلغاء';
  cancel.addEventListener('click', () => editor.remove());
  send.addEventListener('click', async () => {
    const note = textarea.value.trim();
    if (note.length < 4) { window.alert('اكتب تعديلًا واضحًا من 4 أحرف على الأقل.'); return; }
    send.disabled = true; send.textContent = 'جارٍ إرسال التعديل…';
    try {
      newResult.className = 'team-status'; newResult.textContent = 'تم إرسال طلب التعديل إلى فريق العوامي…';
      const result = await apiRequest('/api/ai/team/tasks/' + encodeURIComponent(taskId) + '/revise', { method: 'POST', body: JSON.stringify({ note }) });
      newResult.textContent = result.message || 'استلم الفريق تعليمات التعديل.';
      addTeamNotification('طلب تعديل جديد', 'تم إرسال تعليمات تعديل إلى فريق العوامي.');
      if (result.pullRequestUrl) {
        newResult.textContent += '\nبدأ الفريق المراجعة التلقائية وإصلاح الملاحظات الآمنة…';
        try {
          const review = await apiRequest('/api/ai/team/tasks/' + encodeURIComponent(taskId) + '/final-review', { method: 'POST', body: JSON.stringify({}) });
          newResult.textContent = review.status === 'awaiting_final_approval'
            ? 'نفّذ الفريق التعديل، وأصلح ملاحظات المراجعة الآمنة إن وجدت، واجتاز CI. النسخة بانتظار موافقتك النهائية.'
            : review.status === 'ai_review_changes_required'
              ? 'الفريق راجع التغيير وتوقف عند ملاحظات تحتاج قرارًا بشريًا: ' + String(review.autoRevisionStopReason || review.aiReviewSummary || 'راجع تفاصيل المراجعة في البطاقة.')
              : 'الفريق جهّز المراجعة. حالة CI: ' + String(review.ciStatus || review.status) + (Number(review.autoRevisionCountThisRun || 0) ? ' · إصلاحات تلقائية: ' + review.autoRevisionCountThisRun : '');
        } catch (reviewError) {
          newResult.textContent += '\nتعذر إكمال المراجعة التلقائية: ' + (reviewError.message || 'خطأ غير معروف') + '. يمكنك إعادة تجهيز المراجعة من البطاقة.';
        }
      }
      await loadTasks();
    } catch (error) {
      window.alert(error.message || 'تعذر إرسال طلب التعديل.');
      send.disabled = false; send.textContent = 'إرسال التعديل للفريق';
    }
  });
  actions.append(send, cancel); editor.append(label, textarea, actions); card.appendChild(editor); textarea.focus();
}

function renderTaskCards(tasks) {
  allTeamTasks = Array.isArray(tasks) ? tasks.slice() : [];
  filterAndRenderTeamTasks();
  tasksLoaded = true;
  if (tasksLastUpdated) tasksLastUpdated.textContent = 'آخر تحديث: ' + new Date().toLocaleTimeString('ar-EG');
}

async function loadTasks({ silent = false } = {}) {
  if (tasksLoadInProgress) return;
  tasksLoadInProgress = true;
  if (!tasksLoaded && !silent) tasksList.textContent = 'جارٍ تحميل التقارير والاقتراحات…';
  try {
    const data = await apiRequest('/api/ai/team/tasks');
    trackTeamNotifications(data.tasks);
    renderTaskCards(data.tasks);
    await loadAdminAuditLogs();
    await loadTeamGrowthMetrics();
    await loadTeamHealth();
  } catch (error) {
    if (!tasksLoaded) tasksList.textContent = error.message || 'تعذر تحميل التقارير.';
    else if (tasksLastUpdated) tasksLastUpdated.textContent = 'تعذر التحديث: ' + (error.message || 'خطأ اتصال');
  } finally {
    tasksLoadInProgress = false;
  }
}

async function saveSelectedUserStatus(userId, status) {
  try {
    await apiRequest('/api/admin/users/status', { method: 'POST', body: JSON.stringify({ userId, status }) });
    cachedAdminUsers = null;
    await loadAdminUsers();
    await loadAdminUserDetails(userId);
  } catch (error) { window.alert(error.message || 'تعذر تحديث حالة الحساب.'); }
}


async function prepareFinalReview(taskId) {
  if(!window.confirm('سيتم توجيه نفس Pull Request إلى main مع إبقائه مسودة حتى تكتمل فحوص CI؛ لن يحدث دمج أو نشر بهذه الخطوة.')) return;
  try {
    const result=await apiRequest(`/api/ai/team/tasks/${encodeURIComponent(taskId)}/final-review`,{method:'POST',body:JSON.stringify({})});
    newResult.className='team-status';
    const repairCount = Number(result.autoRevisionCountThisRun || 0);
    const reviewMessage=result.status==='ai_review_changes_required'
      ? ('أجرى الفريق ' + Number(result.autoRevisionAttempts || 0) + ' محاولة إصلاح آمنة ثم أوقف المراجعة بسبب: ' + String(result.autoRevisionStopReason || 'ملاحظات تحتاج قرارًا بشريًا') + '. راجع تقارير المجموعات. ' + (result.aiReviewSummary || ''))
      : result.ciStatus==='passed'
        ? ('نجحت مراجعة التخصصات الثمانين وفحوص CI على main. ' + (repairCount ? 'أصلح الفريق ' + repairCount + ' ملاحظة تلقائيًا. ' : '') + 'راجع PR #' + result.pullRequestNumber + ' ونسخة الكود ' + result.headSha + '، ثم استخدم الموافقة النهائية عند الاستعداد.')
        : result.ciStatus==='failed' ? ('فشلت فحوص CI (' + (result.failedCheck || 'فحص غير معروف') + '). لن يُسمح بالنشر.')
        : ('نجحت مراجعة الكود. ' + (repairCount ? 'أصلح الفريق ' + repairCount + ' ملاحظة تلقائيًا. ' : '') + 'فحوص CI لم تكتمل بعد؛ حدّث حالة الفحوص لاحقًا. النسخة: ' + result.headSha);
    newResult.textContent=result.recoveredFromConflict
      ? 'اكتشف الفريق تعارضًا في PR #' + result.supersededPullRequestNumber + '، وأعاد تنفيذ التغيير فوق أحدث main في PR مسودة جديد #' + result.pullRequestNumber + '.\n' + reviewMessage
      : reviewMessage;
    await loadTasks();
  } catch(error) { window.alert(error.message || 'تعذر تجهيز المراجعة النهائية.'); await loadTasks(); }
}

async function approveFinalPublish(taskId, headSha, taskStatus) {
  const sha=String(headSha || '');
  if(!/^[a-f0-9]{40}$/i.test(sha)) { window.alert('لا توجد نسخة SHA صالحة للموافقة النهائية.'); return; }
  const retryNotice = ['publish_pre_dispatch_failed','publish_verification_failed'].includes(String(taskStatus || ''))
    ? '\n\nهذه موافقة جديدة بعد فشل موثّق سابق. تأكد أنك راجعت سجل GitHub Actions وسبب الفشل.'
    : '';
  if(!window.confirm(`هل توافق نهائيًا على دمج PR ونشر هذه النسخة؟

SHA: ${sha}

سيعيد GitHub Actions التحقق من التوقيع ونجاح CI قبل الدمج.${retryNotice}`)) return;
  try {
    const result=await apiRequest(`/api/ai/team/tasks/${encodeURIComponent(taskId)}/final-approval`,{method:'POST',body:JSON.stringify({headSha:sha})});
    newResult.className='team-status';
    newResult.textContent=`قبل GitHub طلب الموافقة. الحالة: ${result.status}. لا تكرر الموافقة؛ ستصل النتيجة النهائية الموقّعة إلى لوحة الأدمن تلقائيًا.`;
    await loadTasks();
  } catch(error) { window.alert(error.message || 'تعذر إرسال الموافقة النهائية.'); await loadTasks(); }
}

async function decideTask(taskId, action, { fromNotification = false } = {}) {
  const taskKey = String(taskId || '');
  if (!taskKey || teamActionInFlight.has(taskKey)) return;
  let note = '';
  if (action === 'reject') {
    if (fromNotification) {
      note = 'رفض الأدمن من إشعار الهاتف؛ لا تنفذ.';
    } else {
      const card = tasksList.querySelector('[data-task-id="' + taskKey.replace(/[^A-Za-z0-9_-]/g, '') + '"]');
      const isProactive = card?.dataset.source === 'scheduled_proposal';
      note = window.prompt(
        isProactive ? 'سبب الرفض (اختياري، اترك السبب الافتراضي لو لا تريد التنفيذ):' : 'اكتب سبب رفض المقترح (4 أحرف على الأقل):',
        isProactive ? 'رفض الأدمن للمقترح؛ لا تنفذ.' : ''
      ) || '';
      if (note.trim().length < 4) return;
    }
  } else if (action === 'approve' && !fromNotification && !window.confirm('هل توافق على إنشاء التغيير البرمجي ورفعه في فرع مستقل وفتح Pull Request مسودة؟ لن يتم الدمج إلى main ولن يتم النشر. الاختبارات لن تُشغّل داخل خادم الإنتاج.')) {
    return;
  } else if (action === 'retry' && !window.confirm('إعادة محاولة إنشاء الفرع وPull Request للمهمة التي وافقت عليها سابقًا؟')) {
    return;
  }

  teamActionInFlight.add(taskKey);
  const activeCard = tasksList.querySelector('[data-task-id="' + taskKey.replace(/[^A-Za-z0-9_-]/g, '') + '"]');
  activeCard?.querySelectorAll('button').forEach(button => { button.disabled = true; });
  try {
    const result = await apiRequest(`/api/ai/team/tasks/${encodeURIComponent(taskKey)}/decision`, {
      method: 'POST', body: JSON.stringify({ action, note })
    });
    if (result.alreadyProcessed) {
      newResult.className = 'team-status';
      newResult.textContent = result.message || 'تم تسجيل القرار من قبل؛ تم تحديث حالة المهمة دون تكرار التنفيذ.';
      await loadTasks();
      return;
    }
    if (result.decision === 'reject' || result.status === 'rejected') {
      newResult.className = 'team-status';
      newResult.textContent = result.message || 'تم تسجيل الرفض. لم يتم تنفيذ أي تغيير.';
      await loadTasks();
      return;
    }
    if (result.pullRequestUrl) {
      newResult.className = 'team-status';
      newResult.textContent = 'تم إنشاء Pull Request مسودة. الفريق يبدأ الآن مراجعة التخصصات الثمانين، وسيصلح تلقائيًا الملاحظات الآمنة المنخفضة والمتوسطة حتى محاولتين…';
      try {
        const review = await apiRequest('/api/ai/team/tasks/' + encodeURIComponent(taskKey) + '/final-review', {
          method: 'POST',
          body: JSON.stringify({})
        });
        const repairCount = Number(review.autoRevisionCountThisRun || 0);
        newResult.textContent = review.status === 'awaiting_final_approval'
          ? 'اكتمل التنفيذ والمراجعة الذاتية. ' + (repairCount ? 'أصلح الفريق ' + repairCount + ' ملاحظة تلقائيًا، ' : '') + 'واجتاز CI. بقيت موافقتك النهائية فقط على الدمج والنشر.'
          : review.status === 'ai_review_changes_required'
            ? 'الفريق حاول الإصلاح الآمن وتوقف لأن هناك ملاحظات تحتاج مراجعتك: ' + String(review.autoRevisionStopReason || review.aiReviewSummary || 'افتح تقارير المراجعة في البطاقة.')
            : 'اكتملت مراجعة الكود. حالة فحوص CI: ' + String(review.ciStatus || review.status) + (repairCount ? ' · إصلاحات تلقائية: ' + repairCount : '') + '.';
      } catch (reviewError) {
        newResult.textContent = 'أنشأ الفريق Pull Request، لكن تعذر إكمال المراجعة التلقائية الآن: ' + (reviewError.message || 'خطأ غير معروف') + '. تستطيع إعادة تشغيل المراجعة من البطاقة.';
      }
    }
    await loadTasks();
  } catch (error) {
    if (String(error.message || '').includes('AI_TEAM_TASK_ALREADY_REVIEWED')) {
      newResult.className = 'team-status';
      newResult.textContent = 'تم اتخاذ القرار لهذه المهمة بالفعل. حدّثت القائمة حتى تظهر حالتها الحالية، ولم يُكرر الفريق التنفيذ.';
      await loadTasks();
    } else {
      newResult.className = 'team-status';
      newResult.textContent = (fromNotification ? 'تعذر تنفيذ قرار الإشعار: ' : '') + (error.message || 'تعذر حفظ قرار الأدمن.');
      if (!fromNotification) window.alert(error.message || 'تعذر حفظ قرار الأدمن.');
      await loadTasks();
    }
  } finally {
    teamActionInFlight.delete(taskKey);
    activeCard?.querySelectorAll('button').forEach(button => { button.disabled = false; });
  }
}

function consumePendingNotificationDecision() {
  const currentUrl = new URL(window.location.href);
  const taskId = String(currentUrl.searchParams.get('notificationTaskId') || '');
  const action = String(currentUrl.searchParams.get('notificationDecision') || '');
  if (!/^[A-Za-z0-9_-]{10,150}$/.test(taskId) || !['approve', 'reject'].includes(action)) return null;

  currentUrl.searchParams.delete('notificationTaskId');
  currentUrl.searchParams.delete('notificationDecision');
  const remainingUrl = currentUrl.pathname + currentUrl.search + currentUrl.hash;
  window.history.replaceState(window.history.state, document.title, remainingUrl);
  return { taskId, action };
}

async function handlePendingNotificationDecision(tasks) {
  const pending = consumePendingNotificationDecision();
  if (!pending) return;
  const task = (Array.isArray(tasks) ? tasks : []).find(item => String(item?.id || '') === pending.taskId);
  if (!task || task.source !== 'scheduled_proposal') {
    newResult.className = 'team-status';
    newResult.textContent = 'تعذر اعتماد القرار: الإشعار لا يرتبط باقتراح يومي معروف في فريق العوامي.';
    return;
  }
  if (String(task.status || '') !== 'pending_review') {
    newResult.className = 'team-status';
    newResult.textContent = 'لم يتم تنفيذ قرار الإشعار مرة أخرى؛ حالة الاقتراح الحالية: ' + String(task.status || 'غير معروفة') + '.';
    await loadTasks({ silent: true });
    return;
  }

  newResult.className = 'team-status';
  newResult.textContent = pending.action === 'approve'
    ? 'استلم فريق العوامي موافقتك من إشعار الهاتف. يبدأ تجهيز Pull Request مسودة؛ لا يوجد دمج أو نشر تلقائي.'
    : 'استلم فريق العوامي رفضك من إشعار الهاتف. لن يبدأ تنفيذ هذا الاقتراح.';
  await decideTask(pending.taskId, pending.action, { fromNotification: true });
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const task = taskInput.value.trim();
  if (!task || busy) return;
  busy = true;
  runButton.disabled = true;
  refreshButton.disabled = true;
  runButton.textContent = 'الفريق يراجع المهمة…';
  newResult.className = 'team-status';
  newResult.textContent = 'يجهز Gemini تقريره، ثم يراجع OpenRouter التقرير والملفات بصورة مستقلة، ويحسم Gemini الاختلافات.';
  try {
    const data = await apiRequest('/api/ai/team/tasks', {
      method: 'POST', body: JSON.stringify({ task })
    });
    newResult.textContent = `تم إنشاء التقرير وهو الآن بانتظار قرار الأدمن.\nالمستودع: ${data.repository?.name || 'غير معروف'}\nالملفات المقروءة: ${data.repository?.reviewedFiles || 0} من أصل ${data.repository?.totalFiles || 0}\nالمجموعات: 8 · التخصصات: 80\nالمراجعة: Gemini + OpenRouter مع حسم اختلافات Gemini\nالمراجع الأول: ${data.reviewer || 'غير متاح'}\n\n${data.report || ''}`;
    taskInput.value = '';
    await loadTasks();
  } catch (error) {
    newResult.textContent = error.message || 'تعذر تشغيل الفريق.';
  } finally {
    busy = false;
    runButton.disabled = !canRunTeam;
    taskInput.disabled = !canRunTeam;
    refreshButton.disabled = false;
    runButton.textContent = 'شغّل فريق التطوير';
  }
});

refreshButton.addEventListener('click', () => loadTasks());
teamAuditRefreshButton?.addEventListener('click', () => loadAdminAuditLogs());
teamGrowthRefresh?.addEventListener('click', () => loadTeamGrowthMetrics());
teamHealthRefreshButton?.addEventListener('click', () => loadTeamHealth());
proposalNowButton?.addEventListener('click', async () => {
  proposalNowButton.disabled = true;
  proposalNowStatus.textContent = 'جارٍ إرسال طلب مراجعة فورية للفريق…';
  try {
    const result = await apiRequest('/api/ai/team/proposals/run-now', {
      method: 'POST',
      body: JSON.stringify({})
    });
    proposalNowStatus.textContent = result.message || 'تم إرسال طلب المراجعة. حدّث المهام بعد اكتمال التشغيل.';
  } catch (error) {
    proposalNowStatus.textContent = error.message || 'تعذر تشغيل اقتراح جديد الآن.';
  } finally {
    proposalNowButton.disabled = false;
  }
});
settingsSaveButton?.addEventListener('click', async () => {
  settingsSaveButton.disabled = true;
  settingsStatus.textContent = 'جارٍ حفظ عدد المرات واختيارات الإشعارات…';
  try {
    const saved = await apiRequest('/api/ai/team/settings', {
      method: 'POST',
      body: JSON.stringify(readAiTeamSettingsForm())
    });
    applyAiTeamSettings(saved);
    settingsStatus.textContent = 'تم حفظ إعداداتك. سيعمل الفريق وفق العدد وأنواع الإشعارات التي اخترتها.';
  } catch (error) {
    settingsStatus.textContent = error.message || 'تعذر حفظ الإعدادات.';
  } finally {
    settingsSaveButton.disabled = false;
  }
});
notifyEnableButton?.addEventListener('click', async () => {
  if (teamPushNotificationsRegistered) return;
  notifyEnableButton.disabled = true;
  try {
    await enableTeamPushNotifications({ askPermission: true, sendTest: true });
  } catch (error) {
    notificationStatus.textContent = error.message || 'تعذر تفعيل إشعارات الهاتف.';
    if (!teamPushNotificationsRegistered) notifyEnableButton.disabled = false;
  }
});
userSearchButton?.addEventListener('click', loadAdminUsers);
userSearchInput?.addEventListener('keydown', event => {
  if (event.key === 'Enter') { event.preventDefault(); loadAdminUsers(); }
});


function applyAiTeamSettings(settings = {}) {
  const dailyCount = Number(settings.proposalsPerDay ?? settings.frequencyPerDay ?? 5);
  if (proposalFrequencySelect) proposalFrequencySelect.value = String([5, 10].includes(dailyCount) ? dailyCount : 5);
  const incoming = settings.notifications || {};
  notificationPreferences = {
    proposals: typeof incoming.proposals === 'boolean' ? incoming.proposals : true,
    taskUpdates: typeof incoming.taskUpdates === 'boolean' ? incoming.taskUpdates : true,
    deploymentUpdates: typeof incoming.deploymentUpdates === 'boolean' ? incoming.deploymentUpdates : true
  };
  for (const [key, input] of Object.entries(notificationPreferenceInputs)) {
    if (input) input.checked = notificationPreferences[key];
  }
}

function readAiTeamSettingsForm() {
  return {
    proposalsPerDay: Number(proposalFrequencySelect?.value || 5),
    notifications: Object.fromEntries(Object.entries(notificationPreferenceInputs).map(([key, input]) => [
      key, Boolean(input?.checked)
    ]))
  };
}

async function refreshTeamNotificationDiagnostics() {
  const permission = 'Notification' in window ? Notification.permission : 'unsupported';
  let registeredDevices = null;
  try {
    const status = await apiRequest('/api/ai/team/notifications/status');
    registeredDevices = Number(status.registeredDevices || 0);
  } catch {}
  if (permission === 'denied') {
    notificationStatus.textContent = 'إشعارات Chrome محظورة لهذا الموقع. افتح إعدادات Chrome في أندرويد > إعدادات المواقع > الإشعارات > elawamy-8d7e9.web.app، ثم اختر سماح، وبعدها ارجع واضغط «تفعيل إشعارات الهاتف مرة واحدة».';
  } else if (permission === 'default') {
    notificationStatus.textContent = 'لم تمنح الموقع إذن الإشعارات بعد. اضغط «تفعيل إشعارات الهاتف مرة واحدة وإرسال تجربة» واسمح بالطلب الذي يظهر من Chrome.';
  } else if (permission === 'unsupported') {
    notificationStatus.textContent = 'المتصفح الحالي لا يوفر واجهة إشعارات النظام. افتح لوحة الفريق في Chrome على HTTPS.';
  } else if (registeredDevices === null) {
    notificationStatus.textContent = 'إذن Chrome مسموح، لكن تعذر فحص تسجيل Firebase الآن. اضغط «تفعيل إشعارات الهاتف مرة واحدة وإرسال تجربة» لإكمال التسجيل.';
  } else if (registeredDevices === 0) {
    notificationStatus.textContent = 'إذن Chrome مسموح، لكن Firebase لا يجد اشتراكًا مسجلًا لهذا الحساب على جهازك. اضغط «تفعيل إشعارات الهاتف مرة واحدة وإرسال تجربة» لإكمال التسجيل.';
  } else {
    notificationStatus.textContent = 'إذن Chrome مسموح وFirebase يجد ' + registeredDevices + ' جهازًا مسجلًا لهذا الحساب. الإشعارات مفعّلة تلقائيًا ولا تحتاج إلى الضغط مرة أخرى.';
    markTeamNotificationsEnabled();
  }
}

function markTeamNotificationsEnabled() {
  teamPushNotificationsRegistered = true;
  if (!notifyEnableButton) return;
  notifyEnableButton.textContent = 'الإشعارات مفعّلة تلقائيًا';
  notifyEnableButton.disabled = true;
  notifyEnableButton.setAttribute('aria-label', 'إشعارات الهاتف مفعّلة تلقائيًا على هذا الجهاز');
}

async function enableTeamPushNotifications({ askPermission = false, sendTest = false } = {}) {
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !window.isSecureContext) {
    throw new Error('هذا المتصفح أو الاتصال لا يدعم إشعارات الهاتف الآمنة. افتح الموقع عبر HTTPS في Chrome.');
  }
  if (askPermission && Notification.permission === 'denied') {
    throw new Error('Chrome حظر إذن الإشعارات لهذا الموقع. افتح Chrome > إعدادات المواقع > الإشعارات > elawamy-8d7e9.web.app واختر سماح، ثم ارجع واضغط زر تفعيل الإشعارات.');
  }
  if (askPermission && Notification.permission !== 'granted') {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') throw new Error('لم تسمح بإشعارات الهاتف. يمكنك تفعيلها من إعدادات الموقع في المتصفح.');
  }
  if (Notification.permission !== 'granted') return false;

  const messagingSdk = await import('https://www.gstatic.com/firebasejs/12.1.0/firebase-messaging.js');
  if (!(await messagingSdk.isSupported())) {
    throw new Error('خدمات Push غير مدعومة على هذا المتصفح أو الجهاز.');
  }
  const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js', { scope: '/', updateViaCache: 'none' });
  try { await registration.update(); } catch {}
  await navigator.serviceWorker.ready;
  messagingInstance = messagingSdk.getMessaging(app);

  const tokenOptions = { serviceWorkerRegistration: registration };
  if (fcmVapidKey) tokenOptions.vapidKey = fcmVapidKey;
  const token = await messagingSdk.getToken(messagingInstance, tokenOptions);
  if (!token) throw new Error('لم يرجع Firebase رمز إشعار لهذا الجهاز.');
  await apiRequest('/api/ai/team/notifications/register', {
    method: 'POST',
    body: JSON.stringify({ token })
  });
  // The subscription is saved; the browser permission and token are reused automatically.
  // No repeated user tap is required on later visits.
  markTeamNotificationsEnabled();

  if (!foregroundMessageUnsubscribe) {
    foregroundMessageUnsubscribe = messagingSdk.onMessage(messagingInstance, payload => {
      const data = payload.data || payload.notification || {};
      addTeamNotification(
        data.title || 'تحديث من فريق العوامي',
        data.body || 'وصل تحديث جديد للفريق.',
        {
          category: String(data.category || 'taskUpdates'),
          actionTaskId: String(data.actionTaskId || '')
        }
      );
      loadTasks({ silent: true });
    });
  }

  if (sendTest) {
    const testResult = await apiRequest('/api/ai/team/notifications/test', { method: 'POST', body: JSON.stringify({}) });
    const accepted = Number(testResult.sent || 0);
    const rejected = Number(testResult.failed || 0);
    notificationStatus.textContent = accepted > 0 && rejected === 0
      ? 'أكد Firebase قبول الإشعار التجريبي إلى ' + accepted + ' جهاز. هذا لا يثبت وحده أن أندرويد عرضه؛ تحقق من شريط الإشعارات وإعدادات Chrome وأندرويد ووضع عدم الإزعاج.'
      : 'نتيجة اختبار Firebase: قُبل ' + accepted + ' وفشل ' + rejected + ' جهاز. راجع إذن Chrome وإعدادات إشعارات أندرويد.';
  } else {
    notificationStatus.textContent = 'تم تجديد اشتراك إشعارات هذا الجهاز.';
  }
  if (!sendTest) {
    notificationStatus.textContent = 'تم تفعيل إشعارات الهاتف لهذا الجهاز. ستصل التنبيهات تلقائيًا دون الضغط على الزر مرة أخرى.';
    await refreshTeamNotificationDiagnostics();
  }
  return true;
}

onAuthStateChanged(auth, async user => {
  if (!user) {
    currentUser = null;
    initializedAdminUid = '';
    authStatus.textContent = 'يجب تسجيل الدخول بحساب الأدمن.';
    window.location.replace('/login?redirect=' + encodeURIComponent(window.location.pathname + window.location.search));
    return;
  }
  if (initializedAdminUid === user.uid) return;
  initializedAdminUid = user.uid;
  currentUser = user;
  try {
    // This one read both verifies admin access and populates the first screen.
    const initialTasks = await apiRequest('/api/ai/team/tasks');
    try {
      const savedSettings = await apiRequest('/api/ai/team/settings');
      applyAiTeamSettings(savedSettings);
      settingsStatus.textContent = 'تم تحميل إعداداتك المحفوظة.';
    } catch (settingsError) {
      settingsStatus.textContent = settingsError.message || 'تعذر تحميل إعدادات الأدمن.';
    }
    authStatus.textContent = 'تم التحقق من صلاحية الأدمن: ' + (user.email || 'الحساب الحالي');
    try {
      const github = await apiRequest('/api/ai/team/github/status');
      githubStatus.textContent = 'GitHub متصل: ' + github.repository + ' · الفرع الأساسي: ' + github.baseBranch + ' · ' + github.totalFiles + ' ملفًا في المستودع';
      const providers = github.aiProviders || {};
      fcmVapidKey = String(github.fcmVapidKey || '');
      const freeQuota = github.openRouterQuota?.freeModelDailyRequests;
      const hasFreeQuota = !github.openRouterQuota?.available || !freeQuota || Number(freeQuota.remaining) > 0;
      canRunTeam = providers.dualReviewReady === true && hasFreeQuota;
      const freeQuotaLabel = github.openRouterQuota?.available && freeQuota
        ? ' · حصة OpenRouter المجانية اليوم: ' + Number(freeQuota.remaining) + ' متبقية من ' + Number(freeQuota.limit)
        : '';
      providerStatus.textContent = 'Gemini: ' + (providers.geminiConfigured ? 'جاهز' : 'غير مضبوط') +
        ' · OpenRouter: ' + (providers.openRouterConfigured ? 'جاهز' : 'غير مضبوط') +
        ' · النموذج: ' + (providers.openRouterModel || 'openrouter/free') +
        ' · المراجعة المتبادلة: ' + (canRunTeam ? 'جاهزة' : 'متوقفة حتى ضبط المفتاحين والنموذج المجاني') +
        freeQuotaLabel;
      taskInput.disabled = !canRunTeam;
      runButton.disabled = !canRunTeam;
      if (providers.dualReviewReady && !hasFreeQuota) {
        newResult.textContent = 'انتهت الحصة اليومية المجانية لـ OpenRouter. ستتجدد تلقائيًا بعد إعادة تعيين عداد OpenRouter؛ لم يتم تشغيل مراجعة أحادية أو نموذج مدفوع.';
      } else if (!canRunTeam) {
        newResult.textContent = 'أضف OPENROUTER_API_KEY في Vercel Production واضبط GEMINI_API_KEY؛ لا يسمح النظام بتشغيل مراجعة Gemini وحدها.';
      }
      if (!fcmVapidKey && 'Notification' in window && Notification.permission === 'granted') {
        notificationStatus.textContent = 'إذن إشعارات Chrome مسموح. يستخدم Firebase مفتاح Web Push الافتراضي للمشروع ما لم تضبط مفتاحًا عامًا مخصصًا.';
      }
    } catch (githubError) {
      githubStatus.textContent = githubError.message || 'تعذر الاتصال بمستودع GitHub. راجع GITHUB_TOKEN وصلاحيات المستودع.';
      canRunTeam = false;
      taskInput.disabled = true;
      runButton.disabled = true;
      if (providerStatus) providerStatus.textContent = 'تعذر قراءة حالة مزودي الذكاء الاصطناعي؛ لا يمكن تشغيل مراجعة أحادية.';
    }

    refreshButton.disabled = false;
    await refreshTeamNotificationDiagnostics();
    trackTeamNotifications(initialTasks.tasks);
    renderTaskCards(initialTasks.tasks);
    await loadAdminAuditLogs();
    await handlePendingNotificationDecision(initialTasks.tasks);

    // Reuse an existing system permission without showing a second prompt.
    if ('Notification' in window && Notification.permission === 'granted') {
      enableTeamPushNotifications({ askPermission: false, sendTest: false }).catch(error => {
        notificationStatus.textContent = error.message || 'تعذر تجديد اشتراك إشعارات الهاتف.';
      });
    }
  } catch (error) {
    authStatus.textContent = error.message || 'لا تملك صلاحية الوصول إلى هذه اللوحة.';
    taskInput.disabled = true;
    runButton.disabled = true;
    refreshButton.disabled = true;
    if (githubStatus) githubStatus.textContent = 'لم يتم التحقق من اتصال GitHub لأن صلاحية الأدمن غير متاحة.';
  }
});
