import { calendarSession, rememberedCalendarSession } from './calendar/api.js';
import { createLectureListening } from './lecture-listening.js';

export function installLectureTracking(audio, endpoint, playbackWindow = () => ({start:0,duration:audio.duration})) {
  if (!globalThis.crypto?.randomUUID) return {select() {},beforeSeek() {},setEnabled() {}};
  function browserListener() {
    try {
      const key = 'lakewood-commons-lecture-listener-v1';
      let id = localStorage.getItem(key);
      if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id || '')) { id = crypto.randomUUID(); localStorage.setItem(key,id); }
      return id;
    } catch { return null; }
  }
  const excluded = () => {
    try { if (localStorage.getItem('zmanim-nocount')) return true; } catch { return true; }
    if (location.protocol !== 'https:' || location.hostname !== 'baismedrashoflakewoodcommons.org' || document.prerendering) return true;
    for (const address of [location.href,performance.getEntriesByType('navigation')[0]?.name || location.href]) {
      const url = new URL(address), hash = new URLSearchParams(url.hash.slice(1));
      if (url.searchParams.has('website-preview') || hash.has('setup') || hash.has('invite')) return true;
    }
    return [calendarSession(),rememberedCalendarSession()].some(session => session?.user?.role === 'owner' || session?.user?.statisticsExcluded === true);
  };
  async function send(record, retry = true) {
    if (excluded()) return;
    try {
      const session = calendarSession() || rememberedCalendarSession();
      const browser = browserListener();
      const response = await fetch(endpoint + '/api/lectures/listening', { method:'POST',headers:{'Content-Type':'application/json',...(session ? {Authorization:'Bearer ' + session.token} : {})},body:JSON.stringify({...record,...(browser ? {browser} : {})}),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',keepalive:true });
      if (response.status >= 500 && retry) setTimeout(() => void send(record,false),2000);
    } catch { if (retry) setTimeout(() => void send(record,false),2000); }
  }
  const measured = {
    addEventListener:(...args) => audio.addEventListener(...args),
    get currentTime() { const range=playbackWindow(); return Math.max(0,Math.min(range.duration,audio.currentTime-range.start)); },
    get duration() { return playbackWindow().duration; },
    get playbackRate() { return audio.playbackRate; },
    get paused() { return audio.paused; }, get ended() { return audio.ended; },
    get seeking() { return audio.seeking; }, get muted() { return audio.muted; }, get volume() { return audio.volume; },
  };
  const meter = createLectureListening(measured,record => void send(record));
  window.addEventListener('pagehide',meter.stop);
  document.addEventListener('visibilitychange',() => { if (document.hidden) meter.flush(); });
  return meter;
}
