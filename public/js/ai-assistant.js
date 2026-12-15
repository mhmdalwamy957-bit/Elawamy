import { auth, onAuthStateChanged, getIdToken } from './firebase.js';

const API_BASE = 'https://elawamy-file-server.vercel.app';
const form = document.getElementById('aiForm');
const input = document.getElementById('aiInput');
const sendButton = document.getElementById('aiSend');
const messages = document.getElementById('aiMessages');
const statusText = document.getElementById('aiStatus');
const newChatButton = document.getElementById('newChat');
const draftsBox = document.getElementById('aiDrafts');
const refreshDraftsButton = document.getElementById('refreshDrafts');

let currentUser = null;
let busy = false;
let conversationSteps = [];

function addMessage(role, text, extraClass = '') {
  const article = document.createElement('article');
  article.className = `ai-message ${role} ${extraClass}`.trim();

  const label = document.createElement('span');
  label.className = 'ai-message-label';
  label.textContent = role === 'user' ? 'أنت' : 'العوامي AI';

  const paragraph = document.createElement('p');
  paragraph.textContent = text;

  article.append(label, paragraph);
  messages.appendChild(article);
  messages.scrollTop = messages.scrollHeight;
  return article;
}

function setBusy(value) {
  busy = value;
  sendButton.disabled = value || !currentUser;
  input.disabled = value || !currentUser;
  document.querySelectorAll('[data-prompt]').forEach(button => {
    button.disabled = value || !currentUser;
  });
  sendButton.textContent = value ? 'يرد…' : 'إرسال';
}

function showError(message) {
  addMessage('assistant', message);
}

async function copyTextToClipboard(value) {
  const text = String(value ?? '');
  if (window.isSecureContext && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to the selection-based clipboard API below.
    }
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.setAttribute('aria-hidden', 'true');
  textarea.style.cssText = 'position:fixed;inset:0 auto auto 0;width:1px;height:1px;opacity:0;pointer-events:none;';
  document.body.appendChild(textarea);
  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    return typeof document.execCommand === 'function' && document.execCommand('copy') === true;
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

function renderDrafts(drafts) {
  draftsBox.replaceChildren();
  if (!drafts.length) {
    const empty = document.createElement('p');
    empty.className = 'ai-drafts-empty';
    empty.textContent = 'لا توجد مسودات محفوظة حتى الآن. اطلب من المساعد حفظ مسودة خدمة بعد تجهيز بياناتها.';
    draftsBox.appendChild(empty);
    return;
  }

  for (const draft of drafts) {
    const card = document.createElement('article');
    card.className = 'ai-draft-item';

    const title = document.createElement('strong');
    title.textContent = draft.title || 'مسودة بدون عنوان';

    const meta = document.createElement('span');
    const price = draft.price === null || draft.price === undefined
      ? 'السعر غير محدد'
      : `${Number(draft.price).toLocaleString('ar-EG')} ج.م`;
    meta.textContent = `${draft.category || 'بدون تصنيف'} · ${price} · ${Number(draft.deliveryDays || 3)} أيام`;

    const description = document.createElement('p');
    description.textContent = draft.description || '';

    const copyButton = document.createElement('button');
    copyButton.type = 'button';
    copyButton.className = 'ai-quiet-button';
    copyButton.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;min-height:44px;max-width:100%;padding:10px 14px;font-size:14px;margin-top:8px;cursor:pointer;touch-action:manipulation;';
    copyButton.textContent = '📋 نسخ تفاصيل المسودة';
    copyButton.setAttribute('aria-label', 'نسخ جميع تفاصيل مسودة الخدمة');
    copyButton.setAttribute('aria-live', 'polite');
    copyButton.addEventListener('click', async () => {
      if (copyButton.disabled) return;
      const priceText = draft.price === null || draft.price === undefined
        ? 'غير محدد'
        : `${Number(draft.price).toLocaleString('ar-EG')} ج.م`;
      const textToCopy = [
        `العنوان: ${draft.title || ''}`,
        `التصنيف: ${draft.category || ''}`,
        `السعر: ${priceText}`,
        `مدة التسليم: ${Number(draft.deliveryDays || 3)} أيام`,
        `الوصف:\n${draft.description || ''}`
      ].join('\n');
      const originalText = '📋 نسخ تفاصيل المسودة';
      copyButton.disabled = true;
      const copied = await copyTextToClipboard(textToCopy);
      if (copied) {
        copyButton.textContent = '✅ تم النسخ بنجاح';
        window.setTimeout(() => {
          if (!copyButton.isConnected) return;
          copyButton.textContent = originalText;
          copyButton.disabled = false;
        }, 1800);
      } else {
        copyButton.textContent = 'تعذر النسخ';
        window.alert('تعذر النسخ تلقائيًا. حدّد نص التفاصيل وانسخه يدويًا.');
        copyButton.disabled = false;
        copyButton.textContent = originalText;
      }
    });

    const status = document.createElement('small');
    status.textContent = 'مسودة خاصة — لم يتم النشر';

    card.append(title, meta, description, copyButton, status);
    draftsBox.appendChild(card);
  }
}

async function loadDrafts() {
  if (!currentUser) return;
  draftsBox.textContent = 'جارٍ تحميل المسودات…';
  try {
    const token = await getIdToken(currentUser, true);
    const response = await fetch(`${API_BASE}/api/ai/drafts`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(data.drafts)) {
      throw new Error('تعذر تحميل المسودات الآن.');
    }
    renderDrafts(data.drafts);
  } catch (error) {
    draftsBox.textContent = error.message || 'تعذر تحميل المسودات.';
  }
}

async function sendMessage(rawText) {
  const message = String(rawText || '').trim();
  if (!message || busy || !currentUser) return;

  if (message.length > 2500) {
    showError('الرسالة طويلة جدًا. اختصرها إلى 2500 حرف أو أقل.');
    return;
  }

  if (conversationSteps.length > 38) {
    conversationSteps = [];
    addMessage('assistant', 'بدأت محادثة جديدة تلقائيًا للحفاظ على سرعة المساعد.');
  }

  addMessage('user', message);
  input.value = '';
  setBusy(true);
  const typing = addMessage('assistant', 'جاري التفكير والرد…', 'ai-typing');

  const nextHistory = [
    ...conversationSteps,
    {
      type: 'user_input',
      content: [{ type: 'text', text: message }]
    }
  ];

  try {
    const token = await getIdToken(currentUser, true);
    const response = await fetch(`${API_BASE}/api/ai/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ history: nextHistory })
    });

    const data = await response.json().catch(() => ({}));
    typing.remove();

    if (!response.ok) {
      const friendly = data.message ||
        (response.status === 401 ? 'انتهت جلسة الدخول. سجّل الدخول مرة أخرى.' :
        response.status === 429 ? 'استخدمت الحد المسموح مؤقتًا. حاول لاحقًا.' :
        'تعذر إكمال الطلب الآن.');
      throw new Error(friendly);
    }

    if (!Array.isArray(data.steps) || typeof data.reply !== 'string') {
      throw new Error('وصل رد غير مكتمل من المساعد. حاول مرة أخرى.');
    }

    conversationSteps = [...nextHistory, ...data.steps];
    addMessage('assistant', data.reply, data.reviewedBy === 'OpenRouter free reviewer' ? 'ai-reviewed-openrouter' : 'ai-reviewed-second-pass');
    if (data.savedDraft?.ok) {
      await loadDrafts();
    }
  } catch (error) {
    typing.remove();
    showError(error.message || 'حدث خطأ غير متوقع. حاول مرة أخرى.');
  } finally {
    setBusy(false);
    input.focus();
  }
}

onAuthStateChanged(auth, user => {
  if (!user) {
    statusText.textContent = 'سجّل الدخول لاستخدام المساعد';
    window.location.replace('/login?redirect=%2Fai');
    return;
  }

  currentUser = user;
  statusText.textContent = `تم تسجيل الدخول: ${user.email || 'حسابك'}`;
  setBusy(false);
  input.disabled = false;
  sendButton.disabled = false;
  document.querySelectorAll('[data-prompt]').forEach(button => {
    button.disabled = false;
  });
  loadDrafts();
});

form.addEventListener('submit', event => {
  event.preventDefault();
  sendMessage(input.value);
});

document.querySelectorAll('[data-prompt]').forEach(button => {
  button.addEventListener('click', () => sendMessage(button.dataset.prompt || ''));
});

newChatButton.addEventListener('click', () => {
  if (busy) return;
  conversationSteps = [];
  messages.replaceChildren();
  addMessage('assistant', 'بدأنا محادثة جديدة. اكتب المهمة التي تريد المساعدة فيها.');
  input.focus();
});

refreshDraftsButton.addEventListener('click', loadDrafts);
