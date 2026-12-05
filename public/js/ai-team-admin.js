import { auth, onAuthStateChanged, getIdToken } from './firebase.js';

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
let currentUser = null;
let busy = false;
let canRunTeam = false;
let notificationBaselineReady = false;
let pollingStarted = false;
let observedTaskStatuses = new Map();
let teamNotificationHistory = [];
let cachedAdminUsers = null;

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


function addTeamNotification(title, body) {
  const item = { title: String(title || 'تحديث من فريق العوامي'), body: String(body || ''), time: new Date() };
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
  if ('Notification' in window && Notification.permission === 'granted') {
    try { new Notification(item.title, { body: item.body, tag: 'elawamy-ai-team' }); } catch {}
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
    if (!previous) addTeamNotification('مهمة جديدة في فريق العوامي', String(task.task || 'تمت إضافة مهمة جديدة.').slice(0, 180));
    else if (previous !== status) {
      const [label] = statusLabel(status);
      addTeamNotification('تغيّرت حالة مهمة', String(task.task || 'مهمة فريق العوامي').slice(0, 100) + ' — ' + label);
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

function makeTaskCard(task) {
  const card = document.createElement('article');
  card.className = 'team-card';
  card.dataset.taskId = String(task.id || '');
  const title = document.createElement('h3');
  title.textContent = task.task || 'مهمة بدون عنوان';
  const meta = document.createElement('p');
  meta.className = 'team-meta';
  const [label, stateClass] = statusLabel(task.status);
  meta.textContent = `${new Date(task.createdAt || Date.now()).toLocaleString('ar-EG')} · ${task.reviewer || 'لا توجد مراجعة ثانية'}`;
  const chip = document.createElement('span');
  chip.className = `team-chip ${stateClass}`;
  chip.textContent = label;
  const report = document.createElement('div');
  report.className = 'team-report';
  report.textContent = task.report || 'لا يوجد تقرير.';
  card.append(title, meta, chip);
  if (task.aiReviewStatus) {
    const reviewSummary = document.createElement('p');
    reviewSummary.className = 'team-meta';
    reviewSummary.textContent = 'مراجعة المساعدين: ' + (task.aiReviewStatus === 'passed' ? 'نجحت المجموعات الثماني على نسخة الكود نفسها' : task.aiReviewStatus === 'changes_required' ? 'توجد ملاحظات أو مراجعات غير محسومة' : 'لم تكتمل بعد');
    card.appendChild(reviewSummary);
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
  card.appendChild(report);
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
      approve.type = 'button'; approve.className = 'team-button'; approve.textContent = 'موافقة وإنشاء Pull Request مسودة';
      approve.addEventListener('click', () => decideTask(task.id, 'approve'));
      const reject = document.createElement('button');
      reject.type = 'button'; reject.className = 'team-button reject'; reject.textContent = 'رفض المقترح';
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
      const pre = document.createElement('pre'); pre.className = 'team-code';
      pre.textContent = file.patch || 'لم يوفر GitHub نص فرق لهذا الملف (قد يكون ملفًا ثنائيًا أو تغييرًا كبيرًا). افتح Pull Request لفحصه.';
      section.append(heading, pre); container.appendChild(section);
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
      await loadTasks();
    } catch (error) {
      window.alert(error.message || 'تعذر إرسال طلب التعديل.');
      send.disabled = false; send.textContent = 'إرسال التعديل للفريق';
    }
  });
  actions.append(send, cancel); editor.append(label, textarea, actions); card.appendChild(editor); textarea.focus();
}

async function loadTasks() {
  tasksList.textContent = 'جارٍ تحميل التقارير…';
  try {
    const data = await apiRequest('/api/ai/team/tasks');
    trackTeamNotifications(data.tasks);
    tasksList.replaceChildren();
    if (!Array.isArray(data.tasks) || data.tasks.length === 0) {
      tasksList.textContent = 'لا توجد مهام حتى الآن. اكتب أول مهمة للفريق.';
      return;
    }
    for (const task of data.tasks) tasksList.appendChild(makeTaskCard(task));
  } catch (error) {
    tasksList.textContent = error.message || 'تعذر تحميل التقارير.';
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
    const reviewMessage=result.status==='ai_review_changes_required'
      ? ('أوقفت مراجعة التخصصات الثمانين الموافقة النهائية. راجع تقارير المجموعات واطلب التعديل من الفريق. ' + (result.aiReviewSummary || ''))
      : result.ciStatus==='passed'
        ? ('نجحت مراجعة التخصصات الثمانين وفحوص CI على main. راجع PR #' + result.pullRequestNumber + ' ونسخة الكود ' + result.headSha + '، ثم استخدم الموافقة النهائية عند الاستعداد.')
        : result.ciStatus==='failed' ? ('فشلت فحوص CI (' + (result.failedCheck || 'فحص غير معروف') + '). لن يُسمح بالنشر.')
        : ('تم تجهيز PR على main. فحوص CI لم تكتمل بعد؛ حدّث حالة الفحوص لاحقًا. النسخة: ' + result.headSha);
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

async function decideTask(taskId, action) {
  let note = '';
  if (action === 'reject') {
    note = window.prompt('اكتب سبب رفض المقترح (4 أحرف على الأقل):') || '';
    if (note.trim().length < 4) return;
  } else if (action === 'approve' && !window.confirm('هل توافق على إنشاء التغيير البرمجي ورفعه في فرع مستقل وفتح Pull Request مسودة؟ لن يتم الدمج إلى main ولن يتم النشر. الاختبارات لن تُشغّل داخل خادم الإنتاج.')) {
    return;
  } else if (action === 'retry' && !window.confirm('إعادة محاولة إنشاء الفرع وPull Request للمهمة التي وافقت عليها سابقًا؟')) {
    return;
  }
  try {
    const result = await apiRequest(`/api/ai/team/tasks/${encodeURIComponent(taskId)}/decision`, {
      method: 'POST', body: JSON.stringify({ action, note })
    });
    if (result.pullRequestUrl) {
      newResult.className = 'team-status';
      newResult.textContent = `تم إنشاء Pull Request مسودة على فرع ${result.branch || ''}. لم يتم الدمج أو النشر، والاختبارات لم تُشغّل بعد.`;
    }
    await loadTasks();
  } catch (error) {
    window.alert(error.message || 'تعذر حفظ قرار الأدمن.');
  }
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

refreshButton.addEventListener('click', loadTasks);
notifyEnableButton?.addEventListener('click', async () => {
  if (!('Notification' in window)) { notificationStatus.textContent = 'هذا المتصفح لا يدعم إشعارات النظام؛ ستظل التنبيهات ظاهرة داخل اللوحة.'; return; }
  try {
    const permission = await Notification.requestPermission();
    notificationStatus.textContent = permission === 'granted' ? 'تم تفعيل إشعارات المتصفح أثناء تشغيل اللوحة.' : 'لم يتم منح إذن الإشعارات. ستظل التنبيهات داخل اللوحة.';
  } catch { notificationStatus.textContent = 'تعذر طلب إذن الإشعارات في هذا المتصفح.'; }
});
userSearchButton?.addEventListener('click', loadAdminUsers);
userSearchInput?.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); loadAdminUsers(); } });

function startTeamPolling() {
  if (pollingStarted) return;
  pollingStarted = true;
  window.setInterval(() => {
    if (currentUser && document.visibilityState === 'visible') loadTasks();
  }, 30_000);
  document.addEventListener('visibilitychange', () => {
    if (currentUser && document.visibilityState === 'visible') loadTasks();
  });
}

onAuthStateChanged(auth, async user => {
  if (!user) {
    authStatus.textContent = 'يجب تسجيل الدخول بحساب الأدمن.';
    window.location.replace('/login?redirect=%2Fai-team-admin.html');
    return;
  }
  currentUser = user;
  try {
    // A protected API call is the authority for admin access; hiding buttons is not security.
    await apiRequest('/api/ai/team/tasks');
    authStatus.textContent = `تم التحقق من صلاحية الأدمن: ${user.email || 'الحساب الحالي'}`;
    try {
      const github = await apiRequest('/api/ai/team/github/status');
      githubStatus.textContent = `GitHub متصل: ${github.repository} · الفرع الأساسي: ${github.baseBranch} · ${github.totalFiles} ملفًا في المستودع`;
      const providers = github.aiProviders || {};
      canRunTeam = providers.dualReviewReady === true;
      providerStatus.textContent = `Gemini: ${providers.geminiConfigured ? 'جاهز' : 'غير مضبوط'} · OpenRouter: ${providers.openRouterConfigured ? 'جاهز' : 'غير مضبوط'} · النموذج: ${providers.openRouterModel || 'openrouter/free'} · المراجعة المتبادلة: ${canRunTeam ? 'جاهزة' : 'متوقفة حتى ضبط المفتاحين والنموذج المجاني'}`;
      taskInput.disabled = !canRunTeam;
      runButton.disabled = !canRunTeam;
      if (!canRunTeam) newResult.textContent = 'أضف OPENROUTER_API_KEY في Vercel Production واضبط GEMINI_API_KEY؛ لا يسمح النظام بتشغيل مراجعة Gemini وحدها.';
    } catch (githubError) {
      githubStatus.textContent = githubError.message || 'تعذر الاتصال بمستودع GitHub. راجع GITHUB_TOKEN وصلاحيات المستودع.';
      canRunTeam = false;
      taskInput.disabled = true;
      runButton.disabled = true;
      if (providerStatus) providerStatus.textContent = 'تعذر قراءة حالة مزودي الذكاء الاصطناعي؛ لا يمكن تشغيل مراجعة أحادية.';
    }
    refreshButton.disabled = false;
    startTeamPolling();
    await loadTasks();
  } catch (error) {
    authStatus.textContent = error.message || 'لا تملك صلاحية الوصول إلى هذه اللوحة.';
    taskInput.disabled = true;
    runButton.disabled = true;
    refreshButton.disabled = true;
    if (githubStatus) githubStatus.textContent = 'لم يتم التحقق من اتصال GitHub لأن صلاحية الأدمن غير متاحة.';
  }
});
