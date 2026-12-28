// Hosted routes, real account permissions and three isolated Miniflare SQLite
// ledgers. The billing binding here is a local control, never the live books.
const assert = require('node:assert/strict');
const {billingFixture} = require('./billing-service.cjs');
const {empty} = require('./account-permissions-service.cjs');

async function verify() {
    const {addDays} = await import('../worker/billing/calendar.mjs');
    const {owner,clerk,backend,call} = await billingFixture('http://127.0.0.1:3790');
    const commons='office-demo/commons/', maple='office-demo/maple/', books='billing/';
    async function request(path,actor=clerk,body,status=200) {
        const method=body===undefined ? 'GET' : 'POST';
        const res=await call(path,method,body,actor.token);
        assert.equal(res.status,status,method+' '+path+' · '+(res.body?.error || 'unexpected response'));
        assert.equal(res.cache,'no-store',path);
        return res.body;
    }
    const demo=(route,data)=>request(commons+route,clerk,data);
    const grantPath='access/'+clerk.user.id+'/permissions';
    async function change(permissions) {
        const revision=(await request('session')).user.accessRevision;
        return (await request(grantPath,owner,{revision,permissions})).user;
    }
    async function snapshot(base,paths) {
        const result={};
        for (const path of paths) result[path]=await request(base+path,owner);
        return result;
    }
    const readRoutes=['access','office','households/1','report','journal.csv','lab/profiles',
        'lab/overview','lab/payments','lab/invoices','lab/receipts','lab/contacts','lab/log','lab/issues'];
    const bookRoutes=['access','office','households/1','report','journal.csv'];
    const writes={
        'commands':{type:'household',name:'Inaccessible household',key:'unused-request'},
        'preview':{type:'importHouseholds',names:['Inaccessible household']},
        'lab/payments':{type:'saveCard',profile:'approved',householdId:4,key:'unused-card'},
        'lab/contacts':{type:'settings',settings:{invoice:false,due:false,quarterly:false}},
        'lab/clock':{}, 'lab/issues':{}, 'lab/resolve':{id:1,resolved:true},
    };
    async function denied(base) {
        for (const route of base===books ? bookRoutes : readRoutes) await request(base+route,clerk,undefined,403);
        for (const [route,data] of Object.entries(writes)) {
            if (base!==books || !route.startsWith('lab/')) await request(base+route,clerk,data,403);
        }
    }
    try {
        assert.equal((await request('info?office-demo-release=1',{})).officeDemo,true);
        await request(commons+'office',{},undefined,401);
        await denied(commons);
        assert.equal((await request('session',owner)).user.permissions.officeDemo,true);
        await request(grantPath,clerk,{revision:0,permissions:{...empty,officeDemo:true}},403);
        await request(grantPath,owner,{revision:0,permissions:{...empty,officeDemo:'true'}},400);

        // Giving someone access to billing does not confer access to demos.
        await change({...empty,billing:true});
        assert.equal((await request(books+'access')).role,'clerk');
        await request(commons+'access',clerk,undefined,403);
        const control=await request(books+'commands',owner,{type:'household',name:'Control household',key:'control-family'});
        assert.equal(control.id,1);
        const date=(await request(books+'office',owner)).today;
        await request(books+'commands',owner,{type:'invoice',householdId:control.id,date,due:date,
            fund:'bais',description:'Control invoice',amount:11300,key:'control-invoice'});
        const baseline=await snapshot(books,bookRoutes);
        assert.equal(baseline.report.open,11300);

        // Only the owner can grant access. Older clients omit the new switch.
        const tester={...empty,officeDemo:true};
        assert.deepEqual((await change(tester)).permissions,tester);
        const legacy={...empty};
        delete legacy.officeDemo;
        assert.deepEqual((await change(legacy)).permissions,tester);
        assert.equal((await demo('access')).role,'clerk');
        assert.equal((await request(commons+'access',owner)).role,'manager');
        await denied(books);
        await denied(maple);
        await request('office-demo/unknown/office',owner,undefined,403);
        await request(books+'lab/contacts',owner,undefined,404);
        await request(commons+'verify',clerk,{},404);

        // The account service supplies the tester roster, while each demo
        // ledger validates accounting grants separately on every request.
        for(const route of ['lab/books','lab/gateway','lab/team']){
            await request(commons+route,clerk,undefined,403);
            await request(commons+route,clerk,{},403);
            await request(books+route,owner,undefined,404);
        }
        const member=(await request(commons+'lab/team',owner)).find(r=>r.id===clerk.user.id);
        assert.ok(member.name && !member.enabled && !member.email);
        const assign={id:member.id,enabled:true,revision:0,accessRevision:member.accessRevision};
        await request(commons+'lab/team',clerk,assign,403);
        await request(commons+'lab/team',owner,assign);
        await request(commons+'lab/team',owner,assign,409);
        assert.equal((await demo('office')).lab.accounting,true);
        const report=await demo('lab/books');
        assert.equal(report.trial.debit,report.trial.credit);
        const entry={type:'journal',date:report.today,key:'demo_expense_test',fund:'bais',description:'Test supplies',
            lines:[{code:'5200',debit:1800,credit:0},{code:'1000',debit:0,credit:1800}]};
        const posted=await demo('lab/books',entry);
        assert.deepEqual(await demo('lab/books',entry),posted);
        assert.equal((await demo('lab/books')).income.net,report.income.net-1800);
        await demo('lab/books',{type:'reverse',key:'demo_reverse_test',date:report.today,id:posted.id,reason:'Test reversal'});
        assert.equal((await demo('lab/books')).income.net,report.income.net);
        assert.equal((await demo('lab/gateway')).merchants.length,6);
        const external={type:'simulate',key:'simulate_ext01',origin:'direct',scenario:'declined',
            reference:'TEST-WEB01',day:report.today,amount:1000,fund:'bais'};
        await demo('lab/gateway',external);
        await demo('lab/gateway',{type:'sync',key:'sync_gateway_01'});
        assert.equal((await demo('lab/gateway')).events[0].status,'declined');
        await request(commons+'lab/team',owner,{...assign,enabled:false,revision:1});
        await request(commons+'lab/books',clerk,entry,403);
        await request(commons+'lab/gateway',clerk,undefined,403);
        assert.equal((await demo('office')).lab.accounting,false);
        const other=await snapshot(maple,readRoutes);
        assert.equal(other.access.role,'manager');
        assert.equal(other.office.lab.space,'maple');
        assert.equal(other.office.households.length,48);
        const before=await demo('office');
        assert.deepEqual(await demo('office'),before,'A refresh must reuse the same sample ledger.');
        assert.equal(before.lab.space,'commons');
        assert.equal(before.lab.owner,false);
        assert.equal(before.lab.pending,null);
        assert.equal(before.households.length,400);
        assert.notEqual(before.households.find(h=>h.id===1).name,other['households/1'].name);
        assert.ok(!before.households.some(h=>h.name==='Control household'));
        const {today}=before;
        const accounts=before.households.map(({id,name})=>({id,name}));
        const initial=await demo('report');
        assert.equal(before.households.reduce((total,h)=>total+h.open,0),initial.open);
        const invoices=await demo('lab/invoices');
        const due=invoices.find(i=>i.householdId===1 && i.open>0 && i.due<today);
        assert.ok(due);
        const account=await demo('households/1');
        assert.equal(account.invoices.find(i=>i.id===due.id).open,due.open);
        const contacts=await demo('lab/profiles');
        assert.equal(Object.keys(contacts).length,400);
        assert.deepEqual(await demo('lab/profiles'),contacts);
        const profile={...contacts[1],address:'40 Demo Avenue',email:'sample-office@example.test'};
        const edited=await demo('lab/contacts',{type:'save',profile});
        assert.deepEqual((await request(commons+'lab/profiles',owner))[1],edited);
        await request(commons+'lab/contacts',clerk,{type:'save',profile},409);

        // Check that an obsolete preview cannot be queued after a partial payment.
        const notice={kind:'due',channel:'email',householdIds:[1]};
        const preview=()=>demo('lab/contacts',{type:'preview',...notice});
        const old=await preview();
        assert.equal(old.messages.length,1);
        assert.equal(old.messages[0].to,profile.email);
        const payments=await demo('lab/payments');
        const cardId=payments.cards.find(c=>c.householdId===1 && c.profile==='approved').id;
        const pay={type:'pay',key:'clerk-test-payment',cardId,householdId:1,invoiceId:due.id,amount:1800};
        const paid=await demo('lab/payments',pay);
        assert.equal(paid.receipt.status,'approved');
        assert.deepEqual(await demo('lab/payments',pay),paid);
        assert.equal((await demo('report')).open,initial.open-pay.amount);
        assert.equal((await demo('lab/payments')).receipts.length,payments.receipts.length+1);
        assert.ok((await demo('lab/receipts')).some(r=>r.id===paid.receipt.paymentId));
        await request(commons+'lab/contacts',clerk,{...notice,type:'queue',review:old.review},409);
        const fresh=await preview();
        assert.equal((await demo('lab/contacts',{type:'queue',...notice,review:fresh.review})).queued,1);
        const notices=await demo('lab/contacts');
        assert.equal(notices.outbox[0].body,fresh.messages[0].body);
        assert.equal(notices.outbox[0].source,'manual');
        assert.equal((await preview()).messages.length,0);

        // Walk across the seeded building pledge date and run a scheduled test charge.
        const plan={...pay,key:'clerk-test-plan',type:'schedule',amount:800,start:addDays(today,1),
            expectedOpen:due.open-pay.amount,frequency:'monthly',occurrences:2};
        const scheduled=await demo('lab/payments',plan);
        assert.equal(scheduled.receipt,null);
        const move={from:today,to:addDays(today,8)};
        const advanced=await demo('lab/clock',move);
        assert.equal(advanced.approved,1);
        assert.ok(advanced.invoices>0 && advanced.notices>0);
        await request(commons+'lab/clock',clerk,move,409);
        const after=await demo('office');
        assert.equal(after.today,move.to);
        assert.deepEqual(after.households.map(({id,name})=>({id,name})),accounts);
        assert.deepEqual(await demo('office'),after);
        assert.equal((await demo('lab/invoices')).find(i=>i.id===due.id).open,due.open-pay.amount-plan.amount);
        assert.equal((await demo('lab/contacts')).count,notices.count+advanced.notices);
        assert.ok((await demo('lab/log')).some(r=>r.action.includes(move.to)));

        // A tester can file an anonymous diagnostic. Only the owner can inspect or resolve it.
        const {id}=await demo('lab/issues',{section:'contacts',code:'test',browser:'Chromium',online:true,
            width:390,height:844,blocks:[[0,0,80,10,1]],status:0});
        await request(commons+'lab/issues',clerk,undefined,403);
        await request(commons+'lab/resolve',clerk,{id,resolved:true},403);
        assert.equal((await request(commons+'office',owner)).lab.pending,1);
        assert.equal((await request(commons+'lab/issues',owner))[0].id,id);
        await request(commons+'lab/resolve',owner,{id,resolved:true});
        assert.equal((await request(commons+'office',owner)).lab.pending,0);

        // Revocation must apply on the next request, even in an existing signed-in tab.
        await change(empty);
        assert.equal((await request('session')).user.permissions.officeDemo,false);
        await denied(commons);
        await denied(books);
        assert.deepEqual((await request(commons+'office',owner)).households,after.households);
        assert.deepEqual(await snapshot(maple,readRoutes),other,'Tester actions must never change the second demo.');
        assert.deepEqual(await snapshot(books,bookRoutes),baseline,'Demo activity must never change billing.');
        console.log('PASS hosted demo grants, 400 shared households, notices, payments, clock, owner diagnostics, revocation and three isolated ledgers.');
    } finally { await backend.dispose(); }
}
if (require.main===module) verify().catch(error=>{console.error(error);process.exitCode=1;});
