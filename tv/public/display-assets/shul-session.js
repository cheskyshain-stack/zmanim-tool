const KEY = 'lakewood-commons-calendar-session-v1';
function read(storage) {
  try {
    const value = JSON.parse(storage.getItem(KEY) || 'null');
    return value?.expires > Date.now() && /^[a-f0-9]{64}$/.test(value.token || '') ? value : null;
  } catch { return null; }
}
export function shulSession() {
  const current = read(sessionStorage);
  if (current) return current;
  const remembered = read(localStorage);
  if (remembered) try { sessionStorage.setItem(KEY, JSON.stringify(remembered)); } catch { return null; }
  return remembered;
}
export function shulSessionCleared(event, token) {
  if (event.storageArea !== localStorage || event.key !== KEY || event.newValue !== null) return false;
  try {
    if (!token || JSON.parse(event.oldValue || 'null')?.token !== token) return false;
    sessionStorage.removeItem(KEY); return true;
  } catch { return false; }
}
