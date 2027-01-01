import { civilDate, shiftDate, midnight } from '../traffic-calendar.js';
import { calendarAnnouncementDate, CALENDAR_ANNOUNCEMENT_HISTORY_DAYS } from '../../js/calendar/announcement-model.js';

export const MESSAGE_FEED_PATHS = ['/api/v1/messages', '/api/v1/messages.txt'];
const forwardedJsonPath = '/api/v1/forwarded-messages';
export const FORWARDED_MESSAGE_PATHS = [forwardedJsonPath, forwardedJsonPath + '.txt'];
export const messageFeedHeaders = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
};
const prefix = 'message-feed:';
const encoder = new TextEncoder();
const hash = async value => [...new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)))].map(n => n.toString(16).padStart(2, '0')).join('');
const random = bytes => [...crypto.getRandomValues(new Uint8Array(bytes))].map(n => n.toString(16).padStart(2, '0')).join('');
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const view = record => ({ id: record.id, name: record.name, createdAt: record.createdAt });
const json = (value, status = 200) => Response.json(value, { status, headers: messageFeedHeaders });

export function messageFeedWeek(now = Date.now()) {
  const today = civilDate(now), weekday = new Date(today + 'T12:00:00Z').getUTCDay();
  const start = shiftDate(today, -weekday), next = shiftDate(start, 7);
  return { start, end: shiftDate(next, -1), since: new Date(midnight(start)).toISOString(), until: new Date(midnight(next)).toISOString() };
}

export function forwardedMessageRange(now = Date.now()) {
  const end = civilDate(now), start = shiftDate(end, 1 - CALENDAR_ANNOUNCEMENT_HISTORY_DAYS);
  return { start, end, since: new Date(midnight(start)).toISOString(), until: new Date(midnight(shiftDate(end, 1))).toISOString() };
}

export async function manageMessageFeeds(storage, request, url, readBody) {
  const id = url.pathname.slice('/api/message-feeds/'.length);
  if (request.method === 'DELETE' && /^[a-f0-9]{32}$/.test(id)) {
    await storage.delete(prefix + id);
    return json({ revoked: true });
  }
  if (url.pathname !== '/api/message-feeds') return json({ error: 'Message link not found.' }, 404);
  if (!['GET', 'POST'].includes(request.method)) return json({ error: 'Use GET or POST.' }, 405);
  const records = [...(await storage.list({ prefix })).values()];
  if (request.method === 'GET') return json({ links: records.map(view), endpoint: url.origin });
  const body = await readBody(request);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 60) fail('Enter a website name of up to 60 characters.');
  if (records.length >= 20) fail('Revoke an unused message link before creating another.', 409);
  const recordId = random(16), key = 'calmsg_' + recordId + '_' + random(32);
  const record = { id: recordId, name, createdAt: new Date().toISOString(), keyHash: await hash(key) };
  await storage.put(prefix + recordId, record);
  return json({ link: view(record), key, endpoint: url.origin }, 201);
}

export async function readMessageFeed(storage, request, url) {
  if (request.method !== 'GET') return new Response(JSON.stringify({ error: 'This API is read-only. Use GET.' }), { status: 405, headers: { ...messageFeedHeaders, 'Content-Type': 'application/json', Allow: 'GET, OPTIONS' } });
  const authorization = request.headers.get('Authorization');
  const queryKeys = url.searchParams.getAll('key');
  const key = authorization ? authorization.replace(/^Bearer /, '') : queryKeys[0];
  if ((authorization && queryKeys.length) || queryKeys.length > 1 || !/^calmsg_[a-f0-9]{32}_[a-f0-9]{64}$/.test(key || '')) fail('A valid message link or API key is required.', 401);
  const record = await storage.get(prefix + key.split('_')[1]);
  const candidate = await hash(key);
  let difference = candidate.length ^ (record?.keyHash.length || 0);
  for (let i = 0; i < candidate.length; i++) difference |= candidate.charCodeAt(i) ^ (record?.keyHash.charCodeAt(i) || 0);
  if (!record || difference) fail('A valid message link or API key is required.', 401);
  if ([...url.searchParams.keys()].some(name => name !== 'key')) fail('This link shows only the current week. Remove extra query parameters.');
  const week = messageFeedWeek();
  return postedMessages(storage, url, week, 'week');
}

// The owner issues shareable links. Older account keys stay header-only and
// their original holders can still list and revoke them.
const connectionsFor = user => 'forwarded-account:' + user.id + ':';
const lookup = digest => 'forwarded-key:' + digest;
const connectionView = record => ({ ...view(record), type: record.type === 'link' ? 'link' : 'key' });

export async function removeMessageConnections(storage, user) {
  const records = await storage.list({ prefix: connectionsFor(user) });
  if (records.size) await storage.delete([...records].flatMap(([key, record]) => [key, lookup(record.digest)]));
}

export async function manageMessageConnections(storage, request, url, user, readBody) {
  const prefix = connectionsFor(user);
  const path = '/api/message-connections';
  const endpoint = url.origin + forwardedJsonPath;
  if (url.search) fail('Remove query parameters from this request.');
  if (url.pathname !== path) {
    const id = url.pathname.slice(path.length + 1);
    const record = /^[a-f0-9]{32}$/.test(id) && await storage.get(prefix + id);
    if (!record) fail('Connection not found.', 404);
    if (request.method !== 'DELETE') fail('Use DELETE to disconnect a system.', 405);
    await storage.delete([prefix + id, lookup(record.digest)]);
    return json({ revoked: true });
  }
  if (!['GET', 'POST'].includes(request.method)) fail('Use GET or POST.', 405);
  const canCreateLinks = user.role === 'owner';
  if (request.method === 'POST' && !canCreateLinks) fail('Only the owner can create message links.', 403);
  const records = [...(await storage.list({ prefix })).values()];
  if (request.method === 'GET') return json({ endpoint, email: user.email, canCreateLinks, connections: records.map(connectionView) });
  const body = await readBody(request);
  if (body.type !== 'link' || Object.keys(body).some(k => !['type', 'name'].includes(k))) fail('Open Message links in My tools to create a link.');
  if (body.name !== undefined && (typeof body.name !== 'string' || body.name.trim().length > 60)) fail('Use a link name of up to 60 characters.');
  if (records.length >= 20) fail('Revoke an unused link before creating another.', 409);
  const key = 'lcshare_' + random(32), digest = await hash(key);
  let name = body.name?.trim();
  if (!name) {
    name = 'Message link';
    for (let i = 2; records.some(item => item.name === name); i++) name = 'Message link ' + i;
  }
  const record = { id: random(16), type: 'link', name, createdAt: new Date().toISOString(), digest };
  await storage.put({
    [prefix + record.id]: record,
    [lookup(digest)]: { userId: user.id, version: user.version, type: record.type },
  });
  return json({ connection: connectionView(record), jsonUrl: endpoint + '?link=' + key }, 201);
}

export async function readForwardedMessages(storage, request, url, actor) {
  if (request.method !== 'GET') fail('This feed is read-only. Use GET.', 405);
  const external = FORWARDED_MESSAGE_PATHS.includes(url.pathname);
  const viaLink = external && url.searchParams.has('link');
  if (url.search && (!viaLink || url.searchParams.size !== 1)) fail('This feed has a fixed date range. Remove extra query parameters.');
  if (external) {
    // Only pre-existing server keys can request the legacy plain-text format.
    if (viaLink && url.pathname !== forwardedJsonPath) fail('Use the original JSON message link.', 401);
    const authorization = request.headers.get('Authorization');
    const key = viaLink
      ? authorization === null && /^lcshare_[a-f0-9]{64}$/.exec(url.searchParams.get('link'))?.[0]
      : /^Bearer (lcforward_[a-f0-9]{64})$/.exec(authorization || '')?.[1];
    const record = key && await storage.get(lookup(await hash(key)));
    const user = record && await storage.get('user:' + record.userId);
    if (!user?.active || !user.password || user.version !== record.version ||
        viaLink !== (record.type === 'link') || (viaLink && user.role !== 'owner')) fail('A valid message link or connection key is required.', 401);
  } else if (url.pathname !== '/api/forwarded-messages' || !actor?.active) fail('Sign in to view forwarded messages.', 401);
  return postedMessages(storage, url, forwardedMessageRange(), 'range',
    message => message.authorId === 'shul-sms-import' || message.authorId === 'lc-text-import');
}

async function postedMessages(storage, url, { start, end, since, until }, rangeName, include = () => true) {
  const messages = [];
  const datePrefix = 'announcement-date-order:';
  let after;
  do {
    const rows = await storage.list({ end: datePrefix + until, limit: 100, ...(after ? { startAfter: after } : { start: datePrefix + since }) });
    if (!rows.size) break;
    const records = await storage.get([...rows.values()].map(id => 'announcement:' + id));
    for (const id of rows.values()) {
      const message = records.get('announcement:' + id);
      if (!message || message.deletedAt || !include(message) || calendarAnnouncementDate(message) < since || calendarAnnouncementDate(message) >= until) continue;
      messages.push({ id: message.id, text: message.text, postedAt: calendarAnnouncementDate(message), updatedAt: message.updatedAt || message.createdAt, revision: message.revision || 1 });
    }
    after = [...rows.keys()].at(-1);
  } while (after);
  if (url.pathname.endsWith('.txt')) return new Response(messages.map(message => message.text).join('\n\n'), { headers: { ...messageFeedHeaders, 'Content-Type': 'text/plain; charset=utf-8' } });
  return json({ schemaVersion: 1, timezone: 'America/New_York', [rangeName]: { start, end }, generatedAt: new Date().toISOString(), messages });
}
