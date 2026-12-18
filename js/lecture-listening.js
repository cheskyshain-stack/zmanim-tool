// Count media that actually advances, with skipped and repeated sections removed.
export function mergeListeningRanges(ranges) {
  const merged = [];
  for (const [start,end] of [...ranges].sort((a,b) => a[0]-b[0])) {
    if (end <= start) continue;
    const last = merged.at(-1);
    if (last && start <= last[1] + 0.01) last[1] = Math.max(last[1],end);
    else merged.push([start,end]);
  }
  return merged;
}

export function createLectureListening(audio, send, { now = () => performance.now(), uuid = () => crypto.randomUUID() } = {}) {
  let play = null, last = null, sentAt = 0, sentRanges = '', enabled = true;
  const audible = () => !audio.paused && !audio.ended && !audio.seeking && !audio.muted && audio.volume > 0;
  function tick() {
    const at = now(), position = audio.currentTime;
    if (play && last && Number.isFinite(audio.duration) && audio.duration > 0 && audio.duration <= 86400) {
      const delta = position-last.position, elapsed = Math.max(0,(at-last.at)/1000);
      if (delta > 0 && delta <= elapsed*last.rate + 0.5) {
        const ranges = mergeListeningRanges([...play.ranges,[Math.max(0,last.position),Math.min(position,audio.duration)]]);
        if (ranges.length <= 512) play.ranges = ranges;
      }
    }
    last = play && audible() ? { at,position,rate:audio.playbackRate } : null;
  }
  function flush() {
    if (!play?.ranges.length || !Number.isFinite(audio.duration) || audio.duration <= 0 || audio.duration > 86400) return;
    const ranges = play.ranges.map(([a,b]) => [Math.ceil(a*100)/100,Math.floor(b*100)/100]).filter(([a,b]) => b>a);
    const signature = JSON.stringify([audio.duration,ranges]);
    if (!ranges.length || signature === sentRanges) return;
    sentRanges = signature; sentAt = now();
    try { send({ id:play.id,seq:++play.seq,album:play.album,track:play.track,duration:audio.duration,ranges }); } catch { /* Playback never depends on reporting. */ }
  }
  function select(track) {
    tick(); flush(); last = null;
    play = enabled ? { id:uuid(),seq:0,album:track.albumId,track:track.id,ranges:[] } : null;
    sentAt = 0; sentRanges = '';
  }
  const update = () => { tick(); if (!sentRanges || now()-sentAt >= 15000) flush(); };
  audio.addEventListener('playing',() => { last = audible() && play ? { at:now(),position:audio.currentTime,rate:audio.playbackRate } : null; });
  audio.addEventListener('timeupdate',update);
  audio.addEventListener('seeking',() => { last = null; flush(); });
  audio.addEventListener('seeked',() => { last = audible() && play ? { at:now(),position:audio.currentTime,rate:audio.playbackRate } : null; });
  for (const event of ['pause','waiting','error','ended']) audio.addEventListener(event,() => { tick(); flush(); last = null; });
  for (const event of ['ratechange','volumechange']) audio.addEventListener(event,tick);
  return { select, setEnabled(value) { tick(); flush(); enabled = !!value; play = null; last = null; }, beforeSeek() { tick(); flush(); last = null; }, flush() { tick(); flush(); }, stop() { tick(); flush(); last = null; } };
}
