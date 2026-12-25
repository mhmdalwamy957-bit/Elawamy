export function getSellerExperienceLabel(completedOrders) {
  const raw = Number(completedOrders ?? 0);
  const count = Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
  if (count >= 100) return 'بائع محترف';
  if (count >= 40) return 'بائع ذو خبرة';
  if (count >= 15) return 'بائع نشط';
  if (count >= 5) return 'بائع ناشئ';
  return 'بائع جديد';
}

export function isSellerAdminVerified(profile) {
  return profile?.verified === true;
}

export function getSellerRatingSummary(profile = {}) {
  const rawRating = Number(profile.rating ?? 0);
  const rawCount = Number(profile.ratingCount ?? 0);
  const rating = Number.isFinite(rawRating) ? Math.min(5, Math.max(0, rawRating)) : 0;
  const count = Number.isFinite(rawCount) ? Math.max(0, Math.floor(rawCount)) : 0;
  return { rating, count };
}
