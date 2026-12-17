// Adapted from the supplied Lecture Flow handoff. Only verified Drive hosts are fetched.
export const DRIVE_ID = /^[A-Za-z0-9_-]{10,120}$/;
export const AUDIO_TYPES = new Map([['mp3','audio/mpeg'],['m4a','audio/mp4'],['mp4','audio/mp4'],['aac','audio/aac'],['wav','audio/wav'],['ogg','audio/ogg'],['opus','audio/ogg'],['flac','audio/flac'],['webm','audio/webm']]);
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
export function driveFolderId(value) {
  try {
    const url = new URL(value), match = /^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]+)\/?$/.exec(url.pathname);
    if (url.origin === 'https://drive.google.com' && !url.username && !url.password && match && DRIVE_ID.test(match[1])) return match[1];
  } catch { /* Report an invalid source below. */ }
  fail('Enter a Google Drive folder link.');
}
export async function driveFetch(url, headers = {}) {
  for (let redirects = 0; redirects < 5; redirects++) {
    const response = await fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(20000) });
    if (![301,302,303,307,308].includes(response.status)) return response;
    const location = response.headers.get('Location'); await response.body?.cancel();
    if (!location) break;
    const next = new URL(location, url);
    if (next.protocol !== 'https:' || next.username || next.password || !(next.hostname === 'drive.google.com' || next.hostname === 'drive.usercontent.google.com' || next.hostname.endsWith('.googleusercontent.com'))) fail('This Drive link requires permission.', 422);
    url = next;
  }
  fail('Google Drive returned too many redirects.', 502);
}
export async function readLectureFolder(id) {
  if (!DRIVE_ID.test(id)) fail('Invalid Drive folder.');
  const response = await driveFetch('https://drive.google.com/embeddedfolderview?id=' + id);
  if (!response.ok || !response.headers.get('Content-Type')?.includes('text/html')) { await response.body?.cancel(); fail('This Drive folder could not be opened. Check its sharing settings.', 422); }
  let active, title = '', count = 0, entries = [];
  const rewriter = new HTMLRewriter()
    .on('head title', { text(chunk) { title += chunk.text; } })
    .on('.flip-entry', { element(element) {
      if (++count > 500) fail('This folder is too large. Connect smaller subfolders.', 413);
      const key = (element.getAttribute('id') || '').replace(/^entry-/, '');
      active = DRIVE_ID.test(key) ? { id: key, title: '', href: '' } : null;
      if (active) entries.push(active);
      element.onEndTag(() => { active = null; });
    } })
    .on('.flip-entry-info a', { element(element) { if (active) active.href = element.getAttribute('href') || ''; } })
    .on('.flip-entry-title', { text(chunk) { if (active) active.title += chunk.text; } });
  await rewriter.transform(response).arrayBuffer();
  if (!title || /sign in|access denied|not found/i.test(title)) fail('Share this Drive folder so recordings can be played using their links.', 422);
  const children = [], tracks = [];
  for (const entry of entries) {
    if (!entry.title.trim() || entry.title.length > 512) continue;
    let url; try { url = new URL(entry.href); } catch { continue; }
    if (url.origin !== 'https://drive.google.com') continue;
    if (url.pathname.includes('/folders/' + entry.id)) { children.push(entry.id); continue; }
    const extension = entry.title.split('.').pop().toLowerCase();
    if (url.pathname.startsWith('/file/d/' + entry.id + '/') && AUDIO_TYPES.has(extension)) tracks.push({ id: entry.id, driveFileId: entry.id, title: entry.title.trim().slice(0, -extension.length - 1).slice(0, 200), extension });
  }
  tracks.sort((a,b) => a.title.localeCompare(b.title, 'en', { numeric: true }) || a.id.localeCompare(b.id));
  return { title: title.trim().slice(0,200), children: [...new Set(children)], tracks };
}
export async function streamLectureDrive(request, track) {
  const range = request.method === 'HEAD' ? 'bytes=0-0' : request.headers.get('Range');
  if (range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) fail('This audio range is unsupported.', 416);
  const url = 'https://drive.usercontent.google.com/download?id=' + track.driveFileId + '&export=download&confirm=t';
  const source = await driveFetch(url, range ? { Range: range } : {});
  const contentRange = source.headers.get('Content-Range'), type = source.headers.get('Content-Type')?.split(';')[0];
  const headers = { 'Accept-Ranges':'bytes', 'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer' };
  if (source.status === 416) { await source.body?.cancel(); return new Response(null, { status:416, headers:{ ...headers, ...(contentRange ? { 'Content-Range':contentRange } : {}) } }); }
  if (!source.ok || range && source.status !== 206 || !(type?.startsWith('audio/') || ['application/octet-stream','application/ogg','video/mp4'].includes(type))) { await source.body?.cancel(); fail('This recording could not be streamed from Drive. Check its sharing settings.', 502); }
  headers['Content-Type'] = AUDIO_TYPES.get(track.extension) || 'application/octet-stream';
  if (request.method === 'HEAD') {
    const size = contentRange?.split('/')[1]; if (/^\d+$/.test(size || '')) headers['Content-Length'] = size;
    await source.body?.cancel(); return new Response(null, { headers });
  }
  if (source.headers.has('Content-Length')) headers['Content-Length'] = source.headers.get('Content-Length');
  if (contentRange) headers['Content-Range'] = contentRange;
  return new Response(source.body, { status:source.status, headers });
}
