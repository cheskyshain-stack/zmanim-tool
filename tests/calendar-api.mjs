import test from 'node:test';
import assert from 'node:assert/strict';

let instance=0;
const defer=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const storage=()=>{const data=new Map();return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,String(value)),removeItem:key=>data.delete(key)};};
const session=character=>({token:character.repeat(64),expires:Date.now()+3600000,user:{id:character,role:'viewer',name:'Synthetic '+character}});
async function fixture(run) {
  const keys=['window','location','localStorage','sessionStorage','fetch'],saved=keys.map(key=>[key,Object.hasOwn(globalThis,key),globalThis[key]]),nativeTimeout=AbortSignal.timeout,timers=[];
  const local=storage(),tab=storage(),calls=[],deadlines=[];
  globalThis.window={localStorage:local,sessionStorage:tab};globalThis.localStorage=local;globalThis.sessionStorage=tab;globalThis.location={protocol:'https:'};
  let respond=()=>Response.json({endpoint:'https://account.example.test'});
  globalThis.fetch=(url,options)=>{calls.push({url,options});return Promise.resolve().then(()=>respond(url,options));};
  AbortSignal.timeout=milliseconds=>{deadlines.push(milliseconds);const controller=new AbortController();timers.push(setTimeout(()=>controller.abort(new DOMException('Deadline reached','TimeoutError')),80));return controller.signal;};
  try {const api=await import('../js/calendar/api.js?fixture='+ ++instance);await run({api,calls,deadlines,respond:value=>{respond=value;}});}
  finally {for(const timer of timers)clearTimeout(timer);AbortSignal.timeout=nativeTimeout;for(const [key,existed,value]of saved){if(existed)globalThis[key]=value;else delete globalThis[key];}}
}

test('configuration shares only one pending request and caches a validated endpoint',()=>fixture(async({api,calls,deadlines,respond})=>{
  const pending=defer();respond(()=>pending.promise);
  const a=api.calendarConfig(),b=api.calendarConfig();await Promise.resolve();assert.equal(calls.length,1);
  pending.resolve(Response.json({endpoint:'https://account.example.test/'}));
  assert.deepEqual(await Promise.all([a,b]),['https://account.example.test','https://account.example.test']);
  assert.equal(await api.calendarConfig(),'https://account.example.test');assert.equal(calls.length,1);assert.equal(calls[0].options.cache,'no-cache');assert.deepEqual(deadlines,[10000]);
}));
test('invalid or unavailable settings never poison a later healthy retry',()=>fixture(async({api,calls,respond})=>{
  for(const value of [null,{}, {endpoint:'http://unsafe.example'}, {endpoint:'https://account.example/path'}, {endpoint:'https://user:secret@account.example'}, {endpoint:'https://account.example/?query=1'}]) {
    respond(()=>Response.json(value));await assert.rejects(api.calendarConfig());
  }
  respond(()=>new Response('unavailable',{status:503}));await assert.rejects(api.calendarConfig(),/could not be loaded/);
  respond(()=>new Response('<html>filtered</html>'));await assert.rejects(api.calendarConfig(),/invalid/);
  respond(()=>Response.json({endpoint:'https://account.example.test'}));assert.equal(await api.calendarConfig(),'https://account.example.test');assert.equal(calls.length,9);
}));
test('configuration deadline covers held headers and body, then releases failed pending state',()=>fixture(async({api,calls,respond})=>{
  const headers=defer();respond(()=>headers.promise);await assert.rejects(api.calendarConfig(),/timed out/);headers.reject(Error('late transport error'));
  const body=defer();respond(()=>({ok:true,json:()=>body.promise}));await assert.rejects(api.calendarConfig(),/timed out/);body.reject(Error('late body error'));
  respond(()=>Response.json({endpoint:'https://account.example.test'}));assert.equal(await api.calendarConfig(),'https://account.example.test');assert.equal(calls.length,3);
}));
test('one request can abort its settings wait while another request completes',()=>fixture(async({api,calls,respond})=>{
  const config=defer();respond(url=>url==='/data/calendar.json'?config.promise:Response.json({ok:true}));api.calendarSession(session('a'));
  const controller=new AbortController(),one=api.calendarRequest('/one',{signal:controller.signal}),two=api.calendarRequest('/two');
  controller.abort(new DOMException('Caller canceled','AbortError'));await assert.rejects(one,error=>error.name==='AbortError');
  assert.equal(calls[0].options.signal.aborted,false);config.resolve(Response.json({endpoint:'https://account.example.test'}));
  assert.deepEqual(await two,{ok:true});assert.equal(calls.filter(row=>row.url==='/data/calendar.json').length,1);assert(!calls.some(row=>row.url.endsWith('/one')));
}));
test('an already aborted call starts no configuration or private request',()=>fixture(async({api,calls})=>{
  const controller=new AbortController();controller.abort('already canceled');
  await assert.rejects(api.calendarRequest('/none',{signal:controller.signal}),reason=>reason==='already canceled');assert.equal(calls.length,0);
}));
test('an account switch during settings cancels before private dispatch',()=>fixture(async({api,calls,respond})=>{
  const config=defer();respond(()=>config.promise);api.calendarSession(session('a'));
  const request=api.calendarRequest('/private',{method:'POST',body:{name:'Synthetic'}});api.calendarSession(session('b'));config.resolve(Response.json({endpoint:'https://account.example.test'}));
  await assert.rejects(request,error=>error.name==='AbortError');assert.equal(calls.length,1);assert.equal(api.calendarSession().token,session('b').token);
}));
test('sign-out or a failed shared settings load cannot resume an old actor',()=>fixture(async({api,calls,respond})=>{
  const config=defer();respond(()=>config.promise);api.calendarSession(session('a'));
  const request=api.calendarRequest('/private');api.calendarSession(null);config.resolve(new Response('unavailable',{status:503}));
  await assert.rejects(request,error=>error.name==='AbortError');assert.equal(calls.length,1);assert.equal(api.calendarSession(),null);
}));
test('late private responses and old 401 errors cannot update or clear a replacement account',()=>fixture(async({api,respond})=>{
  const response=defer();respond(url=>url==='/data/calendar.json'?Response.json({endpoint:'https://account.example.test'}):response.promise);api.calendarSession(session('a'));await api.calendarConfig();
  const request=api.calendarRequest('/private');await new Promise(resolve=>setImmediate(resolve));api.calendarSession(session('b'));response.resolve(Response.json({error:'Old session expired'},{status:401}));
  await assert.rejects(request,error=>error.name==='AbortError');assert.equal(api.calendarSession().user.id,'b');
}));
test('an account switch during a response body suppresses the old private data',()=>fixture(async({api,respond})=>{
  const body=defer();respond(url=>url==='/data/calendar.json'?Response.json({endpoint:'https://account.example.test'}):({ok:true,status:200,json:()=>body.promise}));api.calendarSession(session('a'));await api.calendarConfig();
  const request=api.calendarRequest('/private');await new Promise(resolve=>setImmediate(resolve));api.calendarSession(session('b'));body.resolve({private:'Synthetic old account data'});
  await assert.rejects(request,error=>error.name==='AbortError');assert.equal(api.calendarSession().user.id,'b');
}));
test('unchanged actor requests keep the established authorization and 401 behavior',()=>fixture(async({api,calls,respond})=>{
  api.calendarSession(session('a'));respond(url=>url==='/data/calendar.json'?Response.json({endpoint:'https://account.example.test'}):Response.json({error:'Session ended'},{status:401}));
  await assert.rejects(api.calendarRequest('/private'),error=>error.status===401);assert.equal(api.calendarSession(),null);assert.equal(calls[1].options.headers.Authorization,'Bearer '+session('a').token);
}));
