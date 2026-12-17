# ربط Hermes Agent بفريق العوامي

يوفر العوامي خادم MCP بعيدًا يمكن لـ Hermes Agent الاتصال به:

`https://elawamy-file-server.vercel.app/api/mcp/hermes`

## الأدوات المتاحة

- `get_team_overview`: قراءة ملخص حالة الفريق والمهام.
- `list_tasks`: قراءة أحدث المهام مع التصفية.
- `get_task`: قراءة تقرير وحالة مهمة محددة.
- `submit_task_request`: إرسال طلب جديد إلى قائمة فريق العوامي بحالة `pending_review`.

**حدود الصلاحيات:** لا توجد في خادم MCP أدوات موافقة أو رفض أو تنفيذ أو مراجعة نهائية أو دمج أو نشر. طلب Hermes يبقى بانتظار قرار الأدمن داخل لوحة العوامي. بعد موافقة الأدمن، يستمر مسار فريق العوامي الحالي، ويظل الدمج والنشر بموافقة نهائية منفصلة.

## إعداد Hermes على Linux أو VPS مدعوم

1. ثبّت Hermes من مصدره الرسمي، ثم شغّل معالج الإعداد واختر موفر النموذج الذي تريده:

   ```bash
   curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash
   source ~/.bashrc
   hermes setup
   ```

2. أضف خادم العوامي:

   ```bash
   hermes mcp add elawamy --url https://elawamy-file-server.vercel.app/api/mcp/hermes
   ```

3. عندما يسأل Hermes إن كان الخادم يحتاج مصادقة، اختر نعم وأدخل قيمة `AI_TEAM_HERMES_MCP_TOKEN` التي يجهزها مالك مشروع العوامي. يخزن Hermes بيانات اعتماد خادم HTTP في ملف أسراره المحلي بدل وضعها داخل المحادثة.

4. اختبر الاتصال:

   ```bash
   hermes mcp test elawamy
   ```

5. افتح Hermes وجرّب:
   - `اعرض حالة فريق العوامي.`
   - `اعرض أحدث 10 مهام من فريق العوامي.`
   - `أرسل للفريق طلبًا لمراجعة صفحة كذا، واستخدم requestId ثابتًا لإعادة المحاولة.`

## Oppo A15 / Termux

وثائق Hermes الرسمية التي تمت مراجعتها في 17 ديسمبر 2026 تنص على أن حزمة Termux لا تعمل بصورة موثوقة حاليًا، وأن قناة stable غير منشورة، والمتاح قناة canary فقط. لذلك **لا تستخدم مثبت Linux المعتاد داخل Termux، ولا أنصح بتثبيت canary على هاتفك كبيئة تشغيل دائمة الآن**. انتظر إصلاح الحزمة الرسمية أو شغّل Hermes على Linux/VPS مدعوم، ثم اتصل بنفس خادم MCP أعلاه.

الوثائق الرسمية:
- [دليل Hermes على Android / Termux](https://hermes-agent.nousresearch.com/docs/getting-started/termux)
- [وثائق MCP في Hermes](https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp)

## الأمان والتشغيل

- يجب أن يكون `AI_TEAM_HERMES_MCP_TOKEN` سرًا بطول 48 حرفًا على الأقل؛ يحفظ في Vercel كـ Sensitive Production Environment Variable.
- خادم MCP يستخدم Bearer token ومقارنة ثابتة التوقيت، ويحد الطلبات إلى 60 طلبًا في الدقيقة.
- لا يُرجع مفاتيح API أو محتوى مفاتيح خاصة في نتائج الأدوات.
- تستخدم `requestId` ثابتة لمنع إنشاء مهمة مكررة عند إعادة المحاولة؛ إعادة استخدام المعرف نفسه مع نص مختلف تُرفض.
- لا تمنح Hermes صلاحية Firebase Admin أو GitHub Token أو Vercel Token أو مفاتيح النشر.
