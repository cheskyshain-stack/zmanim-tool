const normalize = value => typeof value === 'string' ? value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase() : '';

/** Temporary PIN exceptions are exact named profiles, never surname or substring matches. */
export function seatsApprovedPinName(env, value) {
  let names;
  try { names = JSON.parse(env.SEATS_PIN_NAMES || '[]'); } catch { return ''; }
  if (!Array.isArray(names) || typeof value !== 'string' || value.length > 60) return '';
  const name = normalize(value);
  return names.find(item => typeof item === 'string' && item.trim() && normalize(item) === name)?.trim() || '';
}
