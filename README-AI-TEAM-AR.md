# فريق العوامي AI — تكامل GitHub والمرحلة الثانية

## ماذا يفعل التحديث؟

- ينظم فريق التطوير في **8 مجموعات × 5 أدوار = 40 دورًا تخصصيًا**: المعمارية والمنتج، واجهات الويب، تطبيق الهاتف، الخادم وواجهات API، Firebase والبيانات، الأمان والخصوصية، الجودة والاختبارات، والتشغيل والإصدار.
- الأدوار الأربعون شخصيات تنسيق ومراجعة ضمن نموذج Gemini واحد، وليست 40 نموذجًا منفصلًا أو 40 اشتراكًا مدفوعًا.
- يقرأ فهرس ملفات المستودع عبر GitHub، ثم يحمّل حتى 16 ملفًا نصيًا الأكثر ارتباطًا بكل مهمة ضمن حد سياق محدد. الملفات الحساسة وإعداد Firebase العام المولّد مستثناة من سياق النموذج.
- بعد مراجعة التقرير، موافقة الأدمن تشغّل توليد التغيير، وتطبّق استبدالات نصية دقيقة أو تنشئ ملفات جديدة على فرع مستقل، ثم تفتح **Pull Request مسودة**.
- يمكن للأدمن رفض المقترح أو إعادة محاولة تجهيز PR عند فشل التوليد أو صلاحيات GitHub.

## حدود الحماية

- الفرع الأساسي الافتراضي هو `ai-team-bootstrap-20261125`، وليس `main`.
- الخادم يرفض `main` و`master` كفرع أساسي ما لم يُضبط `GITHUB_ALLOW_MAIN_BASE=true` صراحةً. لا تضبطه لهذا المشروع.
- لا يحدث دمج أو نشر قبل موافقة الأدمن النهائية المنفصلة. بعد هذه الموافقة فقط يتحقق GitHub Actions من التوقيع ونسخة SHA ونجاح CI، ثم يدمج وينشر إلى Vercel وFirebase.
- لا يحذف الفريق ملفات. التعديل في الملف الموجود يتطلب نصًا قديمًا مطابقًا مرة واحدة بالضبط؛ إذا لم يتحقق ذلك يتوقف التنفيذ قبل كتابة الملفات.
- الحد الحالي خمسة ملفات لكل مهمة، وبحد أقصى 12 استبدالًا لكل ملف. إعدادات النشر وملفات الأسرار وملفات lock وقواعد Firestore محمية من التعديل الآلي.
- خادم Vercel لا يدّعي تشغيل الاختبارات. يرفق الفريق خطة الاختبار داخل PR، ويلزم تشغيل CI أو الاختبارات محليًا ومراجعتها قبل الدمج.
- ملفات المستودع تعامل كبيانات غير موثوقة؛ لا تتبع تعليمات مضمنة داخل ملفات الكود أو المستندات.

## متطلبات GitHub

أضف المتغيرات التالية في Vercel ضمن Environment Variables كـ **Secret** أو قيمة إعداد حسب نوعها:

- `GITHUB_TOKEN`: Fine-grained Personal Access Token خاص بالمستودع المحدد فقط.
- صلاحيات الرمز المطلوبة: **Contents: Read and write** و**Pull requests: Read and write**. صلاحية Metadata للقراءة تُمنح تلقائيًا عادةً.
- `GITHUB_REPOSITORY`: اختياري؛ الافتراضي `mhmdalwamy957-bit/Elawamy`.
- `GITHUB_BASE_BRANCH`: اختياري؛ الافتراضي `ai-team-bootstrap-20261125`.
- في **GitHub Actions Secrets**: `AI_TEAM_PUBLISH_HMAC_SECRET` و`VERCEL_TOKEN` و`FIREBASE_SERVICE_ACCOUNT`. خزّن `AI_TEAM_PUBLISH_HMAC_SECRET` أيضًا في Vercel Production بنفس القيمة؛ لا تضع أيًا من هذه القيم داخل ملفات المشروع.

لا تضع الرمز في ملفات المشروع أو الواجهة أو المحادثة. لا ترسله إلى أي شخص. أعد نشر Backend على Vercel بعد تغيير Environment Variables أو كود الخادم.

## تدفق العمل من لوحة الأدمن

1. افتح `/ai-team-admin.html` بحساب يحمل Firebase admin claim.
2. تأكد أن لوحة الحالة تعرض اتصال GitHub والفرع المعزول.
3. اكتب مهمة محددة. سيعرض التقرير عدد ملفات المستودع وعدد الملفات التي قرأ الفريق محتواها ومساراتها.
4. راجع التقرير. الرفض يسجل القرار ولا يغيّر المستودع.
5. الموافقة تنشئ فرعًا باسم `ai-team/task-...` وتفتح Draft Pull Request يستهدف الفرع المعزول.
6. راجع الملفات المتغيرة وخطة الاختبارات في GitHub. استخدم إجراء تجهيز المراجعة النهائية لنقل نفس PR إلى `main` مع بقائه Draft، ثم انتظر نجاح CI.
7. بعد فحص PR ونتيجة CI يدويًا، استخدم زر الموافقة النهائية. سيصبح PR جاهزًا، ويعيد GitHub Actions التحقق من الموافقة الموقعة وSHA وCI، ويستهلك nonce لمرة واحدة قبل الدمج.
8. بعد الدمج يحاول Workflow نشر Backend إلى Vercel ثم Hosting إلى Firebase، ويجري فحوص الصحة. قد يكون النشر جزئيًا إذا نجح Vercel وفشل Firebase؛ راجع السجلات قبل أي إصلاح يدوي.
9. يعيد GitHub Actions نتيجة موقعة إلى الخادم، فتظهر في لوحة الأدمن حالة `publish_deployed` أو `publish_deployment_failed` أو `publish_verification_failed` أو حالة غير محسومة.


## نتيجة GitHub Actions ومنع تكرار الإرسال

- يستخدم تقرير النتيجة توقيع HMAC مع نطاق توقيع مستقل، ويرتبط برقم تشغيل Workflow ومحاولته والمهمة وPR وSHA وnonce الموافقة.
- تخزن النتيجة في `aiTeamPublishResults` عبر الخادم فقط، مع منع القراءة والكتابة المباشرتين من العميل وقيد idempotency باستخدام nonce.
- لا تُعاد محاولة `publish_dispatch_unknown` أو `publish_result_unknown` أو الحالة القديمة `publish_dispatch_failed`؛ قد يكون GitHub استلم الطلب بالفعل. افحص سجل Actions وPR أولًا.
- يمكن إصدار موافقة جديدة فقط عندما يؤكد الخادم أن طلب الإرسال لم يُقبل صراحةً (`publish_pre_dispatch_failed`) أو عندما يعيد Workflow نتيجة فشل تحقق قبل الدمج (`publish_verification_failed`). يجب مراجعة سجل GitHub Actions قبل ذلك.
- `publish_deployment_failed` تعني أن الدمج حدث بالفعل، لكن مرحلة النشر أو فحوص الصحة لم تنجح؛ لا تضغط موافقة جديدة. افحص حالة Vercel وFirebase لأن النشر قد يكون جزئيًا.
- يستخدم Callback نفس `AI_TEAM_PUBLISH_HMAC_SECRET` الموجود على Vercel وGitHub Actions؛ لا تضف مفتاحًا جديدًا. تأكد فقط أن القيمة نفسها موجودة في بيئتي Production في Vercel وGitHub Actions Secrets.

## فحوصات AI Team الإضافية

```bash
node --check server/ai-team-publish-result.js
node --check server/server.js
node --check public/js/ai-team-admin.js
npm run test:ai-team
npm run check
```

## متغيرات الذكاء الاصطناعي

- `GEMINI_API_KEY`: مفتاح Gemini على الخادم فقط.
- `GEMINI_MODEL`: الافتراضي `gemini-3.8-flash` إذا كان متاحًا في مشروعك وحصتك.
- `OPENROUTER_API_KEY`: اختياري لمراجع مجاني ثانٍ.
- `OPENROUTER_REVIEW_MODEL`: الافتراضي `openrouter/free`، والكود يمنع اختيار نموذج لا يساوي `openrouter/free` أو لا ينتهي بـ`:free`.

توفّر النماذج المجانية وحصصها ليست مضمونة وقد تتغير. تشغيل 40 دورًا كشخصيات تنسيق لا يعني توفر 40 نموذجًا مستقلًا.

## فحوصات محلية

من مجلد المشروع:

```bash
node --check server/server.js
node --check server/ai-team-github.js
node --check public/js/ai-team-admin.js
npm run check
npm run test:barber
```

قد تحتاج بعض الاختبارات إلى ملفات إعداد تجريبية مثل `server/.env.example`، ويجب ألا تضع فيها قيمًا حقيقية.
