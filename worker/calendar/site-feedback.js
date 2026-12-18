const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
export const feedbackId = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const text = (value, max, label, required = false) => {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string' || value.trim().length > max || required && !value.trim()) fail(`Enter ${label}.`);
  return value.trim();
};
export function feedbackSubmission(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !['id', 'message', 'name', 'contact'].includes(key)) || !feedbackId(body.id)) fail('Enter a valid comment or suggestion.');
  return { id: body.id, message: text(body.message, 3000, 'a comment of up to 3,000 characters', true),
    name: text(body.name, 80, 'a name of up to 80 characters'), contact: text(body.contact, 160, 'contact details of up to 160 characters') };
}
const orderKey = value => 'feedback-order:' + value.createdAt + ':' + value.id;
export async function saveFeedback(storage, body, at = new Date().toISOString(), account = null) {
  const value = feedbackSubmission(body);
  const verified = account ? { name: text(account.name,60,'the signed-in account name',true), email: text(account.email,254,'the signed-in account email',true) } : null;
  return storage.transaction(async transaction => {
    if (await transaction.get('feedback:' + value.id) || await transaction.get('feedback-deleted:' + value.id)) return false;
    const entry = { ...value, createdAt: at, readAt: null, ...(verified ? { account:verified } : {}) };
    await transaction.put({ ['feedback:' + value.id]: entry, [orderKey(entry)]: value.id });
    return true;
  });
}
export async function feedbackInbox(storage, before) {
  if (before && !/^feedback-order:\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z:[a-f0-9-]{36}$/.test(before)) fail('Open the inbox again to load older comments.');
  const rows = await storage.list({ prefix: 'feedback-order:', reverse: true, limit: 31, ...(before ? { end: before } : {}) });
  const selected = [...rows.entries()].slice(0, 30);
  const records = selected.length ? await storage.get(selected.map(([, id]) => 'feedback:' + id)) : new Map();
  return { messages: selected.map(([, id]) => records.get('feedback:' + id)).filter(Boolean),
    nextCursor: rows.size > 30 ? selected.at(-1)[0] : null };
}
export async function feedbackSummary(storage) {
  let total = 0, unread = 0, startAfter;
  do {
    const rows = await storage.list({ prefix:'feedback:', limit:1000, ...(startAfter ? {startAfter} : {}) });
    for (const entry of rows.values()) { total++; if (!entry.readAt) unread++; }
    startAfter = rows.size === 1000 ? [...rows.keys()].at(-1) : null;
  } while (startAfter);
  return { total, unread };
}
export async function markFeedback(storage, id, body) {
  if (!feedbackId(id) || !body || Object.keys(body).some(key => key !== 'read') || typeof body.read !== 'boolean') fail('Choose whether this comment is read.');
  return storage.transaction(async transaction => {
    const key = 'feedback:' + id, entry = await transaction.get(key);
    if (!entry) fail('This comment could not be found.', 404);
    const updated = { ...entry, readAt: body.read ? entry.readAt || new Date().toISOString() : null };
    await transaction.put(key, updated);
    return updated;
  });
}

export async function deleteFeedback(storage, id) {
  if (!feedbackId(id)) fail('Choose a valid comment to delete.');
  return storage.transaction(async transaction => {
    const key = 'feedback:' + id, deletedKey = 'feedback-deleted:' + id;
    const entry = await transaction.get(key);
    if (!entry) {
      if (await transaction.get(deletedKey)) return { deleted: true };
      fail('This comment could not be found.', 404);
    }
    await transaction.delete([key, orderKey(entry)]);
    // Keep only the opaque ID and deletion time so a delayed sender retry cannot
    // restore the removed text, name or contact details.
    await transaction.put(deletedKey, new Date().toISOString());
    return { deleted: true };
  });
}
