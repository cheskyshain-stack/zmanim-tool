import { mergeListeningRanges } from '../../js/lecture-listening.js';

const fail = (message,status = 400) => { throw Object.assign(new Error(message),{status}); };
export function listeningSubmission(body) {
  if (!body || Object.keys(body).some(key => !['id','seq','album','track','duration','ranges','browser'].includes(key))
    || typeof body.id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(body.id)
    || typeof body.album !== 'string' || !/^[a-f0-9-]{36}$/.test(body.album) || typeof body.track !== 'string' || !/^[A-Za-z0-9_-]{10,120}$/.test(body.track)
    || body.browser !== undefined && (typeof body.browser !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(body.browser))
    || !Number.isSafeInteger(body.seq) || body.seq < 1 || body.seq > 100000
    || !Number.isFinite(body.duration) || body.duration <= 0 || body.duration > 86400
    || !Array.isArray(body.ranges) || !body.ranges.length || body.ranges.length > 512
    || body.ranges.some(pair => !Array.isArray(pair) || pair.length !== 2 || !pair.every(Number.isFinite) || pair[0] < 0 || pair[1] <= pair[0] || pair[1] > body.duration)) fail('Enter valid lecture listening information.');
  return { ...body,ranges:mergeListeningRanges(body.ranges) };
}
export async function initializeLectureStatistics(storage, at = new Date().toISOString()) {
  storage.sql.exec(`CREATE TABLE IF NOT EXISTS lecture_plays (id TEXT PRIMARY KEY, track TEXT NOT NULL, album TEXT NOT NULL, title TEXT NOT NULL, album_title TEXT NOT NULL, started_at TEXT NOT NULL, seq INTEGER NOT NULL, duration REAL NOT NULL, ranges TEXT NOT NULL)`);
  storage.sql.exec(`CREATE INDEX IF NOT EXISTS lecture_plays_started ON lecture_plays(started_at)`);
  storage.sql.exec(`CREATE TABLE IF NOT EXISTS lecture_samples (play TEXT NOT NULL, seq INTEGER NOT NULL, at TEXT NOT NULL, heard REAL NOT NULL, duration REAL NOT NULL, PRIMARY KEY(play,seq))`);
  storage.sql.exec(`CREATE TABLE IF NOT EXISTS lecture_listeners (play TEXT PRIMARY KEY, listener TEXT NOT NULL, kind TEXT NOT NULL, at TEXT NOT NULL)`);
  if (!await storage.get('config:listening-start')) await storage.put('config:listening-start',at);
  if (!await storage.get('config:listener-start')) await storage.put('config:listener-start',at);
}
export function recordLectureListening(storage, body, album, at = new Date().toISOString(), listener = null) {
  if (listener !== null && !/^(account|browser):[a-f0-9]{64}$/.test(listener)) fail('Enter valid internal listener information.');
  return storage.transactionSync(() => {
    const sql = storage.sql, previous = [...sql.exec('SELECT * FROM lecture_plays WHERE id=?',body.id)][0];
    if (previous && previous.track !== body.track) fail('This play belongs to another recording.');
    if (previous && previous.seq >= body.seq) return;
    const track = album?.tracks.find(track => track.id === body.track);
    if (!previous && (!album?.published || !track?.published || track.missing)) fail('This lecture is unavailable.',404);
    if (previous && Math.abs(previous.duration-body.duration) > Math.max(1,previous.duration*0.01)) fail('The recording duration changed. Start a new play.');
    const ranges = mergeListeningRanges([...(previous ? JSON.parse(previous.ranges) : []),...body.ranges]).map(([a,b]) => [Math.min(a,body.duration),Math.min(b,body.duration)]);
    if (ranges.length > 1024) fail('This play has too many separate sections. Start a new play.');
    const heard = Math.min(body.duration,ranges.reduce((total,[a,b]) => total+b-a,0));
    sql.exec(`INSERT INTO lecture_plays VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET seq=excluded.seq,duration=excluded.duration,ranges=excluded.ranges`,body.id,body.track,body.album,track?.title || previous.title,album?.title || previous.album_title,previous?.started_at || at,body.seq,body.duration,JSON.stringify(ranges));
    sql.exec('INSERT INTO lecture_samples VALUES (?,?,?,?,?)',body.id,body.seq,at,heard,body.duration);
    if (listener) sql.exec('INSERT OR IGNORE INTO lecture_listeners VALUES (?,?,?,?)',body.id,listener,listener.split(':')[0],at);
  });
}
const selectedPlays = `WITH latest AS (SELECT s.play,MAX(s.seq) AS seq FROM lecture_samples s JOIN lecture_plays p ON p.id=s.play WHERE p.started_at>=? AND p.started_at<? AND s.at<? GROUP BY s.play), selected AS (SELECT p.*,s.heard,s.at,MIN(100,100.0*s.heard/s.duration) AS percent,ident.listener,ident.kind AS listener_kind FROM latest l JOIN lecture_plays p ON p.id=l.play JOIN lecture_samples s ON s.play=l.play AND s.seq=l.seq LEFT JOIN lecture_listeners ident ON ident.play=p.id AND ident.at<?)`;
const listenerCounts = `COUNT(DISTINCT listener) AS listenerCount,COUNT(listener) AS identifiedPlays,COUNT(DISTINCT CASE WHEN listener_kind='account' THEN listener END) AS accounts,COUNT(DISTINCT CASE WHEN listener_kind='browser' THEN listener END) AS guestBrowsers`;
function listenerSummary(row, range, startedAt) {
  const unidentifiedPlays = row.plays-row.identifiedPlays;
  const coverage = range.until <= startedAt ? 'not-tracked' : range.since < startedAt || unidentifiedPlays > 0 ? 'partial' : 'complete';
  const known = coverage !== 'not-tracked' && (row.identifiedPlays > 0 || row.plays === 0);
  return {startedAt,coverage,total:known ? row.listenerCount : null,accounts:known ? row.accounts : null,guestBrowsers:known ? row.guestBrowsers : null,identifiedPlays:row.identifiedPlays,unidentifiedPlays};
}
export async function lectureStatisticsReport(storage, range, albums, params) {
  const startedAt = await storage.get('config:listening-start');
  const listenerStartedAt = await storage.get('config:listener-start');
  const coverage = range.until <= startedAt ? 'not-tracked' : range.since < startedAt ? 'partial' : 'complete';
  const base = {schemaVersion:1,timezone:range.timezone,range,snapshotAt:range.snapshotAt,startedAt,coverage};
  const bindings = [range.since,range.until,range.until,range.until], track = params.get('track');
  if (track !== null) {
    if (!/^[A-Za-z0-9_-]{10,120}$/.test(track)) fail('Choose a recording.');
    let before = null;
    if (params.has('before')) {
      try { before = JSON.parse(params.get('before')); } catch { fail('Choose a valid page.'); }
      if (!Array.isArray(before) || before.length !== 2 || !Number.isFinite(Date.parse(before[0])) || !/^[a-f0-9-]{36}$/.test(before[1])) fail('Choose a valid page.');
    }
    const rows = [...storage.sql.exec(selectedPlays + ` SELECT id,started_at,percent FROM selected WHERE track=?${before ? ' AND (started_at<? OR (started_at=? AND id<?))' : ''} ORDER BY started_at DESC,id DESC LIMIT 26`,...bindings,track,...(before ? [before[0],before[0],before[1]] : []))];
    return {...base,track,plays:rows.slice(0,25).map(row => ({at:row.started_at,percent:row.percent})),next:rows.length > 25 ? JSON.stringify([rows[24].started_at,rows[24].id]) : null};
  }
  const current = new Map(albums.flatMap(album => album.tracks.map(t => [t.id,{title:t.title,album:album.title}])));
  const rows = [...storage.sql.exec(selectedPlays + ` SELECT track,MAX(title) AS title,MAX(album_title) AS album,COUNT(*) AS plays,AVG(percent) AS averagePercent,MAX(percent) AS mostPercent,SUM(percent>=50) AS halfway,SUM(percent>=90) AS almostAll,SUM(percent<25) AS below25,SUM(percent>=25 AND percent<50) AS from25,SUM(percent>=50 AND percent<75) AS from50,SUM(percent>=75 AND percent<90) AS from75,${listenerCounts} FROM selected GROUP BY track ORDER BY plays DESC,track`,...bindings)].map(row => { const {listenerCount,identifiedPlays,accounts,guestBrowsers,...values} = row; return {...values,...current.get(row.track),listeners:listenerSummary(row,range,listenerStartedAt)}; });
  const audience = [...storage.sql.exec(selectedPlays + ` SELECT COUNT(*) AS plays,${listenerCounts} FROM selected`,...bindings)][0];
  const plays = rows.reduce((sum,row) => sum+row.plays,0);
  const totals = coverage === 'not-tracked' ? null : {plays,lectures:rows.length,averagePercent:plays ? rows.reduce((sum,row) => sum+row.averagePercent*row.plays,0)/plays : null,halfway:rows.reduce((sum,row) => sum+row.halfway,0),almostAll:rows.reduce((sum,row) => sum+row.almostAll,0)};
  return {...base,totals,lectures:rows,listeners:listenerSummary(audience,range,listenerStartedAt)};
}
