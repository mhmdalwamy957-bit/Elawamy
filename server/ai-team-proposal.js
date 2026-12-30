import crypto from 'node:crypto';

const PROPOSAL_PATH = '/api/ai/team/proposals/generate';
const MAX_CLOCK_SKEW_SECONDS = 5 * 60;

export function buildElaWamyProactiveProposalTaskId({ dayKey, slot }) {
  const dateKey = String(dayKey || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    throw new Error('AI_TEAM_PROPOSAL_INVALID_DAY_KEY');
  }
  if (slot === 'manual') return `scheduled_${dateKey}_manual`;

  const slotNumber = Number(slot);
  if (!Number.isInteger(slotNumber) || slotNumber < 0 || slotNumber > 9) {
    throw new Error('AI_TEAM_PROPOSAL_INVALID_SLOT');
  }
  return `scheduled_${dateKey}_slot-${slotNumber}`;
}

function safeElaWamyProviderDiagnostic(value) {
  return String(value || '')
    .replace(/Bearer\s+[A-Za-z0-9._~+\/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/(?:AIza[0-9A-Za-z_-]{20,}|sk-(?:or-v1-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, '[REDACTED]')
    .replace(/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g, '[REDACTED PRIVATE KEY]')
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

export function classifyElaWamyProactiveProposalError(error) {
  const message = String(error?.message || error || '');
  const name = String(error?.name || '');
  const code = String(error?.code || '');

  if (/OPENROUTER_FREE_DAILY_QUOTA_EXHAUSTED/.test(message)) {
    return { errorCode: 'OPENROUTER_FREE_QUOTA_EXHAUSTED', retryable: false, providerStatus: null, providerMessage: '' };
  }
  if (/GEMINI_FREE_TIER_REQUIRES_PUBLIC_REPOSITORY/.test(message)) {
    return { errorCode: 'AI_PROVIDER_DATA_POLICY_UNSAFE', retryable: false, providerStatus: null, providerMessage: '' };
  }
  if (/DUAL_AI_PROVIDERS_NOT_CONFIGURED|GEMINI_FREE_TIER_NOT_CONFIRMED|GEMINI_API_KEY_NOT_CONFIGURED|AI_NOT_CONFIGURED|OPENROUTER_NOT_CONFIGURED/.test(message)) {
    return { errorCode: 'AI_PROVIDER_CONFIGURATION_MISSING', retryable: false, providerStatus: null, providerMessage: '' };
  }
  if (/INVALID_FREE_OPENROUTER_MODEL|INVALID_GEMINI_MODEL|INVALID_OPENROUTER_MODEL/.test(message)) {
    return { errorCode: 'AI_PROVIDER_CONFIGURATION_INVALID', retryable: false, providerStatus: null, providerMessage: '' };
  }
  if (/OPENROUTER_ZDR_ENDPOINTS_UNAVAILABLE|No endpoints found matching your data policy/i.test(message)) {
    return { errorCode: 'OPENROUTER_ZDR_ENDPOINTS_UNAVAILABLE', retryable: false, providerStatus: 404, providerMessage: safeElaWamyProviderDiagnostic(message) };
  }

  const statusMatch = message.match(/(?:Gemini provider returned|OpenRouter reviewer returned)\s+(\d{3})/i);
  const providerStatus = Number(error?.status || statusMatch?.[1] || 0) || null;
  const retryableStatuses = new Set([408, 409, 425, 429, 500, 502, 503, 504]);
  if (providerStatus) {
    const detail = message.replace(/^(?:Gemini provider returned|OpenRouter reviewer returned)\s+\d{3}\s*:?[ ]*/i, '');
    return {
      errorCode: retryableStatuses.has(providerStatus)
        ? 'AI_PROVIDER_TRANSIENT_HTTP_' + providerStatus
        : 'AI_PROVIDER_HTTP_' + providerStatus,
      retryable: retryableStatuses.has(providerStatus),
      providerStatus,
      providerMessage: safeElaWamyProviderDiagnostic(detail)
    };
  }

  if (['AbortError', 'TimeoutError'].includes(name) ||
      /timed? ?out|timeout|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|fetch failed|socket hang up/i.test(message) ||
      ['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN'].includes(code)) {
    return { errorCode: 'AI_PROVIDER_NETWORK_OR_TIMEOUT', retryable: true, providerStatus: null, providerMessage: safeElaWamyProviderDiagnostic(message) };
  }

  return { errorCode: 'AI_TEAM_PROPOSAL_INTERNAL_ERROR', retryable: false, providerStatus: null, providerMessage: safeElaWamyProviderDiagnostic(message) };
}
const BLOCKED_PATH = /(^|\/)(?:\.env(?:\..*)?|\.github|\.git|\.vercel|\.firebase|node_modules|secrets?|credentials?)(?:\/|$)|(^|\/)(?:firestore\.rules|firebase\.json|firebase-config\.generated\.json|package\.json|package-lock\.json|vercel\.json|server\/(?:server\.js|finance\.js|xpay\.js|order-service\.js|ai-team-github\.js|ai-team-publish-result\.js|ai-team-proposal\.js)|public\/js\/firebase\.js|public\/firebase-messaging-sw\.js)$/i;

function canonicalProposalRequest({ timestamp, nonce, body, method = 'POST', path = PROPOSAL_PATH }) {
  const bodyText = JSON.stringify(body && typeof body === 'object' ? body : {});
  const bodyHash = crypto.createHash('sha256').update(bodyText, 'utf8').digest('hex');
  return ['elawamy-ai-team-proposal-v1', String(method).toUpperCase(), path, String(timestamp), String(nonce), bodyHash].join('\n');
}

export function createElaWamyProposalSignature({ secret, timestamp, nonce, body }) {
  return crypto.createHmac('sha256', String(secret || ''))
    .update(canonicalProposalRequest({ timestamp, nonce, body }), 'utf8')
    .digest('hex');
}

export function verifyElaWamyProposalRequest({ secret, timestamp, nonce, signature, body, now = Date.now() }) {
  const secretValue = String(secret || '');
  const timestampValue = String(timestamp || '');
  const nonceValue = String(nonce || '');
  const signatureValue = String(signature || '').toLowerCase();
  if (Buffer.byteLength(secretValue, 'utf8') < 32) return false;
  if (!/^\d{10}$/.test(timestampValue)) return false;
  if (!/^[a-f0-9-]{36}$/i.test(nonceValue)) return false;
  if (!/^[a-f0-9]{64}$/.test(signatureValue)) return false;
  const timestampSeconds = Number(timestampValue);
  if (!Number.isSafeInteger(timestampSeconds) || Math.abs(Math.floor(now / 1000) - timestampSeconds) > MAX_CLOCK_SKEW_SECONDS) return false;
  const expected = Buffer.from(createElaWamyProposalSignature({
    secret: secretValue, timestamp: timestampValue, nonce: nonceValue, body
  }), 'hex');
  const received = Buffer.from(signatureValue, 'hex');
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}

function cleanText(value, maxLength) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, maxLength);
}

function parseJsonObject(raw) {
  const source = String(raw || '').trim()
    .replace(/^\x60\x60\x60(?:json)?\s*/i, '')
    .replace(/\s*\x60\x60\x60$/, '');
  try { return JSON.parse(source); }
  catch {
    const start = source.indexOf('{');
    const end = source.lastIndexOf('}');
    if (start < 0 || end <= start) throw new Error('AI_TEAM_PROPOSAL_INVALID_JSON');
    return JSON.parse(source.slice(start, end + 1));
  }
}

function cleanStringArray(value, maxItems, maxLength) {
  return [...new Set((Array.isArray(value) ? value : [])
    .map(item => cleanText(item, maxLength))
    .filter(Boolean))].slice(0, maxItems);
}

export function parseElaWamyProactiveProposal(raw, reviewedPaths = []) {
  const parsed = parseJsonObject(raw);
  if (parsed.recommendationAvailable === false) {
    return {
      recommendationAvailable: false,
      reason: cleanText(parsed.reason || 'لم يجد الفريق تحسينًا محددًا وآمنًا يستحق اقتراحه الآن.', 500)
    };
  }

  const title = cleanText(parsed.title, 140);
  const proposalType = ['new_feature', 'enhancement', 'experience', 'bugfix'].includes(String(parsed.proposalType || '').toLowerCase())
    ? String(parsed.proposalType).toLowerCase()
    : 'enhancement';
  const opportunity = cleanText(parsed.opportunity ?? parsed.problem, 1_000);
  const problem = opportunity;
  const benefit = cleanText(parsed.benefit, 900);
  const whySelected = cleanText(parsed.whySelected, 900);
  const alternativesConsidered = cleanStringArray(parsed.alternativesConsidered, 3, 360);
  const candidateIdeas = cleanStringArray(parsed.candidateIdeas, 5, 360);
  const assumptions = cleanStringArray(parsed.assumptions, 4, 300);
  const tradeoffs = cleanStringArray(parsed.tradeoffs, 4, 300);
  const rawScore = parsed.priorityScore && typeof parsed.priorityScore === 'object' ? parsed.priorityScore : {};
  const scoreValues = ['userImpact', 'novelty', 'feasibility', 'confidence'].map(key => Number(rawScore[key]));
  const scoreComplete = scoreValues.every(value => Number.isInteger(value) && value >= 1 && value <= 5);
  const priorityScore = scoreComplete ? {
    userImpact: Number(rawScore.userImpact),
    novelty: Number(rawScore.novelty),
    feasibility: Number(rawScore.feasibility),
    confidence: Number(rawScore.confidence),
    total: Math.round((
      Number(rawScore.userImpact) * 0.40 +
      Number(rawScore.novelty) * 0.25 +
      Number(rawScore.feasibility) * 0.20 +
      Number(rawScore.confidence) * 0.15
    ) * 20)
  } : null;
  const riskLevel = String(parsed.riskLevel || '').toLowerCase();
  const reviewed = new Set((Array.isArray(reviewedPaths) ? reviewedPaths : []).map(path => String(path)));
  const files = cleanStringArray(parsed.files, 6, 220).filter(path =>
    reviewed.has(path) &&
    !BLOCKED_PATH.test(path) &&
    /^[A-Za-z0-9_.\/-]+$/.test(path) &&
    !path.startsWith('/') &&
    !path.includes('..')
  );
  const evidence = (Array.isArray(parsed.evidence) ? parsed.evidence : []).slice(0, 6)
    .map(item => ({
      path: cleanText(item?.path, 220),
      detail: cleanText(item?.detail, 500)
    }))
    .filter(item => reviewed.has(item.path) && !BLOCKED_PATH.test(item.path) && item.detail);

  const steps = cleanStringArray(parsed.steps, 6, 380);
  const acceptanceCriteria = cleanStringArray(parsed.acceptanceCriteria, 6, 300);
  const testPlan = cleanStringArray(parsed.testPlan, 6, 300);

  if (title.length < 8 || opportunity.length < 30 || benefit.length < 20) throw new Error('AI_TEAM_PROPOSAL_INCOMPLETE');
  if (whySelected.length < 35 || alternativesConsidered.length < 2 || assumptions.length < 1 || tradeoffs.length < 1) {
    throw new Error('AI_TEAM_PROPOSAL_REASONING_INCOMPLETE');
  }
  if (!['low', 'medium'].includes(riskLevel)) throw new Error('AI_TEAM_PROPOSAL_RISK_TOO_HIGH');
  if (files.length < 1 || evidence.length < 1) throw new Error('AI_TEAM_PROPOSAL_NO_VERIFIED_FILES');
  if (steps.length < 2 || acceptanceCriteria.length < 2 || testPlan.length < 1) throw new Error('AI_TEAM_PROPOSAL_PLAN_INCOMPLETE');
  if (candidateIdeas.length < 3 || !priorityScore) throw new Error('AI_TEAM_PROPOSAL_DEPTH_INCOMPLETE');

  return {
    recommendationAvailable: true,
    proposalType,
    title,
    opportunity,
    problem,
    benefit,
    whySelected,
    alternativesConsidered,
    candidateIdeas,
    priorityScore,
    assumptions,
    tradeoffs,
    riskLevel,
    files,
    evidence,
    steps,
    acceptanceCriteria,
    testPlan
  };
}


export function reviewElaWamyProactiveProposalLocally(proposal, { reviewedPaths = [] } = {}) {
  const findings = [];
  const addFinding = (code, message) => findings.push({ severity: 'high', code, message });
  const reviewed = new Set((Array.isArray(reviewedPaths) ? reviewedPaths : []).map(value => String(value || '')));
  const files = Array.isArray(proposal?.files) ? proposal.files.map(value => String(value || '')) : [];
  const evidence = Array.isArray(proposal?.evidence) ? proposal.evidence : [];
  const steps = Array.isArray(proposal?.steps) ? proposal.steps.map(value => String(value || '')) : [];
  const acceptanceCriteria = Array.isArray(proposal?.acceptanceCriteria) ? proposal.acceptanceCriteria : [];
  const testPlan = Array.isArray(proposal?.testPlan) ? proposal.testPlan : [];
  const candidateIdeas = Array.isArray(proposal?.candidateIdeas) ? proposal.candidateIdeas.map(value => String(value || '')) : [];
  const alternatives = Array.isArray(proposal?.alternativesConsidered) ? proposal.alternativesConsidered : [];
  const assumptions = Array.isArray(proposal?.assumptions) ? proposal.assumptions : [];
  const tradeoffs = Array.isArray(proposal?.tradeoffs) ? proposal.tradeoffs : [];

  if (!reviewed.size) addFinding('REVIEWED_PATHS_MISSING', 'لا توجد قائمة موثوقة بالملفات التي تمت قراءتها.');
  if (files.length < 1 || files.length > 6) addFinding('FILE_SCOPE_INVALID', 'يجب أن يحتوي الاقتراح على ملف واحد إلى ستة ملفات مرتبطة.');
  for (const path of files) {
    if (!reviewed.has(path) || !/^[A-Za-z0-9_.\/-]+$/.test(path) || path.startsWith('/') || path.includes('..') || BLOCKED_PATH.test(path)) {
      addFinding('FILE_NOT_ALLOWED', 'يوجد ملف خارج نطاق القراءة أو ضمن الملفات المحمية: ' + path.slice(0, 180));
    }
  }

  if (evidence.length < 1) addFinding('EVIDENCE_MISSING', 'لا يوجد دليل مرتبط بملفات تمت قراءتها.');
  for (const item of evidence) {
    const path = String(item?.path || '');
    const detail = String(item?.detail || '').trim();
    if (!reviewed.has(path) || BLOCKED_PATH.test(path) || !/^[A-Za-z0-9_.\/-]+$/.test(path) || path.startsWith('/') || path.includes('..')) {
      addFinding('EVIDENCE_PATH_NOT_VERIFIED', 'مسار الدليل غير موجود ضمن الملفات المقروءة أو محمي: ' + path.slice(0, 180));
    }
    if (detail.length < 20) addFinding('EVIDENCE_TOO_WEAK', 'وصف أحد الأدلة قصير ولا يوضح ما الذي يدعمه.');
  }

  if (!['low', 'medium'].includes(String(proposal?.riskLevel || '').toLowerCase())) {
    addFinding('RISK_LEVEL_NOT_ALLOWED', 'المراجعة المحلية لا تسمح بالمخاطر العالية أو غير المحددة.');
  }
  if (steps.length < 2 || acceptanceCriteria.length < 2 || testPlan.length < 1) {
    addFinding('PLAN_INCOMPLETE', 'خطة التنفيذ أو معايير القبول أو خطة الاختبار غير مكتملة.');
  }
  if (candidateIdeas.length < 3 || alternatives.length < 2 || assumptions.length < 1 || tradeoffs.length < 1) {
    addFinding('REASONING_INCOMPLETE', 'مقارنة البدائل أو الأفكار أو الافتراضات أو المقايضات غير مكتملة.');
  }

  const score = proposal?.priorityScore || {};
  const scoreValues = ['userImpact', 'novelty', 'feasibility', 'confidence'].map(key => Number(score[key]));
  if (!scoreValues.every(value => Number.isInteger(value) && value >= 1 && value <= 5)) {
    addFinding('PRIORITY_SCORE_INVALID', 'تقييم الأولوية خارج النطاق المسموح.');
  } else {
    const expectedTotal = Math.round((
      Number(score.userImpact) * 0.40 +
      Number(score.novelty) * 0.25 +
      Number(score.feasibility) * 0.20 +
      Number(score.confidence) * 0.15
    ) * 20);
    if (Number(score.total) !== expectedTotal) addFinding('PRIORITY_SCORE_MISMATCH', 'الدرجة الموزونة لا تطابق الأوزان المحسوبة داخل الخادم.');
  }

  const secretPattern = /(?:AIza[0-9A-Za-z_-]{20,}|sk-(?:or-v1-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/i;
  const proposalText = [
    proposal?.title, proposal?.opportunity, proposal?.benefit, proposal?.whySelected,
    ...steps, ...acceptanceCriteria, ...testPlan, ...candidateIdeas, ...alternatives, ...assumptions, ...tradeoffs,
    ...evidence.map(item => item?.detail || '')
  ].map(value => String(value || '')).join('\n');
  if (secretPattern.test(proposalText)) addFinding('SECRET_LIKE_TEXT', 'يحتوي نص الاقتراح على نمط يشبه مفتاحًا أو سرًا.');

  const protectedTargetPattern = /(?:firestore(?:\.rules)?|firebase\.json|firebase-config\.generated\.json|\.env(?:\b|\/)|\.github\/workflows|vercel\.json|package(?:-lock)?\.json|server\/(?:server\.js|finance\.js|xpay\.js|order-service\.js)|\b(?:payment|payments|finance|wallet|xpay|deployment|deploy|github actions|production data|credentials?|secrets?)\b|قواعد\s*firestore|المدفوعات|المالية|المحفظة|بيانات الإنتاج|الأسرار|مفاتيح API)/i;
  const mutationPattern = /(?:\b(?:edit|change|modify|delete|remove|drop|disable|enable|deploy|publish|merge|migrate|rewrite|alter|configure|update|write)\b|تعديل|تغيير|حذف|مسح|تعطيل|تفعيل|نشر|دمج|ترحيل|كتابة|تحديث)/i;
  for (const step of steps) {
    if (protectedTargetPattern.test(step) && mutationPattern.test(step)) {
      addFinding('PROTECTED_CHANGE_IN_PLAN', 'تتضمن خطوة تنفيذ تغييرًا في مجال محمي مثل الأسرار أو الدفع أو قواعد البيانات أو النشر.');
      break;
    }
  }

  const normalize = value => String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '');
  const ideaKeys = candidateIdeas.map(normalize).filter(Boolean);
  if (new Set(ideaKeys).size !== ideaKeys.length || ideaKeys.includes(normalize(proposal?.title))) {
    addFinding('IDEAS_NOT_DISTINCT', 'الأفكار البديلة يجب أن تكون متميزة عن بعضها وعن الاقتراح المختار.');
  }

  return {
    reviewer: 'local-deterministic-safety-v1',
    status: findings.length ? 'CHANGES_REQUIRED' : 'PASS',
    summary: findings.length
      ? 'لم يجتز الاقتراح جميع فحوص البنية والسياسات المحلية؛ لم يتم اعتماده.'
      : 'اجتاز الاقتراح فحوص المسارات والأدلة والحدود المحمية واكتمال الخطة والدرجات. هذا فحص محلي حتمي وليس مراجعة ذكاء اصطناعي مستقلة.',
    checks: {
      reviewedFiles: reviewed.size,
      proposedFiles: files.length,
      evidenceItems: evidence.length,
      riskLevel: String(proposal?.riskLevel || ''),
      protectedPathsExcluded: files.every(path => reviewed.has(path) && !BLOCKED_PATH.test(path)),
      planComplete: steps.length >= 2 && acceptanceCriteria.length >= 2 && testPlan.length >= 1,
      reasoningComplete: candidateIdeas.length >= 3 && alternatives.length >= 2 && assumptions.length >= 1 && tradeoffs.length >= 1
    },
    findings
  };
}

export function buildElaWamyProactiveProposalTask(proposal) {
  return [
    'مقترح تطوير تلقائي من فريق العوامي: ' + proposal.title,
    '',
    'نوع المقترح: ' + ({
      new_feature: 'ميزة جديدة',
      enhancement: 'تطوير ميزة موجودة',
      experience: 'تحسين تجربة الاستخدام',
      bugfix: 'إصلاح مشكلة'
    }[proposal.proposalType || 'enhancement']),
    '',
    'فرصة التطوير أو السياق الحالي (لا يشترط وجود عطل):',
    proposal.opportunity || proposal.problem,
    '',
    'الفائدة المتوقعة:',
    proposal.benefit,
    '',
    'لماذا اختير هذا الاقتراح:',
    proposal.whySelected,
    '',
    'البدائل التي تمت مقارنتها:',
    ...proposal.alternativesConsidered.map((item, index) => (index + 1) + '. ' + item),
    '',
    'أفكار أخرى قيّمها الفريق قبل اختيار المقترح:',
    ...proposal.candidateIdeas.map((item, index) => (index + 1) + '. ' + item),
    '',
    'درجة الأولوية من 100 (قيمة المستخدم 40%، الجدة 25%، قابلية التنفيذ 20%، قوة الدليل 15%): ' + proposal.priorityScore.total,
    'التقييم من 5: قيمة المستخدم ' + proposal.priorityScore.userImpact + '، الجدة ' + proposal.priorityScore.novelty + '، قابلية التنفيذ ' + proposal.priorityScore.feasibility + '، قوة الدليل ' + proposal.priorityScore.confidence,
    '',
    'الافتراضات التي تحتاج تحققًا:',
    ...proposal.assumptions.map(item => '- ' + item),
    '',
    'المقايضات والآثار المحتملة:',
    ...proposal.tradeoffs.map(item => '- ' + item),
    '',
    'خطة التنفيذ بعد موافقة الأدمن فقط:',
    ...proposal.steps.map((step, index) => (index + 1) + '. ' + step),
    '',
    'الملفات التي راجعها الفريق ويرى أنها مرتبطة:',
    ...proposal.files.map(path => '- ' + path),
    '',
    'لا يبدأ أي تعديل برمجي قبل موافقة الأدمن على هذا المقترح.'
  ].join('\n');
}

export function buildElaWamyProactiveProposalReport(proposal, repository) {
  return [
    '# اقتراح استباقي من فريق العوامي',
    '',
    '## ملخص ما يقترحه الفريق',
    proposal.title,
    '',
    '## فرصة التطوير والدليل',
    'نوع المقترح: ' + ({
      new_feature: 'ميزة جديدة',
      enhancement: 'تطوير ميزة موجودة',
      experience: 'تحسين تجربة الاستخدام',
      bugfix: 'إصلاح مشكلة'
    }[proposal.proposalType || 'enhancement']),
    proposal.opportunity || proposal.problem,
    ...proposal.evidence.map(item => '- ' + item.path + ': ' + item.detail),
    '',
    '## الفائدة المتوقعة',
    proposal.benefit,
    '',
    '## لماذا اختير هذا الاقتراح؟',
    proposal.whySelected,
    '',
    '## البدائل التي تمت مقارنتها',
    ...proposal.alternativesConsidered.map((item, index) => (index + 1) + '. ' + item),
    '',
    '## فرص أخرى قيّمها الفريق قبل الاختيار',
    ...proposal.candidateIdeas.map((item, index) => (index + 1) + '. ' + item),
    '',
    '## تقييم الأولوية',
    'الدرجة الموزونة: ' + proposal.priorityScore.total + '/100',
    'قيمة المستخدم: ' + proposal.priorityScore.userImpact + '/5 · الجدة: ' + proposal.priorityScore.novelty + '/5 · قابلية التنفيذ: ' + proposal.priorityScore.feasibility + '/5 · قوة الدليل: ' + proposal.priorityScore.confidence + '/5',
    '',
    '## الافتراضات التي تحتاج تحققًا',
    ...proposal.assumptions.map(item => '- ' + item),
    '',
    '## المقايضات والآثار المحتملة',
    ...proposal.tradeoffs.map(item => '- ' + item),
    '',
    '## ماذا سينفذ الفريق بالضبط بعد موافقتك؟',
    ...proposal.steps.map((step, index) => (index + 1) + '. ' + step),
    '',
    '## الملفات التي استند إليها الاقتراح',
    ...proposal.files.map(path => '- ' + path),
    '',
    '## معايير القبول',
    ...proposal.acceptanceCriteria.map(item => '- ' + item),
    '',
    '## خطة الاختبار',
    ...proposal.testPlan.map(item => '- ' + item),
    '',
    '## المخاطر',
    'مستوى المخاطر المقترح: ' + (proposal.riskLevel === 'low' ? 'منخفض' : 'متوسط'),
    'لن تُعدّل قواعد Firestore أو الأسرار أو إعدادات النشر أو بيانات الإنتاج ضمن الاقتراح التلقائي.',
    '',
    '## حالة التنفيذ',
    'لم يتم تعديل أي ملف ولم يُنشأ Pull Request بعد. الموافقة الأولى تنشئ فرعًا وPull Request مسودة فقط؛ الدمج والنشر يحتاجان موافقة نهائية منفصلة.',
    '',
    '## مصدر المراجعة',
    'المستودع: ' + repository.repository,
    'الفرع: ' + repository.baseBranch,
    'نسخة المصدر: ' + repository.headSha,
    'ملفات تمت مراجعتها: ' + repository.reviewedFiles + ' من أصل ' + repository.totalFiles
  ].join('\n').slice(0, 22_000);
}
