const marker = 'config:message-event-removal-v1';

/** Remove only server-created automatic entries. Keep a private recoverable archive. */
export async function removeMessageEvents(storage, now = new Date().toISOString()) {
  const previous = await storage.get(marker);
  if (previous?.complete) return previous;
  let after, removed = previous?.removed || 0;
  do {
    const rows = await storage.list({ prefix: 'event:', limit: 30, ...(after ? { startAfter: after } : {}) });
    const automatic = [...rows].filter(([, event]) => event.createdBy === 'simcha-message-import');
    if (automatic.length) await storage.transaction(async transaction => {
      const records = {};
      for (const [, event] of automatic) {
        records['removed-message-event:' + event.id] = { event, removedAt: now, reason: 'Automatic message imports disabled by owner' };
        records['deleted-event:' + event.id] = { revision: (event.revision || 0) + 1, deletedAt: now };
        records['activity:' + now + ':' + crypto.randomUUID()] = { at: now, types: ['eventsDeleted'] };
      }
      records[marker] = { complete: false, removed: removed + automatic.length, startedAt: previous?.startedAt || now };
      await transaction.put(records);
      await transaction.delete(automatic.map(([key]) => key));
    });
    removed += automatic.length;
    after = [...rows.keys()].at(-1);
  } while (after);
  const result = { complete: true, removed, completedAt: now };
  await storage.put(marker, result);
  return result;
}
