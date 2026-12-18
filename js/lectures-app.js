import { calendarConfig } from './calendar/api.js';
import { installLectureTracking } from './lecture-tracking.js';
import { connectSpeechCleanup } from './lecture-clarity.js';
import './account-presence.js';

function lectureListen(endpoint) {
    const lookup = id => document.getElementById(id);
    const audio = lookup("audio");
    audio.crossOrigin = "anonymous";
    const listening = installLectureTracking(audio,endpoint);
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
    let albums = [];
    let currentAlbum;
    let loaded = false;
    let featuredAction;
    let trackButtons = new Map();
    let lastStored = 0;
    let seeking = false;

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
        if (active && audio.readyState && Number.isFinite(audio.currentTime)) {
            preference("lecture-flow-position-" + active.id, audio.ended ? 0 : audio.currentTime);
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
        const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
        const position = seeking ? Number(seek.value) : audio.currentTime || 0;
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
        if (navigator.mediaSession?.setPositionState && duration > 0) {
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
            image.decoding = "async";
            image.loading = eager ? "eager" : "lazy";
            image.addEventListener("load", () => { mark.hidden = true; }, { once: true });
            image.addEventListener("error", () => image.remove(), { once: true });
            image.src = cover;
            container.append(image);
        }
        return container;
    }

    function selectedIn(album) {
        const recent = preference("lecture-flow-last-album-track-" + album.id);
        return album.tracks.find(track => track.id === recent) || album.tracks[0];
    }

    function renderPlayback() {
        const playing = !audio.paused && !audio.ended;
        playButton.dataset.playing = String(playing);
        playButton.setAttribute("aria-label", playing ? "Pause" : "Play");
        fullPlay.dataset.playing = String(playing);
        fullPlay.setAttribute('aria-label',playing ? 'Pause' : 'Play');
        const album = albums.find(album => album.id === active?.albumId), index = album?.tracks.findIndex(t => t.id === active?.id) ?? -1;
        lookup('player-previous').disabled = index <= 0;
        lookup('player-next').disabled = index < 0 || index >= (album?.tracks.length || 0) - 1;
        if (navigator.mediaSession) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
        for (const [id, entry] of trackButtons) {
            const selected = active?.id === id;
            const audible = playing && selected;
            entry.button.dataset.playing = String(audible);
            entry.button.setAttribute("aria-label", (audible ? "Pause " : "Play ") + entry.track.title);
            if (selected) entry.button.setAttribute("aria-current", "true");
            else entry.button.removeAttribute("aria-current");
        }
        if (featuredAction) {
            const track = selectedIn(currentAlbum);
            const selected = active?.id === track.id;
            const audible = playing && selected;
            const saved = Number(preference("lecture-flow-position-" + track.id)) > 0;
            featuredAction.button.dataset.playing = String(audible);
            featuredAction.label.textContent = audible ? "Pause"
                : (selected && !audio.ended && audio.currentTime > 0) || saved ? "Continue listening"
                : "Play lecture";
        }
    }

    function play(lecture) {
        if (active?.id !== lecture.id) {
            savePosition();
            listening.select(lecture);
            active = lecture;
            lastStored = 0;
            seeking = false;
            preference("lecture-flow-last-album-track-" + lecture.albumId, lecture.id);
            lookup("player-title").textContent = lecture.title;
            lookup("player-album").textContent = lecture.album;
            lookup('full-player-title').textContent = lecture.title;
            lookup('full-player-album').textContent = lecture.album;
            art(lookup("dock-art"), lecture.cover, true);
            art(lookup('full-player-art'),lecture.cover,true);
            if (navigator.mediaSession && window.MediaMetadata) navigator.mediaSession.metadata = new MediaMetadata({ title:lecture.title,album:lecture.album,artist:'Lakewood Commons' });
            audio.src = lecture.media;
            cleanup.reset();
            renderPosition();
        } else if (!audio.paused && !audio.ended) {
            audio.pause();
            return;
        } else if (audio.error) {
            audio.load();
        }
        if (audio.ended) listening.select(lecture);
        player.hidden = false;
        document.body.classList.add("has-player");
        playerStatus.textContent = "";
        cleanup.start();
        audio.play().catch(error => {
            if (active?.id === lecture.id && error.name !== "AbortError") {
                playerStatus.textContent = "Tap Play in the player to continue.";
                renderPlayback();
            }
        });
        renderPlayback();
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
                    title: track.title, id: track.id ?? album.id + "/" + index, media: endpoint + (track.media ?? media + index),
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

    function showRoute(focusHeading = false) {
        const query = new URLSearchParams(location.search);
        const id = query.get("album");
        currentAlbum = id !== null ? albums.find(album => album.id === id)
            : query.get("view") !== "albums" && albums.length === 1 ? albums[0] : undefined;
        filter.value = query.get("q") ?? "";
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

    document.addEventListener("click", event => {
        const link = event.target.closest("a[data-library-route]");
        if (!loaded || !link || event.defaultPrevented || event.button !== 0 ||
            event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        if (link.href !== location.href) history.pushState(null, "", link.href);
        showRoute(true);
    });
    window.addEventListener("popstate", () => { if (loaded) showRoute(); });

    playButton.addEventListener("click", () => { if (active) play(active); });
    fullPlay.addEventListener('click',() => { if (active) play(active); });
    const openPlayer = () => { if (active && !fullPlayer.open) fullPlayer.showModal(); };
    lookup('player-open').addEventListener('click',openPlayer);
    player.addEventListener('click',event => { if (!event.target.closest('button')) openPlayer(); });
    lookup('player-close').addEventListener('click',() => fullPlayer.close());
    fullPlayer.addEventListener('click',event => {
        if (event.target !== fullPlayer) return;
        const box = fullPlayer.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) fullPlayer.close();
    });
    function jump(seconds) {
        if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
        listening.beforeSeek();
        audio.currentTime = Math.max(0,Math.min(audio.duration,(audio.currentTime || 0) + seconds));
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
    if (navigator.mediaSession) for (const [action,handler] of Object.entries({ play:() => { if (active && audio.ended) listening.select(active); cleanup.start(); audio.play().catch(() => {}); },pause:() => audio.pause(),seekbackward:event => jump(-(event.seekOffset || 15)),seekforward:event => jump(event.seekOffset || 15),seekto:event => { if (Number.isFinite(event.seekTime)) jump(event.seekTime - audio.currentTime); },previoustrack:() => adjacent(-1),nexttrack:() => adjacent(1) })) {
        try { navigator.mediaSession.setActionHandler(action,handler); } catch { /* This action is unavailable on some phones. */ }
    }
    seek.addEventListener("input", () => {
        seeking = true;
        renderPosition();
    });
    seek.addEventListener("change", () => {
        seeking = false;
        listening.beforeSeek(); audio.currentTime = Number(seek.value);
        renderPosition();
        savePosition();
    });
    seek.addEventListener("blur", () => {
        seeking = false;
        renderPosition();
    });
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && settings.open) {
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
        audio.playbackRate = Number(speed.value) || 1;
        const saved = Number(preference("lecture-flow-position-" + active?.id));
        if (saved > 0 && saved < audio.duration - 1) audio.currentTime = saved;
        renderPosition();
    });
    audio.addEventListener("durationchange", renderPosition);
    audio.addEventListener("timeupdate", () => {
        renderPosition();
        const now = Date.now();
        if (now - lastStored < 2500) return;
        lastStored = now;
        savePosition();
    });
    audio.addEventListener("play", renderPlayback);
    for (const event of ["pause", "ended", "seeked"]) {
        audio.addEventListener(event, () => {
            savePosition();
            renderPlayback();
        });
    }
    audio.addEventListener("error", () => {
        playerStatus.textContent = "This lecture could not be played. Tap Play to try again.";
        renderPlayback();
    });
    window.addEventListener("pagehide", savePosition);
    filter.addEventListener("input", () => {
        const route = new URL(location.href);
        if (filter.value.trim()) route.searchParams.set("q", filter.value.trim());
        else route.searchParams.delete("q");
        history.replaceState(null, "", route);
        draw();
    });
    fetch(endpoint + "/api/lectures/library", { cache: "no-store", credentials: "omit" })
        .then(response => {
            if (!response.ok) throw new Error("Lectures could not be loaded.");
            return response.json();
        })
        .then(({ lectures: standalone, albums: published }) => {
            albums = buildCatalog(standalone, published);
            loaded = true;
            showRoute();
        })
        .catch(error => { message.textContent = error.message; });
}

async function lecturePlayerEntry() {
  try { const endpoint = await calendarConfig(); if (!endpoint) throw new Error('The lecture library is being set up.'); lectureListen(endpoint); }
  catch (error) { document.getElementById('message').textContent = error.message; }
}
if (document.getElementById('listening-library')) void lecturePlayerEntry();
