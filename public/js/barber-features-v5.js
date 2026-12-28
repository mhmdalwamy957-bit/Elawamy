/**
 * فريق العوامي - 5 ميزات جديدة لقسم الحلاقة والصالونات
 * 1. المواعيد المتكررة (أسبوعية/شهرية)
 * 2. اختيار الحلاق المفضل وتفضيلات القصات
 * 3. الخدمات الإضافية والتكميلية (غسيل، تصفيف، لحية)
 * 4. التقييمات المصورة لمعرض أعمال الصالون
 * 5. تنبيهات وتأكيدات المواعيد الفورية عبر واتساب
 */

export const ELAWAMY_BARBER_NEW_FEATURES = [
  {
    id: 'recurring_bookings',
    title: '1. حجز المواعيد المتكررة',
    description: 'إمكانية جدولة حجز أسبوعي أو شهري تلقائي في نفس الموعد لدى الصالون دون إعادة إدخال البيانات.'
  },
  {
    id: 'preferred_barber',
    title: '2. اختيار الحلاق المفضل',
    description: 'تحديد الحلاق المرغوب بناءً على تقييمه وتخصصه في نوع القصة أو العناية باللحية.'
  },
  {
    id: 'service_extras',
    title: '3. الخدمات الإضافية والتكميلية',
    description: 'إضافة خدمات تكميلية أثناء حجز الموعد (مثل غسيل الشعر، ماسك الوجه، أو تصفيف اللحية).'
  },
  {
    id: 'photo_reviews',
    title: '4. التقييمات المصورة للقصات',
    description: 'إرفاق صور لنتائج الحلاقة والقصات مع تقييم تفصيلي لخدمة الصالون والحلاق.'
  },
  {
    id: 'whatsapp_reminders',
    title: '5. تنبيهات واتساب الفورية',
    description: 'إرسال تأكيد الحجز وتذكير تلقائي عبر واتساب قبل موعد الزيارة بوقت قصير.'
  }
];

export function processBarberFeatureRequest(action, data = {}) {
  switch (action) {
    case 'validate_recurring':
      return { success: true, recurringType: data.frequency || 'weekly' };
    case 'assign_barber':
      return { success: true, barberId: data.barberId || 'default' };
    case 'calculate_extras':
      const extras = Array.isArray(data.extras) ? data.extras : [];
      const totalExtraPrice = extras.reduce((sum, item) => sum + (Number(item.price) || 0), 0);
      return { success: true, totalExtraPrice };
    case 'verify_photo_review':
      return { success: true, verified: Boolean(data.imageUrl) };
    case 'trigger_whatsapp_reminder':
      return { success: true, dispatched: true, phone: data.phone || '' };
    default:
      return { success: false, error: 'UNKNOWN_BARBER_FEATURE_ACTION' };
  }
}
