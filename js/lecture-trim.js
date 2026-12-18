export function lecturePlaybackWindow(trim, sourceDuration) {
  const start = trim?.start ?? 0;
  const end = Math.min(trim?.end ?? sourceDuration,sourceDuration);
  const valid = Number.isFinite(sourceDuration) && sourceDuration > 0 && Number.isFinite(start) && start >= 0 && Number.isFinite(end) && end > start;
  return {start,end,duration:valid ? end-start : 0,valid};
}
export function validatedLectureTrim(body) {
  const fail = message => { throw Object.assign(new Error(message),{status:400}); };
  if (!body || Object.keys(body).some(key => !['revision','start','end','duration'].includes(key)) || !Number.isSafeInteger(body.revision) || body.revision < 0
    || !Number.isFinite(body.duration) || body.duration <= 0 || body.duration > 86400 || !Number.isFinite(body.start) || body.start < 0
    || body.end !== null && !Number.isFinite(body.end)) fail('Enter valid start and end times.');
  const end = body.end ?? body.duration;
  if (end > body.duration || end-body.start < 0.25) fail('The end must be after the start and within the recording.');
  return body.start === 0 && body.end === null ? null : {start:body.start,end:body.end,sourceDuration:body.duration};
}
export function parseLectureTrimTime(value) {
  if (typeof value !== 'string' || !/^\d+(?::\d{1,2}){0,2}(?:\.\d{1,3})?$/.test(value.trim())) return NaN;
  const parts = value.trim().split(':').map(Number);
  if (parts.slice(1).some(part => part >= 60)) return NaN;
  return parts.reduce((total,part) => total*60+part,0);
}
export function formatLectureTrimTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const tenths = Math.floor((seconds+1e-7)*10), whole = Math.floor(tenths/10), fraction = tenths%10 ? '.'+tenths%10 : '';
  return (whole >= 3600 ? Math.floor(whole/3600)+':'+String(Math.floor(whole/60)%60).padStart(2,'0') : Math.floor(whole/60)) + ':'+String(whole%60).padStart(2,'0')+fraction;
}
