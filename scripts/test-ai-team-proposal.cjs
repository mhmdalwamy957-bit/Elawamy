'use strict';

const assert = require('node:assert/strict');
(async () => {
const {
  createElaWamyProposalSignature,
  verifyElaWamyProposalRequest,
  parseElaWamyProactiveProposal,
  buildElaWamyProactiveProposalTask,
  buildElaWamyProactiveProposalReport
} = await import('../server/ai-team-proposal.js');

const secret = 'proposal-test-secret-'.padEnd(48, 'x');
const timestamp = String(Math.floor(Date.now() / 1000));
const nonce = 'f52a9f61-1b23-4f47-8e3d-0c2b1a5f7d99';
const body = { source: 'github-actions', requestedAt: timestamp };
const signature = createElaWamyProposalSignature({ secret, timestamp, nonce, body });
assert.equal(verifyElaWamyProposalRequest({ secret, timestamp, nonce, signature, body }), true);
assert.equal(verifyElaWamyProposalRequest({ secret, timestamp, nonce, signature, body: { ...body, source: 'forged' } }), false);
assert.equal(verifyElaWamyProposalRequest({ secret, timestamp: String(Number(timestamp) - 900), nonce, signature, body }), false);
assert.equal(verifyElaWamyProposalRequest({ secret, timestamp, nonce: 'bad-nonce', signature, body }), false);
assert.equal(verifyElaWamyProposalRequest({ secret: 'short', timestamp, nonce, signature, body }), false);

const reviewedPaths = ['public/js/app.js', 'public/js/ai-team-admin.js', 'server/server.js'];
const proposal = parseElaWamyProactiveProposal(JSON.stringify({
  recommendationAvailable: true,
  title: 'تحسين حفظ حالة المهام داخل لوحة الأدمن',
  problem: 'تُعاد قراءة المهام وبناء بطاقات العرض دون حاجة عند التحديث المتكرر، مما قد يشتت الأدمن.',
  benefit: 'تجربة إدارة أكثر ثباتًا وتقليل طلبات الشبكة وإعادة رسم عناصر لم تتغير.',
  riskLevel: 'low',
  files: ['public/js/ai-team-admin.js', 'public/js/app.js', '.env'],
  evidence: [
    { path: 'public/js/ai-team-admin.js', detail: 'موضع تحميل وعرض بطاقات المهام.' },
    { path: 'server/server.js', detail: 'موضع واجهة قراءة المهام.' }
  ],
  steps: ['حفظ بصمة كل مهمة مع البطاقة المعروضة.', 'تحديث البطاقة التي تغيرت فقط.', 'إبقاء التحديث اليدوي متاحًا للأدمن.'],
  acceptanceCriteria: ['لا يعاد بناء بطاقة لم تتغير.', 'لا تعمل مهام الفريق تلقائيًا قبل الموافقة.'],
  testPlan: ['اختبار بناء البطاقات وتحديثها.', 'تشغيل فحوص CI الحالية.']
}), reviewedPaths);
assert.equal(proposal.files.includes('.env'), false);
assert.deepEqual(proposal.files, ['public/js/ai-team-admin.js', 'public/js/app.js']);
assert.equal(proposal.steps.length, 3);

const filteredProposal = parseElaWamyProactiveProposal(JSON.stringify({
  recommendationAvailable: true,
  title: 'تحسين إعدادات عرض لوحة الأدمن',
  problem: 'يوجد قصور ظاهر في عرض لوحة الأدمن يحتاج إلى تحسين محدود في ترتيب العناصر.',
  benefit: 'يساعد ذلك الأدمن على قراءة المعلومات بسرعة أكبر ويقلل الالتباس.',
  riskLevel: 'low',
  files: ['public/js/ai-team-admin.js', 'server/server.js', 'server/finance.js', '.github/workflows/ai-team-ci.yml', 'public/firebase-messaging-sw.js'],
  evidence: [
    { path: 'public/js/ai-team-admin.js', detail: 'عرض عناصر اللوحة.' },
    { path: 'server/server.js', detail: 'المسار العام للخادم.' },
    { path: 'server/finance.js', detail: 'عمليات مالية.' }
  ],
  steps: ['تعديل واجهة العرض.', 'فحص العرض على الهاتف.'],
  acceptanceCriteria: ['تحسن وضوح الواجهة.', 'تظل عناصر التحكم الحالية متاحة.'],
  testPlan: ['تشغيل فحوص الواجهة.']
}), reviewedPaths);
assert.deepEqual(filteredProposal.files, ['public/js/ai-team-admin.js']);
assert.deepEqual(filteredProposal.evidence.map(item => item.path), ['public/js/ai-team-admin.js']);
const task = buildElaWamyProactiveProposalTask(proposal);
const report = buildElaWamyProactiveProposalReport(proposal, {
  repository: 'owner/Elawamy', baseBranch: 'main', headSha: 'a'.repeat(40),
  reviewedFiles: 3, totalFiles: 77
});
assert.match(task, /بعد موافقة الأدمن فقط/);
assert.match(report, /لم يتم تعديل أي ملف/);
assert.match(report, /الدمج والنشر يحتاجان موافقة نهائية منفصلة/);

assert.deepEqual(
  parseElaWamyProactiveProposal('{"recommendationAvailable":false,"reason":"لا يوجد اقتراح مناسب."}', []),
  { recommendationAvailable: false, reason: 'لا يوجد اقتراح مناسب.' }
);
assert.throws(() => parseElaWamyProactiveProposal(JSON.stringify({
  recommendationAvailable: true, title: 'تغيير قواعد Firestore', problem: 'x'.repeat(40), benefit: 'y'.repeat(30),
  riskLevel: 'high', files: ['firestore.rules'], evidence: [{ path: 'firestore.rules', detail: 'rule block' }],
  steps: ['one', 'two'], acceptanceCriteria: ['one', 'two'], testPlan: ['test']
}), ['firestore.rules']), /AI_TEAM_PROPOSAL_RISK_TOO_HIGH/);

console.log('AI Team proactive proposal checks passed: HMAC integrity, replay freshness, allowlisted files, risk guard, and explicit approval boundary.');
})().catch(error => { console.error(error); process.exitCode = 1; });
