import test from 'node:test';
import assert from 'node:assert/strict';
import {newAccountEmail,requireMailDomain} from '../worker/calendar/account-email.js';

const mx = (data='10 mx.synthetic.test.',TTL=300) => ({Status:0,Answer:[{type:15,data,TTL}]});
const no = {Status:0,Answer:[]};
const resolver = plan => {
  const calls=[];
  const send=async (url,options) => {
    const parsed=new URL(url),type=parsed.searchParams.get('type');calls.push({url:parsed,options});
    const data=typeof plan==='function'?plan(type):plan[type];
    if(data instanceof Error)throw data;
    return Response.json(data);
  };
  return {calls,send,cache:new Map()};
};

test('new account syntax accepts normal names, tags and international domains',() => {
  assert.deepEqual(newAccountEmail(' Person.Name+updates@GMAIL.COM '),{address:'person.name+updates@gmail.com',domain:'gmail.com'});
  assert.deepEqual(newAccountEmail("o'connor@example.co.uk"),{address:"o'connor@example.co.uk",domain:'example.co.uk'});
  assert.deepEqual(newAccountEmail('member@bücher.example'),{address:'member@bücher.example',domain:'xn--bcher-kva.example'});
});
test('new account syntax rejects malformed local parts, hosts and embedded URL characters',() => {
  for(const email of [null,{},'','user','user@@example.test','user name@example.test','.user@example.test','user.@example.test','user..name@example.test','user@localhost','user@bad_domain.test','user@-example.test','user@example-.test','user@example.test.','user@example.test:443','user@example.test/path','user@example.test?query=x','user@127.0.0.1','x'.repeat(65)+'@example.test']) assert.throws(()=>newAccountEmail(email),error=>error.status===400,String(email));
});
test('MX check sends only the domain to a fixed free resolver and never sends email',async () => {
  const f=resolver({MX:mx()});await requireMailDomain('mx.example.test',f);
  assert.equal(f.calls.length,1);const {url,options}=f.calls[0];
  assert.equal(url.origin,'https://cloudflare-dns.com');assert.equal(url.pathname,'/dns-query');assert.equal(url.searchParams.get('name'),'mx.example.test');assert.equal(url.searchParams.get('type'),'MX');
  assert.equal(options.body,undefined);assert.equal(options.credentials,'omit');assert.equal(options.redirect,'manual');assert.equal(options.referrerPolicy,'no-referrer');
  assert(!url.href.includes('@'));
});
test('nonexistent domains and explicit null MX records are rejected without address fallback',async () => {
  for(const response of [{Status:3},mx('0 .')]) {
    const f=resolver({MX:response,A:{Status:0,Answer:[{type:1,data:'192.0.2.10'}]}});
    await assert.rejects(()=>requireMailDomain('invalid.example.test',f),error=>error.status===400);
    assert.equal(f.calls.length,1);
  }
});
test('mail domains without MX can use IPv4 or IPv6 fallback; missing addresses are rejected',async () => {
  for(const [A,AAAA] of [[{Status:0,Answer:[{type:1,data:'192.0.2.10',TTL:10}]},no],[no,{Status:0,Answer:[{type:28,data:'2001:db8::1',TTL:20}]}]]) {
    const f=resolver({MX:no,A,AAAA});await requireMailDomain('fallback.example.test',f);assert.equal(f.calls.length,3);
  }
  const f=resolver({MX:no,A:no,AAAA:{Status:3}});await assert.rejects(()=>requireMailDomain('nomail.example.test',f),error=>error.status===400);
});
test('temporary DNS or transport problems prompt a retry and are never cached as invalid',async () => {
  for(const reply of [{Status:2},{Status:5},{Status:0,TC:true},{unexpected:true},new Error('Synthetic network failure')]) {
    const f=resolver({MX:reply});await assert.rejects(()=>requireMailDomain('temporary.example.test',f),error=>error.status===503);assert.equal(f.cache.size,0);
  }
  const f=resolver({MX:no,A:new Error('Temporary A error'),AAAA:no});await assert.rejects(()=>requireMailDomain('temporary.example.test',f),error=>error.status===503);assert.equal(f.cache.size,0);
  for(const response of [new Response(null,{status:302,headers:{Location:'https://unrelated.example.test'}}),new Response(null,{status:503}),new Response('not JSON')]) {
    const cache=new Map();await assert.rejects(()=>requireMailDomain('temporary.example.test',{cache,send:async()=>response}),error=>error.status===503);assert.equal(cache.size,0);
  }
});
test('small domain-only cache respects short DNS TTLs and bounds memory',async () => {
  let time=1000;const f=resolver({MX:mx('10 mx.synthetic.test.',2)});f.now=()=>time;
  await requireMailDomain('cached.example.test',f);await requireMailDomain('cached.example.test',f);assert.equal(f.calls.length,1);
  time+=2001;await requireMailDomain('cached.example.test',f);assert.equal(f.calls.length,2);
  for(let i=0;i<256;i++)f.cache.set('older'+i+'.example.test',{accepts:true,expires:999999});
  // Include the existing domain in the memory bound, as production does.
  f.cache.delete('older0.example.test');
  await requireMailDomain('new.example.test',f);assert.equal(f.cache.size,256);assert([...f.cache.keys()].every(key=>!key.includes('@')));
  const zero=resolver({MX:mx('10 mx.synthetic.test.',0)});await requireMailDomain('zero.example.test',zero);assert.equal(zero.cache.size,0);
});
