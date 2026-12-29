import {
  auth,
  db,
  onAuthStateChanged,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  orderBy,
  limit
} from './firebase.js';

const page = document.getElementById('walletPage');
const money = value => Number(value || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 });
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

function dateText(value) {
  const t = value?.toMillis?.() ?? value?.seconds * 1000 ?? 0;
  return t ? new Date(t).toLocaleString('ar-EG') : '-';
}

function txnLabel(type) {
  return ({
    order_payment: 'دفع طلب قديم',
    sale_hold: 'مبلغ معلق من بيع قديم',
    sale_release: 'تحرير ربح نقدي قديم',
    sale_reversal: 'عكس عملية بيع قديمة',
    order_refund: 'رد مبلغ قديم',
    direct_sale: 'بيع مباشر قديم',
    platform_fee_due: 'عمولة نقدية تاريخية مستحقة',
    platform_fee_payment: 'سداد عمولة تاريخية',
    withdrawal_hold: 'طلب سحب نقدي قديم',
    withdrawal_paid: 'سحب نقدي قديم مدفوع',
    withdrawal_reversal: 'إرجاع سحب نقدي قديم'
  }[type] || type || 'عملية تاريخية');
}

async function load(user) {
  if (!user) {
    location.replace('/login?redirect=' + encodeURIComponent('/wallet'));
    return;
  }

  try {
    const walletSnap = await getDoc(doc(db, 'wallets', user.uid));
    const wallet = walletSnap.exists() ? walletSnap.data() : {};
    const [txSnap, withdrawalSnap] = await Promise.all([
      getDocs(query(collection(db, 'transactions'), where('userId', '==', user.uid), orderBy('createdAt', 'desc'), limit(30))),
      getDocs(query(collection(db, 'withdrawals'), where('sellerId', '==', user.uid), orderBy('createdAt', 'desc'), limit(20)))
    ]);
    const transactions = txSnap.docs.map(d => ({ id: d.id, ...d.data() }));
    const withdrawals = withdrawalSnap.docs.map(d => ({ id: d.id, ...d.data() }));

    page.innerHTML = `
      <section class="dashboard-header">
        <div>
          <span class="muted">سجل مالي سابق</span>
          <h1>الأرصدة النقدية التاريخية</h1>
          <p class="muted">هذا القسم للعمليات النقدية التي تمت قبل توحيد الدفع. كل المشتريات وأرباح البائعين الجديدة تُدار من محفظة النقاط.</p>
        </div>
        <a class="btn" href="#pointsWallet">فتح محفظة النقاط</a>
      </section>

      <div class="dashboard-stats">
        <div class="dashboard-stat"><span>رصيد نقدي تاريخي متاح</span><strong>${money(wallet.availableBalance)} <small>ج.م</small></strong></div>
        <div class="dashboard-stat"><span>مبالغ نقدية قديمة معلقة</span><strong>${money(wallet.pendingBalance)} <small>ج.م</small></strong></div>
        <div class="dashboard-stat"><span>سحوبات نقدية تاريخية محجوزة</span><strong>${money(wallet.lockedBalance)} <small>ج.م</small></strong></div>
        <div class="dashboard-stat"><span>صافي الأرباح النقدية التاريخية</span><strong>${money(wallet.lifetimeNet)} <small>ج.م</small></strong></div>
        <div class="dashboard-stat"><span>عمولات تاريخية مستحقة</span><strong>${money(wallet.platformFeeDue)} <small>ج.م</small></strong></div>
      </div>

      <div class="notice-box">
        <strong>عرض فقط — لا تُنشأ معاملات نقدية جديدة من هذا القسم</strong>
        <p>لم ننقل الأرصدة أو السحوبات القديمة تلقائيًا إلى نقاط؛ ستظل سجلاتها محفوظة للمراجعة. الشحن والسحب والمعاملات الجديدة تتم من محفظة النقاط، وكل نقطة تساوي جنيهًا واحدًا.</p>
      </div>

      <section class="dashboard-section">
        <div class="dashboard-section-head"><h2>طلبات السحب النقدية السابقة</h2></div>
        ${withdrawals.length ? `
          <div class="dashboard-orders">
            ${withdrawals.map(item => `
              <div class="dashboard-order">
                <div>
                  <strong>${money(item.amount)} ج.م — ${esc(item.method || '-')}</strong>
                  <span class="muted">${esc(item.account || '')} · ${dateText(item.createdAt)}</span>
                </div>
                <span class="order-status ${esc(item.status || '')}">${esc(item.status || '-')}</span>
              </div>
            `).join('')}
          </div>
        ` : '<div class="empty">لا توجد طلبات سحب نقدية سابقة.</div>'}
      </section>

      <section class="dashboard-section">
        <div class="dashboard-section-head"><h2>سجل الحركات النقدية السابقة</h2></div>
        ${transactions.length ? `
          <div class="dashboard-orders">
            ${transactions.map(tx => `
              <div class="dashboard-order">
                <div>
                  <strong>${esc(txnLabel(tx.type))}</strong>
                  <span class="muted">${dateText(tx.createdAt)}</span>
                </div>
                <div class="dashboard-order-side">
                  <strong>${tx.direction === 'debit' ? '-' : '+'}${money(tx.amount)} ج.م</strong>
                  <span class="muted">${esc(tx.status || '-')}</span>
                </div>
              </div>
            `).join('')}
          </div>
        ` : '<div class="empty">لا توجد حركات نقدية تاريخية.</div>'}
      </section>
    `;
  } catch (error) {
    console.error('LEGACY WALLET HISTORY ERROR:', error);
    page.innerHTML = `<div class="empty"><strong>تعذر تحميل السجل التاريخي</strong><p>${esc(error?.message || 'حاول مرة أخرى.')}</p></div>`;
  }
}

onAuthStateChanged(auth, load);
