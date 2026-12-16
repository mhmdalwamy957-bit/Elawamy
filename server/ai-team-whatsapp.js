'use strict';

import crypto from 'node:crypto';

const TASK_ID_PATTERN = /^[A-Za-z0-9_-]{10,150}$/;

export function normalizeElaWamyWhatsAppPhone(value) {
  const arabicDigits = String(value || '').replace(/[٠-٩۰-۹]/g, digit => {
    const map = '٠١٢٣٤٥٦٧٨٩';
    const persianMap = '۰۱۲۳۴۵۶۷۸۹';
    const char = String(digit);
    const arabicIndex = map.indexOf(char);
    if (arabicIndex >= 0) return String(arabicIndex);
    const persianIndex = persianMap.indexOf(char);
    return persianIndex >= 0 ? String(persianIndex) : char;
  });
  return arabicDigits.replace(/\D/g, '').replace(/^00/, '').slice(0, 20);
}

export function verifyElaWamyWhatsAppWebhookSignature(rawBody, signatureHeader, appSecret) {
  if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) return false;
  const secret = String(appSecret || '');
  const header = String(signatureHeader || '');
  if (!secret || !/^sha256=[a-f0-9]{64}$/i.test(header)) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
  const supplied = Buffer.from(header.slice(7), 'hex');
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

export function extractElaWamyWhatsAppMessages(payload) {
  const messages = [];
  for (const entry of Array.isArray(payload?.entry) ? payload.entry : []) {
    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      if (String(change?.field || '') !== 'messages') continue;
      const value = change?.value || {};
      for (const message of Array.isArray(value?.messages) ? value.messages : []) {
        const type = String(message?.type || '');
        let text = '';
        let actionId = '';
        if (type === 'text') text = String(message?.text?.body || '');
        if (type === 'interactive') {
          actionId = String(message?.interactive?.button_reply?.id || message?.interactive?.list_reply?.id || '');
          text = String(message?.interactive?.button_reply?.title || message?.interactive?.list_reply?.title || '');
        }
        if (type === 'button') {
          actionId = String(message?.button?.payload || '');
          text = String(message?.button?.text || '');
        }
        messages.push({
          from: normalizeElaWamyWhatsAppPhone(message?.from),
          messageId: String(message?.id || ''),
          type,
          text: text.trim(),
          actionId: actionId.trim(),
          profileName: String(value?.contacts?.find(contact => String(contact?.wa_id || '') === String(message?.from || ''))?.profile?.name || '').slice(0, 80)
        });
      }
    }
  }
  return messages.filter(message => message.from && message.messageId && (message.text || message.actionId));
}

export function parseElaWamyWhatsAppCommand(message = {}) {
  const actionId = String(message.actionId || '').trim();
  const actionMatch = actionId.match(/^elawamy_ai:(approve|reject):([A-Za-z0-9_-]{10,150})$/);
  if (actionMatch) {
    return {
      command: 'decision',
      action: actionMatch[1],
      taskId: actionMatch[2],
      note: actionMatch[1] === 'reject' ? 'رفض الأدمن من زر واتساب؛ لا تنفذ.' : ''
    };
  }

  const source = String(message.text || '').trim().replace(/[\u200e\u200f]/g, '');
  const lower = source.toLowerCase();
  if (/^(مساعدة|help|ابدأ|start|القائمة|menu)$/i.test(lower)) return { command: 'help' };
  if (/^(حالة|الحالة|status|وضع الفريق)$/i.test(lower)) return { command: 'status' };
  if (/^(اقتراحات|المقترحات|proposals|pending)$/i.test(lower)) return { command: 'proposals' };
  if (/^(المهام|مهام|tasks)$/i.test(lower)) return { command: 'tasks' };

  const approve = source.match(/^(?:وافق|موافق|نفذ|نفّذ|approve)(?:\\s+(?:على\\s+)?)([A-Za-z0-9_-]{10,150})$/i);
  if (approve && TASK_ID_PATTERN.test(approve[1])) {
    return { command: 'decision', action: 'approve', taskId: approve[1], note: '' };
  }

  const reject = source.match(/^(?:ارفض|رفض|لا|reject)(?:\\s+(?:المهمة\\s+)?)([A-Za-z0-9_-]{10,150})(?:\\s+(.{4,300}))?$/i);
  if (reject && TASK_ID_PATTERN.test(reject[1])) {
    return { command: 'decision', action: 'reject', taskId: reject[1], note: String(reject[2] || 'رفض الأدمن من واتساب؛ لا تنفذ.').slice(0, 500) };
  }

  const task = source.match(/^(?:مهمة|task)\\s*[:：-]\\s*(.{8,3000})$/is);
  if (task) return { command: 'create_task', task: task[1].trim() };

  if (/^(راجع فريق|راجع الفريق|راجع العوامي|review team)$/i.test(source)) {
    return { command: 'create_task', task: 'راجع موقع العوامي والمستودع، وابحث بعمق عن تحديثات وتحسينات جديدة ذات قيمة للمستخدمين، ثم قدم مقترحًا واحدًا واضحًا مع الأدلة والمخاطر والاختبارات.' };
  }

  return { command: 'unknown' };
}

export function buildElaWamyWhatsAppProposalButtons(taskId) {
  const id = String(taskId || '');
  if (!TASK_ID_PATTERN.test(id)) return [];
  return [
    { type: 'reply', reply: { id: 'elawamy_ai:approve:' + id, title: 'وافق ونفّذ' } },
    { type: 'reply', reply: { id: 'elawamy_ai:reject:' + id, title: 'ارفض' } }
  ];
}

export function buildElaWamyWhatsAppProposalText(task = {}) {
  const proposal = task?.proposal && typeof task.proposal === 'object' ? task.proposal : {};
  const title = String(proposal.title || task.title || task.task || 'اقتراح جديد').trim().slice(0, 180);
  const summary = String(proposal.summary || proposal.reason || task.summary || '').trim().slice(0, 500);
  return [
    'اقتراح جديد من فريق العوامي',
    title,
    summary,
    'المهمة: ' + String(task.id || '').slice(0, 150),
    'الموافقة تبدأ تجهيز Pull Request مسودة ومراجعة فقط، ولا تدمج أو تنشر.'
  ].filter(Boolean).join('\n\n').slice(0, 1024);
}
