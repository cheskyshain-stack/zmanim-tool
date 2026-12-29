const SIZE = 512;

/** Raster artwork includes the listening page's background, even for transparent logos. */
function squareArtwork(image) {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = SIZE;
    const context = canvas.getContext('2d');
    const background = context.createRadialGradient(SIZE*.23,SIZE*.12,0,SIZE*.23,SIZE*.12,SIZE);
    background.addColorStop(0,'#3a5d4a'); background.addColorStop(.72,'#162b26');
    context.fillStyle = background; context.fillRect(0,0,SIZE,SIZE);
    if (image) {
        const scale = Math.min(SIZE/image.naturalWidth,SIZE/image.naturalHeight);
        const width = image.naturalWidth*scale, height = image.naturalHeight*scale;
        context.drawImage(image,(SIZE-width)/2,(SIZE-height)/2,width,height);
    } else {
        context.fillStyle = '#a5eadb'; context.beginPath();
        if (context.roundRect) context.roundRect(192,192,128,128,32); else context.rect(192,192,128,128);
        context.fill();
        context.fillStyle = '#122b2a';
        for (const [index,height] of [26,40,58,40,26].entries()) context.fillRect(224+index*14,256-height/2,8,height);
    }
    return [{src:canvas.toDataURL('image/png'),sizes:SIZE+'x'+SIZE,type:'image/png'}];
}

/** Keep artwork for the playing recording, independent of the album being browsed. */
export function lectureMediaArtwork() {
    let selection = 0, fallback;
    const covers = new Map();
    return lecture => {
        if (!navigator.mediaSession || !window.MediaMetadata) return;
        const current = ++selection;
        if (!lecture) {
            // Invalidate pending decodes too, so a late cover cannot revive a dismissed player.
            try { navigator.mediaSession.metadata = null; } catch { /* Optional on older phones. */ }
            return;
        }
        const cover = lecture.cover;
        const publish = artwork => {
            if (current !== selection) return;
            try { navigator.mediaSession.metadata = new MediaMetadata({title:lecture.title,album:lecture.album,artist:'Lakewood Commons',artwork}); }
            catch { /* Artwork support varies between phones. Playback stays available. */ }
        };
        try { fallback ||= squareArtwork(); } catch { fallback = []; }
        if (!cover) { publish(fallback); return; }
        let entry = covers.get(cover);
        publish(entry?.artwork || fallback);
        if (!entry) {
            if (covers.size >= 24) covers.delete(covers.keys().next().value);
            entry = {}; covers.set(cover,entry);
            entry.pending = (async () => {
                const image = new Image(); image.crossOrigin = 'anonymous'; image.referrerPolicy = 'no-referrer'; image.decoding = 'async'; image.src = cover;
                await image.decode();
                entry.artwork = squareArtwork(image); return entry.artwork;
            })().catch(() => { if (covers.get(cover) === entry) covers.delete(cover); return null; });
        }
        if (!entry.artwork) void entry.pending.then(artwork => { if (artwork) publish(artwork); });
    };
}
