// Isolated browser globals and synthetic HTTP responses. No production records.
import test from 'node:test';
import assert from 'node:assert/strict';

const accessDeferred = () => { let resolve, reject; const promise = new Promise((yes,no) => { resolve=yes; reject=no; }); return {promise,resolve,reject}; };
const accessStorage = () => { const values=new Map(); return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)}; };
const accessSession = character => ({token:character.repeat(64),expires:Date.now()+3600000,user:{id:character,role:'viewer',permissions:{scheduleMessages:true}}});
const accessTick = () => new Promise(resolve=>setImmediate(resolve));

test('private access watchers clear changed actors immediately, retain same-actor transport failures and never sign out a replacement account', async () => {
  const names=['window','document','location','localStorage','sessionStorage','fetch','setInterval','clearInterval'];
  const saved=names.map(name=>[name,Object.hasOwn(globalThis,name),globalThis[name]]);
  const tab=accessStorage(),local=accessStorage(),view=new EventTarget(),documentView=new EventTarget();
  Object.assign(view,{sessionStorage:tab,localStorage:local});documentView.hidden=false;
  Object.assign(globalThis,{window:view,document:documentView,location:{protocol:'https:',pathname:'/texts/'},localStorage:local,sessionStorage:tab,setInterval:()=>1,clearInterval:()=>{}});
  let reply=()=>Response.json({user:accessSession('a').user});
  globalThis.fetch=url=>url==='/data/calendar.json'?Promise.resolve(Response.json({endpoint:'https://account.example.test'})):Promise.resolve().then(reply);
  try {
    const api=await import('../js/calendar/api.js');
    const {watchAccountAccess}=await import('../js/account-access.js');
    await api.calendarConfig();
    for (const failure of [Error('Synthetic transport failure'),Object.assign(Error('Synthetic unavailable'),{status:503})]) {
      api.calendarSession(accessSession('a'));reply=()=>Promise.reject(failure);let lost=0;
      const stop=watchAccountAccess({},'scheduleMessages',accessSession('a'),()=>lost++);
      view.dispatchEvent(new Event('focus'));await accessTick();assert.equal(lost,0,'Connectivity must not erase an unchanged verified actor');stop();
    }
    for (const replacement of [null,accessSession('b')]) {
      const pending=accessDeferred();api.calendarSession(accessSession('a'));reply=()=>pending.promise;let lost=0;
      const stop=watchAccountAccess({},'scheduleMessages',accessSession('a'),()=>lost++);
      view.dispatchEvent(new Event('focus'));await accessTick();api.calendarSession(replacement);
      pending.reject(Error('Synthetic late failure'));await accessTick();
      assert.equal(lost,1,'Actor-change AbortError must close the old view without another poll');
      assert.equal(api.calendarSession()?.token,replacement?.token,'Cleanup must preserve a replacement session');stop();
    }
    api.calendarSession(accessSession('a'));reply=()=>Response.json({user:{...accessSession('a').user,permissions:{}}});let revoked=0;
    const stopRevoked=watchAccountAccess({},'scheduleMessages',accessSession('a'),()=>revoked++);
    view.dispatchEvent(new Event('focus'));await accessTick();assert.equal(revoked,1,'A fresh lost selected grant closes immediately');stopRevoked();

    const oldRequest=accessDeferred(),newRequest=accessDeferred();api.calendarSession(accessSession('a'));reply=()=>oldRequest.promise;
    const root={html:'Synthetic private draft',replaceChildren(){this.html='';},set innerHTML(value){this.html=value;}};
    const stopDefault=watchAccountAccess(root,'scheduleMessages',accessSession('a'));
    view.dispatchEvent(new Event('focus'));await accessTick();api.calendarSession(accessSession('b'));reply=()=>newRequest.promise;
    oldRequest.reject(Error('Synthetic old transport failure'));await accessTick();
    assert(!root.html.includes('Synthetic private draft'),'Default watcher removes private content before awaiting replacement authorization');
    assert.match(root.html,/Reopen this tool/,'A replacement actor has an explicit recovery action while authorization is checked');
    assert.equal(api.calendarSession().user.id,'b');
    newRequest.resolve(Response.json({user:{...accessSession('b').user,permissions:{}}}));await accessTick();assert.match(root.html,/Access needed/);stopDefault();

    const authorizedRequest=accessDeferred();api.calendarSession(accessSession('a'));reply=()=>authorizedRequest.promise;
    const authorizedRoot={html:'Another synthetic private draft',set innerHTML(value){this.html=value;}};
    const stopAuthorized=watchAccountAccess(authorizedRoot,'scheduleMessages',accessSession('a'));
    api.calendarSession(accessSession('b'));view.dispatchEvent(new Event('focus'));
    authorizedRequest.resolve(Response.json({user:accessSession('b').user}));await accessTick();
    assert.match(authorizedRoot.html,/Reopen this tool/,'Authorized replacement B retains a usable reload gate instead of an empty page');
    assert.match(authorizedRoot.html,/target="_self"/,'An embedded recovery link bypasses same-route SPA navigation interceptors');
    assert(!authorizedRoot.html.includes('Another synthetic private draft'));assert.equal(api.calendarSession().user.id,'b');stopAuthorized();

    const stoppedRequest=accessDeferred();api.calendarSession(accessSession('a'));reply=()=>stoppedRequest.promise;let afterStop=0;
    const stop=watchAccountAccess({},'scheduleMessages',accessSession('a'),()=>afterStop++);
    view.dispatchEvent(new Event('focus'));await accessTick();stop();api.calendarSession(null);stoppedRequest.reject(Error('Synthetic stopped request'));await accessTick();assert.equal(afterStop,0);
  } finally {
    for (const [name,existed,value] of saved) { if (existed)globalThis[name]=value;else delete globalThis[name]; }
  }
});

test('billing requires an explicit server grant and older permissions payloads retain existing grants', async () => {
  const {accountPermissions, validatedAccountPermissions, hasSessionPermission}=await import('../js/account-permissions.js');
  const {accountReturnPath}=await import('../js/account-access.js');
  assert.equal(accountReturnPath('/billing/'),'/billing/');
  assert.equal(accountReturnPath('/billing/?account=123'),'');
  const owner={role:'owner'}, older=accountPermissions({role:'editor'});
  assert.equal(accountPermissions(owner).billing,true);
  assert.equal(older.billing,false);
  delete older.billing;
  assert.equal(hasSessionPermission(owner,'billing'),false);
  assert.equal(hasSessionPermission({...owner,permissions:older},'billing'),false);
  assert.equal(hasSessionPermission({...owner,permissions:accountPermissions(owner)},'billing'),true);
  assert.equal(validatedAccountPermissions(older).billing,false);
  assert.equal(validatedAccountPermissions(older,{billing:true}).billing,true);
  assert.equal(validatedAccountPermissions({...older,billing:false},{billing:true}).billing,false);
  for(const value of [1,'true',null,{}])assert.throws(()=>validatedAccountPermissions({...older,billing:value}),{status:400});
});
