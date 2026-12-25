import { auth, onAuthStateChanged, db, doc, getDoc, getIdToken } from './firebase.js';
const API = 'https://elawamy-file-server.vercel.app';
const msg = document.getElementById('message');
const cur = document.getElementById('current');
async function load() {
  const user = auth.currentUser;
  if (!user) { msg.textContent = 'سجّل الدخول أولًا.'; return; }
  try {
    const snap = await getDoc(doc(db, 'verificationRequests', user.uid));
    if (!snap.exists()) return;
    const item = snap.data() || {};
    cur.innerHTML = `<div class="card" style="padding:18px;margin-top:16px"><strong>حالة الطلب: ${item.status === 'approved' ? '✅ موثق' : item.status === 'rejected' ? '❌ مرفوض' : '⏳ قيد المراجعة'}</strong><p>${String(item.reviewNote || '')}</p>${item.status === 'rejected' ? '<p class="muted">إعادة التقديم تحتاج 30 نقطة جديدة.</p>' : ''}</div>`;
  } catch (error) { msg.textContent = 'تعذر تحميل حالة التوثيق.'; }
}
document.getElementById('submit').onclick = async () => {
  const user = auth.currentUser;
  if (!user) { msg.textContent = 'سجّل الدخول أولًا.'; return; }
  const details = {
    fullName: document.getElementById('fullName').value.trim(),
    country: document.getElementById('country').value.trim(),
    phone: document.getElementById('phone').value.trim(),
    note: document.getElementById('note').value.trim()
  };
  if (details.fullName.length < 3 || details.country.length < 2 || details.phone.length < 5) { msg.textContent = 'أكمل البيانات الأساسية.'; return; }
  const button = document.getElementById('submit');
  button.disabled = true;
  msg.textContent = 'جاري خصم 30 نقطة وإرسال الطلب...';
  try {
    const token = await getIdToken(user, true);
    const response = await fetch(API + '/api/points/verification/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(details)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'تعذر إرسال الطلب.');
    msg.textContent = '✅ تم إرسال طلب التوثيق وخصم 30 نقطة.';
    await load();
  } catch (error) { msg.textContent = '❌ ' + error.message; }
  finally { button.disabled = false; }
};
onAuthStateChanged(auth, load);
