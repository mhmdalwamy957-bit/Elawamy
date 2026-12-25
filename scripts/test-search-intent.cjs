'use strict';
const assert = require('node:assert/strict');

(async () => {
  const { matchesSearchIntent, normalizeArabicSearchText } = await import('../public/js/search-intent.js');
  assert.equal(normalizeArabicSearchText('إِصْلَاحُ التَّكْيِيف'), 'اصلاح التكييف');
  assert.equal(matchesSearchIntent('عايز حد يصلح التكييف', 'صيانة مكيفات منزلية'), true);
  assert.equal(matchesSearchIntent('موبايل', 'صيانة الهواتف والتليفونات'), true);
  assert.equal(matchesSearchIntent('مصمم لوجو', 'تصميم شعارات وهوية بصرية'), true);
  assert.equal(matchesSearchIntent('سباك', 'خدمات كهرباء وصيانة أجهزة'), false);
  assert.equal(matchesSearchIntent('عايز حد يصلح تكييف', 'تصميم شعارات'), false);
  assert.equal(matchesSearchIntent('للتكييف', 'صيانة تكييفات'), true);
  assert.equal(matchesSearchIntent('logo', 'تصميم شعار احترافي'), true);
  assert.equal(matchesSearchIntent('عايز خدمة', 'أي نص'), true);
  assert.equal(matchesSearchIntent('تنظيف', 'تنضيف منازل ومكاتب'), true);
  assert.equal(matchesSearchIntent('تصوير', 'تصميم جرافيك'), false);
  console.log('Arabic search intent tests passed.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
