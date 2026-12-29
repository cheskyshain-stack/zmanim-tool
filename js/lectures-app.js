import { calendarConfig } from './calendar/api.js';
import { lecturePlaybackWindow } from './lecture-trim.js';
import { installLectureTrimEditor } from './lecture-trim-editor.js';
import { installLectureTracking } from './lecture-tracking.js';
import { connectSpeechCleanup } from './lecture-clarity.js';
import { installLectureNavigation } from './lecture-navigation.js';
import { lectureMediaArtwork } from './lecture-media-artwork.js';
import { awaitWithSignal, combineAbortSignals } from './abort-signals.js';
import { keepPosition } from './ui/keep-position.js';
import './account-presence.js';

function lectureLoadingMessage() {
    document.getElementById('lecture-retry')?.remove();
    const message = document.getElementById('message'); message.hidden = false; message.textContent = 'Loading lectures…';
}

function lectureRetryMessage(message, retry, focus = false) {
    const status = document.getElementById('message'); status.hidden = false; status.textContent = message;
    document.getElementById('lecture-retry')?.remove();
    const button = document.createElement('button'); button.id = 'lecture-retry'; button.type = 'button'; button.textContent = 'Try again';
    button.addEventListener('click', () => { if (!button.disabled) { button.disabled = true; void retry(true); } });
    status.after(button);
    if (focus && document.visibilityState === 'visible') button.focus({preventScroll:true});
}

function lectureCatalogValid(value) {
    const track = item => item && typeof item.title === 'string' && item.title.trim() && (item.id === undefined || typeof item.id === 'string') && (item.media === undefined || typeof item.media === 'string');
    return value && Array.isArray(value.lectures) && Array.isArray(value.albums)
        && value.lectures.every(item => track(item) && typeof item.id === 'string' && (item.album === undefined || typeof item.album === 'string'))
        && value.albums.every(album => album && typeof album.id === 'string' && typeof album.title === 'string' && album.title.trim()
            && (album.cover === undefined || typeof album.cover === 'string') && Array.isArray(album.tracks) && album.tracks.every(track));
}

function lectureListen(endpoint, focusLoaded = false) {
    const lookup = id => document.getElementById(id);
    const audio = lookup("audio");
    audio.crossOrigin = "anonymous";
    const listening = installLectureTracking(audio,endpoint,() => lecturePlaybackWindow(active?.trim,audio.duration));
    const player = lookup("player");
    const playButton = lookup("player-play");
    const seek = lookup("player-seek");
    const volume = lookup("player-volume");
    const settings = lookup("player-settings");
    const fullPlayer = lookup('lecture-player-dialog');
    const fullPlay = lookup('full-player-play');
    const playerStatus = lookup("player-status");
    const message = lookup("message");
    const speed = lookup("speed");
    const filter = lookup("filter");
    const lectures = lookup("lectures");
    const featured = lookup("featured-album");
    const directory = lookup("album-directory");
    const albumCards = lookup("album-cards");
    const heading = lookup("library-heading");
    const browse = lookup("browse-albums");
    let active;
    const nowPlaying = lectureMediaArtwork();
    let albums = [];
    let currentAlbum;
    let loaded = false;
    let featuredAction;
    let trackButtons = new Map();
    let lastStored = 0;
    let positionReady = false;
    let seeking = false;
    let libraryAbort = null, lastLibraryCheck = 0, catalogSnapshot = '';
    let trimEditor, endTimer = null, clipEnded = false, editResumeAt = 0, playbackRequest = null, startFromBeginning = false;
    const bounds = () => lecturePlaybackWindow(trimEditor?.editing() ? trimEditor.previewTrim() : active?.trim,audio.duration);
    const timeline = () => trimEditor?.editing() ? lecturePlaybackWindow(null,audio.duration) : bounds();
    function pausePlayback() { playbackRequest = null; audio.pause(); }
    function dismissPlayer() {
        if (!active || fullPlayer.open || !trimEditor.close()) return;
        savePosition();
        // Flush the final audible range while the original duration and trim are still available.
        listening.setEnabled(true);
        pausePlayback();
        clearTimeout(endTimer); endTimer = null;
        active = undefined;
        positionReady = false;
        seeking = clipEnded = startFromBeginning = false;
        audio.removeAttribute('src');
        audio.load();
        void cleanup.stop();
        nowPlaying(null);
        try { navigator.mediaSession?.setPositionState?.(); } catch { /* Optional platform support. */ }
        playerStatus.textContent = '';
        const returnFocus = player.contains(document.activeElement);
        player.hidden = true;
        document.body.classList.remove('has-player');
        renderPlayback();
        if (returnFocus) {
            const destination = lookup('listening-library').hidden ? lookup('listening-page')
                : lectures.querySelector('[aria-current="true"]') || heading;
            destination?.focus({preventScroll:true});
        }
    }
    function continueAlbum() {
        const range = bounds();
        if (!playbackRequest || trimEditor?.editing() || !active || !range.valid || audio.currentTime < range.end-0.02) return;
        playbackRequest = null; clipEnded = true; savePosition();
        const album = albums.find(album => album.id === active.albumId), index = album?.tracks.findIndex(track => track.id === active.id) ?? -1;
        if (index >= 0 && album.tracks[index+1]) play(album.tracks[index+1],true);
    }
    function seekTo(position) {
        listening.beforeSeek();
        const range = bounds();
        if (!range.valid) return;
        audio.currentTime = Math.max(range.start,Math.min(range.end,position));
        clipEnded = false; cleanup.reset(); renderPosition(); scheduleEnd();
    }
    function scheduleEnd() {
        clearTimeout(endTimer); endTimer = null;
        const range = bounds();
        if (!range.valid || audio.seeking) return;
        if (audio.currentTime < range.start-0.01) { listening.beforeSeek(); audio.currentTime=range.start; cleanup.reset(); return; }
        if (audio.paused || range.end >= audio.duration) return;
        const remaining = range.end-audio.currentTime;
        if (remaining <= 0.01) {
            clipEnded = true; audio.pause();
            if (audio.currentTime > range.end) audio.currentTime = range.end;
            renderPosition(); renderPlayback(); savePosition(); continueAlbum(); return;
        }
        endTimer = setTimeout(scheduleEnd,Math.max(10,Math.min(1000,remaining*1000/(audio.playbackRate || 1))));
    }
    function sourceFor(lecture, raw = false) {
        const trim = lecture.trim;
        return !raw && trim && (trim.start || trim.end !== null) ? lecture.media+'#t='+trim.start+(trim.end===null ? '' : ','+trim.end) : lecture.media;
    }
    function selectLecture(lecture, raw = false, restart = false) {
        savePosition(); pausePlayback(); listening.select(lecture); active = lecture; startFromBeginning = restart;
        positionReady = false;
        lastStored = 0; seeking = false; clipEnded = false;
        preference('lecture-flow-last-album-track-'+lecture.albumId,lecture.id);
        lookup('player-title').textContent = lecture.title; lookup('player-album').textContent = lecture.album;
        lookup('full-player-title').textContent = lecture.title; lookup('full-player-album').textContent = lecture.album;
        art(lookup('dock-art'),lecture.cover,true); art(lookup('full-player-art'),lecture.cover,true);
        nowPlaying(lecture);
        audio.src = sourceFor(lecture,raw); cleanup.reset(); renderPosition();
        player.hidden = false; document.body.classList.add('has-player'); trimEditor?.paint();
    }
    trimEditor = installLectureTrimEditor({endpoint,audio,host:lookup('lecture-trim-editor'),toggle:lookup('lecture-trim-toggle'),selected:() => active,
        onAccess:() => { if (loaded) draw(); },
        begin:track => {
            // A pending catalog may predate the trim about to be saved.
            libraryAbort?.abort();
            editResumeAt = active?.id===track.id ? audio.currentTime || 0 : 0;
            listening.setEnabled(false); pausePlayback(); selectLecture(track,true);
            fullPlayer.classList.add('is-trimming'); if (!fullPlayer.open) fullPlayer.showModal(); fullPlayer.scrollTop = 0;
        },
        finish:() => {
            pausePlayback(); fullPlayer.classList.remove('is-trimming');
            positionReady = false;
            if (active) { preference('lecture-flow-position-'+active.id,0); clipEnded=false; audio.src=sourceFor(active); cleanup.reset(); listening.setEnabled(true); listening.select(active); }
            renderPosition(); renderPlayback();
        },
        changed:() => { scheduleEnd(); renderPosition(); },
        playPreview:position => { seekTo(position); cleanup.start(); audio.play().catch(() => { playerStatus.textContent='Tap Play to preview this trim.'; }); },
    });

    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function preference(key, value) {
        try {
            if (value === undefined) return localStorage.getItem(key);
            localStorage.setItem(key, String(value));
        } catch { return null; }
    }

    const cleanupToggle = lookup("speech-cleanup");
    cleanupToggle.checked = preference("lecture-flow-speech-cleanup") !== "off";
    const cleanup = connectSpeechCleanup(audio, cleanupToggle, lookup("cleanup-status"));
    cleanupToggle.addEventListener("change", () => {
        if (!cleanupToggle.disabled) preference("lecture-flow-speech-cleanup", cleanupToggle.checked ? "on" : "off");
    });

    function savePosition() {
        // A source can have a duration before loadedmetadata restores its saved place.
        if (!positionReady || trimEditor?.editing()) return;
        if (active && audio.readyState && Number.isFinite(audio.currentTime)) {
            preference("lecture-flow-position-" + active.id, audio.ended || clipEnded ? 0 : audio.currentTime);
        }
    }

    function timeLabel(seconds) {
        const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
        const minutes = Math.floor(total / 60);
        const remainder = String(total % 60).padStart(2, "0");
        if (minutes < 60) return minutes + ":" + remainder;
        return Math.floor(minutes / 60) + ":" + String(minutes % 60).padStart(2, "0") + ":" + remainder;
    }

    function renderPosition() {
        const range = timeline(), duration = range.duration;
        const position = seeking ? Number(seek.value) : Math.max(0,Math.min(duration,(audio.currentTime || 0)-range.start));
        seek.disabled = duration <= 0;
        seek.max = String(duration || 1);
        seek.value = String(position);
        seek.style.setProperty("--played", Math.min(100, duration ? 100 * position / duration : 0) + "%");
        lookup("current-time").textContent = timeLabel(position);
        lookup("duration").textContent = timeLabel(duration);
        seek.setAttribute("aria-valuetext", timeLabel(position) + " of " + timeLabel(duration));
        lookup('dock-clock').textContent = timeLabel(position) + ' / ' + timeLabel(duration);
        lookup('dock-progress-fill').style.width = Math.min(100, duration ? 100 * position / duration : 0) + '%';
        lookup('player-back').disabled = duration <= 0;
        lookup('player-forward').disabled = duration <= 0;
        if (active && navigator.mediaSession?.setPositionState && duration > 0) {
            try { navigator.mediaSession.setPositionState({ duration, playbackRate:audio.playbackRate, position:Math.max(0,Math.min(duration,position)) }); } catch { /* Platform position reporting is optional. */ }
        }
    }

    function art(container, cover, eager = false) {
        const mark = element("span", "mark cover-mark");
        for (let i = 0; i < 5; i++) mark.append(element("i"));
        mark.setAttribute("aria-hidden", "true");
        container.replaceChildren(mark);
        if (cover) {
            const image = element("img", "art-image");
            image.alt = "";
            image.crossOrigin = "anonymous";
            image.referrerPolicy = "no-referrer";
            image.decoding = "async";
            image.loading = eager ? "eager" : "lazy";
            image.addEventListener("load", () => { mark.hidden = true; }, { once: true });
            image.addEventListener("error", () => image.remove(), { once: true });
            image.src = cover;
            if (image.complete && image.naturalWidth) mark.hidden = true;
            container.append(image);
        }
        return container;
    }

    function selectedIn(album) {
        const recent = preference("lecture-flow-last-album-track-" + album.id);
        return album.tracks.find(track => track.id === recent) || album.tracks[0];
    }

    function renderPlayback() {
        const playing = !audio.paused && !audio.ended && !clipEnded;
        playButton.dataset.playing = String(playing);
        playButton.setAttribute("aria-label", playing ? "Pause" : "Play");
        fullPlay.dataset.playing = String(playing);
        fullPlay.setAttribute('aria-label',playing ? 'Pause' : 'Play');
        const album = albums.find(album => album.id === active?.albumId), index = album?.tracks.findIndex(t => t.id === active?.id) ?? -1;
        lookup('player-previous').disabled = index <= 0;
        lookup('player-next').disabled = index < 0 || index >= (album?.tracks.length || 0) - 1;
        if (navigator.mediaSession) navigator.mediaSession.playbackState = !active ? 'none' : playing ? 'playing' : 'paused';
        const track = currentAlbum && selectedIn(currentAlbum);
        const saved = track && Number(preference("lecture-flow-position-" + track.id)) > 0;
        const highlighted = active?.albumId === currentAlbum?.id ? active : (saved ? track : null);
        for (const [id, entry] of trackButtons) {
            const audible = playing && active?.id === id;
            entry.button.dataset.playing = String(audible);
            entry.button.setAttribute("aria-label", (audible ? "Pause " : "Play ") + entry.track.title);
            if (highlighted?.id === id) entry.button.setAttribute("aria-current", "true");
            else entry.button.removeAttribute("aria-current");
        }
        if (featuredAction) {
            const selected = active?.id === track.id;
            const audible = playing && selected;
            featuredAction.button.dataset.playing = String(audible);
            featuredAction.label.textContent = audible ? "Pause"
                : (selected && !audio.ended && audio.currentTime > 0) || saved ? "Continue listening"
                : "Play lecture";
        }
    }

    function play(lecture, restart = false) {
        if (active?.id !== lecture.id) {
            if (!trimEditor.close()) return;
            selectLecture(lecture,false,restart);
        } else if (!audio.paused && !audio.ended && !clipEnded) { pausePlayback(); return; }
        else if (audio.error) { positionReady = false; audio.load(); }
        const range = bounds();
        if (audio.readyState && !range.valid) {playerStatus.textContent='The saved trim does not fit this recording. Please adjust it.';return;}
        if (audio.ended || clipEnded || range.valid && audio.currentTime >= range.end-0.02) {
            listening.select(lecture); if (range.valid) seekTo(range.start); clipEnded=false;
        } else if (range.valid && audio.currentTime < range.start) seekTo(range.start);
        player.hidden=false; document.body.classList.add('has-player'); playerStatus.textContent='';
        cleanup.start();
        const request = audio.play();
        playbackRequest = request;
        request.catch(error => {
            if (playbackRequest !== request || error.name === 'AbortError') return;
            playbackRequest = null;
            playerStatus.textContent='Tap Play in the player to continue.';
            renderPlayback();
        });
        renderPlayback(); scheduleEnd();
    }

    function countLabel(count) {
        return count + (count === 1 ? " lecture" : " lectures");
    }

    function hero(album) {
        const panel = element("section", "album-hero");
        panel.setAttribute("aria-labelledby", "featured-title");
        const cover = art(element("div", "album-art hero-cover"), album.cover, true);
        const details = element("div", "hero-details");
        const heading = element("h2", "hero-title", album.title);
        heading.id = "featured-title";
        heading.tabIndex = -1;
        const count = element("p", "hero-count", countLabel(album.tracks.length));
        const button = element("button", "hero-play");
        button.type = "button";
        const label = element("span");
        button.append(element("i", "play-glyph"), label);
        button.addEventListener("click", () => play(selectedIn(album)));
        details.append(heading, count, button);
        panel.append(cover, details);
        featuredAction = { button, label };
        featured.replaceChildren(panel);
    }

    function buildCatalog(standalone, published) {
        const grouped = new Map();
        for (const track of standalone) {
            const name = track.album || "Recordings";
            if (!grouped.has(name)) grouped.set(name, []);
            grouped.get(name).push(track);
        }
        const individual = Array.from(grouped, ([title, items]) => ({
            id: "recordings-" + title, title, cover: "",
            tracks: items.map(track => ({ ...track, media: "/audio/" + track.id })),
        }));
        const imported = published.map(album => {
            const media = "/album-media/" + album.id + "/";
            return {
                id: album.id, title: album.title, cover: album.cover ? endpoint + album.cover : (album.coverBytes ? endpoint + media + "cover" : ""),
                tracks: album.tracks.map((track, index) => ({
                    title: track.title, trim:track.trim || null, trimRevision:track.trimRevision || 0, id: track.id ?? album.id + "/" + index, media: endpoint + (track.media ?? media + index),
                })),
            };
        });
        return [...imported, ...individual].filter(album => album.tracks.length).map(album => ({
            ...album,
            tracks: album.tracks.map((track, index) => ({
                ...track, position: index + 1, albumId: album.id, album: album.title, cover: album.cover,
            })),
        }));
    }

    function visibleTracks(album, term) {
        return album.title.toLowerCase().includes(term) ? album.tracks
            : album.tracks.filter(track => track.title.toLowerCase().includes(term));
    }

    function drawDirectory(term) {
        const cards = [];
        for (const album of albums) {
            const matches = visibleTracks(album, term).length;
            if (!matches) continue;
            const item = element("li");
            item.dataset.id = album.id;
            const link = element("a", "album-card-link");
            const query = new URLSearchParams({ album: album.id });
            if (matches < album.tracks.length) query.set("q", filter.value.trim());
            link.href = "/lectures/?" + query;
            link.dataset.libraryRoute = "";
            const cover = art(element("div", "album-art album-card-cover"), album.cover);
            const details = element("div");
            const title = element("h3", "album-card-title", album.title);
            const count = element("p", "album-card-count", matches < album.tracks.length
                ? matches + (matches === 1 ? " matching lecture" : " matching lectures") : countLabel(matches));
            details.append(title, count);
            link.append(cover, details);
            item.append(link);
            cards.push(item);
        }
        albumCards.replaceChildren(...cards);
        const unavailable = new URLSearchParams(location.search).has("album") && cards.length;
        message.hidden = Boolean(cards.length && !unavailable);
        message.textContent = unavailable ? "This album is unavailable. Choose an album below."
            : albums.length ? "No albums or lectures match your search." : "No lectures have been published yet.";
    }

    function drawTracks(term) {
        const tracks = visibleTracks(currentAlbum, term);
        const list = element("ol", "track-list");
        for (const track of tracks) {
            const item = element("li");
            item.dataset.id = track.id;
            const button = element("button", "track-button");
            const position = element("span", "track-position", String(track.position).padStart(2, "0"));
            const glyph = element("span", "row-play");
            position.setAttribute("aria-hidden", "true");
            glyph.append(element("i", "play-glyph"));
            button.type = "button";
            button.append(position, element("span", "track-title", track.title), glyph);
            button.addEventListener("click", () => play(track));
            trackButtons.set(track.id, { button, track });
            item.append(button);
            if (trimEditor.canManage()) {
                item.classList.add('can-trim');
                const trim = element('button','track-trim','Trim'); trim.type='button'; trim.setAttribute('aria-label','Trim '+track.title);
                trim.addEventListener('click',() => trimEditor.open(track)); item.append(trim);
            }
            list.append(item);
        }
        lectures.replaceChildren(...(tracks.length ? [list] : []));
        message.hidden = Boolean(tracks.length);
        message.textContent = "No lectures match your search.";
    }

    function draw() {
        const term = filter.value.trim().toLowerCase();
        trackButtons = new Map();
        if (currentAlbum) drawTracks(term);
        else drawDirectory(term);
        renderPlayback();
    }

    function showRoute(focusHeading = false, refreshing = false) {
        const query = new URLSearchParams(location.search);
        const id = query.get("album") ?? (refreshing && currentAlbum ? currentAlbum.id : null);
        currentAlbum = id !== null ? albums.find(album => album.id === id)
            : query.get("view") !== "albums" && albums.length === 1 ? albums[0] : undefined;
        if (!refreshing) filter.value = query.get("q") ?? "";
        lookup("filters").hidden = false;
        lookup("library-search").hidden = !albums.length;
        directory.hidden = Boolean(currentAlbum);
        lectures.hidden = !currentAlbum;
        heading.textContent = currentAlbum ? "Lectures" : "Albums";
        filter.placeholder = currentAlbum ? "Search lectures" : "Search albums";
        lookup("library-search-label").textContent = currentAlbum ? "Find a lecture" : "Find an album or lecture";
        document.title = currentAlbum ? currentAlbum.title + " · Lakewood Commons" : "Shiurim · Lakewood Commons";
        if (currentAlbum) {
            browse.removeAttribute("aria-current");
            albumCards.replaceChildren();
            hero(currentAlbum);
        } else {
            browse.setAttribute("aria-current", "page");
            featuredAction = undefined;
            featured.replaceChildren();
            lectures.replaceChildren();
        }
        draw();
        if (focusHeading) {
            (lookup("featured-title") ?? heading).focus({ preventScroll: true });
            window.scrollTo(0, 0);
        }
    }

    function navigateLibrary(focusHeading) {
        showRoute(focusHeading);
        if (Date.now() - lastLibraryCheck >= 15000) refreshLibrary();
    }

    document.addEventListener("click", event => {
        const link = event.target.closest("a[data-library-route]");
        if (!loaded || !link || event.defaultPrevented || event.button !== 0 ||
            event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        if (link.href !== location.href) history.pushState(null, "", link.href);
        navigateLibrary(true);
    });
    installLectureNavigation({ player, navigateLibrary: focus => { if (loaded) navigateLibrary(focus); } });

    playButton.addEventListener("click", () => { if (active) play(active); });
    fullPlay.addEventListener('click',() => { if (active) play(active); });
    const openPlayer = () => { if (active && !fullPlayer.open) fullPlayer.showModal(); };
    lookup('player-open').addEventListener('click',openPlayer);
    lookup('player-dismiss').addEventListener('click',dismissPlayer);
    player.addEventListener('click',event => { if (!event.target.closest('button')) openPlayer(); });
    lookup('player-close').addEventListener('click',() => { if (trimEditor.close()) fullPlayer.close(); });
    fullPlayer.addEventListener('cancel',event => { if (!trimEditor.close()) event.preventDefault(); });
    fullPlayer.addEventListener('click',event => {
        if (event.target !== fullPlayer) return;
        const box = fullPlayer.getBoundingClientRect();
        if ((event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) && trimEditor.close()) fullPlayer.close();
    });
    function jump(seconds) {
        if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
        trimEditor.seek();
        seekTo((audio.currentTime || 0)+seconds);
        seeking = false; cleanup.reset(); renderPosition(); savePosition();
    }
    function adjacent(delta) {
        const album = albums.find(album => album.id === active?.albumId), index = album?.tracks.findIndex(track => track.id === active?.id) ?? -1;
        if (index >= 0 && album.tracks[index + delta]) play(album.tracks[index + delta]);
    }
    lookup('player-back').addEventListener('click',() => jump(-15));
    lookup('player-forward').addEventListener('click',() => jump(15));
    lookup('player-previous').addEventListener('click',() => adjacent(-1));
    lookup('player-next').addEventListener('click',() => adjacent(1));
    if (navigator.mediaSession) for (const [action,handler] of Object.entries({ play:() => { if (active && audio.paused) play(active); },pause:pausePlayback,seekbackward:event => jump(-(event.seekOffset || 15)),seekforward:event => jump(event.seekOffset || 15),seekto:event => { if (Number.isFinite(event.seekTime)) jump(timeline().start+event.seekTime-audio.currentTime); },previoustrack:() => adjacent(-1),nexttrack:() => adjacent(1) })) {
        try { navigator.mediaSession.setActionHandler(action,handler); } catch { /* This action is unavailable on some phones. */ }
    }
    seek.addEventListener("input", () => {
        seeking = true;
        renderPosition();
    });
    seek.addEventListener("change", () => {
        const position = Number(seek.value);
        seeking = false;
        trimEditor.seek(); seekTo(timeline().start+position);
        renderPosition();
        savePosition();
    });
    seek.addEventListener("blur", () => {
        seeking = false;
        renderPosition();
    });
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && fullPlayer.open && settings.open) {
            settings.open = false;
            settings.querySelector("summary").focus();
        }
    });

    const savedVolume = preference("lecture-flow-volume");
    audio.volume = 0.5;
    lookup("volume-setting").hidden = audio.volume !== 0.5;
    const volumeLevel = savedVolume === null ? 1 : Number(savedVolume);
    audio.volume = Number.isFinite(volumeLevel) ? Math.min(1, Math.max(0, volumeLevel)) : 1;
    volume.value = String(audio.volume);
    volume.addEventListener("input", () => {
        audio.volume = Number(volume.value);
        preference("lecture-flow-volume", audio.volume);
    });

    speed.value = preference("lecture-flow-speed") || "1";
    speed.addEventListener("change", () => {
        audio.playbackRate = Number(speed.value) || 1;
        preference("lecture-flow-speed", audio.playbackRate);
    });
    audio.addEventListener("loadedmetadata", () => {
        if (!active) return;
        audio.playbackRate = Number(speed.value) || 1;
        const range=bounds(), saved=trimEditor.editing() ? editResumeAt : startFromBeginning ? 0 : Number(preference('lecture-flow-position-'+active?.id));
        if (!range.valid) {pausePlayback();playerStatus.textContent='The saved trim does not fit this recording. Please adjust it.';return;}
        audio.currentTime = saved>=range.start && saved<range.end-1 ? saved : range.start;
        positionReady = true;
        renderPosition(); scheduleEnd();
    });
    audio.addEventListener("durationchange", () => {renderPosition();scheduleEnd();});
    audio.addEventListener("timeupdate", () => {
        scheduleEnd(); renderPosition();
        const now = Date.now();
        if (now - lastStored < 2500) return;
        lastStored = now;
        savePosition();
    });
    audio.addEventListener("play", () => {renderPlayback();scheduleEnd();});
    audio.addEventListener("playing",scheduleEnd);
    audio.addEventListener("ratechange",scheduleEnd);
    for (const event of ["pause", "ended", "seeked"]) {
        audio.addEventListener(event, () => {
            const range=bounds();if (!trimEditor.editing() && range.valid && audio.currentTime>=range.end-0.02) clipEnded=true;
            scheduleEnd(); savePosition();
            renderPlayback();
            if (event !== 'seeked') continueAlbum();
        });
    }
    audio.addEventListener("error", () => {
        if (!active) return;
        playbackRequest = null;
        playerStatus.textContent = "This lecture could not be played. Tap Play to try again.";
        renderPlayback();
    });
    window.addEventListener("pagehide", () => {clearTimeout(endTimer);savePosition();});
    filter.addEventListener("input", () => {
        const route = new URL(location.href);
        if (filter.value.trim()) route.searchParams.set("q", filter.value.trim());
        else route.searchParams.delete("q");
        history.replaceState(null, "", route);
        draw();
    });
    async function loadLibrary(focus = false) {
        if (libraryAbort) return;
        focusLoaded ||= focus;
        libraryAbort = new AbortController();
        lastLibraryCheck = Date.now();
        const signal = combineAbortSignals([libraryAbort.signal,AbortSignal.timeout(20000)]);
        if (!loaded) lectureLoadingMessage();
        try {
            const response = await awaitWithSignal(fetch(endpoint + '/api/lectures/library', {cache:'no-store',credentials:'omit',signal}),signal);
            if (!response.ok) throw new Error('Lectures could not be loaded. Please try again.');
            let catalog;
            try { catalog = await awaitWithSignal(response.json(),signal); }
            catch { throw new Error('The lecture list could not be read. Please try again.'); }
            if (libraryAbort.signal.aborted) return;
            if (!lectureCatalogValid(catalog)) throw new Error('The lecture list could not be read. Please try again.');
            const snapshot = JSON.stringify(catalog);
            if (snapshot === catalogSnapshot) return;
            albums = buildCatalog(catalog.lectures,catalog.albums);
            catalogSnapshot = snapshot;
            if (loaded) {
                // Refresh the published list and next-track queue without reloading the player.
                const library = lookup('listening-library');
                if (library.hidden) renderPlayback();
                else keepPosition(library, () => showRoute(false, true));
                return;
            }
            loaded = true;
            showRoute();
            if (focusLoaded && document.visibilityState === 'visible') (lookup('featured-title') || heading).focus({preventScroll:true});
        } catch (error) {
            // Background failures leave the last good catalog usable until the next check.
            if (!loaded) lectureRetryMessage(signal.aborted ? 'Lectures took too long to load. Please try again.' : error.message,loadLibrary,focusLoaded);
        } finally {
            libraryAbort = null;
        }
    }
    function refreshLibrary() {
        if (loaded && !document.hidden && (active || !lookup('listening-library').hidden) && !trimEditor.editing()) void loadLibrary();
    }
    document.addEventListener('visibilitychange', refreshLibrary);
    window.addEventListener('focus', refreshLibrary);
    window.addEventListener('online', refreshLibrary);
    window.addEventListener('pageshow', event => { if (event.persisted) refreshLibrary(); });
    setInterval(refreshLibrary, 120000);
    void loadLibrary();
}

let lectureEntryPending = false;
async function lecturePlayerEntry(focus = false) {
  if (lectureEntryPending) return;
  lectureEntryPending = true; let started = false; lectureLoadingMessage();
  try { const endpoint = await calendarConfig(); if (!endpoint) throw new Error('The lecture library is being set up.'); started = true; lectureListen(endpoint,focus); }
  catch (error) { lectureRetryMessage(started ? 'The lecture player could not start. Reload to try again.' : error.message,started ? () => location.reload() : lecturePlayerEntry,focus); }
  finally { lectureEntryPending = false; }
}
if (document.getElementById('listening-library')) void lecturePlayerEntry();
