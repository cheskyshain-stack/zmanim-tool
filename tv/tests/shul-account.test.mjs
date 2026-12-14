import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { shulActor } from '../src/auth.js';

test('screen viewing uses a separate grant and cannot enter management', async () => {
  const realFetch=globalThis.fetch,token='b'.repeat(64),origin='https://baismedrashoflakewoodcommons.org';
  globalThis.fetch=async url=>String(url).endsWith('/api/tools/tvView')?Response.json({tool:'tvView',email:'reader@example.test',expires:Date.now()+60000}):Response.json({error:'No management'},{status:403});
  try{
    const headers={Authorization:'Bearer '+token,Origin:origin,'X-Display-Request':'1','Content-Type':'application/json'};
    const reader=await shulActor(new Request(origin+'/tv/api/public',{headers}),'tvView');assert.deepEqual(reader.capabilities,[]);
    for(const [path,method]of [['me','GET'],['items','POST'],['appearance','PUT']])assert.equal((await worker.fetch(new Request(origin+'/tv/controls/api/admin/'+path,{method,headers,...(method==='GET'?{}:{body:'{}'})}),{})).status,403);
  }finally{globalThis.fetch=realFetch;}
});

test('shared shul login is checked per request and cannot manage account grants', async () => {
  const realFetch=globalThis.fetch, token='a'.repeat(64), origin='https://baismedrashoflakewoodcommons.org';
  let permitted=true, lookups=0;
  globalThis.fetch=async (url,options)=>{
    assert.equal(String(url),'https://zmanim-calendar.cheskyshain.workers.dev/api/tools/tv');
    assert.equal(options.headers.Origin,origin);assert.equal(options.headers.Authorization,'Bearer '+token);lookups++;
    return permitted?Response.json({tool:'tv',email:'synthetic@example.test',expires:Date.now()+60000}):Response.json({error:'Denied'},{status:403});
  };
  const req=(path='/tv/controls/api/admin/me',method='GET',headers={})=>new Request(origin+path,{method,headers});
  const env={ASSETS:{fetch:async()=>new Response('<body data-shul-account>Public account sign-in shell</body>',{headers:{'Content-Type':'text/html'}})}};
  try{
    const page=await worker.fetch(req('/tv/controls/'),env);assert.equal(page.status,200);assert.match(await page.text(),/data-shul-account/);assert.equal(lookups,0);
    assert.equal((await worker.fetch(req(),env)).status,401);assert.equal(lookups,0);
    for(const path of ['/api/display/public','/api/display/offline','/tv/api/public','/tv/api/offline'])assert.equal((await worker.fetch(req(path),env)).status,401,'Display data requires TV access');
    const headers={Authorization:'Bearer '+token,Origin:origin,'X-Display-Request':'1'};
    const me=await worker.fetch(req(undefined,'GET',headers),env);assert.equal(me.status,200);assert.equal(me.headers.get('Cache-Control'),'no-store');assert.equal((await me.json()).shulAccount,true);
    assert.equal((await worker.fetch(req('/tv/controls/api/admin/permissions','GET',headers),env)).status,403,'Grants stay with People & access');
    assert.equal((await worker.fetch(req('/tv/controls/api/admin/appearance','PUT',{...headers,Origin:'https://unrelated.example'}),env)).status,403,'CSRF checks remain active');
    permitted=false;assert.equal((await worker.fetch(req(undefined,'GET',headers),env)).status,403,'The same active token loses TV access immediately');
    assert(lookups>=4,'Every protected request is independently checked');
    assert.equal((await worker.fetch(req('/api/display/admin/me','GET',headers),env)).status,503,'Bearer login does not bypass the existing Cloudflare entry');
  }finally{globalThis.fetch=realFetch;}
});
