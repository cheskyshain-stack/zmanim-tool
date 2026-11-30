const REDIRECT_PROFILE_HASHES = [
  'bb4160215afce0eba8ea72617707c6d89bfbeb1e5adb77c6637910e101074793',
  '0e1be642281d349970b3553d09e8a4d259b989c1a5157494564964aa6e05e8e4',
];
export const SEATS_REDIRECT_KEY = 'lakewood-commons-seats-redirect-v1';
const PROFILE_KEYS = [
  ['lakewood-commons-seats-session-v1', 'name'],
  ['lakewood-commons-seats-online-session', 'name'],
  ['lakewood-commons-seats-shared-v1', 'profile'],
];

function browserStores() {
  const stores = [];
  for (const key of ['localStorage', 'sessionStorage']) {
    try { if (globalThis[key]) stores.push(globalThis[key]); } catch { /* Other storage may still be available. */ }
  }
  return stores;
}
function read(store, key) {
  try { return store.getItem(key); } catch { return null; }
}
const replaceHome = () => location.replace('/');

export async function seatsProfileHash(value) {
  if (typeof value !== 'string') return '';
  const name = value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  if (!name || !globalThis.crypto?.subtle) return '';
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(name));
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

// A browser preference, not server authorization. Keep chart files and sessions intact.
export async function seatsRedirectProfile(name, options = {}) {
  const hashes = options.hashes || REDIRECT_PROFILE_HASHES;
  const id = await seatsProfileHash(name);
  if (!hashes.includes(id)) return false;
  for (const store of options.stores || browserStores()) {
    try { store.setItem(SEATS_REDIRECT_KEY, id); } catch { /* Redirect this visit even if storage is blocked. */ }
  }
  (options.replace || replaceHome)();
  return true;
}

export async function seatsRedirectRememberedBrowser(options = {}) {
  const stores = options.stores || browserStores(), hashes = options.hashes || REDIRECT_PROFILE_HASHES;
  // Retain the browser choice after sign-out, until its policy entry is removed.
  if (stores.some(store => hashes.includes(read(store, SEATS_REDIRECT_KEY)))) {
    (options.replace || replaceHome)(); return true;
  }
  for (const store of stores) {
    for (const [key, field] of PROFILE_KEYS) {
      let profile;
      try { profile = JSON.parse(read(store, key) || 'null')?.[field]; } catch { continue; }
      if (await seatsRedirectProfile(profile, { ...options, stores })) return true;
    }
  }
  return false;
}
