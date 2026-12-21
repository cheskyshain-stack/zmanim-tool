import { DurableObject } from 'cloudflare:workers';
import { DRIVE_ID, driveFolderId, readLectureFolder, streamLectureDrive } from './lecture-drive.js';
import { lectureCover } from './lecture-cover.js';
import { initializeLectureStatistics, listeningSubmission, recordLectureListening, lectureStatisticsReport } from './lecture-statistics.js';
import { requestedRange } from '../traffic-calendar.js';
import { validatedLectureTrim } from '../../js/lecture-trim.js';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const json = (value, status = 200) => Response.json(value, { status, headers:{ 'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer' } });
const title = value => typeof value === 'string' && value.trim() && value.trim().length <= 200 ? value.trim() : fail('Enter a name of up to 200 characters.');
const albumKey = id => 'album:' + id;
const ID = /^[a-f0-9-]{36}$/;
const SYNC_INTERVAL = 15 * 60000;
async function folderAlbumId(id) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('lakewood-commons-lectures/' + id)));
  const hex = [...bytes.slice(0,16)].map(n => n.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}

// A fresh catalog, isolated from calendar/message storage and their delivery alarms.
// Management requests reach this binding only after CommunityCalendar verifies current grants.
export class LectureLibrary extends DurableObject {
  constructor(ctx, env) {
    super(ctx,env); this.ctx = ctx; this.env = env;
    ctx.blockConcurrencyWhile(async () => {
      await initializeLectureStatistics(ctx.storage);
      if (await ctx.storage.get('config')) return;
      let root = ''; try { if (env.LECTURE_DRIVE_ROOT) root = driveFolderId(env.LECTURE_DRIVE_ROOT); } catch { /* Management can connect a corrected source. */ }
      await ctx.storage.put('config', { revision:1, sources:root ? [root] : [], order:[], queue:root ? [root] : [], visited:[], scanning:!!root, error:'', lastScan:null });
      if (root) await ctx.storage.setAlarm(Date.now() + 1000);
    });
  }
  async albums(config) {
    const records = await this.ctx.storage.list({ prefix:'album:' });
    const byId = new Map([...records.values()].map(album => [album.id,album]));
    return [...config.order.map(id => byId.get(id)).filter(Boolean), ...[...byId.values()].filter(a => !config.order.includes(a.id))];
  }
  async scanOne() {
    const storage = this.ctx.storage, config = await storage.get('config');
    if (!config.scanning || !config.queue.length) return;
    const folderId = config.queue[0];
    try {
      const folder = await readLectureFolder(folderId);
      await storage.transaction(async txn => {
        const current = await txn.get('config');
        if (current.queue[0] !== folderId || !current.scanning) return;
        const id = await folderAlbumId(folderId), previous = await txn.get(albumKey(id));
        const originals = new Map(folder.tracks.map(t => [t.id,t]));
        const moved = previous?.movedIds || [];
        const retained = (previous?.tracks || []).map(track => track.sourceFolderId && track.sourceFolderId !== folderId ? track : ({ ...track, missing:!originals.has(track.id), ...(originals.has(track.id) ? { sourceTitle:originals.get(track.id).title } : {}) }));
        const known = new Set(retained.map(t => t.id));
        const added = folder.tracks.filter(t => !known.has(t.id) && !moved.includes(t.id)).map(track => ({ ...track, sourceFolderId:folderId, sourceTitle:track.title, published:previous?.published === true, missing:false }));
        if (previous || added.length) {
          const album = { ...previous, id, title:previous?.title || folder.title, sourceTitle:folder.title, folderId, published:previous?.published || false, revision:(previous?.revision || 0) + 1, tracks:[...retained,...added], movedIds:moved };
          if (new TextEncoder().encode(JSON.stringify(album)).length > 120000) fail('This album is too large. Split its Drive folder into smaller folders.',413);
          await txn.put(albumKey(id),album);
          if (!current.order.includes(id)) current.order.push(id);
        }
        const visited = [...new Set([...current.visited,folderId])];
        const queue = [...new Set([...current.queue.slice(1),...folder.children])].filter(id => !visited.includes(id));
        if (visited.length + queue.length > 200) fail('Connect smaller Drive folders, up to 200 folders per scan.',413);
        await txn.put('config',{ ...current, visited, queue, scanning:!!queue.length, lastScan:new Date().toISOString(), revision:current.revision + 1 });
      });
    } catch (error) {
      await storage.transaction(async txn => {
        const current = await txn.get('config');
        if (current.queue[0] !== folderId) return;
        const queue = current.queue.slice(1);
        await txn.put('config',{ ...current,queue,visited:[...new Set([...current.visited,folderId])],scanning:!!queue.length,error:error.status ? error.message : 'A Drive folder could not be refreshed. Its saved album is unchanged. Try again.',revision:current.revision + 1 });
      });
    }
    const next = await storage.get('config');
    if (next.sources.length) await storage.setAlarm(Date.now() + (next.scanning ? 1500 : SYNC_INTERVAL));
  }
  async alarm() {
    const storage = this.ctx.storage;
    await storage.transaction(async txn => {
      const config = await txn.get('config');
      if (!config.scanning && config.sources.length) await txn.put('config',{ ...config,queue:config.sources,visited:[],scanning:true,error:'',revision:config.revision + 1 });
    });
    await this.scanOne();
  }
  async fetch(request) {
    try { return await this.route(request); }
    catch (error) { return json({ error:error.status ? error.message : 'The lecture library could not complete this request. Try again.' },error.status || 500); }
  }
  async body(request, maxLength = 120000) {
    if (!request.headers.get('Content-Type')?.startsWith('application/json')) fail('Use a JSON request.');
    let text = '', bytes = 0; const reader = request.body?.getReader(); if (!reader) fail('Enter the requested details.');
    const decoder = new TextDecoder();
    while (true) { const {done,value} = await reader.read(); if (done) break; bytes += value.byteLength; if (bytes > maxLength) { await reader.cancel(); fail('This request is too large.',413); } text += decoder.decode(value,{stream:true}); }
    try { const data = JSON.parse(text + decoder.decode()); if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error(); return data; } catch { fail('Enter valid lecture details.'); }
  }
  async route(request) {
    const url = new URL(request.url), path = url.pathname.replace(/^\/api\/lectures/,''), method = request.method, storage = this.ctx.storage;
    const config = await storage.get('config');
    if (path === '/listening' && method === 'POST' && request.headers.get('X-Lecture-Tracking') === '1') {
      const body = listeningSubmission(await this.body(request,24000));
      recordLectureListening(storage,body,await storage.get(albumKey(body.album)),undefined,request.headers.get('X-Lecture-Listener'));
      return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
    }
    if (path === '/statistics' && method === 'GET' && request.headers.get('X-Lecture-Owner') === '1') {
      let range; try { range = requestedRange(url.searchParams); } catch (error) { fail(error.message); }
      return json(await lectureStatisticsReport(storage,range,await this.albums(config),url.searchParams));
    }
    if (path === '/library' && method === 'GET') {
      const albums = (await this.albums(config)).filter(a => a.published).map(album => ({ id:album.id, title:album.title, ...(album.coverVersion ? { cover:'/api/lectures/covers/' + album.id + '/' + album.coverVersion } : {}), tracks:album.tracks.filter(t => t.published && !t.missing).map(track => ({ id:track.id, title:track.title, media:'/api/lectures/media/' + album.id + '/' + track.id, ...(track.trim ? {trim:{start:track.trim.start,end:track.trim.end}} : {}),trimRevision:track.trimRevision || 0 })) })).filter(a => a.tracks.length);
      return json({ lectures:[],albums });
    }
    const publicCover = /^\/covers\/([a-f0-9-]{36})\/([a-f0-9]{64})$/.exec(path);
    const privateCover = /^\/manage\/albums\/([a-f0-9-]{36})\/cover$/.exec(path);
    if ((publicCover || privateCover) && ['GET','HEAD'].includes(method)) {
      if (privateCover && !request.headers.get('X-Lecture-Actor')) fail('Sign in to see this album cover.',401);
      const id = (publicCover || privateCover)[1], album = await storage.get(albumKey(id));
      if (!album?.coverVersion || publicCover && (publicCover[2] !== album.coverVersion || !album.published || !album.tracks.some(t => t.published && !t.missing))) fail('This album cover is unavailable.',404);
      const bytes = await storage.get('cover:' + id); if (!bytes) fail('This album cover is unavailable.',404);
      return new Response(method === 'HEAD' ? null : bytes,{headers:{'Content-Type':album.coverType,'Content-Length':String(bytes.byteLength),'Cache-Control':publicCover ? 'private, max-age=604800, immutable' : 'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'Referrer-Policy':'no-referrer'}});
    }
    const media = /^\/(media|manage\/preview-media)\/([a-f0-9-]{36})\/([A-Za-z0-9_-]{10,120})$/.exec(path);
    if (media && ['GET','HEAD'].includes(method)) {
      if (media[1] !== 'media' && !request.headers.get('X-Lecture-Actor')) fail('Sign in to preview lectures.',401);
      const album = await storage.get(albumKey(media[2])), track = album?.tracks.find(t => t.id === media[3] && !t.missing);
      if (!track || media[1] === 'media' && !(album.published && track.published)) fail('This lecture is unavailable.',404);
      return streamLectureDrive(request,track);
    }
    if (!path.startsWith('/manage') || !request.headers.get('X-Lecture-Actor')) fail('This lecture page could not be found.',404);
    if (path === '/manage' && method === 'GET') return json({ config, albums:await this.albums(config) });
    const trimRoute = /^\/manage\/albums\/([a-f0-9-]{36})\/tracks\/([A-Za-z0-9_-]{10,120})\/trim$/.exec(path);
    if (trimRoute && ['GET','PUT'].includes(method)) {
      const input = method === 'PUT' ? await this.body(request,1024) : null;
      const trim = input ? validatedLectureTrim(input) : null;
      return storage.transaction(async txn => {
        const album = await txn.get(albumKey(trimRoute[1])), track = album?.tracks.find(track => track.id === trimRoute[2]);
        if (!track || track.missing) fail('This recording is unavailable.',404);
        if (input) {
          if (input.revision !== (track.trimRevision || 0)) fail('This trim changed on another device. Your edit is kept. Reload the saved trim before saving.',409);
          track.trimRevision = (track.trimRevision || 0)+1;
          if (trim) track.trim = trim; else delete track.trim;
          if (new TextEncoder().encode(JSON.stringify(album)).length > 120000) fail('This album is too large.',413);
          await txn.put(albumKey(album.id),{...album,revision:album.revision+1});
        }
        return json({trim:track.trim || null,revision:track.trimRevision || 0});
      });
    }
    const body = method === 'GET' ? {} : await this.body(request, method === 'PUT' && /^\/manage\/albums\/[a-f0-9-]{36}$/.test(path) ? 240000 : 120000);
    if (path === '/manage/scan' && method === 'POST') {
      return storage.transaction(async txn => {
        const current = await txn.get('config'), source = body.url ? driveFolderId(body.url) : '';
        const sources = [...new Set([...current.sources,...(source ? [source] : [])])];
        if (!sources.length) fail('Connect a Drive folder first.'); if (sources.length > 20) fail('Connect up to 20 Drive roots.');
        if (current.scanning) fail('A Drive scan is already running.',409);
        const next = { ...current, sources, queue:sources, visited:[], scanning:true, error:'', revision:current.revision + 1 };
        await txn.put('config',next); await txn.setAlarm(Date.now() + 1000); return json({ config:next });
      });
    }
    if (path === '/manage/order' && method === 'PUT') {
      return storage.transaction(async txn => {
        const current = await txn.get('config');
        if (body.revision !== current.revision) fail('The library changed. Refresh before reordering.',409);
        if (!Array.isArray(body.order) || body.order.length !== current.order.length || new Set(body.order).size !== current.order.length || body.order.some(id => !current.order.includes(id))) fail('Include every album in the order.');
        const next = { ...current, order:body.order, revision:current.revision + 1 }; await txn.put('config',next); return json({ config:next });
      });
    }
    if (path === '/manage/albums' && method === 'POST') {
      const name = title(body.title), id = crypto.randomUUID();
      return storage.transaction(async txn => { const current = await txn.get('config'); const album = { id,title:name,published:false,revision:1,tracks:[],movedIds:[] }; await txn.put(albumKey(id),album); await txn.put('config',{ ...current,order:[...current.order,id],revision:current.revision + 1 }); return json({ album },201); });
    }
    const edit = /^\/manage\/albums\/([a-f0-9-]{36})(?:\/(publish|unpublish))?$/.exec(path);
    if (edit && (method === 'PUT' && !edit[2] || method === 'POST' && edit[2])) {
      const coverChanged = !edit[2] && Object.hasOwn(body,'coverData');
      const cover = coverChanged ? await lectureCover(body.coverData) : undefined;
      return storage.transaction(async txn => {
        const album = await txn.get(albumKey(edit[1])); if (!album) fail('This album is unavailable.',404);
        if (body.revision !== album.revision) fail('This album changed. Refresh before saving.',409);
        let next = { ...album,revision:album.revision + 1 };
        if (edit[2]) {
          next.published = edit[2] === 'publish';
          if (next.published) { if (!album.tracks.some(t => !t.missing)) fail('Add a recording before publishing.'); next.tracks = album.tracks.map(t => ({ ...t,published:!t.missing })); }
        } else {
          next.title = title(body.title);
          if (!Array.isArray(body.tracks) || body.tracks.length !== album.tracks.length || new Set(body.tracks.map(t => t.id)).size !== album.tracks.length) fail('Include every recording before saving.');
          const tracks = new Map(album.tracks.map(t => [t.id,t]));
          next.tracks = body.tracks.map(track => { const original = tracks.get(track.id); if (!original || typeof track.published !== 'boolean' || original.missing && track.published && !original.published) fail('Check the selected recordings.'); return { ...original,title:title(track.title),published:track.published }; });
          if (typeof body.published === 'boolean') next.published = body.published;
          if (coverChanged) {
            if (cover) { next.coverVersion = cover.version; next.coverType = cover.type; }
            else { delete next.coverVersion; delete next.coverType; }
          }
        }
        if (new TextEncoder().encode(JSON.stringify(next)).length > 120000) fail('This album is too large.',413);
        if (coverChanged) { if (cover) await txn.put('cover:' + album.id,cover.bytes); else await txn.delete('cover:' + album.id); }
        await txn.put(albumKey(album.id),next); return json({ album:next });
      });
    }
    if (path === '/manage/move' && method === 'POST') {
      return storage.transaction(async txn => {
        if (!ID.test(body.from || '') || !ID.test(body.to || '') || body.from === body.to) fail('Choose a different destination album.');
        const from = await txn.get(albumKey(body.from)), to = await txn.get(albumKey(body.to));
        if (!from || !to) fail('This album is unavailable.',404);
        if (from.revision !== body.fromRevision || to.revision !== body.toRevision) fail('The albums changed. Refresh before moving.',409);
        if (!Array.isArray(body.ids) || !body.ids.length || new Set(body.ids).size !== body.ids.length || body.ids.some(id => !from.tracks.some(t => t.id === id) || to.tracks.some(t => t.id === id))) fail('Choose recordings that are not already in the destination.');
        const chosen = from.tracks.filter(t => body.ids.includes(t.id));
        const nextTo = { ...to,published:to.published || from.published && chosen.some(t => t.published),tracks:[...to.tracks,...chosen],revision:to.revision + 1 };
        if (new TextEncoder().encode(JSON.stringify(nextTo)).length > 120000) fail('The destination album is too large.',413);
        await txn.put(albumKey(from.id),{ ...from,tracks:from.tracks.filter(t => !body.ids.includes(t.id)),movedIds:[...new Set([...(from.movedIds || []),...body.ids])],revision:from.revision + 1 });
        await txn.put(albumKey(to.id),nextTo); return json({ moved:chosen.length });
      });
    }
    fail('This lecture action could not be found.',404);
  }
}
