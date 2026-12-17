import { createHash, timingSafeEqual } from 'node:crypto';

export const ELAWAMY_HERMES_MCP_PATH = '/api/mcp/hermes';
export const ELAWAMY_HERMES_MCP_PROTOCOL_VERSIONS = Object.freeze([
  '2025-11-25',
  '2025-06-18',
  '2025-03-26'
]);

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 60;
const TASK_ID_PATTERN = /^[A-Za-z0-9_-]{10,150}$/;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{8,100}$/;
const SECRET_PATTERN = /AIza[0-9A-Za-z_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-(?:or-v1-)?[A-Za-z0-9_-]{16,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i;

function cleanText(value, maxLength = 2_000) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .trim()
    .slice(0, maxLength);
}

function redactText(value, maxLength = 4_000) {
  return cleanText(value, maxLength)
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_API_KEY]')
    .replace(/gh[pousr]_[A-Za-z0-9]{20,}/g, '[REDACTED_GITHUB_TOKEN]')
    .replace(/github_pat_[A-Za-z0-9_]{20,}/g, '[REDACTED_GITHUB_TOKEN]')
    .replace(/sk-(?:or-v1-)?[A-Za-z0-9_-]{16,}/g, '[REDACTED_MODEL_KEY]')
    .replace(/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]');
}

export function authorizeElaWamyHermesMcpRequest(authorization, expectedToken) {
  const expected = String(expectedToken || '');
  const header = String(authorization || '');
  if (Buffer.byteLength(expected, 'utf8') < 48) return false;
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const received = Buffer.from(match[1].trim(), 'utf8');
  const expectedBytes = Buffer.from(expected, 'utf8');
  return received.length === expectedBytes.length && timingSafeEqual(received, expectedBytes);
}

export function buildElaWamyHermesMcpTools() {
  return [
    {
      name: 'get_team_overview',
      description: 'اعرض ملخص فريق العوامي: أعداد المهام الأخيرة حسب الحالة والمصدر، وعدد المهام التي تنتظر قرار الأدمن. أداة قراءة فقط.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false }
    },
    {
      name: 'list_tasks',
      description: 'اعرض أحدث مهام فريق العوامي مع إمكانية التصفية حسب الحالة أو المصدر. يعيد ملخصات محدودة ولا يغيّر أي بيانات.',
      inputSchema: {
        type: 'object',
        properties: {
          status: { type: 'string', maxLength: 60, description: 'فلترة اختيارية حسب حالة المهمة.' },
          source: { type: 'string', enum: ['all', 'admin_request', 'scheduled_proposal', 'hermes_agent'], description: 'مصدر المهمة.' },
          limit: { type: 'integer', minimum: 1, maximum: 30, default: 10 }
        },
        additionalProperties: false
      }
    },
    {
      name: 'get_task',
      description: 'اعرض تقرير وحالة مهمة محددة من فريق العوامي. لا تمنح صلاحية الموافقة أو التنفيذ.',
      inputSchema: {
        type: 'object',
        properties: { taskId: { type: 'string', minLength: 10, maxLength: 150 } },
        required: ['taskId'],
        additionalProperties: false
      }
    },
    {
      name: 'submit_task_request',
      description: 'أرسل طلب عمل جديدًا إلى قائمة فريق العوامي. يُسجَّل الطلب pending_review فقط؛ لا يبدأ تنفيذ الكود حتى يوافق الأدمن من لوحة العوامي. استخدم requestId ثابتًا عند إعادة محاولة نفس الطلب لمنع التكرار.',
      inputSchema: {
        type: 'object',
        properties: {
          task: { type: 'string', minLength: 1, maxLength: 5000 },
          requestId: { type: 'string', minLength: 8, maxLength: 100, pattern: '^[A-Za-z0-9._:-]+$' }
        },
        required: ['task'],
        additionalProperties: false
      }
    }
  ];
}

function toMillis(value) {
  if (typeof value?.toMillis === 'function') return value.toMillis();
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return 0;
}

function mapTaskSummary(id, data = {}) {
  return {
    id: String(id),
    source: String(data.source || 'admin_request'),
    title: redactText(data.proposal?.title || data.task || 'مهمة بدون عنوان', 180),
    task: redactText(data.task || '', 700),
    status: String(data.status || 'pending_review'),
    createdAt: toMillis(data.createdAt),
    reviewer: redactText(data.reviewer || '', 180),
    pullRequestNumber: Number(data.pullRequestNumber || 0) || null,
    pullRequestUrl: String(data.pullRequestUrl || ''),
    aiReviewStatus: String(data.aiReviewStatus || 'not_run'),
    finalReviewStatus: String(data.finalReviewStatus || 'not_started'),
    publishStatus: String(data.publishStatus || 'not_started')
  };
}

export function buildElaWamyHermesTaskRecord({ task, requestId, serverTimestamp }) {
  const cleanedTask = cleanText(task, 5_000);
  if (!cleanedTask) {
    const error = new Error('TASK_REQUIRED');
    error.code = 'TASK_REQUIRED';
    throw error;
  }
  if (SECRET_PATTERN.test(cleanedTask)) {
    const error = new Error('POSSIBLE_SECRET_IN_TASK');
    error.code = 'POSSIBLE_SECRET_IN_TASK';
    throw error;
  }
  const safeRequestId = cleanText(requestId, 100);
  if (!REQUEST_ID_PATTERN.test(safeRequestId)) {
    const error = new Error('REQUEST_ID_REQUIRED');
    error.code = 'REQUEST_ID_REQUIRED';
    throw error;
  }

  return {
    task: cleanedTask,
    report: [
      'طلب عمل وارد من Hermes Agent.',
      'هذا الطلب لم يخضع بعد لتحليل فريق العوامي ولم يبدأ أي تنفيذ.',
      'يراجع الأدمن الطلب أولًا من لوحة فريق العوامي. بعد الموافقة يبدأ الفريق تجهيز Pull Request مسودة وفحوص المراجعة فقط.',
      'الدمج إلى main والنشر يحتاجان موافقة نهائية منفصلة من الأدمن.'
    ].join('\n\n'),
    reviewer: 'Hermes Agent — طلب وارد بانتظار فريق العوامي',
    source: 'hermes_agent',
    createdBy: 'hermes-agent',
    createdByLabel: 'Hermes Agent',
    externalRequestIdHash: createHash('sha256').update(safeRequestId, 'utf8').digest('hex'),
    externalRequestTaskHash: createHash('sha256').update(cleanedTask, 'utf8').digest('hex'),
    status: 'pending_review',
    decision: null,
    decisionBy: null,
    decisionNote: '',
    proposal: null,
    repository: null,
    pullRequestUrl: '',
    pullRequestNumber: 0,
    branch: '',
    lastCommitSha: '',
    changedFiles: [],
    testPlan: [],
    testsStatus: 'not_run',
    finalReviewStatus: 'not_started',
    finalReviewHeadSha: '',
    aiReviewStatus: 'not_run',
    aiReviewHeadSha: '',
    aiReviewSummary: '',
    aiReviewReports: [],
    revisionHistory: [],
    publishStatus: 'not_started',
    publishResult: '',
    createdAt: serverTimestamp,
    updatedAt: serverTimestamp
  };
}

function jsonRpc(res, id, result) {
  return res.status(200).json({ jsonrpc: '2.0', id, result });
}

function jsonRpcError(res, id, code, message) {
  return res.status(200).json({ jsonrpc: '2.0', id, error: { code, message } });
}

function toolTextResult(value, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    ...(isError ? { isError: true } : {})
  };
}

async function consumeRateLimit(db, token) {
  const tokenHash = createHash('sha256').update(token, 'utf8').digest('hex');
  const ref = db.collection('_rateLimits').doc('hermes_mcp_' + tokenHash);
  const now = Date.now();
  let limited = false;
  let retryAfter = 0;

  await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    const data = snapshot.exists ? snapshot.data() || {} : {};
    let windowStartMs = Number(data.windowStartMs) || now;
    let count = Number(data.count) || 0;
    if (now - windowStartMs >= RATE_LIMIT_WINDOW_MS || now < windowStartMs) {
      windowStartMs = now;
      count = 0;
    }
    if (count >= RATE_LIMIT_MAX) {
      limited = true;
      retryAfter = Math.max(1, Math.ceil((windowStartMs + RATE_LIMIT_WINDOW_MS - now) / 1000));
      return;
    }
    transaction.set(ref, {
      count: count + 1,
      windowStartMs,
      updatedAt: now
    }, { merge: true });
  });

  if (limited) {
    const error = new Error('HERMES_MCP_RATE_LIMITED');
    error.retryAfter = retryAfter;
    throw error;
  }
}

async function readTaskCollection(db, limit) {
  const snapshot = await db.collection('aiTeamTasks')
    .orderBy('createdAt', 'desc')
    .limit(limit)
    .get();
  return snapshot.docs.map(doc => ({ id: doc.id, data: doc.data() || {} }));
}

async function callHermesTool(name, args, { db, sendNotification, serverTimestamp, requestIdFactory }) {
  if (name === 'get_team_overview') {
    const rows = await readTaskCollection(db, 100);
    const byStatus = {};
    const bySource = {};
    for (const row of rows) {
      const status = String(row.data.status || 'pending_review');
      const source = String(row.data.source || 'admin_request');
      byStatus[status] = (byStatus[status] || 0) + 1;
      bySource[source] = (bySource[source] || 0) + 1;
    }
    return {
      recentTasksCount: rows.length,
      pendingReviewCount: byStatus.pending_review || 0,
      byStatus,
      bySource,
      latestTasks: rows.slice(0, 8).map(row => mapTaskSummary(row.id, row.data))
    };
  }

  if (name === 'list_tasks') {
    const source = String(args.source || 'all');
    const status = String(args.status || '').slice(0, 60);
    const limit = Math.max(1, Math.min(30, Math.floor(Number(args.limit) || 10)));
    const rows = await readTaskCollection(db, 100);
    const filtered = rows.filter(row =>
      (source === 'all' || String(row.data.source || 'admin_request') === source) &&
      (!status || String(row.data.status || 'pending_review') === status)
    );
    return { count: Math.min(filtered.length, limit), totalMatchingRecent: filtered.length, tasks: filtered.slice(0, limit).map(row => mapTaskSummary(row.id, row.data)) };
  }

  if (name === 'get_task') {
    const taskId = String(args.taskId || '').trim();
    if (!TASK_ID_PATTERN.test(taskId)) throw new Error('INVALID_TASK_ID');
    const snapshot = await db.collection('aiTeamTasks').doc(taskId).get();
    if (!snapshot.exists) throw new Error('AI_TEAM_TASK_NOT_FOUND');
    const data = snapshot.data() || {};
    return {
      ...mapTaskSummary(taskId, data),
      report: redactText(data.report || '', 12_000),
      decision: String(data.decision || ''),
      decisionNote: redactText(data.decisionNote || '', 500),
      changedFiles: Array.isArray(data.changedFiles) ? data.changedFiles.slice(0, 30).map(path => cleanText(path, 220)) : [],
      testPlan: Array.isArray(data.testPlan) ? data.testPlan.slice(0, 12).map(item => redactText(item, 300)) : [],
      aiReviewSummary: redactText(data.aiReviewSummary || '', 1_200),
      autoRevisionAttempts: Number(data.autoRevisionAttempts || 0),
      autoRevisionStopReason: redactText(data.autoRevisionStopReason || '', 500)
    };
  }

  if (name === 'submit_task_request') {
    const task = cleanText(args.task, 5_000);
    const requestId = cleanText(args.requestId || requestIdFactory(), 100);
    const record = buildElaWamyHermesTaskRecord({ task, requestId, serverTimestamp: serverTimestamp() });
    const taskId = 'hermes_' + createHash('sha256').update(requestId, 'utf8').digest('hex').slice(0, 40);
    const taskRef = db.collection('aiTeamTasks').doc(taskId);
    let created = false;
    let existing = null;

    await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(taskRef);
      if (snapshot.exists) {
        existing = snapshot.data() || {};
        return;
      }
      transaction.create(taskRef, record);
      created = true;
    });

    if (!created && existing?.externalRequestTaskHash !== record.externalRequestTaskHash) {
      const error = new Error('REQUEST_ID_CONFLICT');
      error.code = 'REQUEST_ID_CONFLICT';
      throw error;
    }

    if (created && typeof sendNotification === 'function') {
      try {
        await sendNotification({
          title: 'طلب جديد من Hermes Agent',
          body: task.slice(0, 180),
          tag: 'elawamy-hermes-' + taskId,
          category: 'taskUpdates'
        });
      } catch {}
    }

    return {
      taskId,
      status: String(existing?.status || record.status),
      created,
      alreadySubmitted: !created,
      approvalRequired: true,
      message: created
        ? 'تم إرسال الطلب إلى قائمة فريق العوامي. يجب أن يوافق الأدمن قبل بدء التنفيذ.'
        : 'هذا الطلب سبق إرساله، لم يتم إنشاء نسخة مكررة.',
      task: redactText(task, 700)
    };
  }

  throw new Error('UNKNOWN_HERMES_TOOL');
}

export function createElaWamyHermesMcpHandler({
  getDb,
  sendNotification,
  getToken = () => process.env.AI_TEAM_HERMES_MCP_TOKEN,
  serverTimestamp = () => Date.now(),
  requestIdFactory = () => createHash('sha256').update(String(Date.now()) + ':' + Math.random()).digest('hex')
} = {}) {
  if (typeof getDb !== 'function') throw new TypeError('getDb is required');

  return async function handleElaWamyHermesMcp(req, res) {
    const token = String(getToken() || '');
    if (Buffer.byteLength(token, 'utf8') < 48) {
      return res.status(503).json({ error: 'HERMES_MCP_NOT_CONFIGURED' });
    }
    if (!authorizeElaWamyHermesMcpRequest(req.headers?.authorization, token)) {
      res.set('WWW-Authenticate', 'Bearer');
      return res.status(401).json({ error: 'Unauthorized' });
    }

    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Invalid JSON-RPC request' });
    }

    const message = req.body;
    const id = message.id;
    const method = String(message.method || '');
    const hasId = Object.prototype.hasOwnProperty.call(message, 'id');

    if (message.jsonrpc !== '2.0' || !method) {
      return hasId
        ? jsonRpcError(res, id ?? null, -32600, 'Invalid JSON-RPC request')
        : res.status(202).end();
    }

    const isNotification = !hasId || method.startsWith('notifications/');
    if (isNotification) {
      if (method === 'notifications/initialized' || method === 'notifications/cancelled' || method === 'notifications/progress') {
        return res.status(202).end();
      }
      return res.status(202).end();
    }

    try {
      await consumeRateLimit(getDb(), token);
    } catch (error) {
      if (error?.message === 'HERMES_MCP_RATE_LIMITED') {
        res.set('Retry-After', String(error.retryAfter || 1));
        return jsonRpcError(res, id, -32000, 'Rate limit exceeded. Retry later.');
      }
      console.error('ELAWAMY HERMES MCP RATE LIMIT ERROR:', error?.message || error);
      return jsonRpcError(res, id, -32603, 'Temporary service error.');
    }

    if (method === 'initialize') {
      const requested = String(message.params?.protocolVersion || '');
      const protocolVersion = ELAWAMY_HERMES_MCP_PROTOCOL_VERSIONS.includes(requested)
        ? requested
        : ELAWAMY_HERMES_MCP_PROTOCOL_VERSIONS.at(-1);
      return jsonRpc(res, id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'elawamy-ai-team', version: '1.0.0' },
        instructions: 'أنت متصل بفريق العوامي. أدوات القراءة تعرض بيانات الفريق، وsubmit_task_request يضيف طلبًا بانتظار موافقة الأدمن فقط. لا توجد أدوات للموافقة أو التنفيذ أو الدمج أو النشر.'
      });
    }

    if (method === 'ping') return jsonRpc(res, id, {});
    if (method === 'tools/list') return jsonRpc(res, id, { tools: buildElaWamyHermesMcpTools() });

    if (method === 'tools/call') {
      const name = String(message.params?.name || '');
      const args = message.params?.arguments && typeof message.params.arguments === 'object' && !Array.isArray(message.params.arguments)
        ? message.params.arguments
        : {};
      const allowed = new Set(buildElaWamyHermesMcpTools().map(tool => tool.name));
      if (!allowed.has(name)) return jsonRpcError(res, id, -32602, 'Unknown tool name.');
      try {
        const result = await callHermesTool(name, args, {
          db: getDb(),
          sendNotification,
          serverTimestamp,
          requestIdFactory
        });
        return jsonRpc(res, id, toolTextResult(result));
      } catch (error) {
        const messageText = error?.message === 'POSSIBLE_SECRET_IN_TASK'
          ? 'Remove API keys, access tokens, and private keys from the request before submitting it.'
          : error?.message === 'AI_TEAM_TASK_NOT_FOUND'
            ? 'Task not found.'
            : error?.message === 'INVALID_TASK_ID'
              ? 'Invalid task ID.'
              : error?.message === 'REQUEST_ID_REQUIRED'
                ? 'Use a requestId containing 8 to 100 letters, digits, dots, underscores, colons, or hyphens.'
                : error?.message === 'REQUEST_ID_CONFLICT'
                  ? 'This requestId was already used for a different task. Choose a new requestId.'
                  : error?.message === 'TASK_REQUIRED'
                  ? 'Task text must contain between 1 and 5000 characters.'
                  : 'The requested tool could not be completed.';
        return jsonRpc(res, id, toolTextResult({ error: messageText }, true));
      }
    }

    return jsonRpcError(res, id, -32601, 'Method not found.');
  };
}
