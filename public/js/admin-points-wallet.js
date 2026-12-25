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
    if (platformBox) {
      platformBox.innerHTML = [
        ['عمولة متاحة للمنصة', platform.availablePoints],
        ['عمولة معلّقة من الطلبات', platform.pendingPoints],
        ['إجمالي عمولة المنصة', platform.totalEarnedPoints]
      ].map(([label, value]) => `<div class="dashboard-stat"><span>${label}</span><strong>${fmt(value)} نقطة</strong><span class="muted">${fmt(value)} ج.م</span></div>`).join('');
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
      catch (error) { alert(error.message); button.disabled = false; }
    });
  } catch (error) {
    topupsBox.innerHTML = `<div class="empty">تعذر تحميل الطلبات: ${esc(error.message)}</div>`;
    withdrawalsBox.innerHTML = '<div class="empty">تعذر تحميل الطلبات.</div>';
  }
}
refreshButton?.addEventListener('click', loadQueues);
onAuthStateChanged(auth, async user => {
  if (!user) return;
  try {
    const claims = await getIdTokenResult(user, true);
    if (claims.claims.admin === true) await loadQueues();
  } catch (error) { console.error('ADMIN POINTS AUTH:', error); }
});
