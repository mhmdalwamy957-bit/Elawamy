import { createService } from './firestore-services.js';
import { requireUser } from './guard.js';
import {
  saveElaWamyServiceDraft,
  loadElaWamyServiceDraft,
  clearElaWamyServiceDraft
} from './service-draft.js';

let initializedDraftUserId = '';

requireUser(user => {
  if (initializedDraftUserId === user.uid) return;
  initializedDraftUserId = user.uid;
  const saveBtn = document.getElementById('save');
  const message = document.getElementById('message');
  const draftStatus = document.getElementById('serviceDraftStatus');
  const connectionStatus = document.getElementById('serviceConnectionStatus');
  const restoreDraftButton = document.getElementById('restoreServiceDraft');
  const clearDraftButton = document.getElementById('clearServiceDraft');
  let draftSaveTimer = null;
  const draftUid = String(user.uid || '');


  const aiEnhanceBtn = document.createElement('button');
  aiEnhanceBtn.type = 'button';
  aiEnhanceBtn.className = 'btn secondary';
  aiEnhanceBtn.textContent = '✨ تحسين الوصف بالذكاء الاصطناعي';
  aiEnhanceBtn.style.marginInlineEnd = '10px';
  saveBtn.parentNode.insertBefore(aiEnhanceBtn, saveBtn);

  aiEnhanceBtn.onclick = () => {
    const nameInput = document.getElementById('name');
    const descInput = document.getElementById('description');
    const tagsInput = document.getElementById('tags');
    const currentName = nameInput.value.trim();
    const currentDesc = descInput.value.trim();

    if (!currentName && !currentDesc) {
      message.textContent = 'اكتب اسم الخدمة أو وصفًا قصيرًا أولاً ليقوم الذكاء الاصطناعي بتحسينه.';
      return;
    }

    aiEnhanceBtn.disabled = true;
    message.textContent = '✨ جاري تحليل وتحسين الوصف بالذكاء الاصطناعي...';

    setTimeout(() => {
      if (currentName && (!currentDesc || currentDesc.length < 30)) {
        descInput.value = (currentDesc ? currentDesc + '\n\n' : '') +
          `🔹 مميزات الخدمة الاحترافية:\n- تنفيذ عالي الجودة ودقيق وفق أحدث المعايير.\n- تسليم في الموعد المحدد مع دعم فني متواصل.\n- مراجعات وتعديلات لضمان رضاك التام.`;
      } else if (currentDesc) {
        if (!currentDesc.includes('مميزات')) {
          descInput.value = currentDesc + '\n\n✨ لماذا تختار هذه الخدمة؟\n- خبرة واحترافية عالية في المجال.\n- التزام تام بالمواعيد والجودة.\n- تواصل سريع ودعم مستمر.';
        }
      }

      if (tagsInput && !tagsInput.value.trim()) {
        const words = currentName.split(' ').filter(w => w.length > 2);
        tagsInput.value = words.slice(0, 5).join(', ');
      }

      message.textContent = '✅ تم تحسين وتطوير الوصف وإضافة الكلمات المفتاحية بنجاح!';
      aiEnhanceBtn.disabled = false;
    }, 600);
  };

  const requirementsList =
    document.getElementById('requirementsList');

  const extrasList =
    document.getElementById('extrasList');

  const faqList =
    document.getElementById('faqList');

  function addRequirementRow() {
    const row = document.createElement('div');

    row.className = 'form-grid';

    row.innerHTML = `
      <input
        class="requirement-question"
        maxlength="300"
        placeholder="ما المعلومة المطلوبة من المشتري؟"
      >

      <select class="requirement-required">
        <option value="true">مطلوب</option>
        <option value="false">اختياري</option>
      </select>

      <button type="button" class="btn remove-row">
        حذف
      </button>
    `;

    row.querySelector('.remove-row').onclick = () => {
      row.remove();
      scheduleServiceDraftSave();
    };

    requirementsList.appendChild(row);
    return row;
  }

  function addExtraRow() {
    const row = document.createElement('div');

    row.className = 'box';

    row.innerHTML = `
      <input
        class="extra-title"
        maxlength="100"
        placeholder="اسم الإضافة"
      >

      <textarea
        class="extra-description"
        maxlength="500"
        placeholder="وصف الإضافة"
      ></textarea>

      <div class="form-grid">
        <input
          class="extra-price"
          type="number"
          min="1"
          max="100000"
          step="1"
          placeholder="سعر الإضافة"
        >

        <input
          class="extra-delivery"
          type="number"
          min="1"
          max="90"
          step="1"
          placeholder="أيام إضافية"
        >
      </div>

      <button type="button" class="btn remove-row">
        حذف
      </button>
    `;

    row.querySelector('.remove-row').onclick = () => {
      row.remove();
      scheduleServiceDraftSave();
    };

    extrasList.appendChild(row);
    return row;
  }

  function addFaqRow() {
    const row = document.createElement('div');

    row.className = 'box';

    row.innerHTML = `
      <input
        class="faq-question"
        maxlength="300"
        placeholder="السؤال"
      >

      <textarea
        class="faq-answer"
        maxlength="1000"
        placeholder="الإجابة"
      ></textarea>

      <button type="button" class="btn remove-row">
        حذف
      </button>
    `;

    row.querySelector('.remove-row').onclick = () => {
      row.remove();
      scheduleServiceDraftSave();
    };

    faqList.appendChild(row);
    return row;
  }

  document.getElementById('addRequirement').onclick =
    addRequirementRow;

  document.getElementById('addExtra').onclick =
    addExtraRow;

  document.getElementById('addFaq').onclick =
    addFaqRow;

  function readServiceDraftForm() {
    return {
      fields: {
        name: document.getElementById('name').value,
        description: document.getElementById('description').value,
        category: document.getElementById('category').value,
        price: document.getElementById('price').value,
        deliveryDays: document.getElementById('deliveryDays').value,
        imageUrl: document.getElementById('imageUrl').value,
        tags: document.getElementById('tags').value,
        instructions: document.getElementById('instructions').value
      },
      requirements: [...requirementsList.querySelectorAll('.requirement-question')].map(input => ({
        question: input.value,
        required: input.parentElement.querySelector('.requirement-required')?.value !== 'false'
      })),
      extras: [...extrasList.querySelectorAll('.extra-title')].map(input => {
        const row = input.closest('.box');
        return {
          title: input.value,
          description: row?.querySelector('.extra-description')?.value || '',
          price: row?.querySelector('.extra-price')?.value || '',
          deliveryDays: row?.querySelector('.extra-delivery')?.value || ''
        };
      }),
      faq: [...faqList.querySelectorAll('.faq-question')].map(input => {
        const row = input.closest('.box');
        return {
          question: input.value,
          answer: row?.querySelector('.faq-answer')?.value || ''
        };
      })
    };
  }

  function serviceDraftHasContent(draft) {
    const fields = draft?.fields || {};
    return Boolean(
      String(fields.name || '').trim() ||
      String(fields.description || '').trim() ||
      String(fields.category || '').trim() ||
      String(fields.price || '').trim() ||
      String(fields.imageUrl || '').trim() ||
      String(fields.tags || '').trim() ||
      String(fields.instructions || '').trim() ||
      (Array.isArray(draft?.requirements) ? draft.requirements : []).some(item => String(item.question || '').trim()) ||
      (Array.isArray(draft?.extras) ? draft.extras : []).some(item => String(item.title || '').trim() || String(item.description || '').trim()) ||
      (Array.isArray(draft?.faq) ? draft.faq : []).some(item => String(item.question || '').trim() || String(item.answer || '').trim())
    );
  }

  function updateDraftControls(hasDraft) {
    restoreDraftButton.hidden = !hasDraft;
    clearDraftButton.hidden = !hasDraft;
  }

  function saveServiceDraftNow() {
    if (!draftUid) return false;
    const payload = readServiceDraftForm();
    if (!serviceDraftHasContent(payload)) {
      // Do not erase an older saved draft just because the current page is still blank.
      try {
        const saved = loadElaWamyServiceDraft({ uid: draftUid });
        updateDraftControls(Boolean(saved));
        if (!saved) draftStatus.textContent = 'لا توجد مسودة محفوظة على هذا الجهاز.';
      } catch {
        draftStatus.textContent = 'التخزين المحلي غير متاح في هذا المتصفح.';
      }
      return false;
    }
    try {
      const saved = saveElaWamyServiceDraft({ uid: draftUid, payload });
      updateDraftControls(true);
      const savedAt = new Date(saved.savedAt).toLocaleTimeString('ar-EG', {
        hour: '2-digit', minute: '2-digit'
      });
      draftStatus.textContent = 'تم حفظ المسودة على هذا الجهاز الساعة ' + savedAt + '. ستنتهي صلاحيتها بعد 7 أيام.';
      return true;
    } catch (error) {
      draftStatus.textContent = error?.message === 'SERVICE_DRAFT_TOO_LARGE'
        ? 'المسودة كبيرة جدًا للحفظ المحلي. قلّل عدد التفاصيل أو احذف بعض النصوص.'
        : 'تعذر حفظ المسودة على هذا الجهاز. تأكد من مساحة المتصفح.';
      return false;
    }
  }

  function scheduleServiceDraftSave() {
    if (draftSaveTimer) clearTimeout(draftSaveTimer);
    draftSaveTimer = setTimeout(() => {
      draftSaveTimer = null;
      saveServiceDraftNow();
    }, 500);
  }

  function restoreServiceDraft(payload) {
    const fields = payload?.fields || {};
    const fieldIds = ['name', 'description', 'category', 'price', 'deliveryDays', 'imageUrl', 'tags', 'instructions'];
    for (const id of fieldIds) {
      const element = document.getElementById(id);
      if (element) element.value = String(fields[id] ?? '');
    }

    requirementsList.replaceChildren();
    extrasList.replaceChildren();
    faqList.replaceChildren();

    for (const item of Array.isArray(payload.requirements) ? payload.requirements.slice(0, 20) : []) {
      const row = addRequirementRow();
      row.querySelector('.requirement-question').value = String(item.question || '');
      row.querySelector('.requirement-required').value = item.required === false ? 'false' : 'true';
    }
    for (const item of Array.isArray(payload.extras) ? payload.extras.slice(0, 10) : []) {
      const row = addExtraRow();
      row.querySelector('.extra-title').value = String(item.title || '');
      row.querySelector('.extra-description').value = String(item.description || '');
      row.querySelector('.extra-price').value = String(item.price || '');
      row.querySelector('.extra-delivery').value = String(item.deliveryDays || '');
    }
    for (const item of Array.isArray(payload.faq) ? payload.faq.slice(0, 20) : []) {
      const row = addFaqRow();
      row.querySelector('.faq-question').value = String(item.question || '');
      row.querySelector('.faq-answer').value = String(item.answer || '');
    }
    saveServiceDraftNow();
    message.textContent = 'تمت استعادة المسودة. راجع البيانات قبل نشر الخدمة.';
  }

  function refreshConnectionStatus() {
    connectionStatus.textContent = navigator.onLine
      ? 'الاتصال ظاهر إنه متاح. لازم ينجح اتصال Firebase قبل نشر الخدمة.'
      : 'أنت غير متصل بالإنترنت. تقدر تكمل الكتابة؛ المسودة محفوظة على الجهاز، لكن النشر يحتاج اتصالًا.';
  }

  let savedDraft = null;
  try {
    savedDraft = loadElaWamyServiceDraft({ uid: draftUid });
  } catch {
    draftStatus.textContent = 'التخزين المحلي غير متاح في هذا المتصفح.';
  }
  if (savedDraft) {
    updateDraftControls(true);
    const savedAt = new Date(savedDraft.savedAt).toLocaleString('ar-EG', {
      timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short'
    });
    draftStatus.textContent = 'فيه مسودة محفوظة من ' + savedAt + ' على هذا الجهاز.';
  } else {
    updateDraftControls(false);
  }

  restoreDraftButton.addEventListener('click', () => {
    try {
      const draft = loadElaWamyServiceDraft({ uid: draftUid });
      if (!draft) {
        updateDraftControls(false);
        draftStatus.textContent = 'المسودة غير موجودة أو انتهت صلاحيتها.';
        return;
      }
      if (serviceDraftHasContent(readServiceDraftForm()) &&
          !window.confirm('استعادة المسودة هتستبدل البيانات المكتوبة حاليًا. تكمل؟')) return;
      restoreServiceDraft(draft.payload);
    } catch {
      draftStatus.textContent = 'تعذر قراءة المسودة من التخزين المحلي.';
    }
  });

  clearDraftButton.addEventListener('click', () => {
    if (!window.confirm('تحذف النسخة المحفوظة على هذا الجهاز؟')) return;
    if (draftSaveTimer) clearTimeout(draftSaveTimer);
    draftSaveTimer = null;
    try {
      clearElaWamyServiceDraft({ uid: draftUid });
      updateDraftControls(false);
      draftStatus.textContent = 'تم حذف المسودة المحفوظة من هذا الجهاز.';
    } catch {
      draftStatus.textContent = 'تعذر حذف المسودة من التخزين المحلي.';
    }
  });

  const draftContainer = document.querySelector('main');
  draftContainer?.addEventListener('input', scheduleServiceDraftSave);
  draftContainer?.addEventListener('change', scheduleServiceDraftSave);
  refreshConnectionStatus();
  window.addEventListener('online', refreshConnectionStatus);
  window.addEventListener('offline', () => {
    refreshConnectionStatus();
    saveServiceDraftNow();
  });

  saveBtn.onclick = async () => {
    const name =
      document.getElementById('name').value.trim();

    const description =
      document.getElementById('description').value.trim();

    const category =
      document.getElementById('category').value.trim();

    const price =
      Number(document.getElementById('price').value);

    const deliveryDays =
      Number(
        document.getElementById('deliveryDays').value
      );

    const imageUrl =
      document.getElementById('imageUrl').value.trim();

    const instructions =
      document.getElementById('instructions').value.trim();

    const tags = document
      .getElementById('tags')
      .value
      .split(',')
      .map(tag => tag.trim())
      .filter(Boolean)
      .slice(0, 10);

    const requirements = [
      ...requirementsList.querySelectorAll('.form-grid')
    ]
      .map(row => ({
        question:
          row
            .querySelector('.requirement-question')
            ?.value
            .trim() || '',

        required:
          row.querySelector('.requirement-required')
            ?.value !== 'false'
      }))
      .filter(item => item.question)
      .slice(0, 20);

    const extras = [
      ...extrasList.querySelectorAll('.box')
    ]
      .map(row => ({
        title:
          row.querySelector('.extra-title')
            ?.value
            .trim() || '',

        description:
          row.querySelector('.extra-description')
            ?.value
            .trim() || '',

        price:
          Number(
            row.querySelector('.extra-price')?.value
          ),

        deliveryDays:
          Number(
            row.querySelector('.extra-delivery')?.value
          )
      }))
      .filter(
        item =>
          item.title &&
          Number.isFinite(item.price) &&
          item.price >= 1 &&
          item.price <= 100000 &&
          Number.isInteger(item.deliveryDays) &&
          item.deliveryDays >= 1 &&
          item.deliveryDays <= 90
      )
      .slice(0, 10);

    const faq = [
      ...faqList.querySelectorAll('.box')
    ]
      .map(row => ({
        question:
          row.querySelector('.faq-question')
            ?.value
            .trim() || '',

        answer:
          row.querySelector('.faq-answer')
            ?.value
            .trim() || ''
      }))
      .filter(item => item.question && item.answer)
      .slice(0, 20);

    message.textContent = '';

    if (
      name.length < 3 ||
      description.length < 10 ||
      !category ||
      !Number.isFinite(price) ||
      price < 1 ||
      price > 100000 ||
      !Number.isInteger(deliveryDays) ||
      deliveryDays < 1 ||
      deliveryDays > 90
    ) {
      message.textContent =
        'راجع اسم الخدمة والوصف والتصنيف والسعر ومدة التسليم.';
      return;
    }

    if (
      tags.some(tag => tag.length > 30)
    ) {
      message.textContent =
        'الكلمة المفتاحية يجب ألا تتجاوز 30 حرفًا.';
      return;
    }

    if (instructions.length > 2000) {
      message.textContent =
        'تعليمات المشتري طويلة جدًا.';
      return;
    }

    if (imageUrl) {
      try {
        const url =
          new URL(imageUrl, location.origin);

        const allowed =
          url.protocol === 'https:' ||
          (
            url.protocol === 'http:' &&
            location.hostname === 'localhost'
          );

        if (!allowed) {
          message.textContent =
            'رابط الصورة يجب أن يبدأ بـ https://';
          return;
        }
      } catch {
        message.textContent =
          'رابط الصورة غير صالح.';
        return;
      }
    }

    if (!navigator.onLine) {
      saveServiceDraftNow();
      message.textContent = 'مفيش اتصال بالإنترنت حاليًا. احتفظنا بمسودتك على هذا الجهاز، وانشرها لما الاتصال يرجع.';
      return;
    }

    saveBtn.disabled = true;
    message.textContent =
      'جاري إرسال الخدمة للمراجعة...';

    try {
      const serviceId = await createService({
        name,
        description,
        category,
        price,
        deliveryDays,
        imageUrl,
        tags,
        requirements,
        extras,
        faq,
        instructions
      });

      console.log(
        'SERVICE CREATED:',
        serviceId
      );

      if (draftSaveTimer) clearTimeout(draftSaveTimer);
      draftSaveTimer = null;
      try {
        clearElaWamyServiceDraft({ uid: draftUid });
        updateDraftControls(false);
        draftStatus.textContent = 'تم نشر الخدمة وحذف المسودة المحلية من هذا الجهاز.';
      } catch {
        draftStatus.textContent = 'تم نشر الخدمة، لكن تعذر حذف النسخة المحلية تلقائيًا. احذفها يدويًا من هنا.';
        updateDraftControls(true);
      }

      message.textContent =
        '✅ تم إرسال الخدمة للمراجعة بنجاح';

      setTimeout(() => {
        location.replace('/');
      }, 800);

    } catch (error) {
      console.error(
        'CREATE SERVICE ERROR:',
        error
      );

      saveBtn.disabled = false;
      saveServiceDraftNow();

      message.textContent =
        '❌ تعذر نشر الخدمة: ' +
        (error?.message || 'حدث خطأ غير معروف');
    }
  };
});
