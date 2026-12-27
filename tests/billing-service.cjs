// Isolated Worker with separate bindings and fresh SQLite durable objects. No external
// network, addresses, accounts, notifications or payment gateways.
const assert = require('node:assert/strict');
const path = require('node:path');
const {randomBytes,createHash}=require('node:crypto');
const runtime=path.resolve(__dirname,'../worker/calendar');
const {build}=require(require.resolve('esbuild',{paths:[runtime]}));
const {Miniflare,convertV4MiniflareOptions}=require(require.resolve('miniflare',{paths:[runtime]}));
const {empty}=require('./account-permissions-service.cjs');
const {accountEmailDnsResponse}=require('./account-email-dns-fixture.cjs');

async function billingFixture(origin) {
    const setupToken=randomBytes(32).toString('hex');
    const password='Only for the isolated test fixture 2026';
    // Test-only clock fixture. Preserve the valid login and exercise the
    // real server's lapsed financial verification without waiting 30 minutes.
    const accountModule={resolveDir:runtime,contents:`
        export { default, HouseholdLedger, ShulOfficeDemo } from './host.mjs';
        import { CommunityCalendar as AccountService } from './worker.js';
        export class CommunityCalendar extends AccountService {
            async ageVerification(key,minutes) {
                const session=await this.ctx.storage.get(key);
                await this.ctx.storage.put(key,{...session,billingVerifiedAt:Date.now()-minutes*60000});
            }
        }`};
    const bundle=async ()=>(await build({stdin:accountModule,bundle:true,format:'esm',
        platform:'browser',external:['node:crypto','cloudflare:workers'],loader:{'.sql':'text'},write:false})).outputFiles[0].text;
    const shared={compatibilityDate:'2026-10-01',modules:true,outboundService:request=>{const response=accountEmailDnsResponse(request);if(response)return response;throw Error('Unexpected network request.');}};
    const opts={workers:[
        {...shared,name:'accounts',script:await bundle(),bindings:{ALLOWED_ORIGIN:origin,
            BOOTSTRAP_SHA256:createHash('sha256').update(setupToken).digest('hex')},
            compatibilityFlags:['nodejs_compat'],
            durableObjects:{CALENDAR:{className:'CommunityCalendar',useSQLite:true},
                OFFICE_DEMO:{className:'ShulOfficeDemo',useSQLite:true},
                BOOKS:{className:'HouseholdLedger',useSQLite:true}}},
    ]};
    const backend=new Miniflare(convertV4MiniflareOptions(opts));
    const url=(await backend.ready).origin;
    async function call(route,method='GET',data,token,extra={}) {
        const res=await backend.dispatchFetch(url+'/api/'+route,{method,
            headers:{Origin:origin,...(token?{Authorization:'Bearer '+token}:{}),...(data?{'Content-Type':'application/json'}:{}),...extra},
            ...(data?{body:JSON.stringify(data)}:{})});
        const text=await res.text();
        return {status:res.status,body:res.headers.get('Content-Type')?.startsWith('application/json')?JSON.parse(text):text,
            cache:res.headers.get('Cache-Control')};
    }
    try {
        const owner=(await call('setup','POST',{name:'Test owner',email:'office@example.test',setupToken,password})).body;
        assert(owner.token,String(owner.error || "Test owner setup failed"));
        const invitation=await call('access','POST',{name:'Test clerk',email:'clerk@example.test',permissions:{...empty}},owner.token);
        const clerk=(await call('invitations/claim','POST',{token:invitation.body.token,password})).body;
        assert(clerk.token,'Test clerk setup failed');
        async function grant(billing) {
            const revision=(await call('session','GET',null,clerk.token)).body.user.accessRevision;
            const res=await call('access/'+clerk.user.id+'/permissions','POST',{revision,permissions:{...empty,billing}},owner.token);
            assert.equal(res.status,200,JSON.stringify(res.body));
        }
        async function age(session,minutes) {
            const ns=await backend.getDurableObjectNamespace('CALENDAR','accounts');
            const key='session:'+createHash('sha256').update(session.token).digest('hex');
            await ns.get(ns.idFromName('lakewood-commons')).ageVerification(key,minutes);
        }
        return {owner,clerk,grant,password,url,backend,call,age};
    } catch(e) { await backend.dispose(); throw e; }
}

async function verify() {
    const {owner,clerk,grant,backend,call,age,password}=await billingFixture('http://127.0.0.1:3777');
    const send=(route,data,actor=clerk)=>call('billing/'+route,data?'POST':'GET',data,actor.token);
    const ok=async(...args)=>{
        const res=await send(...args);
        assert.equal(res.status,200,JSON.stringify(res.body).slice(0,160));
        assert.equal(res.cache,'no-store');
        return res.body;
    };
    try {
        assert.deepEqual((await call('info?billing-release=1')).body,{billingReady:true,billingGroups:true});
        assert.equal((await send('office',null,{})).status,401);
        assert.equal((await call('billing/office','GET',null,owner.token,{Origin:'https://invalid.test'})).status,403);
        assert.equal((await call('billing/office','GET',null,clerk.token,{'X-Billing-Actor':'owner'})).status,403);
        await age(owner,6);
        const grantBody={revision:0,permissions:{...empty,billing:true}};
        assert.equal((await call('access/'+clerk.user.id+'/permissions','POST',grantBody,owner.token)).status,428);
        assert.equal((await call('access','POST',{name:'New',email:'new@example.test',permissions:grantBody.permissions},owner.token)).status,428);
        await ok('verify',{password},owner);
        await grant(true);
        await age(clerk,31);
        assert.equal((await send('office')).status,428);
        assert.equal((await send('access')).status,428);
        assert.equal((await send('verify',{password:'Incorrect password'})).status,400);
        assert.equal((await send('office')).status,428);
        await ok('verify',{password});
        assert.equal((await ok('access')).role,'clerk');
        assert.equal((await ok('access',null,owner)).role,'manager');
        const {today,households}=await ok('office');
        assert.deepEqual(households,[]);
        const add={type:'importHouseholds',names:Array.from({length:400},(_,i)=>'Family '+(i+1))};
        const {review}=await ok('preview',add);
        await age(clerk,6);
        assert.equal((await send('commands',{...add,review,key:'family-import'})).status,428);
        assert.equal((await ok('office')).households.length,0);
        await ok('verify',{password});
        const householdsAdded=await ok('commands',{...add,review,key:'family-import'});
        assert.equal(householdsAdded.created,400);
        const charge={type:'bulkSchedule',householdIds:householdsAdded.ids,amount:12000,description:'Membership dues',
            fund:'bais',start:today,frequency:'monthly',terms:30,occurrences:12};
        const preview=await ok('preview',charge);
        assert.equal(preview.now,4800000);
        assert.equal(preview.total,57600000);
        const payload={...charge,review:preview.review,key:'first-dues'};
        assert.equal((await send('commands',{...payload,amount:24000})).status,409);
        const created=await ok('commands',payload);
        assert.equal(created.generated,400);
        assert.deepEqual(await ok('commands',payload),created);
        assert.equal((await send('commands',{...payload,key:'second-dues'})).status,409);
        assert.equal((await ok('preview',charge)).skipped.length,400);
        assert.equal((await ok('commands',{type:'run',key:'second-pass'})).generated,0);
        assert.equal((await ok('report')).open,4800000);
        const office=await ok('office');
        assert.equal(office.schedules.length,400);
        assert(office.households.every(h=>h.open===12000));
        const account=await ok('households/400');
        assert.equal(account.invoices.length,1);
        const future={...charge,description:'Annual seats',frequency:'yearly',start:String(+today.slice(0,4)+1)+'-12-31',
            occurrences:3,amount:18000};
        const next=await ok('preview',future);
        assert.equal(next.now,0);
        assert.equal((await ok('commands',{...future,review:next.review,key:'seats-batch'})).created,400);
        assert.equal((await ok('report')).open,4800000);
        assert.equal((await send('commands',{type:'void',invoiceId:1,date:today,reason:'Test',key:'forbidden'})).status,403);
        assert.equal((await send('journal.csv')).status,403);
        assert.match(await ok('journal.csv',null,owner),/amount_cents/);
        assert.equal((await send('commands',{type:'approval',key:'grant-identity'} ,owner)).status,403);
        assert.equal((await send('commands',{...payload,actor:owner.user})).status,422);
        // One family may also have independent obligations to another fund.
        const year=Number(today.slice(0,4))+1;
        const group={...charge,type:'createGroup',name:'Building supporters',description:'Building pledge',
            fund:'building',start:year+'-01-31',amount:3600};
        const enroll={...group,review:(await ok('preview',group)).review,key:'building-group'};
        await age(clerk,6);
        assert.equal((await send('commands',enroll)).status,428);
        assert.deepEqual((await ok('office')).groups,[]);
        await ok('verify',{password});
        const saved=await ok('commands',enroll);
        assert.equal(saved.created,400);
        assert.equal(saved.generated,0);
        assert.deepEqual(await ok('commands',enroll),saved);
        const skip={type:'groupChange',groupId:saved.groupId,action:'skip',month:year+'-02',
            householdIds:householdsAdded.ids.slice(0,100)};
        const changes=await ok('preview',skip);
        assert.equal(changes.nextDate,year+'-03-31');
        assert.equal(changes.total,360000);
        const pauseOnce={...skip,review:changes.review,key:'building-skip'};
        await age(clerk,6);
        assert.equal((await send('commands',pauseOnce)).status,428);
        await ok('verify',{password});
        assert.equal((await send('commands',{...pauseOnce,action:'remove'})).status,409);
        const skipped=await ok('commands',pauseOnce);
        assert.equal(skipped.changed,100);
        assert.deepEqual(await ok('commands',pauseOnce),skipped);
        const remove={...skip,action:'remove',householdIds:householdsAdded.ids.slice(100,200)};
        const leave={...remove,review:(await ok('preview',remove)).review,key:'building-remove'};
        assert.equal((await ok('commands',leave)).changed,100);
        const [savedGroup]=(await ok('office',null,owner)).groups;
        const count=day=>savedGroup.members.filter(m=>m.firstDate<=day && m.lastDate>=day).length;
        assert.deepEqual(['-01-31',changes.effectiveDate.slice(4),'-03-31'].map(day=>count(year+day)),[400,200,300]);
        assert.equal((await ok('report')).open,4800000);
        const job=await backend.getWorker('accounts');
        assert.equal((await job.fetch('https://accounts.invalid/api/billing/office',{headers:{Origin:'http://127.0.0.1:3777'}})).status,401);
        // An individual pending schedule provides a due invoice for the real
        // scheduled handler. Both daily cron passes use the same SQL ledger.
        const extra=await ok('commands',{type:'schedule',householdId:1,description:'Annual locker',
            start:today,terms:30,frequency:'yearly',fund:'bais',amount:2500,occurrences:3,key:'office-locker'});
        for (let i=0;i<2;i++) {
            const run=await job.scheduled({cron:'15 5,6 * * *'});
            assert.equal(run.outcome,'ok');
            assert.equal((await ok('report')).open,4802500);
            assert.equal((await ok('households/1')).invoices.length,2);
        }
        assert.equal((await ok('commands',{type:'stop',scheduleId:extra.id,reason:'No renewal',key:'stop-locker'},owner)).id,extra.id);
        await age(owner,6);
        assert.equal((await send('journal.csv',null,owner)).status,428);
        assert.equal((await call('access/'+clerk.user.id,'POST',null,owner.token)).status,428);
        await grant(false);
        for(const route of ['access','office','households/1','report','journal.csv']) assert.equal((await send(route)).status,403);
        assert.equal((await send('preview',add)).status,403);
        assert.equal((await send('commands',payload)).status,403);
        assert.equal((await send('preview',skip)).status,403);
        assert.equal((await send('commands',leave)).status,403);
        assert.equal((await ok('office',null,owner)).households.length,400);
        console.log('PASS 400 accounts, 800 standalone schedules and a 400-family saved group, 400 immediate balances, two cron passes, duplicate checks, permissions and revocation.');
    } finally { await backend.dispose(); }
}
module.exports={billingFixture};
if(require.main===module)verify().catch(e=>{console.error(e);process.exitCode=1;});
