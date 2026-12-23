import { calendarConfig, calendarRequest, calendarSession, restoreCalendarSession } from './calendar/api.js';
import { requireAccountAccess, watchAccountAccess } from './account-access.js';
import { escText, escAttr } from './util.js';
import { keepPosition } from './ui/keep-position.js';
import { prepareLectureCover } from './lecture-cover.js';
import { combineAbortSignals } from './abort-signals.js';
import './account-presence.js';

async function lectureManageEntry() {
  const root = document.getElementById('lecture-manager');
  if (!root) return;
  const account = await requireAccountAccess(root,'lectures');
  if (!account) return;
  let data, selected = '', query = '', pending = false, closed = false, draft = null, baseline = '', preview = null, scanTimer, draftRevision = 0, listScroll = 0, sourceInput = '', newTitle = '';
  let coverPreview = '', coverAbort = null, coverLoading = false, moveDestination = '';
  const picked = new Set();
  const current = () => data?.albums.find(album => album.id === selected);
  const dirty = () => coverLoading || draft && JSON.stringify(draft) !== baseline;
  const status = (message = '', error = false) => { const node = root.querySelector('[data-lm-status]'); if (node) { node.textContent = message; node.classList.toggle('is-error',error); } };
  const sameActor = () => calendarSession()?.token === account.token;
  function checkActor() { if (!sameActor()) close(); if (closed) throw new DOMException('Your sign-in changed. Open this tool again.', 'AbortError'); }
  const request = async (path,options) => {
    checkActor();
    try { const result = await calendarRequest(path,options); checkActor(); return result; }
    catch (error) { if (!sameActor()) close(); throw error; }
  };
  const api = (path = '',options) => request('/api/lectures/manage' + path,options);
  function stopPreview() { if (preview) { preview.pause(); preview.removeAttribute('src'); preview.load(); preview.remove(); preview = null; } }
  function stopCover() { coverAbort?.abort(); coverAbort = null; if (coverPreview) URL.revokeObjectURL(coverPreview); coverPreview = ''; }
  function paintCover() {
    const image = root.querySelector('[data-lm-cover-preview]'); if (!image || !draft) return;
    const source = draft.coverData === null ? '' : draft.coverData || coverPreview;
    image.hidden = !source; if (source) image.src = source; else image.removeAttribute('src');
    root.querySelector('[data-lm-cover-empty]').hidden = !!source;
    root.querySelector('[data-lm-cover-name]').textContent = draft.title;
    root.querySelector('[data-lm-cover-remove]').hidden = draft.coverData === null || !source && !current()?.coverVersion;
  }
  async function readCover(album) {
    if (!album.coverVersion) return;
    const abort = new AbortController(); coverAbort = abort;
    try {
      const endpoint = await calendarConfig(); checkActor();
      const response = await fetch(endpoint + '/api/lectures/manage/albums/' + album.id + '/cover',{headers:{Authorization:'Bearer ' + account.token},credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:combineAbortSignals([abort.signal,AbortSignal.timeout(15000)])});
      if (!response.ok) throw Error('The album cover could not be loaded. You can choose a replacement.');
      const blob = await response.blob();
      checkActor(); if (abort.signal.aborted || selected !== album.id) return;
      coverPreview = URL.createObjectURL(blob); paintCover();
    } catch (error) { if (!sameActor()) close(); if (!closed && !abort.signal.aborted && selected === album.id) status(error.message,true); }
    finally { if (coverAbort === abort) coverAbort = null; }
  }
  function close() { if (closed) return; closed = true; coverLoading = false; clearTimeout(scanTimer); stopPreview(); stopCover(); data = null; draft = null; root.innerHTML = '<section class="account-gate"><h2>Open this tool again</h2><p>Your sign-in or access changed.</p><a href="/lectures/manage/" target="_self">Open Manage lectures</a></section>'; void requireAccountAccess(root,'lectures'); }
  watchAccountAccess(root,'lectures',account,close);
  function edit(album) { const entering = selected !== album.id; if (entering) listScroll = window.scrollY; stopCover(); selected = album.id; draftRevision = album.revision; draft = { title:album.title,published:album.published,tracks:album.tracks.map(t => ({ id:t.id,title:t.title,published:t.published })) }; baseline = JSON.stringify(draft); picked.clear(); moveDestination = ''; stopPreview(); draw(); void readCover(album); if (entering) window.scrollTo(0,0); }
  function list() { if (dirty() && !confirm('Discard unsaved lecture changes?')) return; selected = ''; draft = null; picked.clear(); stopPreview(); stopCover(); draw(); window.scrollTo(0,listScroll); }
  async function load({quiet = false} = {}) {
    const next = await api(); if (closed) return;
    data = next;
    if (!selected) draw(); else paintMove();
    if (data.config.scanning) scanTimer = setTimeout(() => void load({quiet:true}).catch(error => status(error.message,true)),2500);
    else clearTimeout(scanTimer);
    if (!quiet && data.config.error) status(data.config.error,true);
  }
  async function action(callback) {
    if (pending || closed || coverLoading) return;
    const fields = [...root.querySelectorAll('input,select')].map(field => [field,field.disabled]);
    pending = true; fields.forEach(([field]) => { field.disabled = true; }); root.querySelectorAll('[data-lm-action]').forEach(button => { button.disabled = true; });
    try { await callback(); }
    catch (error) { status(error.message,true); }
    finally { pending = false; fields.forEach(([field,disabled]) => { if (field.isConnected) field.disabled = disabled; }); root.querySelectorAll('[data-lm-action]').forEach(button => { button.disabled = !!(button.closest('[data-lm-drive]') && data?.config.scanning); }); paintMove(); }
  }
  async function save() {
    if (!draft || !current()) return;
    const {album} = await api('/albums/' + selected,{method:'PUT',body:{ ...draft,revision:draftRevision }});
    data.albums[data.albums.findIndex(a => a.id === album.id)] = album;
    draftRevision = album.revision; baseline = JSON.stringify(draft); status('Changes saved.');
  }
  const recordingCount = count => count + (count === 1 ? ' recording' : ' recordings');
  function moveSummary(destination,ids = picked) {
    const original = new Map((current()?.tracks || []).map(track => [track.id,track]));
    const chosen = (draft?.tracks || []).filter(track => ids.has(track.id));
    const visible = destination?.published ? chosen.filter(track => track.published && !original.get(track.id)?.missing).length : 0;
    return {count:chosen.length,visible,hidden:chosen.length-visible};
  }
  function moveVisibility(summary) { return recordingCount(summary.visible) + ' will be public and ' + summary.hidden + ' will be hidden.'; }
  function paintMove() {
    const note = root.querySelector('[data-lm-move-visibility]'), button = root.querySelector('[data-lm-move]');
    if (!note || !button) return;
    const destination = data?.albums.find(album => album.id === moveDestination), summary = moveSummary(destination);
    button.textContent = summary.count ? 'Move ' + recordingCount(summary.count) : 'Move recordings'; button.disabled = pending || coverLoading || !destination || !summary.count;
    note.textContent = !destination ? 'Choose a destination to see which recordings will be public.' : !summary.count ? 'Select recordings to see their visibility after moving.' : 'After moving, ' + moveVisibility(summary);
  }
  function renderAlbum(album,index) {
    const shown = album.tracks.filter(t => !t.missing).length, live = album.published ? album.tracks.filter(t => t.published && !t.missing).length : 0;
    return `<article class="lm-album"><button type="button" class="lm-album-open" data-lm-open="${escAttr(album.id)}"><strong dir="auto">${escText(album.title)}</strong><span>${shown} recording${shown === 1 ? '' : 's'} · ${live ? live + ' published' : 'Draft'}</span></button><div class="lm-order"><button type="button" data-lm-album-up="${index}" aria-label="Move ${escAttr(album.title)} up"${index === 0 ? ' disabled' : ''}>↑</button><button type="button" data-lm-album-down="${index}" aria-label="Move ${escAttr(album.title)} down"${index === data.albums.length - 1 ? ' disabled' : ''}>↓</button></div></article>`;
  }
  function renderTrack(track,index) {
    const original = current().tracks.find(t => t.id === track.id);
    return `<div class="lm-track" data-lm-track="${escAttr(track.id)}"><label class="lm-track-main"><span class="lm-track-number">Recording ${index + 1}${original.missing ? ' · Missing from Drive' : ''}</span><input dir="auto" maxlength="200" data-lm-track-title="${escAttr(track.id)}" value="${escAttr(track.title)}" aria-label="Recording ${index + 1} title" required></label><label class="lm-check"><input type="checkbox" data-lm-pick="${escAttr(track.id)}"${picked.has(track.id) ? ' checked' : ''} aria-label="Select recording ${index + 1} to move"></label><div class="lm-track-controls"><label class="lm-check"><input type="checkbox" data-lm-published="${escAttr(track.id)}"${track.published ? ' checked' : ''}${original.missing ? ' disabled' : ''}>Published</label><button type="button" data-lm-preview="${escAttr(track.id)}"${original.missing ? ' disabled' : ''}>Preview</button><button type="button" data-lm-track-up="${index}" aria-label="Move recording ${index + 1} up"${index === 0 ? ' disabled' : ''}>↑</button><button type="button" data-lm-track-down="${index}" aria-label="Move recording ${index + 1} down"${index === draft.tracks.length - 1 ? ' disabled' : ''}>↓</button></div></div>`;
  }
  function draw() {
    if (!data || closed) return;
    keepPosition(root,() => {
      root.classList.add('lecture-manager-ready');
      if (!selected) {
        root.innerHTML = `<div class="lm-toolbar"><h2>Albums</h2><button type="button" data-lm-refresh data-lm-action>Refresh</button></div><p class="lm-muted">New folders start as drafts. New recordings in published albums appear automatically.</p><div class="lm-status" data-lm-status role="status"></div><label class="lm-field">Find an album<input type="search" data-lm-search value="${escAttr(query)}" placeholder="Search albums" autocomplete="off"></label><div class="lm-list" data-lm-list></div><details class="lm-source"><summary>Google Drive</summary><p class="lm-muted">${data.config.scanning ? 'Importing folders: ' + data.config.visited.length + ' checked, ' + data.config.queue.length + ' remaining.' : data.config.lastScan ? 'Last refreshed ' + escText(new Date(data.config.lastScan).toLocaleString()) : 'Your connected folder is ready to import.'}</p>${data.config.error ? `<p class="lm-error">${escText(data.config.error)}</p>` : ''}<form data-lm-drive><label>Drive folder link<input type="url" data-lm-drive-url maxlength="512" value="${escAttr(sourceInput || 'https://drive.google.com/drive/folders/' + (data.config.sources[0] || '1GNprZWNrMxiRoAbkhI2zrl7xIp9CWPmD'))}" required></label><button type="submit" data-lm-action${data.config.scanning ? ' disabled' : ''}>${data.config.scanning ? 'Importing…' : 'Refresh Drive / connect folder'}</button></form><p class="lm-muted">Drive syncs every 15 minutes. New folders start unpublished. New recordings in published albums publish automatically. Your edited names, order and individually unpublished recordings are kept.</p></details><details class="lm-source"><summary>Create an album</summary><form data-lm-create><label>Album name<input data-lm-new-title maxlength="200" value="${escAttr(newTitle)}" required></label><button type="submit" data-lm-action>Create draft album</button></form></details>`;
        drawList();
      } else {
        const album = current(); if (!album) { selected = ''; draft = null; draw(); return; }
        root.innerHTML = `<div class="lm-toolbar"><button type="button" data-lm-list-back>‹ Albums</button><h2>Edit album</h2><button type="button" data-lm-refresh-album data-lm-action>Refresh</button></div><div class="lm-status" data-lm-status role="status"></div><label class="lm-field">Album name<input dir="auto" maxlength="200" data-lm-album-title value="${escAttr(draft.title)}" required></label><section class="lm-cover-editor" aria-label="Album cover"><h3>Album cover</h3><div class="lm-cover-card"><div class="lm-cover-art"><img data-lm-cover-preview alt="Album cover preview" hidden><span data-lm-cover-empty>No image chosen</span></div><p class="lm-cover-title" data-lm-cover-name dir="auto"></p></div><label class="lm-field">Choose logo or image<input type="file" data-lm-cover-file data-lm-action accept="image/png,image/jpeg,image/webp"></label><button type="button" data-lm-cover-remove data-lm-action hidden>Remove image</button><p class="lm-muted">The album name appears below the image. Save changes to apply it.</p></section><label class="lm-check"><input type="checkbox" data-lm-album-published${draft.published ? ' checked' : ''}>Album published</label><p class="lm-muted">Only checked recordings in a published album are visible. Save to apply your choices.</p><div class="lm-actions"><button type="button" class="primary" data-lm-save data-lm-action>Save changes</button><button type="button" data-lm-publish-all data-lm-action>Publish all recordings</button><button type="button" data-lm-unpublish data-lm-action${album.published ? '' : ' hidden'}>Unpublish album</button></div><h3>Recordings</h3><p class="lm-muted">Use ↑ and ↓ to change the order. Names here do not rename files in Drive.</p><div data-lm-tracks>${draft.tracks.map(renderTrack).join('') || '<p class="lm-notice">Select recordings in another album to move them here.</p>'}</div><div class="lm-move"><h3>Move selected recordings</h3><p class="lm-muted" data-lm-pick-count>${picked.size} selected</p><label>Destination album<select data-lm-destination><option value="">Choose an album</option>${data.albums.filter(a => a.id !== selected).map(a => `<option value="${escAttr(a.id)}"${a.id === moveDestination ? ' selected' : ''}>${escText(a.title)} (${a.published ? 'Published' : 'Unpublished'})</option>`).join('')}</select></label><p class="lm-muted" data-lm-move-visibility role="status"></p><button type="button" data-lm-move data-lm-action>Move recordings</button></div>`;
      }
    });
    paintCover(); paintMove();
  }
  function drawList() {
    const node = root.querySelector('[data-lm-list]'); if (!node) return;
    const filtered = data.albums.map((album,index) => [album,index]).filter(([album]) => album.title.toLowerCase().includes(query.toLowerCase()));
    node.innerHTML = filtered.map(([album,index]) => renderAlbum(album,index)).join('') || `<p class="lm-notice">${data.config.scanning ? 'Importing your Drive library. Albums will appear here as they are checked.' : query ? 'No matching albums.' : 'No albums yet. Open Google Drive below to import recordings.'}</p>`;
  }
  root.addEventListener('input',event => {
    const field = event.target;
    if (field.matches('[data-lm-search]')) { query = field.value; drawList(); }
    if (field.matches('[data-lm-drive-url]')) sourceInput = field.value;
    if (field.matches('[data-lm-new-title]')) newTitle = field.value;
    if (field.matches('[data-lm-album-title]')) { draft.title = field.value; paintCover(); }
    if (field.matches('[data-lm-track-title]')) draft.tracks.find(t => t.id === field.dataset.lmTrackTitle).title = field.value;
  });
  root.addEventListener('change',event => {
    const field = event.target;
    if (field.matches('[data-lm-cover-file]')) {
      const file = field.files?.[0]; if (!file || !draft || pending || coverLoading) return;
      const albumId = selected, requestedDraft = draft; coverLoading = true;
      root.querySelectorAll('[data-lm-action],[data-lm-cover-file],[data-lm-cover-remove]').forEach(button => { button.disabled = true; });
      status('Preparing image…');
      void prepareLectureCover(file).then(value => {
        checkActor();
        if (closed || selected !== albumId || draft !== requestedDraft) return;
        draft.coverData = value; paintCover(); status('Image ready. Save changes to apply it.');
      }).catch(error => { if (!sameActor()) close(); if (!closed && selected === albumId && draft === requestedDraft) status(error.message,true); })
        .finally(() => { coverLoading = false; root.querySelectorAll('[data-lm-action],[data-lm-cover-file],[data-lm-cover-remove]').forEach(button => { button.disabled = !!(button.closest('[data-lm-drive]') && data?.config.scanning); }); paintMove(); });
      return;
    }
    if (field.matches('[data-lm-album-published]')) draft.published = field.checked;
    if (field.matches('[data-lm-published]')) draft.tracks.find(t => t.id === field.dataset.lmPublished).published = field.checked;
    if (field.matches('[data-lm-pick]')) { field.checked ? picked.add(field.dataset.lmPick) : picked.delete(field.dataset.lmPick); root.querySelector('[data-lm-pick-count]').textContent = picked.size + ' selected'; }
    if (field.matches('[data-lm-destination]')) moveDestination = field.value;
    paintMove();
  });
  root.addEventListener('submit',event => {
    if (!event.target.matches('[data-lm-drive],[data-lm-create]')) return;
    event.preventDefault(); void action(async () => {
      if (event.target.matches('[data-lm-drive]')) { await api('/scan',{method:'POST',body:{url:root.querySelector('[data-lm-drive-url]').value}}); await load(); status('Drive sync started. New recordings in published albums publish automatically.'); }
      else { const result = await api('/albums',{method:'POST',body:{title:root.querySelector('[data-lm-new-title]').value}}); await load(); edit(data.albums.find(a => a.id === result.album.id)); }
    });
  });
  root.addEventListener('click',event => {
    const button = event.target.closest('button'); if (!button || pending) return;
    if (button.hasAttribute('data-lm-open')) { edit(data.albums.find(a => a.id === button.dataset.lmOpen)); return; }
    if (button.hasAttribute('data-lm-list-back')) { list(); return; }
    if (button.hasAttribute('data-lm-cover-remove')) { if (coverLoading) return; draft.coverData = null; root.querySelector('[data-lm-cover-file]').value = ''; paintCover(); status('Image removed from the preview. Save changes to apply it.'); return; }
    for (const [key,delta] of [['lmTrackUp',-1],['lmTrackDown',1]]) if (button.dataset[key] !== undefined) {
      const index = Number(button.dataset[key]); if (draft.tracks[index + delta]) { const item = draft.tracks.splice(index,1)[0]; draft.tracks.splice(index + delta,0,item); draw(); } return;
    }
    void action(async () => {
      if (button.hasAttribute('data-lm-refresh-album')) { if (dirty() && !confirm('Refresh this album? Your unsaved changes will be lost.')) return; await load(); edit(current()); status('Album refreshed.'); }
      if (button.hasAttribute('data-lm-refresh')) { await load(); status('Library refreshed.'); }
      if (button.hasAttribute('data-lm-save')) await save();
      for (const [key,delta] of [['lmAlbumUp',-1],['lmAlbumDown',1]]) if (button.dataset[key] !== undefined) {
        const order = data.albums.map(a => a.id), index = Number(button.dataset[key]); if (!order[index + delta]) return;
        const item = order.splice(index,1)[0]; order.splice(index + delta,0,item);
        await api('/order',{method:'PUT',body:{order,revision:data.config.revision}}); await load(); status('Album order saved.');
      }
      if (button.hasAttribute('data-lm-publish-all') || button.hasAttribute('data-lm-unpublish')) {
        if (dirty()) await save();
        const result = await api('/albums/' + selected + (button.hasAttribute('data-lm-publish-all') ? '/publish' : '/unpublish'),{method:'POST',body:{revision:draftRevision}});
        data.albums[data.albums.findIndex(a => a.id === selected)] = result.album; edit(result.album); status(result.album.published ? 'Album published.' : 'Album unpublished.');
      }
      if (button.hasAttribute('data-lm-preview')) {
        stopPreview(); const ticket = await request('/api/lectures/preview-ticket',{method:'POST',body:{album:selected,track:button.dataset.lmPreview}});
        if (closed) return;
        const endpoint = await calendarConfig(); checkActor();
        preview = document.createElement('audio'); preview.controls = true; preview.className = 'lm-preview'; preview.preload = 'metadata'; preview.crossOrigin = 'anonymous'; preview.src = endpoint + ticket.path;
        root.querySelector('[data-lm-track="' + button.dataset.lmPreview + '"]').append(preview);
        preview.addEventListener('error',() => status('Preview could not play. Check the Drive link or open the preview again.',true));
        await preview.play().catch(() => status('Tap Play in the preview to listen.'));
      }
      if (button.hasAttribute('data-lm-move')) {
        const destination = data.albums.find(a => a.id === root.querySelector('[data-lm-destination]').value);
        if (!destination || !picked.size) throw Error('Select recordings and a destination album.');
        const ids = new Set(picked), summary = moveSummary(destination,ids);
        if (dirty()) await save();
        const result = await api('/move',{method:'POST',body:{from:selected,to:destination.id,ids:[...ids],fromRevision:draftRevision,toRevision:destination.revision}});
        await load(); edit(current()); status(recordingCount(result.moved) + ' moved to ' + destination.title + '. ' + moveVisibility(summary));
      }
    });
  });
  window.addEventListener('beforeunload',event => { if (dirty()) { event.preventDefault(); event.returnValue = ''; } });
  window.addEventListener('home-tool-leave',() => { stopPreview(); stopCover(); });
  window.addEventListener('pagehide',() => { clearTimeout(scanTimer); stopPreview(); stopCover(); });
  window.addEventListener('pageshow',event => { if (event.persisted && current()) { paintCover(); if (!Object.hasOwn(draft,'coverData')) void readCover(current()); } });
  try { await load(); }
  catch (error) { if (!closed) root.innerHTML = `<p data-lecture-error role="alert">${escText(error.message)}</p><a href="/tools/">Back to My tools</a>`; }
}

if (document.getElementById('lecture-manager')) void lectureManageEntry();
