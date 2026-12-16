'use strict';

const assert = require('node:assert/strict');

(async () => {
  const {
    normalizeElaWamyWhatsAppPhone,
    verifyElaWamyWhatsAppWebhookSignature,
    extractElaWamyWhatsAppMessages,
    parseElaWamyWhatsAppCommand,
    buildElaWamyWhatsAppProposalButtons,
    buildElaWamyWhatsAppProposalText
  } = await import('../server/ai-team-whatsapp.js');
  const crypto = require('node:crypto');

  assert.equal(normalizeElaWamyWhatsAppPhone('+20 10 1234 5678'), '201012345678');
  assert.equal(normalizeElaWamyWhatsAppPhone('٠١٠١٢٣٤٥٦٧٨'), '01012345678');

  const rawBody = Buffer.from(JSON.stringify({ object: 'whatsapp_business_account' }));
  const signature = 'sha256=' + crypto.createHmac('sha256', 'test-app-secret').update(rawBody).digest('hex');
  assert.equal(verifyElaWamyWhatsAppWebhookSignature(rawBody, signature, 'test-app-secret'), true);
  assert.equal(verifyElaWamyWhatsAppWebhookSignature(rawBody, signature, 'wrong-secret'), false);
  assert.equal(verifyElaWamyWhatsAppWebhookSignature(rawBody, 'sha256=bad', 'test-app-secret'), false);

  const messages = extractElaWamyWhatsAppMessages({
    entry: [{
      changes: [{
        field: 'messages',
        value: {
          contacts: [{ wa_id: '201012345678', profile: { name: 'Admin' } }],
          messages: [
            { from: '201012345678', id: 'wamid.text', type: 'text', text: { body: 'اقتراحات' } },
            { from: '201012345678', id: 'wamid.button', type: 'interactive', interactive: { button_reply: { id: 'elawamy_ai:approve:abcdefghij123', title: 'وافق ونفّذ' } } }
          ]
        }
      }]
    }]
  });
  assert.equal(messages.length, 2);
  assert.equal(messages[0].profileName, 'Admin');
  assert.equal(parseElaWamyWhatsAppCommand(messages[0]).command, 'proposals');
  assert.deepEqual(parseElaWamyWhatsAppCommand(messages[1]), {
    command: 'decision',
    action: 'approve',
    taskId: 'abcdefghij123',
    note: ''
  });

  assert.deepEqual(parseElaWamyWhatsAppCommand({ text: 'وافق abcdefghij123' }), {
    command: 'decision', action: 'approve', taskId: 'abcdefghij123', note: ''
  });
  assert.deepEqual(parseElaWamyWhatsAppCommand({ text: 'ارفض abcdefghij123 لأن السبب غير مناسب' }), {
    command: 'decision', action: 'reject', taskId: 'abcdefghij123', note: 'لأن السبب غير مناسب'
  });
  assert.deepEqual(parseElaWamyWhatsAppCommand({ text: 'مهمة: راجع شاشة تسجيل الدخول وتأكد من سهولة الاستخدام' }), {
    command: 'create_task', task: 'راجع شاشة تسجيل الدخول وتأكد من سهولة الاستخدام'
  });
  assert.equal(parseElaWamyWhatsAppCommand({ text: 'راجع فريق' }).command, 'create_task');
  assert.equal(parseElaWamyWhatsAppCommand({ text: 'حالة' }).command, 'status');
  assert.equal(parseElaWamyWhatsAppCommand({ text: 'شيء غير مدعوم' }).command, 'unknown');

  assert.deepEqual(buildElaWamyWhatsAppProposalButtons('abcdefghij123'), [
    { type: 'reply', reply: { id: 'elawamy_ai:approve:abcdefghij123', title: 'وافق ونفّذ' } },
    { type: 'reply', reply: { id: 'elawamy_ai:reject:abcdefghij123', title: 'ارفض' } }
  ]);
  assert.deepEqual(buildElaWamyWhatsAppProposalButtons('bad'), []);
  const proposalText = buildElaWamyWhatsAppProposalText({
    id: 'abcdefghij123',
    proposal: { title: 'تحسين تجربة الهاتف', summary: 'تقليل خطوات الاستخدام.' }
  });
  assert.match(proposalText, /تحسين تجربة الهاتف/);
  assert.match(proposalText, /لا تدمج أو تنشر/);
  assert.ok(proposalText.length <= 1024);

  assert.equal(normalizeElaWamyWhatsAppPhone('۰۰۲۰ ١٠ ١٢٣٤ ٥٦٧٨'), '201012345678');
  assert.deepEqual(parseElaWamyWhatsAppCommand({ text: 'وافق على abcdefghij123' }), {
    command: 'decision', action: 'approve', taskId: 'abcdefghij123', note: ''
  });

  const serverScript = require('node:fs').readFileSync(require('node:path').join(__dirname, '../server/server.js'), 'utf8');
  assert.match(serverScript, /app\.get\('\/api\/webhooks\/whatsapp'/);
  assert.match(serverScript, /app\.post\('\/api\/webhooks\/whatsapp'/);
  assert.match(serverScript, /verifyElaWamyWhatsAppWebhookSignature/);
  assert.match(serverScript, /message\.from !== config\.adminPhone/);
  assert.match(serverScript, /user\.customClaims\?\.admin !== true/);
  assert.match(serverScript, /\['scheduled_proposal', 'whatsapp_request'\]/);
  assert.match(serverScript, /8 \* 60_000/);
  assert.match(serverScript, /sendElaWamyAiTeamWhatsAppProposalIfSessionOpen/);

  console.log('AI Team WhatsApp tests passed: signature validation, message extraction, Arabic commands, admin allowlist, idempotent handling and safe proposal actions.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
