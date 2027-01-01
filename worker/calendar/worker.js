import { manageGoogle, googleCallback, runGoogleSync } from './google-calendar.js';
import { syncSimchaMessage, reviewSimchaMessage } from './simcha-import.js';
import { removeMessageEvents } from './remove-message-events.js';
import { accountPermissions, hasAccountPermission, validatedAccountPermissions } from '../../js/account-permissions.js';
import { DurableObject } from 'cloudflare:workers';
import { calendarEvent, calendarSerial } from '../../js/calendar/model.js';
import { calendarAnnouncementText, calendarAnnouncementView, calendarAnnouncementDate, calendarAnnouncementAddedAt, CALENDAR_ANNOUNCEMENT_HISTORY_DAYS } from '../../js/calendar/announcement-model.js';
import { requestedRange, civilDate, shiftDate, midnight } from '../traffic-calendar.js';
import { LC_TEXT_MAILBOX, isLcTextSource, lcTextWording } from '../../js/calendar/lc-text.js';
import { lcTextCalendarScript } from './gmail-bridge.js';
import { calendarSessionExpiration } from './session-expiration.js';
import { calendarReminderSchedule, calendarSupportsReminderSchedule, DEFAULT_CALENDAR_REMINDER_SCHEDULE } from '../../js/calendar/reminder-date.js';
import { nextSimchaReminder, pushEndpoint, pushSubscription, reminderDeviceKey, reminderKeys, reminderRegistrationExpired, runSimchaReminders, scheduleCalendarAlarm, sendCalendarPush } from './simcha-reminders.js';
import { queueCalendarMessageAlert, runCalendarMessageAlerts } from './message-alerts.js';
import { MESSAGE_FEED_PATHS, FORWARDED_MESSAGE_PATHS, messageFeedHeaders, manageMessageFeeds, readMessageFeed,
  manageMessageConnections, removeMessageConnections, readForwardedMessages } from './message-feed.js';
import { audienceActor, messageAudience, statisticsAccountExcluded } from './audience.js';
import { validPrintRequest, recordPrintRequest, printStatisticsReport } from './print-statistics.js';
import { feedbackSubmission, saveFeedback, feedbackInbox, feedbackSummary, markFeedback, deleteFeedback } from './site-feedback.js';
import { recordAccountPresence } from './account-presence.js';
import { newAccountEmail, requireMailDomain } from './account-email.js';
import { listeningSubmission } from './lecture-statistics.js';
import { phoneBookRecipient, seedPhoneBook, readPhoneBook, replacePhoneBook, assignExistingPhoneBookPhases, PHONE_BOOK_PHASE_ASSIGNMENT, removeEmailOnlyPhoneBookEntry, PHONE_BOOK_CONTACT_REMOVAL } from './phone-book.js';
import phoneBookSeed from './phone-book-seed.js';
export { LectureLibrary } from './lectures.js';

const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const encoder = new TextEncoder();
const hash = async value => [...new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)))].map(n => n.toString(16).padStart(2, '0')).join('');
const random = () => [...crypto.getRandomValues(new Uint8Array(32))].map(n => n.toString(16).padStart(2, '0')).join('');
const equal = (a, b) => { let out = a.length ^ b.length; for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0); return out === 0; };
const email = value => typeof value === 'string' && value.trim().length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? value.trim().toLowerCase() : fail('Enter a valid email address.');
const name = value => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 60 ? value.trim() : fail('Enter a name of up to 60 characters.');
const simchaRemindersEnabled = env => env.CALENDAR_EVENTS_ENABLED !== 'false' && env.CALENDAR_REMINDERS_ENABLED !== 'false';
const messageImportsEnabled = env => env.CALENDAR_EVENTS_ENABLED !== 'false' && env.CALENDAR_MESSAGE_IMPORT_ENABLED !== 'false';
const userView = user => ({ id: user.id, name: user.name, email: user.email, role: user.role, active: user.active, pending: !user.password, permissions: accountPermissions(user), accessRevision: user.accessRevision || 0 });
const identifier = value => /^[a-zA-Z0-9_-]{8,100}$/.test(value || '');
const activityTypes = ['signIns', 'registrations', 'eventsCreated', 'eventsEdited', 'eventsDeleted', 'announcementsPosted', 'announcementsEdited', 'announcementsDeleted', 'announcementOpens'];
const activityFields = (types, at = new Date().toISOString(), audience) => ({ ['activity:' + at + ':' + crypto.randomUUID()]: { at, types, ...(audience ? { audience } : {}) } });
const announcementDatePrefix = 'announcement-date-order:';
const announcementDateKey = message => announcementDatePrefix + calendarAnnouncementDate(message) + ':' + String(message.sequence).padStart(16, '0');
async function passwordHash(password, salt) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 200) fail('Use a password with 12 to 200 characters.');
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: 100000, salt: encoder.encode(salt) }, key, 256);
  return [...new Uint8Array(bits)].map(n => n.toString(16).padStart(2, '0')).join('');
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin'), path = new URL(request.url).pathname;
    const callback = request.method === 'GET' && path === '/api/google-calendar/callback';
    const messageFeed = MESSAGE_FEED_PATHS.includes(path);
    const forwardedFeed = FORWARDED_MESSAGE_PATHS.includes(path);
    const lectureRead = ['GET','HEAD'].includes(request.method) && /^\/api\/lectures\/(?:library|covers\/[a-f0-9-]{36}\/[a-f0-9]{64}|(?:media|preview-media)\/[a-f0-9-]{36}\/[A-Za-z0-9_-]{10,120})$/.test(path);
    const incoming = !origin && request.method === 'POST' && ['/api/email-import/receive', '/api/sms-import/receive'].includes(path);
    if (origin !== env.ALLOWED_ORIGIN && !incoming && !messageFeed && !callback && !((lectureRead || forwardedFeed) && !origin)) return json({ error: 'Open the calendar from the shul website.' }, 403);
    const cors = { 'Access-Control-Allow-Origin': messageFeed ? '*' : env.ALLOWED_ORIGIN, 'Access-Control-Allow-Methods': messageFeed || forwardedFeed ? 'GET,OPTIONS' : 'GET,HEAD,POST,PUT,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization,Content-Type,Range', 'Access-Control-Expose-Headers':'Content-Range,Accept-Ranges,Content-Length', Vary: 'Origin' };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    let result;
    try {
      if (lectureRead && !path.includes('/preview-media/')) {
        if (!env.LECTURES) return json({ error:'The lecture library is being set up. Please try again shortly.' },503);
        result = await env.LECTURES.get(env.LECTURES.idFromName('lakewood-commons')).fetch(request);
      } else result = await env.CALENDAR.get(env.CALENDAR.idFromName('lakewood-commons')).fetch(request);
    }
    catch { result = json({ error: 'The calendar is temporarily unavailable. Please try again.' }, 503); }
    const headers = new Headers(result.headers);
    if (messageFeed || forwardedFeed) Object.entries(messageFeedHeaders).forEach(([key, value]) => headers.set(key, value));
    if (!incoming) Object.entries(cors).forEach(([key, value]) => headers.set(key, value));
    return new Response(result.body, { status: result.status, headers });
  },
};

export class CommunityCalendar extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.ctx = ctx; this.env = env; this.googleQueue = Promise.resolve();
    try { this.statisticsExtraHashes = JSON.parse(env.STATISTICS_EXCLUDED_EMAIL_HASHES || '[]'); }
    catch { this.statisticsExtraHashes = []; }
    if (!Array.isArray(this.statisticsExtraHashes)) this.statisticsExtraHashes = [];
    this.reminderKeys = reminderKeys(env.CALENDAR_REMINDER_VAPID);
    ctx.blockConcurrencyWhile(async () => {
      // A failed initial import must not interrupt the existing calendar or accounts.
      try { await seedPhoneBook(ctx.storage,phoneBookSeed); } catch { this.phoneBookSeedFailed = true; }
      try { await assignExistingPhoneBookPhases(ctx.storage); } catch { this.phoneBookPhaseAssignmentFailed = true; }
      try { await removeEmailOnlyPhoneBookEntry(ctx.storage); } catch { this.phoneBookContactRemovalFailed = true; }
      if (env.CALENDAR_MESSAGE_IMPORT_ENABLED === 'false') await removeMessageEvents(ctx.storage);
      if (!await ctx.storage.get('config:activity-start')) await ctx.storage.put('config:activity-start', new Date().toISOString());
      if (!await ctx.storage.get('config:audience-start')) await ctx.storage.put('config:audience-start', new Date().toISOString());
      if (!await ctx.storage.get('config:print-statistics-start')) await ctx.storage.put('config:print-statistics-start', new Date().toISOString());
      if (!await ctx.storage.get('config:lecture-listener-key')) await ctx.storage.put('config:lecture-listener-key',random());
      if (!await ctx.storage.get('config:announcement-date-index')) {
        let after;
        do {
          const rows = await ctx.storage.list({ prefix: 'announcement-order:', limit: 100, ...(after ? { startAfter: after } : {}) });
          if (!rows.size) break;
          const records = await ctx.storage.get([...rows.values()].map(id => 'announcement:' + id));
          const entries = Object.fromEntries([...records.values()].filter(message => !message.deletedAt).map(message => [announcementDateKey(message), message.id]));
          if (Object.keys(entries).length) await ctx.storage.put(entries);
          after = [...rows.keys()].at(-1);
        } while (after);
        await ctx.storage.put('config:announcement-date-index', 1);
      }
    });
  }
  googleTask(task) {
    const result=this.googleQueue.then(task);this.googleQueue=result.catch(()=>{});return result;
  }
  async activityReport(url) {
    let range; try { range = requestedRange(url.searchParams); } catch (error) { fail(error.message); }
    const startedAt = await this.ctx.storage.get('config:activity-start');
    const rows = range.until > range.since ? await this.ctx.storage.list({ start: 'activity:' + range.since, end: 'activity:' + range.until }) : new Map();
    const counts = Object.fromEntries(activityTypes.map(type => [type, 0]));
    const byDay = Object.fromEntries(range.dates.map(date => [date, { ...counts }]));
    for (const entry of rows.values()) for (const type of entry.types) if (type in counts) { counts[type]++; byDay[civilDate(entry.at)][type]++; }
    return json({ schemaVersion: 1, timezone: range.timezone, range, snapshotAt: range.snapshotAt, startedAt,
      coverage: range.until <= startedAt ? 'not-tracked' : range.since < startedAt ? 'partial' : 'complete', counts, byDay,
      audience: messageAudience([...rows.values()], range, await this.ctx.storage.get('config:audience-start')) });
  }
  async body(request, maxLength = 24000) {
    if (!request.headers.get('Content-Type')?.startsWith('application/json')) fail('Use a JSON request.');
    const reader = request.body?.getReader(); if (!reader) fail('Enter the requested information.');
    const decoder = new TextDecoder(); let text = '', length = 0;
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      length += value.byteLength;
      if (length > maxLength) { await reader.cancel(); fail('This request is too long.', 413); }
      text += decoder.decode(value, { stream: true });
    }
    try { const value = JSON.parse(text + decoder.decode()); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(); return value; }
    catch { fail('Enter valid information.'); }
  }
  async limited(request, subject, limit = 12) {
    const key = 'attempt:' + await hash((request.headers.get('CF-Connecting-IP') || 'local') + '/' + subject);
    const now = Date.now(), old = await this.ctx.storage.get(key);
    const next = old?.until > now ? old : { count: 0, until: now + 15 * 60000 };
    if (next.count >= limit) fail('Too many attempts. Try again in 15 minutes.', 429);
    await this.ctx.storage.put(key, { ...next, count: next.count + 1 });
    await scheduleCalendarAlarm(this.ctx.storage, now + 86400000);
  }
  async signedIn(request, owner = false) {
    const token = request.headers.get('Authorization')?.replace(/^Bearer /, '');
    if (!/^[a-f0-9]{64}$/.test(token || '')) fail('Sign in to open the calendar.', 401);
    const session = await this.ctx.storage.get('session:' + await hash(token));
    const user = session && await this.ctx.storage.get('user:' + session.userId);
    if (!user?.active || session.expires <= Date.now() || session.version !== user.version) fail('Your session has ended. Sign in again.', 401);
    if (owner && user.role !== 'owner') fail('Only the main calendar admin can manage accounts.', 403);
    return user;
  }
  async requireBillingGrantVerification(request, storage = this.ctx.storage) {
    const session=await storage.get('session:' + await hash(request.headers.get('Authorization').slice(7)));
    const age=Date.now()-(session?.billingVerifiedAt || 0);
    if (age < 0 || age > 300000) fail('Confirm your password to grant billing access.',428);
  }
  async officeDemoRequest(request,user,path) {
    if (!hasAccountPermission(user,'officeDemo')) fail('Ask the owner for Shul office demo access.',403);
    if (!this.env.OFFICE_DEMO) fail('The office demo is not connected.',503);
    const role=user.role==='owner'?'manager':'clerk';
    const [space,...parts]=path.split('/');
    if (space!=='commons' && !(space==='maple' && role==='manager')) fail('Workspace unavailable.',403);
    const route=parts.join('/');
    const read=request.method==='GET' && /^(access|office|report|households\/[1-9]\d*|journal\.csv|lab\/(overview|profiles|contacts|payments|log|issues|invoices|receipts|team|books|gateway))$/.test(route);
    const write=request.method==='POST' && /^(preview|commands|lab\/(payments|contacts|clock|issues|resolve|team|books|gateway))$/.test(route);
    if (!read && !write) fail('Demo page not found.',404);
    if (write) await this.limited(request,'office-demo:'+user.id,120);
    const body=write ? await this.body(request,route==='lab/issues'?8192:524288) : null;
    const actor={id:user.id,role,accessRevision:user.accessRevision||0};
    const demo=this.env.OFFICE_DEMO.getByName(space);
    if(route==='lab/team') {
      if(role!=='manager' || space!=='commons')fail('Only the owner can manage demo roles.',403);
      // Names stay in the account service. Never copy the login directory into
      // the demo database or return any contact or credential information.
      const eligible=a=>a?.active && a.role!=='owner' && hasAccountPermission(a,'officeDemo');
      if(write){
        if(typeof body?.id!=='string'||!body.id||body.id.length>100)fail('Select a tester.',422);
        const target=await this.ctx.storage.get('user:'+body.id);
        if(!eligible(target)||(target.accessRevision||0)!==body.accessRevision)fail('Tester access changed. Refresh the list.',409);
      }else{
        const res=await demo.dispatch(space,actor,'GET',route,null);
        if(!res.ok)return res;
        const grants=new Map((await res.json()).map(row=>[row.subject,row]));
        const users=await this.ctx.storage.list({prefix:'user:'});
        return json([...users.values()].filter(eligible).map(a=>{
          const entry=grants.get(a.id), accessRevision=a.accessRevision||0;
          return {id:a.id,name:a.name,accessRevision,operator:entry?.operator,
            revision:entry?.revision||0,enabled:entry?.enabled===1 && entry.eligibility===accessRevision};
        }));
      }
    }
    return demo.dispatch(space,actor,request.method,route,body);
  }
  async billingRequest(request, user, path) {
    if (!hasAccountPermission(user,'billing')) fail('Billing access is required.',403);
    if (!this.env.BOOKS) fail('Billing is not connected yet.',503);
    const method=request.method;
    const sessionKey='session:' + await hash(request.headers.get('Authorization').replace(/^Bearer /,''));
    const session=await this.ctx.storage.get(sessionKey);
    if (!session || session.expires<=Date.now()) fail('Sign in again.',401);
    const role=user.role==='owner' ? 'manager' : 'clerk';
    if (path==='verify' && method==='POST') {
      await this.limited(request,'billing-verify:'+user.id,6);
      const {password}=await this.body(request,1024);
      if (!user.password || !equal(await passwordHash(password,user.salt),user.password)) fail('The password did not match.',400);
      await this.ctx.storage.put(sessionKey,{...session,billingVerifiedAt:Date.now()});
      return json({verified:true});
    }
    // A general remembered login alone cannot reopen financial records.
    const age=Date.now()-(session.billingVerifiedAt || 0);
    if (age < 0 || age > 30 * 60000) fail('Confirm your password to open billing.',428);
    if (path==='access' && method==='GET') return json({role});
    const read=method==='GET' && /^(office|report|households\/[1-9]\d*|journal\.csv)$/.test(path);
    const write=method==='POST' && (path==='preview'||path==='commands');
    if (!read && !write) fail('Billing page not found.',404);
    const body=write ? await this.body(request,524288) : null;
    // Only this service can attest the acting account. Never forward the
    // bearer token or any client-supplied identity/permission headers.
    const actor={id:user.id,role,verifiedAt:session.billingVerifiedAt || 0};
    try { return await this.env.BOOKS.getByName('lakewood-commons').dispatch(actor,method,path,body); }
    catch { fail('Billing is temporarily unavailable. Check the ledger before retrying.',503); }
  }
  async lectureRequest(request, user, targetPath) {
    if (!hasAccountPermission(user,'lectures')) fail('Your account cannot manage lectures.',403);
    if (!this.env.LECTURES) fail('The lecture library is being set up. Please try again shortly.',503);
    const url = new URL(request.url); if (targetPath) url.pathname = targetPath;
    url.search = '';
    const headers = new Headers(request.headers);
    headers.delete('Authorization'); headers.set('X-Lecture-Actor',user.id);
    return this.env.LECTURES.get(this.env.LECTURES.idFromName('lakewood-commons')).fetch(new Request(url,{ method:request.method,headers,...(!['GET','HEAD'].includes(request.method) ? { body:request.body } : {}) }));
  }
  async lecturePreview(request, match) {
    const url = new URL(request.url), ticket = url.searchParams.get('ticket');
    if (!/^[a-f0-9]{64}$/.test(ticket || '')) fail('Open this preview from Manage lectures.',401);
    const key = 'lecture-preview:' + await hash(ticket), saved = await this.ctx.storage.get(key);
    if (!saved || saved.expires <= Date.now() || saved.album !== match[1] || saved.track !== match[2]) fail('This preview has expired. Open it again in Manage lectures.',401);
    const session = await this.ctx.storage.get('session:' + saved.sessionHash), user = session && await this.ctx.storage.get('user:' + session.userId);
    if (!user?.active || session.expires <= Date.now() || session.version !== user.version) fail('Your session has ended.',401);
    return this.lectureRequest(request,user,'/api/lectures/manage/preview-media/' + match[1] + '/' + match[2]);
  }
  async session(user, type = 'sign-in') {
    const time = Date.now(), token = random(), expires = calendarSessionExpiration(time);
    const now = new Date(time).toISOString(), key = 'login-stats:' + user.id, old = await this.ctx.storage.get(key);
    const count = (old?.count || 0) + 1;
    await this.ctx.storage.put({ ['session:' + await hash(token)]: { userId: user.id, version: user.version, expires, billingVerifiedAt: time },
      [key]: { count, firstAt: old?.firstAt || now, lastAt: now },
      ['account-presence:' + user.id]: { at: now },
      ['login-history:' + user.id + ':' + String(count).padStart(16, '0')]: { sequence: count, at: now, type },
      ...activityFields(type === 'account-created' && user.role === 'viewer' ? ['signIns', 'registrations'] : ['signIns'], now) });
    await scheduleCalendarAlarm(this.ctx.storage, time + 86400000);
    return { token, expires, ...await this.sessionInfo(user) };
  }
  async sessionInfo(user) {
    return { user: { ...userView(user), statisticsExcluded: await statisticsAccountExcluded(user, this.statisticsExtraHashes) }, calendarEnabled: this.env.CALENDAR_EVENTS_ENABLED !== 'false', simchaImport: messageImportsEnabled(this.env), googleCalendar: this.env.CALENDAR_EVENTS_ENABLED !== 'false' && this.env.GOOGLE_CALENDAR_ENABLED !== 'false', eventVisibility: true, eventAudienceDetails: true, forwardedMessages: true, ...(this.reminderKeys ? { reminderPublicKey: this.reminderKeys.publicKey, reminderSchedules: simchaRemindersEnabled(this.env), messageAlerts: true } : {}) };
  }
  async phoneReminders(request, user, path) {
    const method = request.method, statusOnly = path === '/api/phone-reminders/status' && method === 'POST';
    const scheduleOnly = path === '/api/phone-reminders/schedule' && method === 'PUT';
    const testOnly = path === '/api/phone-reminders/test' && method === 'POST';
    if (!statusOnly && !scheduleOnly && !testOnly && (path !== '/api/phone-reminders' || !['PUT', 'DELETE'].includes(method))) fail('Phone reminder setting not found.', 404);
    if (!this.reminderKeys && method !== 'DELETE') fail('Phone reminders are not available yet.', 503);
    const body = await this.body(request, 4096);
    const mode = body.mode;
    if (mode !== undefined && !['simcha', 'messages'].includes(mode) && !(method === 'DELETE' && mode === 'all')) fail('Choose a phone alert setting.');
    if (!simchaRemindersEnabled(this.env) && method !== 'DELETE' && (scheduleOnly || !statusOnly && mode !== 'messages')) fail('Calendar reminders are paused. Message alerts are still available.', 503);
    const enrolling = method === 'PUT' && !scheduleOnly;
    const subscription = enrolling ? pushSubscription(body.subscription) : null;
    const endpoint = enrolling ? subscription?.endpoint : pushEndpoint(body.endpoint);
    if (!endpoint) fail('Use a supported browser to enable phone reminders.');
    const key = await reminderDeviceKey(endpoint), storage = this.ctx.storage;
    if (statusOnly || testOnly) {
      const device = await storage.get(key);
      const owned = device?.userId === user.id && device.version === user.version;
      const registered = owned && !device.expiredAt, enabled = simchaRemindersEnabled(this.env) && registered && device.simchaEnabled !== false;
      const messageAlerts = registered && device.messageAlertAfter != null;
      if (statusOnly) return json({ registered, enabled, messageAlerts, ...(owned ? { expired: !!device.expiredAt, lastDelivery: device.lastDelivery || null } : {}),
        ...(enabled ? { schedule: device.reminderSchedule || DEFAULT_CALENDAR_REMINDER_SCHEDULE, nextAt: await nextSimchaReminder(storage, device.reminderSchedule) } : {}) });
      if (mode === 'messages' ? !messageAlerts : !enabled) fail('Reconnect phone alerts for this device before sending a test alert.', 409);
      await this.limited(request, 'phone-reminder-test:' + user.id, 5);
      const status = await sendCalendarPush(storage, key, device, this.reminderKeys, this.env.ALLOWED_ORIGIN, { test: true, ...(mode === 'messages' ? { messageAlert: true } : {}) }, { ttl: 60, urgency: 'high' });
      const now = Date.now(), expired = reminderRegistrationExpired(status, device, now);
      if (expired) {
        const current = await storage.get(key);
        if (current?.id === device.id) await storage.put(key, { ...current, expiredAt: now });
      }
      return json({ accepted: status >= 200 && status < 300, status, expired });
    }
    await this.limited(request, 'phone-reminders:' + user.id, 30);
    let schedule;
    if (scheduleOnly) {
      try { schedule = calendarReminderSchedule(body.schedule); } catch (error) { fail(error.message); }
    }
    const previousEndpoint = enrolling && body.previousEndpoint !== undefined ? pushEndpoint(body.previousEndpoint) : '';
    if (enrolling && body.previousEndpoint !== undefined && !previousEndpoint) fail('The previous phone registration is invalid.');
    const previousKey = previousEndpoint && previousEndpoint !== endpoint ? await reminderDeviceKey(previousEndpoint) : '';
    const result = await storage.transaction(async transaction => {
      const current = await transaction.get(key);
      if (method === 'DELETE') {
        if (current?.userId !== user.id) return { enabled: false, registered: false };
        if (mode === 'all' || mode === undefined) {
          await transaction.delete(key);
          return { enabled: false, registered: false };
        }
        const keepMessages = mode === 'simcha' && current.messageAlertAfter != null;
        const keepSimchas = mode === 'messages' && current.simchaEnabled !== false;
        if (keepMessages || keepSimchas) {
          const updated = { ...current, id: crypto.randomUUID(), simchaEnabled: keepSimchas };
          if (!keepMessages) {
            delete updated.messageAlertAfter;
            delete updated.messageAlertsSince;
            delete updated.messageAlertRetry;
          }
          await transaction.put(key, updated);
        } else await transaction.delete(key);
        return { enabled: keepSimchas, messageAlerts: keepMessages, registered: keepMessages || keepSimchas };
      }
      const sameDevice = current?.userId === user.id && current.version === user.version;
      const now = Date.now();
      if (scheduleOnly) {
        if (!sameDevice || current.expiredAt || current.simchaEnabled === false) fail('Turn on reminders for this phone before setting times.', 403);
        if (schedule.revision !== (current.reminderSchedule?.revision || 0)) fail('The reminder times changed in another tab. Reopen them before saving.', 409);
        const updated = { ...schedule, revision: schedule.revision + 1, effectiveAt: now };
        await transaction.put(key, { ...current, id: crypto.randomUUID(), reminderSchedule: updated });
        await scheduleCalendarAlarm(transaction, now + 1000);
        return { schedule: updated };
      }
      if (sameDevice && current.expiredAt) fail('Reconnect phone reminders to create a new registration.', 409);
      const previous = previousKey && await transaction.get(previousKey);
      const replaced = previous?.userId === user.id && previous.version === user.version ? previous : null;
      if (!sameDevice && !replaced) {
        const devices = await transaction.list({ prefix: 'simcha-phone:' });
        const owned = [...devices].filter(([, device]) => device.userId === user.id && device.version === user.version);
        if (owned.length >= 5) {
          const expired = owned.find(([, device]) => device.expiredAt);
          if (!expired) fail('Turn off reminders on another device before adding this one.', 409);
          await transaction.delete(expired[0]);
        }
      }
      if (replaced) await transaction.delete(previousKey);
      const retained = sameDevice ? current : replaced ? { reminderSchedule: replaced.reminderSchedule, simchaEnabled: replaced.simchaEnabled,
        messageAlertAfter: replaced.messageAlertAfter, messageAlertsSince: replaced.messageAlertsSince } : {};
      const simchaEnabled = mode !== 'messages' || Boolean((sameDevice || replaced) && retained.simchaEnabled !== false);
      const messageAlertAfter = retained.messageAlertAfter ?? (mode === 'messages' ? await transaction.get('announcement-count') || 0 : null);
      await transaction.put(key, { ...retained, id: crypto.randomUUID(), userId: user.id, version: user.version, subscription, simchaEnabled,
        enabledAt: retained.enabledAt ?? now, messageAlertAfter, messageAlertsSince: retained.messageAlertsSince ?? (mode === 'messages' ? now : null) });
      await scheduleCalendarAlarm(transaction, now + 1000);
      return { registered: true, enabled: simchaEnabled, messageAlerts: messageAlertAfter != null,
        ...(simchaEnabled ? { schedule: retained.reminderSchedule || DEFAULT_CALENDAR_REMINDER_SCHEDULE } : {}) };
    });
    return json({ ...result, ...(result.schedule ? { nextAt: await nextSimchaReminder(storage, result.schedule) } : {}) });
  }
  async loginActivity(url) {
    const storage = this.ctx.storage;
    if (url.pathname === '/api/access/activity') {
      const users = [...(await storage.list({ prefix: 'user:' })).values()];
      const stats = await storage.list({ prefix: 'login-stats:' });
      const presence = await storage.list({ prefix: 'account-presence:' });
      return json({ users: users.map(user => {
        const history = stats.get('login-stats:' + user.id);
        return { ...userView(user), signInCount: history?.count || 0, firstSignInAt: history?.firstAt || null, lastSignInAt: history?.lastAt || null, lastActiveAt: presence.get('account-presence:' + user.id)?.at || null };
      }).sort((a, b) => (b.lastSignInAt || '').localeCompare(a.lastSignInAt || '') || a.name.localeCompare(b.name)) });
    }
    const id = url.pathname.slice('/api/access/activity/'.length);
    if (!identifier(id) || !await storage.get('user:' + id)) fail('That account was not found.', 404);
    const before = url.searchParams.get('before');
    if (before !== null && (!/^[1-9]\d*$/.test(before) || !Number.isSafeInteger(Number(before)))) fail('Choose a valid sign-in history page.');
    const prefix = 'login-history:' + id + ':';
    const rows = await storage.list({ prefix, reverse: true, limit: 51, ...(before === null ? {} : { end: prefix + before.padStart(16, '0') }) });
    const entries = [...rows.values()].slice(0, 50);
    return json({ entries, nextBefore: rows.size > 50 ? entries.at(-1).sequence : null });
  }
  async recordPresence(request, user) {
    const body = await this.body(request, 128);
    if (Object.keys(body).length) fail('Activity uses the signed-in account and server time.');
    await recordAccountPresence(this.ctx.storage, user.id);
    return json({ recorded: true });
  }
  announcementHistorySince(user, url) {
    return !hasAccountPermission(user, 'messages') || url?.searchParams.get('view') === 'congregation'
      ? new Date(midnight(shiftDate(civilDate(Date.now()), 1 - CALENDAR_ANNOUNCEMENT_HISTORY_DAYS))).toISOString() : null;
  }
  async announcementStatus(user, url) {
    const total = await this.ctx.storage.get('announcement-count') || 0;
    const prefix = 'announcement-read:' + user.id + ':';
    const read = await this.ctx.storage.list({ prefix }), deleted = await this.ctx.storage.list({ prefix: 'announcement-deleted:' });
    const seen = new Set([...read.keys()].map(key => key.slice(prefix.length)));
    for (const key of deleted.keys()) seen.add(key.slice('announcement-deleted:'.length));
    const admin = hasAccountPermission(user, 'messages');
    const historySince = this.announcementHistorySince(user, url);
    const unread = historySince ? [...(await this.ctx.storage.list({ prefix: announcementDatePrefix, start: announcementDatePrefix + historySince })).values()].filter(id => !seen.has(id)).length : Math.max(0, total - seen.size);
    this.statusTime = Math.max(Date.now(), (this.statusTime || 0) + 1);
    return { total, unread, deletedCount: deleted.size, editCount: await this.ctx.storage.get('announcement-edit-count') || 0, canPost: admin, canDelete: admin, canEdit: admin,
      dateEditing: true, chronological: true, historyDays: historySince ? CALENDAR_ANNOUNCEMENT_HISTORY_DAYS : null, historySince, snapshotAt: new Date(this.statusTime).toISOString() };
  }
  async announcements(request, user, url) {
    const storage = this.ctx.storage, method = request.method, status = () => this.announcementStatus(user, url);
    const historySince = this.announcementHistorySince(user, url);
    if (url.pathname === '/api/announcements/status' && method === 'GET') return json(await status());
    if (url.pathname === '/api/announcements/updates' && method === 'GET') {
      const after = url.searchParams.get('after') || '0';
      if (!/^\d+$/.test(after) || !Number.isSafeInteger(Number(after))) fail('Choose a valid announcement update.');
      const prefix = 'announcement-edit-order:';
      const rows = await storage.list({ prefix, startAfter: prefix + String(Number(after)).padStart(16, '0'), limit: 101 });
      const batch = [...rows].slice(0, 100), ids = [...new Set(batch.map(([, id]) => id))];
      const records = ids.length ? await storage.get(ids.map(id => 'announcement:' + id)) : new Map();
      const values = [...records.values()].filter(message => !message.deletedAt);
      const read = await storage.list({ prefix: 'announcement-read:' + user.id + ':' });
      return json({ messages: values.filter(message => !historySince || calendarAnnouncementDate(message) >= historySince).map(message => ({ ...calendarAnnouncementView(message), read: read.has('announcement-read:' + user.id + ':' + message.id) })),
        hiddenIds: values.filter(message => historySince && calendarAnnouncementDate(message) < historySince).map(message => message.id),
        nextAfter: rows.size > 100 ? Number(batch.at(-1)[0].slice(prefix.length)) : null,
        editCount: await storage.get('announcement-edit-count') || 0 });
    }
    if (url.pathname === '/api/announcements/open' && method === 'POST') {
      const body = await this.body(request);
      if (typeof body.id !== 'string' || !identifier(body.id)) fail('Choose a valid announcement opening.');
      const key = 'activity-open:' + user.id + ':' + body.id;
      const recorded = await storage.get(key);
      if (!recorded) await this.limited(request, 'announcement-open', 120);
      const page = new URL('/api/announcements' + url.search, url);
      const response = body.recordOnly === true ? json(await status()) : await this.announcements(new Request(page, { headers: request.headers }), user, page);
      if (!recorded) {
        const fields = activityFields(['announcementOpens'], new Date().toISOString(), await audienceActor(user, this.statisticsExtraHashes));
        await storage.transaction(async transaction => {
          if (!await transaction.get(key)) await transaction.put({ [key]: true, ...fields });
        });
      }
      return response;
    }
    if (url.pathname === '/api/announcements/deleted' && method === 'GET') {
      const rows = await storage.list({ prefix: 'announcement-deleted:' });
      return json({ ids: [...rows.keys()].map(key => key.slice('announcement-deleted:'.length)), deletedCount: rows.size });
    }
    const removal = /^\/api\/announcements\/([^/]+)$/.exec(url.pathname);
    if (removal && method === 'PUT') {
      if (!hasAccountPermission(user, 'messages')) fail('Your account cannot edit messages.', 403);
      const id = removal[1]; if (!identifier(id)) fail('Choose a valid announcement.');
      const key = 'announcement:' + id, old = await storage.get(key);
      if (!old || old.deletedAt) fail('That announcement was not found.', 404);
      const body = await this.body(request, old.authorId === 'shul-sms-import' ? 128000 : 24000);
      if (typeof body.operationId !== 'string' || !identifier(body.operationId)) fail('Reload the announcement editor and try again.');
      let text; try { text = calendarAnnouncementText(body.text, old.authorId === 'shul-sms-import' ? 16000 : 4000); } catch (error) { fail(error.message); }
      let addedAt; try { addedAt = body.addedAt === undefined ? calendarAnnouncementDate(old) : calendarAnnouncementAddedAt(body.addedAt); } catch (error) { fail(error.message); }
      if (old.lastEditId === body.operationId) {
        if (old.updatedBy !== user.id || old.text !== text || calendarAnnouncementDate(old) !== addedAt) fail('This edit was already saved with different information.', 409);
        return json({ message: calendarAnnouncementView(old), ...await status() });
      }
      if (body.revision !== (old.revision || 1)) fail('This announcement changed. Cancel and reopen Edit before saving.', 409);
      if (text === old.text && addedAt === calendarAnnouncementDate(old)) return json({ message: calendarAnnouncementView(old), ...await status() });
      await this.limited(request, 'announcement-write', 60);
      const now = new Date().toISOString(), editSequence = (await storage.get('announcement-edit-count') || 0) + 1;
      const message = { ...old, text, addedAt, authorName: 'Shul', revision: (old.revision || 1) + 1, updatedAt: now, updatedBy: user.id, lastEditId: body.operationId };
      await storage.transaction(async transaction => {
        await transaction.delete(announcementDateKey(old));
        await transaction.put({ [key]: message, [announcementDateKey(message)]: id, 'announcement-edit-count': editSequence,
          ['announcement-edit-order:' + String(editSequence).padStart(16, '0')]: id, ...activityFields(['announcementsEdited'], now) });
        if (messageImportsEnabled(this.env)) await syncSimchaMessage(transaction, message, now);
      });
      return json({ message: calendarAnnouncementView(message), ...await status() });
    }
    if (removal && method === 'DELETE') {
      if (!hasAccountPermission(user, 'messages')) fail('Your account cannot delete messages.', 403);
      const id = removal[1]; if (!identifier(id)) fail('Choose a valid announcement.');
      const key = 'announcement:' + id, message = await storage.get(key);
      if (!message) fail('That announcement was not found.', 404);
      if (!message.deletedAt) {
        await this.limited(request, 'announcement-write', 60);
        const deletion = { id, sequence: message.sequence, deletedAt: new Date().toISOString(), deletedBy: user.id };
        await storage.transaction(async transaction => {
          await transaction.put({ [key]: { ...message, ...deletion }, ['announcement-deleted:' + id]: deletion, ...activityFields(['announcementsDeleted'], deletion.deletedAt) });
          await transaction.delete('announcement-order:' + String(message.sequence).padStart(16, '0'));
          await transaction.delete(announcementDateKey(message));
        });
      }
      return json({ removed: true, id, ...await status() });
    }
    if (url.pathname === '/api/announcements/read' && method === 'POST') {
      const body = await this.body(request);
      if (!Array.isArray(body.ids) || body.ids.length > 100 || body.ids.some(id => typeof id !== 'string' || !identifier(id))) fail('Choose valid announcements to mark as read.');
      const ids = [...new Set(body.ids)], messages = ids.length ? await storage.get(ids.map(id => 'announcement:' + id)) : new Map();
      if (ids.some(id => !messages.has('announcement:' + id))) fail('An announcement was not found.', 404);
      if (ids.length) await storage.put(Object.fromEntries(ids.map(id => ['announcement-read:' + user.id + ':' + id, messages.get('announcement:' + id).sequence])));
      return json(await status());
    }
    if (url.pathname !== '/api/announcements') return json({ error: 'Announcement page not found.' }, 404);
    if (method === 'POST') {
      if (!hasAccountPermission(user, 'messages')) fail('Your account cannot send messages.', 403);
      const body = await this.body(request);
      if (typeof body.id !== 'string' || !identifier(body.id)) fail('Reload the announcement form and try again.');
      let text; try { text = calendarAnnouncementText(body.text); } catch (error) { fail(error.message); }
      let addedAt; try { addedAt = body.addedAt === undefined ? null : calendarAnnouncementAddedAt(body.addedAt); } catch (error) { fail(error.message); }
      const key = 'announcement:' + body.id, old = await storage.get(key);
      if (old) {
        if (old.deletedAt) fail('This announcement was deleted. Create a new post to share a new update.', 409);
        if (old.authorId !== user.id || old.text !== text || addedAt && calendarAnnouncementDate(old) !== addedAt) fail('This announcement was already posted with different information. Refresh the feed.', 409);
        return json({ message: calendarAnnouncementView(old), ...await status() });
      }
      await this.limited(request, 'announcement-write', 60);
      const sequence = (await storage.get('announcement-count') || 0) + 1;
      const message = { id: body.id, sequence, text, authorId: user.id, authorName: 'Shul', revision: 1, createdAt: new Date().toISOString(), ...(addedAt ? { addedAt } : {}) };
      await storage.transaction(async transaction => {
        await transaction.put({ [key]: message, ['announcement-order:' + String(sequence).padStart(16, '0')]: body.id,
        [announcementDateKey(message)]: body.id,
        ['announcement-read:' + user.id + ':' + body.id]: sequence, 'announcement-count': sequence, ...activityFields(['announcementsPosted'], message.createdAt),
        ...await this.messageAlertEntry(transaction, message) });
        if (messageImportsEnabled(this.env)) await syncSimchaMessage(transaction, message);
      });
      return json({ message: calendarAnnouncementView(message), ...await status() }, 201);
    }
    if (method === 'GET') {
      const before = url.searchParams.get('before');
      if (before !== null && (!/^[1-9]\d*$/.test(before) || !Number.isSafeInteger(Number(before)))) fail('Choose a valid announcement page.');
      let cursor = url.searchParams.get('cursor');
      if (cursor !== null && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z:\d{16}$/.test(cursor)) fail('Choose a valid announcement page.');
      if (before !== null && cursor === null) {
        const id = await storage.get('announcement-order:' + before.padStart(16, '0'));
        const previous = id && await storage.get('announcement:' + id);
        if (!previous) fail('This announcement page changed. Reload the feed.', 409);
        cursor = announcementDateKey(previous).slice(announcementDatePrefix.length);
      }
      const rows = historySince && cursor && cursor < historySince ? new Map() : await storage.list({ prefix: announcementDatePrefix, reverse: true, limit: 31,
        ...(historySince ? { start: announcementDatePrefix + historySince } : {}), ...(cursor ? { end: announcementDatePrefix + cursor } : {}) });
      const ids = [...rows.values()].slice(0, 30), records = ids.length ? await storage.get(ids.map(id => 'announcement:' + id)) : new Map();
      const read = await storage.list({ prefix: 'announcement-read:' + user.id + ':' });
      const messages = ids.map(id => ({ ...calendarAnnouncementView(records.get('announcement:' + id)), read: read.has('announcement-read:' + user.id + ':' + id) }));
      return json({ messages, nextBefore: rows.size > 30 ? messages.at(-1).sequence : null,
        nextCursor: rows.size > 30 ? [...rows.keys()][29].slice(announcementDatePrefix.length) : null, ...await status() });
    }
    return json({ error: 'Announcement page not found.' }, 404);
  }
  async fetch(request) {
    return this.ctx.blockConcurrencyWhile(async () => {
      try { return await this.route(request); }
      catch (error) { return json({ error: error.status ? error.message : 'The calendar request could not be completed.' }, error.status || 500); }
    });
  }
  async messageAlertEntry(storage, message, imported = false) {
    const cutoff = midnight(shiftDate(civilDate(Date.now()), 1 - CALENDAR_ANNOUNCEMENT_HISTORY_DAYS));
    if (!this.reminderKeys || Date.parse(calendarAnnouncementDate(message)) < cutoff) return {};
    await scheduleCalendarAlarm(storage, Date.now() + 1000);
    return queueCalendarMessageAlert(message, imported ? Date.parse(message.createdAt) : Date.now());
  }
  emailConnectionView(record) {
    const { keyHash, ...value } = record || { enabled: false, revision: 0, importedCount: 0, reviewCount: 0 };
    return { ...value, mailbox: LC_TEXT_MAILBOX, sender: 'Lc Text (848) 356-4187' };
  }
  smsConnectionView(record) {
    const { keyHash, ...value } = record || { enabled: false, revision: 0, importedCount: 0 };
    return value;
  }
  async manageSms(request, url) {
    const storage = this.ctx.storage, config = await storage.get('config:sms-import');
    if (request.method === 'GET') return json({ connection: this.smsConnectionView(config) });
    if (!['POST', 'DELETE'].includes(request.method)) return json({ error: 'SMS connection page not found.' }, 404);
    const body = await this.body(request);
    if (body.revision !== (config?.revision || 0)) fail('This connection changed. Refresh before changing it.', 409);
    await this.limited(request, 'sms-inbox-setup', 30);
    const token = request.method === 'POST' ? random() : '';
    const next = { ...config, enabled: !!token, keyHash: token ? await hash(token) : '', revision: (config?.revision || 0) + 1,
      importedCount: config?.importedCount || 0, ...(token ? { configuredAt: new Date().toISOString(), lastCheckedAt: null } : {}) };
    await storage.put('config:sms-import', next);
    return json({ connection: this.smsConnectionView(next), ...(token ? { key: token, endpoint: url.origin } : {}) });
  }
  async receiveSms(request) {
    const storage = this.ctx.storage, config = await storage.get('config:sms-import');
    const key = request.headers.get('X-Calendar-SMS-Key') || '';
    if (!config?.enabled || !/^[a-f0-9]{64}$/.test(key) || !equal(await hash(key), config.keyHash)) fail('This SMS connection is not active.', 401);
    const body = await this.body(request, 128000), now = new Date().toISOString();
    if (body.check === true) {
      await storage.put('config:sms-import', { ...config, lastCheckedAt: now });
      return json({ accepted: true, ready: true });
    }
    if (typeof body.id !== 'string' || !identifier(body.id) || typeof body.text !== 'string' || !body.text.trim() || body.text.length > 16000 || body.text.includes('\u0000') || typeof body.receivedAt !== 'string' || !Number.isFinite(Date.parse(body.receivedAt)) || Date.parse(body.receivedAt) < 0 || Date.parse(body.receivedAt) > Date.now() + 300000) fail('The SMS information is invalid.');
    const digest = await hash('shul-sms:' + body.id), receiptKey = 'sms-receipt:' + digest;
    const bodyHash = await hash(body.text), previous = await storage.get(receiptKey);
    if (previous) {
      if (previous.bodyHash !== bodyHash) fail('This SMS was already received with different original text.', 409);
      return json({ accepted: true, posted: true, duplicate: true, announcementId: previous.announcementId });
    }
    await this.limited(request, 'sms-inbox', 1000);
    const id = 'shul-sms-' + digest, sequence = (await storage.get('announcement-count') || 0) + 1;
    const message = { id, sequence, text: body.text, authorId: 'shul-sms-import', authorName: 'Shul', revision: 1, createdAt: new Date(body.receivedAt).toISOString() };
    await storage.transaction(async transaction => {
      await transaction.put({ ['announcement:' + id]: message, ['announcement-order:' + String(sequence).padStart(16, '0')]: id,
        [announcementDateKey(message)]: id,
        'announcement-count': sequence, [receiptKey]: { bodyHash, announcementId: id, receivedAt: now },
        'config:sms-import': { ...config, importedCount: (config.importedCount || 0) + 1, lastCheckedAt: now, lastImportedAt: now },
        ...activityFields(['announcementsPosted'], now), ...await this.messageAlertEntry(transaction, message, true) });
      if (messageImportsEnabled(this.env)) await syncSimchaMessage(transaction, message, now);
    });
    return json({ accepted: true, posted: true, duplicate: false, announcementId: id }, 201);
  }
  async saveImportedEmail(receipt, text, config) {
    const storage = this.ctx.storage, id = 'lc-text-' + receipt.digest;
    const sequence = (await storage.get('announcement-count') || 0) + 1, now = new Date().toISOString();
    const message = { id, sequence, text, authorId: 'lc-text-import', authorName: 'Shul', revision: 1, createdAt: receipt.receivedAt };
    const next = { ...config, importedCount: (config.importedCount || 0) + 1, reviewCount: Math.max(0, (config.reviewCount || 0) - (receipt.status === 'review' ? 1 : 0)), lastImportedAt: now };
    await storage.transaction(async transaction => {
      await transaction.put({ ['announcement:' + id]: message, ['announcement-order:' + String(sequence).padStart(16, '0')]: id,
        [announcementDateKey(message)]: id,
        'announcement-count': sequence, ['lc-receipt:' + receipt.digest]: { digest: receipt.digest, receivedAt: receipt.receivedAt, status: 'posted', announcementId: id },
        'config:email-import': next, ...activityFields(['announcementsPosted'], now), ...await this.messageAlertEntry(transaction, message, true) });
      if (messageImportsEnabled(this.env)) await syncSimchaMessage(transaction, message, now);
      await transaction.delete('lc-review:' + receipt.digest);
    });
    return { accepted: true, posted: true };
  }
  async receiveEmail(request) {
    const storage = this.ctx.storage, config = await storage.get('config:email-import');
    const key = request.headers.get('X-Calendar-Inbox-Key') || '';
    if (!config?.enabled || !/^[a-f0-9]{64}$/.test(key) || !equal(await hash(key), config.keyHash)) fail('This inbox connection is not active.', 401);
    await this.limited(request, 'lc-inbox', 1000);
    const body = await this.body(request, 128000);
    if (body.mailbox !== LC_TEXT_MAILBOX) fail('This is not the connected mailbox.', 403);
    const checked = { ...config, lastCheckedAt: new Date().toISOString(), catchingUp: body.catchingUp === true };
    if (body.heartbeat === true) { await storage.put('config:email-import', checked); return json({ accepted: true }); }
    const input = body.message;
    if (!isLcTextSource(input)) return json({ accepted: true, ignored: true });
    if (!/^[a-f0-9]{8,100}$/.test(input.sourceId || '') || typeof input.receivedAt !== 'string' || !Number.isFinite(Date.parse(input.receivedAt)) || Date.parse(input.receivedAt) < 0 || Date.parse(input.receivedAt) > Date.now() + 300000 || typeof input.text !== 'string' || input.text.length > 20000) fail('The source email information is invalid.');
    const digest = await hash(LC_TEXT_MAILBOX + ':' + input.sourceId), old = await storage.get('lc-receipt:' + digest);
    if (old) return json({ accepted: true, duplicate: true, needsReview: old.status === 'review' });
    const receipt = { digest, receivedAt: new Date(input.receivedAt).toISOString() };
    let text;
    try { text = lcTextWording(input); }
    catch (error) {
      if ((config.reviewCount || 0) >= 1000) fail('Review the waiting LC Text messages before importing more.', 409);
      await storage.put({ ['lc-receipt:' + digest]: { ...receipt, status: 'review' }, ['lc-review:' + digest]: { ...receipt, reason: error.message, text: input.text, sourceId: input.sourceId },
        'config:email-import': { ...checked, catchingUp: config.catchingUp, reviewCount: (config.reviewCount || 0) + 1 } });
      return json({ accepted: true, needsReview: true });
    }
    return json(await this.saveImportedEmail(receipt, text, { ...checked, catchingUp: config.catchingUp }));
  }
  async manageEmail(request, url) {
    const storage = this.ctx.storage, method = request.method, config = await storage.get('config:email-import');
    if (url.pathname === '/api/email-import' && method === 'GET') return json({ connection: this.emailConnectionView(config) });
    if (url.pathname === '/api/email-import' && ['POST', 'DELETE'].includes(method)) {
      const body = await this.body(request);
      if (body.revision !== (config?.revision || 0)) fail('This connection changed. Refresh before changing it.', 409);
      await this.limited(request, 'lc-inbox-setup', 30);
      const token = method === 'POST' ? random() : '';
      const next = { ...config, enabled: method === 'POST', revision: (config?.revision || 0) + 1, keyHash: token ? await hash(token) : '',
        ...(token ? { configuredAt: new Date().toISOString(), lastCheckedAt: null, catchingUp: false } : {}), importedCount: config?.importedCount || 0, reviewCount: config?.reviewCount || 0 };
      if (method === 'POST' && typeof body.includeExisting !== 'boolean') fail('Choose whether to include earlier messages.');
      await storage.put('config:email-import', next);
      return json({ connection: this.emailConnectionView(next), ...(token ? { script: lcTextCalendarScript({ endpoint: url.origin, token, includeExisting: body.includeExisting }) } : {}) });
    }
    if (url.pathname === '/api/email-import/review' && method === 'GET') {
      const after = url.searchParams.get('after');
      if (after !== null && !/^[a-f0-9]{64}$/.test(after)) fail('Choose a valid review page.');
      const rows = [...await storage.list({ prefix: 'lc-review:', limit: 21, ...(after ? { startAfter: 'lc-review:' + after } : {}) })].slice(0, 21);
      return json({ messages: rows.slice(0, 20).map(([, row]) => row), nextAfter: rows.length > 20 ? rows[19][1].digest : null });
    }
    const review = /^\/api\/email-import\/review\/([a-f0-9]{64})$/.exec(url.pathname);
    if (review && method === 'POST') {
      const body = await this.body(request), key = 'lc-review:' + review[1], receipt = await storage.get('lc-receipt:' + review[1]);
      if (!['post', 'skip'].includes(body.action)) fail('Choose Post or Skip.');
      if (!receipt) fail('This message was not found.', 404);
      if (receipt.status !== 'review') return json({ accepted: true, resolved: true });
      await this.limited(request, 'lc-inbox-review', 120);
      if (body.action === 'post') {
        let text; try { text = calendarAnnouncementText(body.text); } catch (error) { fail(error.message); }
        return json(await this.saveImportedEmail(receipt, text, config));
      }
      await storage.transaction(async transaction => {
        await transaction.put({ ['lc-receipt:' + review[1]]: { ...receipt, status: 'skipped' }, 'config:email-import': { ...config, reviewCount: Math.max(0, (config.reviewCount || 0) - 1) } });
        await transaction.delete(key);
      });
      return json({ accepted: true, skipped: true });
    }
    return json({ error: 'Inbox page not found.' }, 404);
  }
  async route(request) {
    const url = new URL(request.url), path = url.pathname, method = request.method;
    const previewLecture = /^\/api\/lectures\/preview-media\/([a-f0-9-]{36})\/([A-Za-z0-9_-]{10,120})$/.exec(path);
    if (previewLecture && ['GET','HEAD'].includes(method)) return this.lecturePreview(request,previewLecture);
    if (path === '/api/google-calendar/callback' && method === 'GET') return this.googleTask(()=>googleCallback(this.ctx.storage,this.env,url));
    if (MESSAGE_FEED_PATHS.includes(path)) return readMessageFeed(this.ctx.storage, request, url);
    if (FORWARDED_MESSAGE_PATHS.includes(path)) return readForwardedMessages(this.ctx.storage, request, url);
    if (path === '/api/feedback' && method === 'POST') {
      const body = feedbackSubmission(await this.body(request, 24000));
      if (await this.ctx.storage.get('feedback:' + body.id) || await this.ctx.storage.get('feedback-deleted:' + body.id)) return json({ received: true });
      await this.limited(request, 'site-feedback', 5);
      let account = null;
      if (request.headers.has('Authorization')) {
        try { account = await this.signedIn(request); } catch (error) { if (error.status !== 401) throw error; }
      }
      await saveFeedback(this.ctx.storage, body, undefined, account);
      return json({ received: true }, 201);
    }
    if (path === '/api/lectures/listening' && method === 'POST') {
      const body = listeningSubmission(await this.body(request,24000));
      let actor = null;
      if (request.headers.has('Authorization')) {
        try { actor = await this.signedIn(request); } catch (error) { if (error.status !== 401) throw error; }
      }
      if (actor && await statisticsAccountExcluded(actor,this.statisticsExtraHashes)) return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
      if (!this.env.LECTURES) fail('Lecture statistics are being set up.',503);
      await this.limited(request,'lecture-listening',1800);
      const kind = actor ? 'account' : body.browser ? 'browser' : '';
      const listener = kind ? kind + ':' + await hash((await this.ctx.storage.get('config:lecture-listener-key')) + '/lectures/' + kind + '/' + (actor?.id || body.browser)) : '';
      delete body.browser;
      return this.env.LECTURES.get(this.env.LECTURES.idFromName('lakewood-commons')).fetch(new Request('https://lectures.internal/api/lectures/listening',{method:'POST',headers:{'Content-Type':'application/json','X-Lecture-Tracking':'1',...(listener ? {'X-Lecture-Listener':listener} : {})},body:JSON.stringify(body)}));
    }
    if (path === '/api/print-request' && method === 'POST') {
      const body = await this.body(request, 512);
      if (!validPrintRequest(body)) fail('Choose a supported print page and request ID.');
      let actor = null;
      if (request.headers.has('Authorization')) {
        try { actor = await this.signedIn(request); } catch (error) { if (error.status !== 401) throw error; }
      }
      if (actor && await statisticsAccountExcluded(actor, this.statisticsExtraHashes)) return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
      if (await this.ctx.storage.get('print-receipt:' + body.id)) return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
      await this.limited(request, 'print-request', 120);
      await recordPrintRequest(this.ctx.storage, body);
      return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
    }
    if (path === '/api/phone-book/recipient' && method === 'GET') return json(await phoneBookRecipient(this.ctx.storage));
    if (path === '/api/info' && method === 'GET' && url.searchParams.has('office-demo-release')) {
      return json({officeDemo:!!this.env.OFFICE_DEMO});
    }
    // Only release checks contact the private ledger. Normal site startup
    // and account actions remain independent of billing availability.
    if (path === '/api/info' && method === 'GET' && url.searchParams.has('billing-release')) {
      const ready = this.env.BOOKS && await this.env.BOOKS.getByName('lakewood-commons').ready().catch(() => false);
      return json({billingReady: ready === true, billingGroups: ready === true});
    }
    if (path === '/api/info' && method === 'GET') return json({ accountEmailChecks: 1, phoneBook: true, phoneBookBrowse: true, phoneBookContactRemovalVersion: (await this.ctx.storage.get(PHONE_BOOK_CONTACT_REMOVAL))?.version || 0, phoneBookPhaseVersion: (await this.ctx.storage.get(PHONE_BOOK_PHASE_ASSIGNMENT))?.version || 0, phoneBookSeedReady: !phoneBookSeed || !!await this.ctx.storage.get('phone-book:meta'), ready: !!await this.ctx.storage.get('config:owner'), private: true, accounts: true, accountPermissions: true, lectureLibrary: !!this.env.LECTURES, lectureCovers: !!this.env.LECTURES, lectureArtwork: this.env.LECTURES ? 1 : 0, lectureMovePublication: this.env.LECTURES ? 1 : 0, lectureStatistics: !!this.env.LECTURES, lectureListeners: !!this.env.LECTURES, lectureTrimming: !!this.env.LECTURES, calendarEnabled: this.env.CALENDAR_EVENTS_ENABLED !== 'false', messagesPage: true, googleCalendar: this.env.CALENDAR_EVENTS_ENABLED !== 'false' && this.env.GOOGLE_CALENDAR_ENABLED !== 'false', announcements: true, announcementDeletion: true, announcementEditing: true, announcementDateEditing: true, announcementHistoryDays: CALENDAR_ANNOUNCEMENT_HISTORY_DAYS, loginHistory: true, selfRegistration: true, activityStatistics: true, audienceStatistics: true, printStatistics: true, siteFeedback: true, siteFeedbackAccounts: true, siteFeedbackDeletion: true, siteFeedbackSummary: true, customCategories: true, optionalEventTimes: true, eventVisibility: true, eventAudienceDetails: true, emailImport: true, smsImport: true, simchaImport: messageImportsEnabled(this.env), messageEventCleanupComplete: !!(await this.ctx.storage.get('config:message-event-removal-v1'))?.complete, simchaWordingVersion: 1, messageFeeds: true, forwardedMessages: true, phoneReminders: !!this.reminderKeys, reminderSchedules: !!this.reminderKeys && simchaRemindersEnabled(this.env), phoneReminderTest: !!this.reminderKeys, messageAlerts: !!this.reminderKeys });
    if (path === '/api/email-import/receive' && method === 'POST') return this.receiveEmail(request);
    if (path === '/api/sms-import/receive' && method === 'POST') return this.receiveSms(request);
    if (path === '/api/register' && method === 'POST') {
      if (!await this.ctx.storage.get('config:owner')) fail('The calendar owner must finish setup before registration opens.', 409);
      await this.limited(request, 'register');
      const body = await this.body(request), {address,domain} = newAccountEmail(body.email), displayName = name(body.name);
      const users = [...(await this.ctx.storage.list({ prefix: 'user:' })).values()];
      if (users.some(user => user.email === address)) fail('An account already uses this email. Sign in or contact the calendar admin.', 409);
      if (users.filter(user => user.active && user.role === 'viewer').length >= 2000) fail('Calendar registration is full. Contact the calendar admin.', 409);
      const salt = random(), password = await passwordHash(body.password, salt), id = crypto.randomUUID();
      await requireMailDomain(domain);
      const viewer = { id, email: address, name: displayName, password, salt, role: 'viewer', active: true, version: 1 };
      await this.ctx.storage.put('user:' + id, viewer);
      return json(await this.session(viewer, 'account-created'), 201);
    }
    if (path === '/api/setup' && method === 'POST') {
      await this.limited(request, 'setup', 5);
      const body = await this.body(request);
      if (!this.env.BOOTSTRAP_SHA256 || !equal(await hash(String(body.setupToken || '')), this.env.BOOTSTRAP_SHA256)) fail('That setup link is invalid.', 401);
      if (await this.ctx.storage.get('config:owner')) fail('The main admin account is already set up.', 409);
      const {address,domain} = newAccountEmail(body.email), displayName = name(body.name), salt = random();
      const password = await passwordHash(body.password, salt), id = crypto.randomUUID();
      await requireMailDomain(domain);
      const owner = { id, email: address, name: displayName, password, salt, role: 'owner', active: true, version: 1 };
      await this.ctx.storage.put({ ['user:' + id]: owner, 'config:owner': id });
      return json(await this.session(owner, 'account-created'), 201);
    }
    if (path === '/api/session' && method === 'POST') {
      await this.limited(request, 'signin');
      const body = await this.body(request), address = email(body.email);
      const users = await this.ctx.storage.list({ prefix: 'user:' });
      const user = [...users.values()].find(value => value.email === address && value.active);
      const candidate = await passwordHash(body.password, user?.salt || 'unavailable-calendar-account');
      if (!user?.password || !equal(candidate, user.password)) fail('The email or password did not match.', 401);
      return json(await this.session(user));
    }
    if (path === '/api/invitations/claim' && method === 'POST') {
      await this.limited(request, 'claim');
      const body = await this.body(request), key = 'invite:' + await hash(String(body.token || ''));
      const invite = await this.ctx.storage.get(key), user = invite && await this.ctx.storage.get('user:' + invite.userId);
      if (!user?.active || invite.expires <= Date.now() || invite.version !== user.version) fail('That invitation has expired or was removed.', 401);
      const salt = random(), password = await passwordHash(body.password, salt);
      const next = { ...user, password, salt, version: user.version + 1 };
      await this.ctx.storage.put('user:' + user.id, next); await this.ctx.storage.delete(key);
      return json(await this.session(next, 'invitation-claimed'));
    }
    const user = await this.signedIn(request, path === '/api/feedback' || path.startsWith('/api/feedback/') || path.startsWith('/api/access') || path === '/api/message-feeds' || path.startsWith('/api/message-feeds/') || path === '/api/activity' || path === '/api/print-statistics' || path === '/api/lectures/statistics' || path === '/api/sms-import' || path === '/api/email-import' || path.startsWith('/api/email-import/'));
    if (path.startsWith('/api/office-demo/')) return this.officeDemoRequest(request,user,path.slice('/api/office-demo/'.length));
    if (path.startsWith('/api/billing/')) return this.billingRequest(request,user,path.slice('/api/billing/'.length));
    if (path === '/api/phone-book') {
      if (!hasAccountPermission(user,'phoneBook')) fail('Your account does not have access to the phone book.',403);
      if (method === 'GET') return json(await readPhoneBook(this.ctx.storage,url.searchParams));
      if (method === 'PUT') {
        if (user.role !== 'owner') fail('Only the shul administrator can replace the phone book.',403);
        return json(await replacePhoneBook(this.ctx.storage,await this.body(request,1500000)));
      }
      fail('Use a phone book search or replacement.',405);
    }
    if (path === '/api/lectures/statistics' && method === 'GET') {
      if (!this.env.LECTURES) fail('Lecture statistics are being set up.',503);
      const forwarded = new URL(request.url);
      return this.env.LECTURES.get(this.env.LECTURES.idFromName('lakewood-commons')).fetch(new Request(forwarded,{headers:{'X-Lecture-Owner':'1'}}));
    }
    if (path === '/api/lectures/preview-ticket' && method === 'POST') {
      if (!hasAccountPermission(user,'lectures')) fail('Your account cannot preview drafts.',403);
      await this.limited(request,'lecture-preview:' + user.id,120);
      const body = await this.body(request,512);
      if (!/^[a-f0-9-]{36}$/.test(body.album || '') || !/^[A-Za-z0-9_-]{10,120}$/.test(body.track || '')) fail('Choose a recording.');
      const sessionHash = await hash(request.headers.get('Authorization').slice(7));
      const session = await this.ctx.storage.get('session:' + sessionHash), token = random();
      const expires = Math.min(session.expires,Date.now() + 2 * 3600000);
      const old = await this.ctx.storage.list({ prefix:'lecture-preview:' });
      const expired = [...old].filter(([,v]) => v.expires <= Date.now()).map(([key]) => key); if (expired.length) await this.ctx.storage.delete(expired);
      if (old.size - expired.length >= 500) fail('Too many active previews. Try again later.',429);
      await this.ctx.storage.put('lecture-preview:' + await hash(token),{ album:body.album,track:body.track,sessionHash,expires });
      return json({ path:'/api/lectures/preview-media/' + body.album + '/' + body.track + '?ticket=' + token,expires });
    }
    if (path === '/api/lectures/manage' || path.startsWith('/api/lectures/manage/')) return this.lectureRequest(request,user);
    if (this.env.CALENDAR_EVENTS_ENABLED === 'false' && (path === '/api/events' || path.startsWith('/api/events/') || path === '/api/simcha-import' || path.startsWith('/api/simcha-import/'))) fail('The calendar is paused. Shul Messages is still available.', 503);
    if (path === '/api/google-calendar' || path.startsWith('/api/google-calendar/')) {
      if (method !== 'GET') await this.limited(request,'google-calendar:'+user.id,30);
      const body = method === 'GET' ? {} : await this.body(request,4096);
      return this.googleTask(()=>manageGoogle(this.ctx.storage,this.env,request,user,body));
    }
    if (path === '/api/forwarded-messages') return readForwardedMessages(this.ctx.storage, request, url, user);
    if (path === '/api/message-connections' || path.startsWith('/api/message-connections/')) {
      if (method === 'POST') await this.limited(request, 'message-connection:' + user.id, 20);
      return manageMessageConnections(this.ctx.storage, request, url, user, request => this.body(request, 1024));
    }
    if (path === '/api/message-feeds' || path.startsWith('/api/message-feeds/')) return manageMessageFeeds(this.ctx.storage, request, url, request => this.body(request));
    if (path === '/api/sms-import') return this.manageSms(request, url);
    if (path === '/api/email-import' || path.startsWith('/api/email-import/')) return this.manageEmail(request, url);
    if (path === '/api/activity' && method === 'GET') return this.activityReport(url);
    if (path === '/api/feedback' && method === 'GET') return json(await feedbackInbox(this.ctx.storage, url.searchParams.get('before')));
    if (path === '/api/feedback/summary' && method === 'GET') return json(await feedbackSummary(this.ctx.storage));
    const feedbackRead = /^\/api\/feedback\/([a-f0-9-]+)$/.exec(path);
    if (feedbackRead && method === 'PUT') return json({ message: await markFeedback(this.ctx.storage, feedbackRead[1], await this.body(request, 128)) });
    if (feedbackRead && method === 'DELETE') return json(await deleteFeedback(this.ctx.storage, feedbackRead[1]));
    if (path === '/api/print-statistics' && method === 'GET') {
      let range; try { range = requestedRange(url.searchParams); } catch (error) { fail(error.message); }
      return json(await printStatisticsReport(this.ctx.storage, range));
    }
    if ((path === '/api/access/activity' || path.startsWith('/api/access/activity/')) && method === 'GET') return this.loginActivity(url);
    if (path === '/api/announcements' || path.startsWith('/api/announcements/')) return this.announcements(request, user, url);
    if (path === '/api/phone-reminders' || path.startsWith('/api/phone-reminders/')) return this.phoneReminders(request, user, path);
    if (path === '/api/session' && method === 'GET') return json(await this.sessionInfo(user));
    if (path === '/api/presence' && method === 'POST') return this.recordPresence(request, user);
    const toolAccess = /^\/api\/tools\/(seating|yahrzeits|tv|tvView|lectures)$/.exec(path);
    if (toolAccess && method === 'GET') {
      const tool = toolAccess[1];
      if (!hasAccountPermission(user, tool)) fail('Your account does not have access to this tool.', 403);
      const session = await this.ctx.storage.get('session:' + await hash(request.headers.get('Authorization').slice(7)));
      return json({ id: user.id, name: user.name, email: user.email, owner: user.role === 'owner', expires: session.expires, tool });
    }
    if (path === '/api/session' && method === 'DELETE') {
      await this.ctx.storage.delete('session:' + await hash(request.headers.get('Authorization').slice(7)));
      return json({ signedOut: true });
    }
    if (path === '/api/access' && method === 'GET') return json({ users: [...(await this.ctx.storage.list({ prefix: 'user:' })).values()].filter(value => value.active).map(userView) });
    if (path === '/api/access' && method === 'POST') {
      const body = await this.body(request), {address,domain} = newAccountEmail(body.email), displayName = name(body.name);
      const users = [...(await this.ctx.storage.list({ prefix: 'user:' })).values()];
      if (users.some(value => value.active && value.email === address)) fail('That email already has calendar access.', 409);
      const permissions = body.permissions === undefined ? undefined : validatedAccountPermissions(body.permissions);
      if (permissions?.billing) await this.requireBillingGrantVerification(request);
      if (users.filter(value => value.active).length >= 2000) fail('Remove an unused account before adding another.', 409);
      if ((!permissions || permissions.calendar || permissions.messages) && users.filter(value => value.active && value.role !== 'viewer').length >= 20) fail('Remove an unused calendar admin before adding another.', 409);
      await requireMailDomain(domain);
      const editor = { id: crypto.randomUUID(), email: address, name: displayName, role: permissions && !permissions.calendar && !permissions.messages ? 'viewer' : 'editor', ...(permissions ? { permissions } : {}), active: true, version: 1, password: null };
      const token = random();
      await this.ctx.storage.put({ ['user:' + editor.id]: editor, ['invite:' + await hash(token)]: { userId: editor.id, version: editor.version, expires: Date.now() + 7 * 86400000 } });
      return json({ user: userView(editor), token }, 201);
    }
    const permissionChange = /^\/api\/access\/([a-zA-Z0-9_-]+)\/permissions$/.exec(path);
    if (permissionChange && method === 'POST') {
      const body = await this.body(request);
      return this.ctx.storage.transaction(async transaction => {
        const account = await transaction.get('user:' + permissionChange[1]);
        if (!account?.active) fail('That account was not found.', 404);
        if (account.role === 'owner') fail('The main admin always has full access.');
        const permissions = validatedAccountPermissions(body.permissions, accountPermissions(account));
        if (body.revision !== (account.accessRevision || 0)) fail('Access changed on another device. Reload these switches.', 409);
        if (permissions.billing && !hasAccountPermission(account,'billing')) await this.requireBillingGrantVerification(request,transaction);
        if (account.role === 'viewer' && (permissions.calendar || permissions.messages)) {
          const users = await transaction.list({ prefix: 'user:' });
          if ([...users.values()].filter(value => value.active && value.role !== 'viewer').length >= 20) fail('Remove an unused calendar admin before adding another.', 409);
        }
        const next = { ...account, permissions, role: permissions.calendar || permissions.messages ? 'editor' : 'viewer', accessRevision: (account.accessRevision || 0) + 1 };
        await transaction.put('user:' + next.id, next);
        return json({ user: userView(next) });
      });
    }
    const roleChange = /^\/api\/access\/([a-zA-Z0-9_-]+)\/role$/.exec(path);
    if (roleChange && method === 'POST') {
      const body = await this.body(request), account = await this.ctx.storage.get('user:' + roleChange[1]);
      if (!account?.active) fail('That account was not found.', 404);
      if (account.role === 'owner' || !['editor', 'viewer'].includes(body.role)) fail('Choose viewing or calendar editing access.');
      if (!account.password) fail('Finish account setup before changing editing access.');
      if (account.role === body.role) return json({ user: userView(account) });
      if (body.role === 'editor') {
        const users = [...(await this.ctx.storage.list({ prefix: 'user:' })).values()];
        if (users.filter(user => user.active && user.role !== 'viewer').length >= 20) fail('Remove an unused calendar admin before adding another.', 409);
      }
      const next = { ...account, role: body.role, permissions: { ...accountPermissions({ role: body.role }), billing: hasAccountPermission(account,'billing'), officeDemo: hasAccountPermission(account,'officeDemo') }, accessRevision: (account.accessRevision || 0) + 1, version: account.version + 1 };
      await removeMessageConnections(this.ctx.storage, account);
      await this.ctx.storage.put('user:' + next.id, next);
      return json({ user: userView(next) });
    }
    const access = /^\/api\/access\/([a-zA-Z0-9_-]+)$/.exec(path);
    if (access && ['DELETE', 'POST'].includes(method)) {
      const editor = await this.ctx.storage.get('user:' + access[1]);
      if (!editor) fail('That account was not found.', 404);
      if (editor.role === 'owner') fail('The main admin account cannot be removed or reset here.');
      if (method==='POST' && hasAccountPermission(editor,'billing')) await this.requireBillingGrantVerification(request);
      const next = { ...editor, active: method !== 'DELETE', version: editor.version + 1, password: null, salt: null };
      await removeMessageConnections(this.ctx.storage, editor);
      if (method === 'DELETE') { await this.ctx.storage.put('user:' + next.id, next); return json({ removed: true }); }
      const token = random();
      await this.ctx.storage.put({ ['user:' + next.id]: next, ['invite:' + await hash(token)]: { userId: next.id, version: next.version, expires: Date.now() + 7 * 86400000 } });
      return json({ user: userView(next), token });
    }
    if (path === '/api/simcha-import' || path.startsWith('/api/simcha-import/')) {
      if (!messageImportsEnabled(this.env)) fail('Messages do not update the calendar. Add events manually.', 503);
      if (user.role !== 'owner') fail('Only the calendar owner can review automatic simcha events.', 403);
      if (path === '/api/simcha-import' && method === 'GET') {
        const records = [...(await this.ctx.storage.list({prefix:'simcha-source:'})).values()];
        return json({review:records.filter(item=>item.status==='review').slice(0,30),reviewCount:records.filter(item=>item.status==='review').length,added:records.filter(item=>item.status==='added').length,duplicates:records.filter(item=>item.status==='duplicate').length});
      }
      if (path === '/api/simcha-import/scan' && method === 'POST') {
        const body=await this.body(request);
        if(body.after != null && !/^announcement-order:\d{16}$/.test(body.after))fail('Choose a valid scan cursor.');
        const rows=await this.ctx.storage.list({prefix:'announcement-order:',limit:51,...(body.after?{startAfter:body.after}:{})});
        const batch=[...rows].slice(0,50);
        for(const [,id] of batch){
          const message=await this.ctx.storage.get('announcement:'+id);
          if(message&&!message.deletedAt)await this.ctx.storage.transaction(transaction=>syncSimchaMessage(transaction,message));
        }
        return json({processed:batch.length,next:rows.size>50?batch.at(-1)[0]:null});
      }
      const review=/^\/api\/simcha-import\/([a-zA-Z0-9_-]{8,120})$/.exec(path);
      if(review&&method==='POST'){
        const body=await this.body(request);
        const event=await this.ctx.storage.transaction(transaction=>reviewSimchaMessage(transaction,review[1],body.decision,body.event,user.id,body.revision,{operationId:body.operationId,keepReview:body.keepReview===true}));
        return json({event});
      }
      return json({error:'Simcha review page not found.'},404);
    }
    if (path === '/api/events' && method === 'GET') {
      const from = url.searchParams.get('from'), to = url.searchParams.get('to');
      if (!Number.isFinite(calendarSerial(from)) || !Number.isFinite(calendarSerial(to)) || calendarSerial(to) < calendarSerial(from) || calendarSerial(to) - calendarSerial(from) > 62) fail('Choose a calendar month.');
      const events = [...(await this.ctx.storage.list({ prefix: 'event:' })).values()].filter(event => !event.deletedAt && event.date <= to && event.endDate >= from);
      const canSeeAdminEvents = hasAccountPermission(user, 'calendar') && url.searchParams.get('view') !== 'congregation';
      return json({ events: canSeeAdminEvents ? events : events.filter(event => event.visibility !== 'admins').map(({ adminDetails, ...event }) => event) });
    }
    const entry = /^\/api\/events\/([a-zA-Z0-9_-]+)$/.exec(path);
    if (entry && ['PUT', 'DELETE'].includes(method)) {
      if (!hasAccountPermission(user, 'calendar')) fail('Your account cannot manage calendar events.', 403);
      await this.limited(request, 'event-write', 120);
      if (!identifier(entry[1])) fail('That event was not found.', 404);
      // A complete event can include two details fields and the older summary fields.
      const body = await this.body(request, 82000), key = 'event:' + entry[1], old = await this.ctx.storage.get(key);
      const deleted = await this.ctx.storage.get('deleted-event:' + entry[1]);
      if (old && user.role !== 'owner' && old.createdBy !== user.id) fail('Only the main admin can change another editor’s event.', 403);
      if ((old?.revision || 0) !== body.revision || deleted) fail('This event changed in another session. Reload the month before saving.', 409);
      const now = new Date().toISOString();
      if (method === 'DELETE') {
        if (!old) fail('That event was not found.', 404);
        await this.ctx.storage.transaction(async transaction => {
          await transaction.put({ ['deleted-event:' + entry[1]]: { revision: old.revision + 1, deletedAt: now }, ...activityFields(['eventsDeleted'], now) });
          await transaction.delete(key);
        });
        return json({ removed: true });
      }
      if (!old && (await this.ctx.storage.list({ prefix: 'event:', limit: 2000 })).size >= 2000) fail('Remove unused or past events before adding more. This calendar has reached its event limit.', 409);
      const splitDetails = Object.hasOwn(body, 'congregationDetails'), visibility = body.visibility ?? old?.visibility;
      if (!splitDetails && old?.adminDetails && visibility !== old.visibility) fail('Reload the calendar to change who can see this event.', 409);
      let fields;
      try { fields = calendarEvent({ ...body, visibility, adminDetails: splitDetails ? body.adminDetails : old?.adminDetails, reminder: body.reminder ?? old?.reminder }, old); } catch (error) { fail(error.message); }
      if (fields.details === undefined && old?.details !== undefined && ['title', 'location', 'description'].every(key => fields[key] === old[key])) fields.details = old.details;
      if ((!old || old.visibility === 'admins') && fields.visibility === 'everyone' && body.reminder == null && this.reminderKeys && calendarSupportsReminderSchedule(fields.type)) fields.reminder = 'schedule';
      const event = { ...fields, id: entry[1], revision: (old?.revision || 0) + 1,
        createdAt: old?.createdAt || now, createdBy: old?.createdBy || user.id, updatedAt: now, updatedBy: user.id };
      if (event.reminder) {
        const sameSchedule = old?.reminder === event.reminder && old.type === event.type && old.date === event.date;
        event.reminderChangedAt = sameSchedule ? old.reminderChangedAt || 0 : Date.parse(now);
      }
      await this.ctx.storage.transaction(async transaction => {
        const current = await transaction.get(key);
        if ((current?.revision || 0) !== body.revision || await transaction.get('deleted-event:' + entry[1])) fail('This event changed in another session. Reload the month before saving.', 409);
        await transaction.put({ [key]: event, ...activityFields([old ? 'eventsEdited' : 'eventsCreated'], now) });
        if (this.reminderKeys && event.reminder) await scheduleCalendarAlarm(transaction, Date.now() + 1000);
      });
      return json({ event }, old ? 200 : 201);
    }
    return json({ error: 'Calendar page not found.' }, 404);
  }
  async alarm() {
    const now = Date.now(), storage = this.ctx.storage;
    let cleanup = await storage.get('config:calendar-cleanup') || 0;
    if (cleanup <= now) {
      for (const prefix of ['session:', 'attempt:', 'invite:', 'google-state:']) {
        const rows = await storage.list({ prefix });
        const expired = [...rows].filter(([, value]) => (value.expires || value.until) <= now).map(([key]) => key);
        for (let i = 0; i < expired.length; i += 100) await storage.delete(expired.slice(i, i + 100));
      }
      cleanup = now + 86400000;
      await storage.put('config:calendar-cleanup', cleanup);
    }
    const googleNext=await this.googleTask(()=>runGoogleSync(storage,this.env,now));
    if (!this.reminderKeys) { await scheduleCalendarAlarm(storage, Math.min(cleanup,googleNext)); return; }
    const alerts = await runCalendarMessageAlerts(storage, this.reminderKeys, this.env.ALLOWED_ORIGIN, now);
    const next = !simchaRemindersEnabled(this.env) ? Infinity : await runSimchaReminders(storage, this.reminderKeys, this.env.ALLOWED_ORIGIN, Date.now());
    await scheduleCalendarAlarm(storage, Math.min(cleanup, next, alerts, googleNext));
  }
}
