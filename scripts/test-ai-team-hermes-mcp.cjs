'use strict';

const assert = require('node:assert/strict');

class FakeDocRef {
  constructor(db, collection, id) {
    this.db = db;
    this.collectionName = collection;
    this.id = id;
  }
  async get() {
    const value = this.db.data.get(this.collectionName + '/' + this.id);
    return { exists: Boolean(value), data: () => value };
  }
}

class FakeCollection {
  constructor(db, name) {
    this.db = db;
    this.name = name;
    this.limitCount = 100;
  }
  doc(id) { return new FakeDocRef(this.db, this.name, id); }
  orderBy() { return this; }
  limit(value) { this.limitCount = value; return this; }
  async get() {
    const prefix = this.name + '/';
    const docs = [...this.db.data.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, data]) => ({
        id: key.slice(prefix.length),
        data: () => data
      }))
      .sort((a, b) => Number(b.data()?.createdAt?.toMillis?.() || b.data()?.createdAt || 0) -
        Number(a.data()?.createdAt?.toMillis?.() || a.data()?.createdAt || 0))
      .slice(0, this.limitCount);
    return { docs };
  }
}

class FakeDb {
  constructor() { this.data = new Map(); }
  collection(name) { return new FakeCollection(this, name); }
  async runTransaction(callback) {
    const tx = {
      get: async ref => {
        const value = this.data.get(ref.collectionName + '/' + ref.id);
        return { exists: Boolean(value), data: () => value };
      },
      set: (ref, value, options = {}) => {
        const key = ref.collectionName + '/' + ref.id;
        this.data.set(key, options.merge ? { ...(this.data.get(key) || {}), ...value } : value);
      },
      create: (ref, value) => {
        const key = ref.collectionName + '/' + ref.id;
        if (this.data.has(key)) throw new Error('ALREADY_EXISTS');
        this.data.set(key, value);
      }
    };
    return callback(tx);
  }
}

function makeResponse() {
  return {
    statusCode: 200,
    headers: {},
    payload: undefined,
    ended: false,
    status(code) { this.statusCode = code; return this; },
    set(name, value) { this.headers[name] = value; return this; },
    json(value) { this.payload = value; return this; },
    end() { this.ended = true; return this; }
  };
}

async function invoke(handler, body, token = 'a'.repeat(64)) {
  const res = makeResponse();
  await handler({ headers: { authorization: 'Bearer ' + token }, body }, res);
  return res;
}

(async () => {
  const {
    authorizeElaWamyHermesMcpRequest,
    buildElaWamyHermesMcpTools,
    buildElaWamyHermesTaskRecord,
    createElaWamyHermesMcpHandler
  } = await import('../server/ai-team-hermes-mcp.js');

  const token = 'a'.repeat(64);
  assert.equal(authorizeElaWamyHermesMcpRequest('Bearer ' + token, token), true);
  assert.equal(authorizeElaWamyHermesMcpRequest('Bearer wrong', token), false);
  assert.equal(authorizeElaWamyHermesMcpRequest('Bearer ' + token, 'short'), false);
  assert.equal(authorizeElaWamyHermesMcpRequest('', token), false);

  const tools = buildElaWamyHermesMcpTools();
  assert.deepEqual(tools.map(tool => tool.name), [
    'get_team_overview', 'list_tasks', 'get_task', 'submit_task_request'
  ]);
  assert.ok(!tools.some(tool => /approve|reject|publish|deploy|merge|execute/i.test(tool.name)));

  const timestamp = { toMillis: () => 1797500000000 };
  const record = buildElaWamyHermesTaskRecord({
    task: 'راجع أداء لوحة الأدمن وأضف تحسينًا آمنًا',
    requestId: 'hermes-request-0001',
    serverTimestamp: timestamp
  });
  assert.equal(record.source, 'hermes_agent');
  assert.equal(record.status, 'pending_review');
  assert.equal(record.createdBy, 'hermes-agent');
  assert.equal(record.createdAt, timestamp);
  assert.match(record.report, /لم يبدأ أي تنفيذ/);
  assert.equal(record.decision, null);
  assert.equal(record.pullRequestNumber, 0);
  assert.throws(() => buildElaWamyHermesTaskRecord({
    task: 'sk-or-v1-12345678901234567890',
    requestId: 'hermes-request-0001',
    serverTimestamp: timestamp
  }), /POSSIBLE_SECRET_IN_TASK/);

  const db = new FakeDb();
  const notifications = [];
  const handler = createElaWamyHermesMcpHandler({
    getDb: () => db,
    getToken: () => token,
    serverTimestamp: () => timestamp,
    requestIdFactory: () => 'hermes-request-generated-01',
    sendNotification: async payload => notifications.push(payload)
  });

  const unauthorized = await invoke(handler, { jsonrpc: '2.0', id: 1, method: 'ping' }, 'wrong');
  assert.equal(unauthorized.statusCode, 401);

  const initialize = await invoke(handler, {
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'hermes-agent', version: '1' } }
  });
  assert.equal(initialize.payload.result.protocolVersion, '2025-03-26');
  assert.equal(initialize.payload.result.serverInfo.name, 'elawamy-ai-team');
  assert.equal(initialize.payload.result.capabilities.tools.listChanged, false);

  const list = await invoke(handler, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.deepEqual(list.payload.result.tools.map(tool => tool.name), tools.map(tool => tool.name));

  const submitted = await invoke(handler, {
    jsonrpc: '2.0', id: 3, method: 'tools/call',
    params: {
      name: 'submit_task_request',
      arguments: { task: 'راجع أداء لوحة الأدمن وأضف تحسينًا آمنًا', requestId: 'hermes-request-0001' }
    }
  });
  const submittedData = JSON.parse(submitted.payload.result.content[0].text);
  assert.equal(submittedData.created, true);
  assert.equal(submittedData.status, 'pending_review');
  assert.equal(submittedData.approvalRequired, true);
  assert.equal(notifications.length, 1);
  assert.equal(db.data.get('aiTeamTasks/' + submittedData.taskId).source, 'hermes_agent');

  const duplicate = await invoke(handler, {
    jsonrpc: '2.0', id: 4, method: 'tools/call',
    params: {
      name: 'submit_task_request',
      arguments: { task: 'راجع أداء لوحة الأدمن وأضف تحسينًا آمنًا', requestId: 'hermes-request-0001' }
    }
  });
  const duplicateData = JSON.parse(duplicate.payload.result.content[0].text);
  assert.equal(duplicateData.created, false);
  assert.equal(duplicateData.alreadySubmitted, true);
  assert.equal(duplicateData.taskId, submittedData.taskId);
  assert.equal(notifications.length, 1);

  const conflictingRetry = await invoke(handler, {
    jsonrpc: '2.0', id: 41, method: 'tools/call',
    params: {
      name: 'submit_task_request',
      arguments: { task: 'مهمة مختلفة بنفس المعرف', requestId: 'hermes-request-0001' }
    }
  });
  assert.equal(conflictingRetry.payload.result.isError, true);
  assert.match(conflictingRetry.payload.result.content[0].text, /different task/);
  assert.equal(notifications.length, 1);

  const getTask = await invoke(handler, {
    jsonrpc: '2.0', id: 5, method: 'tools/call',
    params: { name: 'get_task', arguments: { taskId: submittedData.taskId } }
  });
  const taskData = JSON.parse(getTask.payload.result.content[0].text);
  assert.equal(taskData.source, 'hermes_agent');
  assert.equal(taskData.status, 'pending_review');
  assert.match(taskData.report, /طلب عمل وارد من Hermes Agent/);

  const listTasks = await invoke(handler, {
    jsonrpc: '2.0', id: 6, method: 'tools/call',
    params: { name: 'list_tasks', arguments: { source: 'hermes_agent', limit: 5 } }
  });
  const listed = JSON.parse(listTasks.payload.result.content[0].text);
  assert.equal(listed.count, 1);
  assert.equal(listed.tasks[0].id, submittedData.taskId);

  const overview = await invoke(handler, {
    jsonrpc: '2.0', id: 7, method: 'tools/call',
    params: { name: 'get_team_overview', arguments: {} }
  });
  const overviewData = JSON.parse(overview.payload.result.content[0].text);
  assert.equal(overviewData.pendingReviewCount, 1);
  assert.equal(overviewData.bySource.hermes_agent, 1);

  const deniedTool = await invoke(handler, {
    jsonrpc: '2.0', id: 8, method: 'tools/call',
    params: { name: 'approve_task', arguments: { taskId: submittedData.taskId } }
  });
  assert.equal(deniedTool.payload.error.code, -32602);

  const unknownMethod = await invoke(handler, { jsonrpc: '2.0', id: 9, method: 'dangerous/write' });
  assert.equal(unknownMethod.payload.error.code, -32601);

  const missingTokenHandler = createElaWamyHermesMcpHandler({ getDb: () => db, getToken: () => '' });
  const disabled = await invoke(missingTokenHandler, { jsonrpc: '2.0', id: 10, method: 'ping' });
  assert.equal(disabled.statusCode, 503);

  console.log('Hermes MCP bridge tests passed: auth, tool allowlist, read operations, approval-gated task intake, idempotency, and fail-closed behavior.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
