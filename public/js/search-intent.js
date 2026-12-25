const DIACRITICS = /[\u064B-\u065F\u0670\u0640]/g;
const STOP_WORDS = new Set([
  'عايز','عايزه','عاوز','عاوزه','محتاج','محتاجه','اريد','ابغى','حد','شخص',
  'لي','ليا','في','من','على','عن','عند','مع','ممكن','لو','سمحت','افضل',
  'احسن','خدمة','خدمه','خدمات'
]);
const GROUPS = [
  ['صيانة','تصليح','اصلاح','اصلح','يصلح','صلح','ظبط','يظبط','تظبيط','ضبط'],
  ['تكييف','تكييفات','مكيف','مكيفات','مكيفه'],
  ['موبايل','موبيل','تليفون','تليفونات','تلفون','تلفونات','هاتف','هواتف','جوال','جوالات'],
  ['حلاق','حلاقة','حلاقه','قص','قصة','قصه','شعر','صالون','دقن','لحية','لحيه'],
  ['سباك','سباكة','سباكه','مواسير','حنفية','حنفيه','تسليك','صرف','بالوعة','بالوعه'],
  ['كهرباء','كهربا','كهربائي','كهربائية','كهربائيه'],
  ['تصميم','مصمم','مصممة','مصممه','جرافيك','لوجو','شعار','هوية','بصرية','بصريه','logo','graphic'],
  ['توصيل','دليفري','شحن','نقل','مندوب','توصيلات'],
  ['تنظيف','تنضيف','نظافة','نظافه','تنضيفة','تنضيفه'],
  ['تعليم','تدريس','مدرس','معلم','شرح','كورس','دورة','دوره','تدريب'],
  ['كمبيوتر','حاسوب','لابتوب','لاب','حاسب','كمبيوترات'],
  ['تصوير','مصور','فوتوغرافيا','كاميرا','صور']
];
const TERM_TO_GROUP = new Map();
const GROUP_TERMS = new Map();

export function normalizeArabicSearchText(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(DIACRITICS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/[ؤ]/g, 'و')
    .replace(/[ئ]/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^a-z0-9\u0621-\u064A\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function canonicalToken(token) {
  if (token.startsWith('لل') && token.length > 4) return token.slice(2);
  if (token.startsWith('بال') && token.length > 5) return token.slice(3);
  if (token.startsWith('ال') && token.length > 4) return token.slice(2);
  return token;
}

for (const terms of GROUPS) {
  const normalized = terms.map(normalizeArabicSearchText);
  const groupId = normalized[0];
  GROUP_TERMS.set(groupId, normalized);
  for (const term of normalized) TERM_TO_GROUP.set(term, groupId);
}

export function matchesSearchIntent(query, searchableText) {
  const normalizedQuery = normalizeArabicSearchText(query);
  if (!normalizedQuery) return true;

  const queryTerms = normalizedQuery
    .split(' ')
    .map(canonicalToken)
    .filter(term => term && !STOP_WORDS.has(term));

  if (!queryTerms.length) return true;

  const searchableTerms = new Set(
    normalizeArabicSearchText(searchableText)
      .split(' ')
      .map(canonicalToken)
      .filter(Boolean)
  );

  const concepts = new Set(
    queryTerms.map(term => TERM_TO_GROUP.get(term) || 'term:' + term)
  );

  return [...concepts].every(concept => {
    const aliases = GROUP_TERMS.get(concept);
    if (aliases) return aliases.some(alias => searchableTerms.has(canonicalToken(alias)));
    return searchableTerms.has(concept.slice(5));
  });
}
