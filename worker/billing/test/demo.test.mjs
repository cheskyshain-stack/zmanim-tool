import test from 'node:test';
import assert from 'node:assert/strict';
import { demoServer } from '../demo.mjs';

async function sandbox(t) {
    const server=demoServer();
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    t.after(()=>new Promise(resolve=>server.close(resolve)));
    const origin='http://127.0.0.1:'+server.address().port;
    const post=(cmd,headers={})=>fetch(origin+'/api/commands',{method:'POST',
        headers:{origin,'Content-Type':'application/json',...headers},body:JSON.stringify(cmd)});
    return {get:path=>fetch(origin+path),post};
}

test('loopback demo is self-contained, uses sample data, blocks writes from other origins',async t=>{
    const {get,post}=await sandbox(t);
    const page=await get('/');
    assert.equal(page.status,200);
    assert.equal(page.headers.get('Cache-Control'),'no-store');
    assert.match(page.headers.get('Content-Security-Policy'),/connect-src 'self'/);
    assert.match(await page.text(),/Sample data/);
    assert.equal((await get('/schema.sql')).status,404);
    assert.equal((await get('/engine.mjs')).status,404);
    assert.equal((await get('/api/households/99999')).status,404);
    assert.equal((await get('/api/households/1')).headers.get('Cache-Control'),'no-store');
    const add={type:'household',key:'officetest',name:'Sample'};
    assert.equal((await post(add,{origin:'https://example.org'})).status,403);
    assert.equal((await post(add,{'Content-Type':'text/plain'})).status,415);
    assert.equal((await post({...add,role:'manager'})).status,422);
    assert.equal((await post({...add,type:'close'})).status,403);
    assert.equal((await post({...add,type:'approval'})).status,403);
    assert.equal((await (await get('/api/office')).json()).households.length,406);
    const detail=async()=> (await get('/api/households/1')).json();
    const first=await detail();
    assert.equal(first.open,25000);
    assert.equal(first.overdue,7000);
    const check={type:'payment',key:'check-partial',householdId:1,fund:'bais',amount:2000,
        allocations:[{invoiceId:1,amount:2000}],date:first.asOf,method:'check',reference:'PT-123'};
    const result=await post(check);
    assert.equal(result.status,200);
    assert.deepEqual(await result.json(),await (await post(check)).json());
    assert.equal((await detail()).overdue,5000);
    assert.match(await (await get('/api/journal.csv')).text(),/PT-123/);
    assert.equal((await (await get('/api/report')).json()).funds.length,6);
    const next=await sandbox(t);
    assert.equal((await (await next.get('/api/households/1')).json()).open,25000);
});
