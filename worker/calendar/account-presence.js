/** Store one server timestamp per account; multiple tabs share a one-minute write limit. */
export async function recordAccountPresence(storage, userId, time = Date.now()) {
  await storage.transaction(async store => {
    const key = 'account-presence:' + userId, old = await store.get(key);
    if (!old?.at || time - Date.parse(old.at) >= 60000) await store.put(key, { at: new Date(time).toISOString() });
  });
}
