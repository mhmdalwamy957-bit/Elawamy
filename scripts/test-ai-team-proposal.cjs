'use strict';

const assert = require('node:assert/strict');
(async () => {
const {
  createElaWamyProposalSignature,
  verifyElaWamyProposalRequest,
  parseElaWamyProactiveProposal,
  buildElaWamyProactiveProposalTask,
  buildElaWamyProactiveProposalReport,
  reviewElaWamyProactiveProposalLocally
} = await import('../server/ai-team-proposal.js');

const {
  buildElaWamyProactiveProposalTaskId,
  classifyElaWamyProactiveProposalError
} = await import('../server/ai-team-proposal.js');

assert.equal(buildElaWamyProactiveProposalTaskId({ dayKey: '2026-12-20', slot: 0 }), 'scheduled_2026-12-20_slot-0');
assert.equal(buildElaWamyProactiveProposalTaskId({ dayKey: '2026-12-20', slot: 9 }), 'scheduled_2026-12-20_slot-9');
assert.equal(buildElaWamyProactiveProposalTaskId({ dayKey: '2026-12-20', slot: 'manual' }), 'scheduled_2026-12-20_manual');
assert.throws(() => buildElaWamyProactiveProposalTaskId({ dayKey: '20-12-2026', slot: 0 }), /AI_TEAM_PROPOSAL_INVALID_DAY_KEY/);
assert.throws(() => buildElaWamyProactiveProposalTaskId({ dayKey: '2026-12-20', slot: 10 }), /AI_TEAM_PROPOSAL_INVALID_SLOT/);
assert.throws(() => buildElaWamyProactiveProposalTaskId({ dayKey: '2026-12-20', slot: -1 }), /AI_TEAM_PROPOSAL_INVALID_SLOT/);

assert.deepEqual(classifyElaWamyProactiveProposalError(new Error('Gemini provider returned 502')), {
  errorCode: 'AI_PROVIDER_TRANSIENT_HTTP_502', retryable: true, providerStatus: 502, providerMessage: ''
});
assert.deepEqual(classifyElaWamyProactiveProposalError(new Error('OpenRouter reviewer returned 429: rate limit')), {
  errorCode: 'AI_PROVIDER_TRANSIENT_HTTP_429', retryable: true, providerStatus: 429, providerMessage: 'rate limit'
});
assert.deepEqual(classifyElaWamyProactiveProposalError(new Error('OPENROUTER_FREE_DAILY_QUOTA_EXHAUSTED')), {
  errorCode: 'OPENROUTER_FREE_QUOTA_EXHAUSTED', retryable: false, providerStatus: null, providerMessage: ''
});
assert.deepEqual(classifyElaWamyProactiveProposalError(new Error('DUAL_AI_PROVIDERS_NOT_CONFIGURED')), {
  errorCode: 'AI_PROVIDER_CONFIGURATION_MISSING', retryable: false, providerStatus: null, providerMessage: ''
});
assert.deepEqual(classifyElaWamyProactiveProposalError(new Error('GEMINI_FREE_TIER_NOT_CONFIRMED')), {
  errorCode: 'AI_PROVIDER_CONFIGURATION_MISSING', retryable: false, providerStatus: null, providerMessage: ''
});
assert.deepEqual(classifyElaWamyProactiveProposalError(new Error('GEMINI_FREE_TIER_REQUIRES_PUBLIC_REPOSITORY')), {
  errorCode: 'AI_PROVIDER_DATA_POLICY_UNSAFE', retryable: false, providerStatus: null, providerMessage: ''
});
assert.deepEqual(classifyElaWamyProactiveProposalError(Object.assign(new Error('network failure'), { name: 'TimeoutError' })), {
  errorCode: 'AI_PROVIDER_NETWORK_OR_TIMEOUT', retryable: true, providerStatus: null, providerMessage: 'network failure'
});
assert.deepEqual(classifyElaWamyProactiveProposalError(new Error('unexpected internal condition')), {
  errorCode: 'AI_TEAM_PROPOSAL_INTERNAL_ERROR', retryable: false, providerStatus: null, providerMessage: 'unexpected internal condition'
});

const providerFailure = classifyElaWamyProactiveProposalError(new Error(
  'OpenRouter reviewer returned 400: Invalid model parameter; key sk-or-v1-abcdefghijklmnop1234567890'
));
assert.deepEqual(providerFailure, {
  errorCode: 'AI_PROVIDER_HTTP_400',
  retryable: false,
  providerStatus: 400,
  providerMessage: 'Invalid model parameter; key [REDACTED]'
});
const longProviderFailure = classifyElaWamyProactiveProposalError(new Error(
  'Gemini provider returned 400: ' + 'x'.repeat(500)
));
assert.equal(longProviderFailure.providerMessage.length, 240, 'provider diagnostics are capped at 240 characters');
assert.ok(!providerFailure.providerMessage.includes('sk-or-v1-'), 'API keys are redacted from provider diagnostics');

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
  whySelected: 'هذا الحل يعالج التحديث غير الضروري في نفس موضع عرض المهام ويظل ضمن نطاق واجهة الأدمن.',
  alternativesConsidered: ['إيقاف التحديث الدوري بالكامل؛ لكنه قد يخفي التحديثات الجديدة.', 'إعادة بناء كل البطاقات دائمًا؛ لكنه لا يقلل العمل أو الطلبات.'],
  candidateIdeas: ['تحسين حفظ فلاتر البحث بين الزيارات.', 'إضافة مقارنة واضحة بين الخدمات المحفوظة.', 'تسهيل تتبع حالة طلب الخدمة من لوحة العميل.'],
  priorityScore: { userImpact: 4, novelty: 3, feasibility: 5, confidence: 4 },
  assumptions: ['معرّف المهمة وبصمتها يحددان التغييرات المرئية.'],
  tradeoffs: ['يتطلب الاحتفاظ ببصمة لكل بطاقة وتحديثها مع البيانات.'],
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
assert.equal(proposal.alternativesConsidered.length, 2);
assert.equal(proposal.candidateIdeas.length, 3);
assert.equal(proposal.priorityScore.total, 79);
assert.equal(proposal.priorityScore.novelty, 3);
assert.match(proposal.whySelected, /نفس موضع/);
assert.equal(proposal.assumptions.length, 1);
assert.equal(proposal.tradeoffs.length, 1);

const localPass = reviewElaWamyProactiveProposalLocally(proposal, { reviewedPaths });
assert.equal(localPass.reviewer, 'local-deterministic-safety-v1');
assert.equal(localPass.status, 'PASS');
assert.equal(localPass.findings.length, 0);
assert.equal(localPass.checks.protectedPathsExcluded, true);

const locallyRejectedProposal = {
  ...proposal,
  steps: [...proposal.steps, 'تعديل firestore.rules لإتاحة قراءة عامة للبيانات.']
};
const localReject = reviewElaWamyProactiveProposalLocally(locallyRejectedProposal, { reviewedPaths });
assert.equal(localReject.status, 'CHANGES_REQUIRED');
assert.ok(localReject.findings.some(item => item.code === 'PROTECTED_CHANGE_IN_PLAN'));

const missingEvidenceProposal = {
  ...proposal,
  evidence: [{ path: '.env', detail: 'هذا المسار غير مسموح ولا يثبت سياقًا قابلًا للمراجعة.' }]
};
const missingEvidenceReview = reviewElaWamyProactiveProposalLocally(missingEvidenceProposal, { reviewedPaths });
assert.equal(missingEvidenceReview.status, 'CHANGES_REQUIRED');
assert.ok(missingEvidenceReview.findings.some(item => item.code === 'EVIDENCE_PATH_NOT_VERIFIED'));

const secretInEvidenceReview = reviewElaWamyProactiveProposalLocally({
  ...proposal,
  evidence: [{ path: 'public/js/app.js', detail: 'API key sk-or-v1-abcdefghijklmnop1234567890 appears here.' }]
}, { reviewedPaths });
assert.ok(secretInEvidenceReview.findings.some(item => item.code === 'SECRET_LIKE_TEXT'),
  'secret-like strings in evidence descriptions must be rejected too');

const featureOnlyProposal = parseElaWamyProactiveProposal(JSON.stringify({
  recommendationAvailable: true,
  proposalType: 'new_feature',
  title: 'إضافة قائمة المفضلة المجمعة للخدمات',
  opportunity: 'يمكن توسيع رحلة اكتشاف الخدمات بإتاحة تجميع الخدمات التي يحفظها المستخدم في قائمة يرجع إليها لاحقًا، اعتمادًا على واجهات المفضلة الموجودة بالفعل.',
  benefit: 'تسهّل على المستخدم مقارنة الخدمات والعودة إليها دون البحث عنها من جديد.',
  whySelected: 'قائمة المفضلة توسع رحلة موجودة بالفعل وتضيف وصولًا مباشرًا للمحفوظات.',
  alternativesConsidered: ['إرسال تنبيه دوري؛ لكنه قد يزعج المستخدم.', 'إضافة صفحة بحث مستقلة؛ لكنها لا تحفظ تفضيلات المستخدم.'],
  candidateIdeas: ['عرض الخدمات المتاحة حسب الميزانية.', 'إضافة مقارنة بين مقدمي الخدمات.', 'تذكير المستخدم بمسودات الطلبات غير المكتملة.'],
  priorityScore: { userImpact: 5, novelty: 4, feasibility: 4, confidence: 4 },
  assumptions: ['آلية المفضلة الحالية تحفظ العناصر لكل مستخدم.'],
  tradeoffs: ['تحتاج القائمة إلى معالجة حالة عدم وجود عناصر محفوظة.'],
  riskLevel: 'low',
  files: ['public/js/app.js', 'public/js/ai-team-admin.js'],
  evidence: [
    { path: 'public/js/app.js', detail: 'يوجد موضع لإدارة تفاعلات المستخدم في الواجهة.' },
    { path: 'public/js/ai-team-admin.js', detail: 'توجد بنية واجهة يمكن مراجعتها لاتباع نمط عرض القوائم.' }
  ],
  steps: ['مراجعة آلية المفضلة الحالية في الواجهة.', 'إضافة عرض قائمة منظمة للخدمات المحفوظة.', 'إتاحة فتح الخدمة من القائمة.'],
  acceptanceCriteria: ['تظهر الخدمات المحفوظة للمستخدم الصحيح فقط.', 'لا تتغير صلاحيات قراءة أو كتابة البيانات.'],
  testPlan: ['اختبار إضافة وإزالة خدمة من المفضلة.', 'فحص العرض على الهاتف.']
}), reviewedPaths);
assert.equal(featureOnlyProposal.proposalType, 'new_feature');
assert.match(featureOnlyProposal.opportunity, /يمكن توسيع رحلة/);
assert.equal(featureOnlyProposal.recommendationAvailable, true);

assert.throws(() => parseElaWamyProactiveProposal(JSON.stringify({
  recommendationAvailable: true,
  title: 'اقتراح يفتقد مقارنة البدائل',
  opportunity: 'توجد فرصة تطوير قابلة للفحص من الملفات المقروءة لكنها لم تتضمن بدائل أو افتراضات.',
  benefit: 'قد تساعد الميزة المستخدم على إنجاز المهمة بخطوات أقل.',
  riskLevel: 'low',
  files: ['public/js/app.js'],
  evidence: [{ path: 'public/js/app.js', detail: 'الملف يحتوي على نقطة الدخول ذات الصلة.' }],
  steps: ['مراجعة الوظيفة الحالية.', 'تحديث الواجهة.'],
  acceptanceCriteria: ['تظهر النتيجة.', 'لا تتأثر الوظائف الحالية.'],
  testPlan: ['اختبار المسار الجديد.']
}), reviewedPaths), /AI_TEAM_PROPOSAL_REASONING_INCOMPLETE/);

const filteredProposal = parseElaWamyProactiveProposal(JSON.stringify({
  recommendationAvailable: true,
  title: 'تحسين إعدادات عرض لوحة الأدمن',
  problem: 'يوجد قصور ظاهر في عرض لوحة الأدمن يحتاج إلى تحسين محدود في ترتيب العناصر.',
  benefit: 'يساعد ذلك الأدمن على قراءة المعلومات بسرعة أكبر ويقلل الالتباس.',
  whySelected: 'التحسين يستهدف لوحة قائمة ويستند إلى عناصر موجودة بدل إضافة صفحة جديدة.',
  alternativesConsidered: ['إعادة تصميم كل اللوحة؛ لكنه أوسع من المطلوب.', 'إضافة تعليمات مساعدة؛ لكنها لا تحسن ترتيب المعلومات.'],
  candidateIdeas: ['تحسين البحث عن المهام السابقة.', 'إضافة مرشحات لحالة طلبات الأدمن.', 'تلخيص تحديثات المهام في أعلى اللوحة.'],
  priorityScore: { userImpact: 3, novelty: 3, feasibility: 5, confidence: 4 },
  assumptions: ['العناصر الحالية كافية لتنفيذ تحسين عرض محدود.'],
  tradeoffs: ['قد يتطلب اختبار العرض على أكثر من حجم شاشة.'],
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

assert.throws(() => parseElaWamyProactiveProposal(JSON.stringify({
  recommendationAvailable: true,
  title: 'مقترح دون تحليل فرص بديلة',
  opportunity: 'توجد فرصة يمكن دراستها لكن مخرجات المقارنة والتقييم لم تكتمل.',
  benefit: 'قد تقلل الخطوات على المستخدم وتحسن وضوح الرحلة.',
  whySelected: 'هذا الاختيار مناسب للمسار الحالي لكنه يحتاج مقارنة موضوعية قبل اعتماده.',
  alternativesConsidered: ['حل أول يضيف خطوات كثيرة.', 'حل ثانٍ يحتاج اعتماديات جديدة.'],
  assumptions: ['المسار الحالي متاح في الملفات المقروءة.'],
  tradeoffs: ['يحتاج اختبارًا على الهاتف.'],
  riskLevel: 'low',
  files: ['public/js/app.js'],
  evidence: [{ path: 'public/js/app.js', detail: 'موضع واجهة متعلق بالرحلة.' }],
  steps: ['مراجعة المسار الحالي.', 'اقتراح التغيير.'],
  acceptanceCriteria: ['تظهر النتيجة.', 'لا تتأثر الوظائف الحالية.'],
  testPlan: ['اختبار المسار الجديد.']
}), reviewedPaths), /AI_TEAM_PROPOSAL_DEPTH_INCOMPLETE/);

const task = buildElaWamyProactiveProposalTask(proposal);
const report = buildElaWamyProactiveProposalReport(proposal, {
  repository: 'owner/Elawamy', baseBranch: 'main', headSha: 'a'.repeat(40),
  reviewedFiles: 3, totalFiles: 77
});
assert.match(task, /بعد موافقة الأدمن فقط/);
assert.match(task, /فرصة التطوير أو السياق الحالي/);
assert.match(report, /فرصة التطوير والدليل/);
assert.match(report, /لماذا اختير هذا الاقتراح/);
assert.match(report, /البدائل التي تمت مقارنتها/);
assert.match(report, /الافتراضات التي تحتاج تحققًا/);
assert.match(report, /المقايضات والآثار المحتملة/);
assert.match(report, /لم يتم تعديل أي ملف/);
assert.match(report, /الدمج والنشر يحتاجان موافقة نهائية منفصلة/);

assert.deepEqual(
  parseElaWamyProactiveProposal('{"recommendationAvailable":false,"reason":"لا يوجد اقتراح مناسب."}', []),
  { recommendationAvailable: false, reason: 'لا يوجد اقتراح مناسب.' }
);
assert.throws(() => parseElaWamyProactiveProposal(JSON.stringify({
  recommendationAvailable: true, title: 'تغيير قواعد Firestore', problem: 'x'.repeat(40), benefit: 'y'.repeat(30),
  whySelected: 'هذا النص يختبر رفض التغيير عالي المخاطر بعد اكتمال بيانات التحليل.',
  alternativesConsidered: ['تأجيل التغيير؛ لتجنب توسيع الصلاحيات.', 'طلب مراجعة أمنية بشرية قبل التنفيذ.'],
  candidateIdeas: ['إضافة فحص قراءة للقواعد.', 'توسيع لوحة المراقبة دون تغيير الصلاحيات.', 'توثيق حالات الوصول الحالية.'],
  priorityScore: { userImpact: 3, novelty: 2, feasibility: 4, confidence: 4 },
  assumptions: ['توجد حاجة أمنية مؤكدة غير موثقة هنا.'],
  tradeoffs: ['أي تعديل للقواعد قد يؤثر في وصول المستخدمين.'],
  riskLevel: 'high', files: ['firestore.rules'], evidence: [{ path: 'firestore.rules', detail: 'rule block' }],
  steps: ['one', 'two'], acceptanceCriteria: ['one', 'two'], testPlan: ['test']
}), ['firestore.rules']), /AI_TEAM_PROPOSAL_RISK_TOO_HIGH/);

const serverSource = require('node:fs').readFileSync(require('node:path').join(__dirname, '../server/server.js'), 'utf8');
const proposalRouteStart = serverSource.indexOf("'/api/ai/team/proposals/generate'");
const proposalRouteEnd = serverSource.indexOf("'/api/ai/team/tasks'", proposalRouteStart);
assert.ok(proposalRouteStart >= 0 && proposalRouteEnd > proposalRouteStart, 'scheduled proposal route boundaries are present');
const proposalRouteSource = serverSource.slice(proposalRouteStart, proposalRouteEnd);
const adminUiSource = require('node:fs').readFileSync(require('node:path').join(__dirname, '../public/js/ai-team-admin.js'), 'utf8');
const statusRouteStart = serverSource.indexOf("'/api/ai/team/github/status'");
const statusRouteEnd = serverSource.indexOf("'/api/ai/team/settings'", statusRouteStart);
const statusRouteSource = serverSource.slice(statusRouteStart, statusRouteEnd);
assert.match(proposalRouteSource, /ELAWAMY_GEMINI_FREE_TIER_CONFIRMED !== 'true'/);
assert.match(proposalRouteSource, /repository\.visibility !== 'public'/);
assert.doesNotMatch(proposalRouteSource, /recentProposalContext/,
  'internal Firestore proposal summaries must remain server-side and not be sent to Gemini');
assert.match(proposalRouteSource, /requestElaWamyGeminiTextPrimary/);
assert.match(proposalRouteSource, /reviewElaWamyProactiveProposalLocally/);
const adjudicationNoProposalIndex = proposalRouteSource.indexOf("if (!proposal.recommendationAvailable)");
const finalLocalReviewIndex = proposalRouteSource.indexOf("const proposalLocalReview = reviewElaWamyProactiveProposalLocally(proposal");
assert.ok(adjudicationNoProposalIndex >= 0 && finalLocalReviewIndex > adjudicationNoProposalIndex,
  'a legitimate no-proposal result must be handled before the local reviewer reads proposal details');
assert.doesNotMatch(proposalRouteSource, /OPENROUTER_API_KEY|requestElaWamyOpenRouterReview|openRouterQuota/,
  'scheduled proposals must not require or call a paid/external secondary provider');
assert.match(statusRouteSource, /proactiveProposalReady: Boolean\(process\.env\.GEMINI_API_KEY && process\.env\.ELAWAMY_GEMINI_FREE_TIER_CONFIRMED === 'true'\)/);
assert.match(adminUiSource, /canRunProposals = providers\.proactiveProposalReady === true/);
assert.match(adminUiSource, /proposalNowButton\.disabled = !canRunProposals/);
assert.match(adminUiSource, /اقتراحات الفريق المجانية/);

console.log('AI Team proactive proposal checks passed: HMAC integrity, replay freshness, local deterministic safety review, free-tier-only generation, and explicit approval boundary.');
})().catch(error => { console.error(error); process.exitCode = 1; });
