// Real local HTTP responses, including stalled headers/bodies. No production request.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';

test('public JSON loads share only in-flight input, bound full reads and recover without changing date or error semantics', async () => {
  const files = new Map(await Promise.all(['published','parsha_chutz','parsha_ey','parsha_names','special_days'].map(async name => ['/data/'+name+'.json',await fs.readFile(new URL('../data/'+name+'.json',import.meta.url),'utf8')])));
  let mode='healthy'; const calls=[],deadlines=[];
  const server=http.createServer((request,response) => {
    calls.push(request.url);
    if(mode==='headers') return;
    response.setHeader('Content-Type','application/json');
    if(mode==='body') { response.writeHead(200);response.write('{');return; }
    if(mode==='missing') {response.writeHead(404);response.end('Missing');return;}
    if(mode==='filter') {response.setHeader('Content-Type','text/html');response.end('<!DOCTYPE html><title>Example filter</title>');return;}
    if(mode==='invalid') {response.end('{"notScheduleData":true}');return;}
    // A small delay makes simultaneous callers overlap without fake network behavior.
    setTimeout(()=>response.end(files.get(request.url)||'{}'),10);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const originalFetch=globalThis.fetch,originalTimeout=AbortSignal.timeout,originalLocation=globalThis.location;
  globalThis.location={origin};
  AbortSignal.timeout=milliseconds=>{deadlines.push(milliseconds);return originalTimeout.call(AbortSignal,300);};
  globalThis.fetch=(path,options)=>{
    assert.equal(options.cache,'no-cache');assert(options.signal instanceof AbortSignal);
    return originalFetch(new URL(path,origin),options);
  };
  let serial=0;
  const tables=()=>import('../js/data-loader.js?public-data-test='+serial++);
  const published=()=>import('../js/publish.js?public-data-test='+serial++);
  try {
    const t=await tables(),before=calls.length;
    const [one,two]=await Promise.all([t.loadTables(),t.loadTables()]);
    assert.strictEqual(one,two);assert.equal(calls.length-before,4,'Concurrent table readers download each of four files once');
    await t.loadTables();assert.equal(calls.length-before,4,'Successful immutable tables remain cached');

    for(const stalled of ['headers','body']) {
      mode=stalled;const retry=await tables();
      await assert.rejects(retry.loadTables(),/could not be reached/,'A stalled '+stalled+' response settles');
      mode='healthy';const recovered=await retry.loadTables();assert(recovered.parshaChutz&&recovered.specialDays,'A failed table promise does not poison retry');
      const pub=await published();mode=stalled;
      await assert.rejects(pub.loadPublished(),/abort|timeout/i,'Published '+stalled+' reads include a deadline');
      mode='healthy';assert(Array.isArray((await pub.loadPublished()).sheets));
    }

    mode='filter';const filtered=await tables();
    await assert.rejects(filtered.loadTables(),error=>error.blockedUrl?.startsWith(origin+'/data/')&&/answering for the site/.test(error.message),'Table filter diagnosis survives');
    const pub=await published();
    await assert.rejects(pub.loadPublished(),error=>error.message==='blocked'&&error.blockedUrl===origin+'/data/published.json');
    mode='healthy';assert(Array.isArray((await pub.loadPublished()).sheets));

    mode='missing';const missing=await published(),count=calls.length;
    const absent=await Promise.allSettled([missing.fetchPublished(),missing.loadPublished()]);
    assert.equal(calls.length-count,1);assert.deepEqual(absent[0],{status:'fulfilled',value:{data:null}});
    assert.equal(absent[1].status,'rejected');assert.match(absent[1].reason.message,/Schedule download failed: 404/);
    mode='healthy';assert((await missing.fetchPublished()).data);

    mode='invalid';const invalidTables=await tables();await assert.rejects(invalidTables.loadTables(),/not the data/);
    mode='healthy';assert(Array.isArray((await invalidTables.loadTables()).parshaChutz.rows),'Malformed table input is never cached as successful');
    mode='invalid';const invalid=await published();await assert.rejects(invalid.loadPublished(),/Invalid schedule data/);
    mode='healthy';assert(Array.isArray((await invalid.loadPublished()).sheets));
    const fresh=await published(),start=calls.length;
    await Promise.all([fresh.fetchPublished(),fresh.loadPublished()]);assert.equal(calls.length-start,1);
    await fresh.fetchPublished();assert.equal(calls.length-start,2,'A later settings read revalidates rather than retaining a completed snapshot');

    const automatic=await published(),prior=calls.filter(path=>path==='/data/published.json').length;
    const [summer,laterWinter]=await Promise.all([
      automatic.loadPublished({automatic:true,now:new Date('2026-05-10T12:00:00Z')}),
      automatic.loadPublished({automatic:true,now:new Date('2028-12-10T12:00:00Z')}),
    ]);
    assert.equal(calls.filter(path=>path==='/data/published.json').length-prior,1);
    assert.notDeepEqual(summer.sheets.map(sheet=>sheet.hebrewYear),laterWinter.sheets.map(sheet=>sheet.hebrewYear),'Concurrent callers retain their own requested chart dates');
    assert(deadlines.length>0&&deadlines.every(value=>value===20000),'Production read budget remains20seconds; only the test clock shortens it');
  } finally {
    globalThis.fetch=originalFetch;AbortSignal.timeout=originalTimeout;
    if(originalLocation===undefined)delete globalThis.location;else globalThis.location=originalLocation;
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  }
});
