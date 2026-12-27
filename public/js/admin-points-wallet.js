import { auth, onAuthStateChanged, getIdTokenResult, getIdToken } from './firebase.js';
const API = 'https://elawamy-file-server.vercel.app';
const topupsBox = document.getElementById('adminPointsTopups');
const withdrawalsBox = document.getElementById('adminPointsWithdrawals');
const refreshButton = document.getElementById('refreshPointsQueues');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = value => Math.max(0, Math.trunc(Number(value) || 0)).toLocaleString('ar-EG');
const dateText = value => {
  const ms = value?.seconds ? value.seconds * 1000 : value?._seconds ? value._seconds * 1000 : 0;
  return ms ? new Date(ms).toLocaleString('ar-EG') : '—';
};
async function call(path, body) {
  const user = auth.currentUser;
  if (!user) throw new Error('انتهت جلسة الدخول.');
  const token = await getIdToken(user, true);
  const response = await fetch(API + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + token, ...(body === undefined ? {} : {'Content-Type':'application/json'}) },
    ...(body === undefined ? {} : {body:JSON.stringify(body)})
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'فشلت العملية.');
  return result;
}
async function loadQueues() {
  if (!topupsBox || !withdrawalsBox) return;
  topupsBox.innerHTML = '<p class="muted">جاري تحميل طلبات الشحن...</p>';
  withdrawalsBox.innerHTML = '<p class="muted">جاري تحميل طلبات السحب...</p>';
  try {
    const data = await call('/api/admin/points/queues');
    const platformBox = document.getElementById('adminPointsPlatform');
    const platform = data.platformWallet || {};
    const summary = data.queueSummary || {};
    const collectionDetails = document.getElementById('adminPointsCollectionDetails');
    if (collectionDetails) {
      collectionDetails.textContent = data.collectionNumber
        ? 'رقم Vodafone Cash الرسمي لاستقبال شحن النقاط: ' + data.collectionNumber
        : 'تحذير: رقم Vodafone Cash الرسمي غير مضبوط. الشحن متوقف ولن تظهر للمستخدمين تعليمات تحويل.';
    }
    if (platformBox) {
      const stats = [
        ['عمولة متاحة للمنصة', platform.availablePoints, 'نقطة'],
        ['عمولة معلّقة من الطلبات', platform.pendingPoints, 'نقطة'],
        ['إجمالي عمولة المنصة', platform.totalEarnedPoints, 'نقطة'],
        ['طلبات شحن في الدفعة الحالية', summary.pendingTopupsCount, 'طلب'],
        ['قيمة الشحن المعلّقة', summary.pendingTopupsPoints, 'ج.م'],
        ['طلبات سحب في الدفعة الحالية', summary.pendingWithdrawalsCount, 'طلب'],
        ['قيمة السحب المحجوزة', summary.pendingWithdrawalsPoints, 'ج.م']
      ];
      platformBox.innerHTML = stats.map(([label, value, unit]) =>
        `<div class="dashboard-stat"><span>${esc(label)}</span><strong>${fmt(value)} <small>${unit}</small></strong></div>`
      ).join('');
    }
    const topups = data.topups || [];
    topupsBox.innerHTML = topups.length ? topups.map(item => `
      <article class="card" style="padding:16px;margin:12px 0">
        <h4>${fmt(item.amountPoints)} نقطة = ${fmt(item.amountPoints)} ج.م</h4>
        <p>${esc(item.email || item.userId)} · ${dateText(item.createdAt)}</p>
        <p>مرجع التحويل: <strong>${esc(item.transferReference || '—')}</strong></p>
        ${item.proofUrl ? `<p><a href="${esc(item.proofUrl)}" target="_blank" rel="noopener">فتح صورة إيصال التحويل</a></p>` : '<p class="muted">لا توجد صورة إيصال.</p>'}
        <button class="btn small" data-topup="${esc(item.id)}" data-action="approve">اعتماد وإضافة ${fmt(item.amountPoints)} نقطة</button>
        <button class="btn small secondary" data-topup="${esc(item.id)}" data-action="reject">رفض الطلب</button>
      </article>`).join('') : '<div class="empty">لا توجد طلبات شحن معلّقة.</div>';

    const withdrawals = data.withdrawals || [];
    withdrawalsBox.innerHTML = withdrawals.length ? withdrawals.map(item => `
      <article class="card" style="padding:16px;margin:12px 0">
        <h4>${fmt(item.amountPoints)} نقطة = ${fmt(item.amountPoints)} ج.م</h4>
        <p>${esc(item.email || item.userId)} · ${dateText(item.createdAt)}</p>
        <p>Vodafone Cash: <strong dir="ltr">${esc(item.account || '')}</strong></p>
        <button class="btn small" data-withdrawal="${esc(item.id)}" data-action="paid">تم التحويل</button>
        <button class="btn small secondary" data-withdrawal="${esc(item.id)}" data-action="reject">رفض وإرجاع النقاط</button>
      </article>`).join('') : '<div class="empty">لا توجد طلبات سحب معلّقة.</div>';

    topupsBox.querySelectorAll('[data-topup]').forEach(button => button.onclick = async () => {
      const id = button.dataset.topup, action = button.dataset.action;
      if (action === 'approve' && !confirm('راجعت التحويل بالفعل؟ سيتم إضافة النقاط إلى رصيد المستخدم.')) return;
      const note = action === 'reject' ? (prompt('سبب رفض الشحن:') || '') : '';
      button.disabled = true;
      try { await call('/api/admin/points/topups/process', {topupId:id, action, note}); await loadQueues(); }
      catch (error) { alert(error.message); button.disabled = false; }
    });
    withdrawalsBox.querySelectorAll('[data-withdrawal]').forEach(button => button.onclick = async () => {
      const id = button.dataset.withdrawal, action = button.dataset.action;
      let transferReference = '', note = '';
      if (action === 'paid') {
        transferReference = prompt('اكتب مرجع تحويل Vodafone Cash بعد إتمام الدفع:') || '';
        if (transferReference.trim().length < 4) return alert('مرجع التحويل مطلوب لتأكيد السحب.');
        if (!confirm('هل تم تحويل المبلغ فعلًا إلى رقم المستخدم؟')) return;
      } else {
        note = prompt('سبب رفض السحب:') || '';
        if (!confirm('سيتم رفض الطلب وإرجاع النقاط إلى رصيد المستخدم. متابعة؟')) return;
      }
      button.disabled = true;
      try { await call('/api/admin/points/withdrawals/process', {withdrawalId:id, action: action === 'paid' ? 'mark_paid' : 'reject', transferReference, note}); await loadQueues(); }
      catch (error) {
        alert(error.message === 'DUPLICATE_WITHDRAWAL_TRANSFER_REFERENCE'
          ? 'مرجع التحويل مستخدم في طلب سحب آخر. أدخل مرجع التحويل الصحيح حتى لا تُسجّل عملية الدفع مرتين.'
          : error.message);
        button.disabled = false;
      }
    });
  } catch (error) {
    topupsBox.innerHTML = `<div class="empty">تعذر تحميل الطلبات: ${esc(error.message)}</div>`;
    withdrawalsBox.innerHTML = '<div class="empty">تعذر تحميل الطلبات.</div>';
  }
}
const reconciliationButton = document.getElementById('runPointsReconciliation');
const reconciliationStatus = document.getElementById('pointsReconciliationStatus');
const reconciliationResults = document.getElementById('pointsReconciliationResults');

async function runPointsReconciliation() {
  if (!reconciliationButton || !reconciliationStatus || !reconciliationResults) return;
  reconciliationButton.disabled = true;
  reconciliationStatus.textContent = 'جاري فحص الأرصدة المعلّقة...';
  reconciliationResults.replaceChildren();
  try {
    const report = await call('/api/admin/points/reconciliation');
    const stateText = report.status === 'balanced' && report.complete
      ? 'الأرصدة المعلّقة وأقفال السحب متطابقة في كل السجلات التي تم فحصها.'
      : report.status === 'incomplete'
        ? 'الفحص جزئي بسبب حد العينة. لا تعتبر النتيجة تأكيدًا على توازن كل السجلات.'
        : 'تم اكتشاف فروق تحتاج مراجعة إدارية.';
    reconciliationStatus.textContent = stateText;

    const cards = [
      ['طلبات معلّقة تم فحصها', report.checkedOrders],
      ['أرصدة بائعين تم فحصها', report.checkedSellerWallets],
      ['المعلّق المتوقع للبائعين', report.expectedSellerPendingPoints],
      ['المعلّق الفعلي للبائعين', report.actualSellerPendingPoints],
      ['عمولة المنصة المتوقعة معلّقة', report.expectedPlatformPendingPoints],
      ['عمولة المنصة الفعلية معلّقة', report.actualPlatformPendingPoints],
      ['طلبات سحب تم فحصها', report.checkedWithdrawals],
      ['أقفال السحب المتوقعة', report.expectedWithdrawalLockedPoints],
      ['أقفال السحب الفعلية', report.actualWithdrawalLockedPoints],
      ['عدد الفروق', report.discrepancyCount]
    ];
    reconciliationResults.innerHTML = '<div class="dashboard-stats">' + cards.map(([label, value]) =>
      '<div class="dashboard-stat"><span>' + esc(label) + '</span><strong>' +
      (value === null || value === undefined ? 'غير متاح' : fmt(value)) + '</strong></div>'
    ).join('') + '</div>';

    const issues = Array.isArray(report.discrepancies) ? report.discrepancies : [];
    if (issues.length) {
      const labels = {
        invalid_order_split: 'بيانات توزيع الطلب غير صحيحة',
        seller_pending_mismatch: 'فرق في رصيد البائع المعلّق',
        invalid_seller_pending_balance: 'رصيد البائع ليس عددًا صحيحًا',
        platform_pending_mismatch: 'فرق في رصيد عمولة المنصة',
        invalid_platform_pending_balance: 'رصيد المنصة ليس عددًا صحيحًا',
        invalid_withdrawal_data: 'بيانات طلب السحب غير صحيحة',
        withdrawal_lock_mismatch: 'فرق بين طلبات السحب والنقاط المحجوزة',
        invalid_withdrawal_locked_balance: 'رصيد النقاط المحجوزة ليس عددًا صحيحًا'
      };
      reconciliationResults.innerHTML += '<h4>تفاصيل تحتاج مراجعة</h4>' + issues.map(item =>
        '<article class="card" style="padding:12px;margin:8px 0"><strong>' +
        esc(labels[item.type] || 'ملاحظة تسوية') + '</strong><p>' + esc(item.reference || '') +
        '</p><p>المتوقع: ' + (item.expectedPoints === null ? 'غير متاح' : fmt(item.expectedPoints)) +
        ' · الفعلي: ' + (item.actualPoints === null ? 'غير متاح' : fmt(item.actualPoints)) +
        '</p></article>'
      ).join('');
    } else {
      reconciliationResults.innerHTML += '<p class="muted">لا توجد فروق في السجلات التي تم فحصها.</p>';
    }
    if (!report.complete) {
      reconciliationResults.innerHTML += '<p class="muted">وصل الفحص إلى حد العينة (' + fmt(report.sampleLimit) +
        '). اعتمد على مراجعة أوسع قبل أي استنتاج نهائي.</p>';
    }
  } catch (error) {
    reconciliationStatus.textContent = 'تعذر إجراء فحص التسوية: ' + error.message;
  } finally {
    reconciliationButton.disabled = false;
  }
}

reconciliationButton?.addEventListener('click', runPointsReconciliation);
refreshButton?.addEventListener('click', loadQueues);
onAuthStateChanged(auth, async user => {
  if (!user) return;
  try {
    const claims = await getIdTokenResult(user, true);
    if (claims.claims.admin === true) await loadQueues();
  } catch (error) { console.error('ADMIN POINTS AUTH:', error); }
});
