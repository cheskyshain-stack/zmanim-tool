import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, statSync, writeFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import { openLedger, BillingError } from '../engine.mjs';

const date='2026-12-27';
const clock=()=>new Date(date+'T16:00:00Z');
const manager={id:'sarah',role:'manager',verifiedAt:clock().getTime()};
const clerk={id:'david',role:'clerk'};
const member={id:'member1',role:'member'};
const viewer={id:'viewer1',role:'viewer'};
const denied = e=>e instanceof BillingError && e.status===403;
const invoice={householdId:1,description:'Dues',fund:'bais',amount:12000,date:'2026-11-19',due:'2026-12-01'};
const payment={householdId:1,fund:'bais',amount:6000,reference:'sample-77',date:'2026-12-10',method:'check',
    allocations:[{invoiceId:1,amount:6000}]};
const schedule={householdId:1,fund:'bais',description:'Dues',start:'2026-09-30',amount:3600,
    frequency:'monthly',terms:15,occurrences:12};
function setup(t, options={}) {
    const l=openLedger({clock,...options});
    let id=0;
    const run=(type,rest={},actor=manager)=>l.command(actor,{type,key:'cmd_test_'+(++id),...rest});
    t.after(()=>l.close());
    run('household',{name:'Fictional Green'});
    return {l,run};
}
function privatePath(t) {
    const dir=mkdtempSync(join(process.cwd(),'.test-billing-'));
    t.after(()=>rmSync(dir,{recursive:true,force:true}));
    return join(dir,'example.sqlite');
}

test('a member needs explicit active approval for every read, including previous dates',t=>{
    const {l,run}=setup(t);
    run('household',{name:'Fictional Green'});
    run('invoice',invoice);
    run('payment',payment);
    run('credit',{householdId:1,description:'internal note',amount:50,fund:'bais',date});
    const grant={subject:member.id,householdId:1,allowed:true};
    assert.throws(()=>l.statement(member,1),denied);
    assert.throws(()=>run('approval',grant,clerk),denied);
    run('approval',grant);
    const own=l.statement(member,1);
    assert.equal(own.open,6000);
    assert(!/internal note|sarah|sample-77|cmd_test|schedules|reference/.test(JSON.stringify(own)));
    assert.throws(()=>l.statement(member,2),denied);
    assert.throws(()=>l.statement(member,999),denied);
    for(const method of ['report','audit','office','reminders','reconciliation','exportJournal']) {
        assert.throws(()=>l[method](member),denied);
    }
    run('approval',{...grant,allowed:false});
    assert.throws(()=>l.statement(member,1,'2026-12-01'),denied);
});
test('server roles, recent verification and strict input validation are mandatory',t=>{
    const {l,run}=setup(t);
    assert.throws(()=>run('invoice',invoice,viewer),denied);
    assert.throws(()=>run('invoice',invoice,member),denied);
    assert.throws(()=>run('payment',payment,null),denied);
    assert.throws(()=>run('invoice',{...invoice,role:'manager'},clerk),/Unexpected/);
    assert.throws(()=>l.exportJournal(clerk),denied);
    assert.throws(()=>l.audit({...manager,verifiedAt:manager.verifiedAt-300001}),denied);
    assert.throws(()=>l.audit({...manager,verifiedAt:manager.verifiedAt+1}),denied);
    for(const change of [{date:'2026-12-28'}, {due:'2026-02-29'}, {due:'2026-01-10'}, {description:' '},
        {amount:0},{amount:-1},{amount:'102'},{amount:9.99},{amount:1e9},{amount:Number.MAX_SAFE_INTEGER},
        {fund:'general'},{householdId:900},{number:'000-000'},{description:'4111 1111 1111 1111'}]) {
        assert.throws(()=>run('invoice',{...invoice,...change}),BillingError);
    }
    for (const method of ['card','ach','pending','credit']) {
        assert.throws(()=>run('payment',{...payment,method}),BillingError);
    }
    assert.throws(()=>run('payment',{...payment,cardNumber:'123'}),/Unexpected/);
    assert.equal(l.audit(manager).length,1);
    run('invoice',invoice,clerk);
    assert.equal(l.statement(viewer,1).open,12000);
    assert.throws(()=>run('void',{invoiceId:1,reason:'test',date},clerk),denied);
});
test('retries never duplicate, and a failed allocation rolls back even earlier successful lines',t=>{
    const {l,run}=setup(t);
    const cmd={key:'client_request_1',type:'invoice',...invoice};
    const first=l.command(clerk,cmd);
    assert.deepEqual(l.command(clerk,Object.fromEntries(Object.entries(cmd).reverse())),first);
    assert.throws(()=>l.command(manager,cmd),/already used/);
    assert.throws(()=>l.command(clerk,{...cmd,amount:4500}),/already used/);
    const invalid={...payment,allocations:[...payment.allocations,{invoiceId:73,amount:1}]};
    assert.throws(()=>run('payment',invalid),/Invoice not found/);
    assert.equal(l.statement(manager,1).receipts.length,0);
    const r=run('payment',payment);
    assert.equal(r.id,2);
    assert.throws(()=>run('payment',{...payment,reference:'SAMPLE-77'}),/already/);
    assert.equal(l.audit(manager).length,3);
    assert.equal(l.report(manager).open,6000);
});
test('schedules are idempotent, pausable and generate bills only through New York today',t=>{
    const {l,run}=setup(t);
    const scheduler={id:'daily',role:'scheduler'};
    const plan=run('schedule',schedule);
    assert.throws(()=>run('schedule',{...schedule,description:'DUES'}),/matching schedule/);
    assert.deepEqual(plan.upcoming.map(d=>d.date),['2026-09-30','2026-10-30','2026-11-30']);
    assert.throws(()=>run('schedule',{...schedule,terms:-1}),/terms/);
    assert.throws(()=>run('schedule',{...schedule,start:'2026-02-31'}),BillingError);
    assert.throws(()=>run('invoice',invoice,scheduler),denied);
    run('pause',{scheduleId:plan.id,paused:true});
    assert.equal(run('run',{},scheduler).generated,0);
    assert.throws(()=>run('close',{through:date}),/scheduled/);
    run('pause',{scheduleId:plan.id,paused:false});
    assert.equal(run('run',{},scheduler).generated,3);
    assert.equal(run('run',{},scheduler).generated,0);
    const h=l.statement(clerk,1);
    assert.equal(h.open,10800);
    assert.equal(h.receipts.length,0);
    assert.equal(h.schedules[0].upcoming[0].date,'2026-12-30');
    run('close',{through:date});
    assert.throws(()=>run('invoice',invoice),/closed/);
    assert.throws(()=>run('schedule',schedule),/closed/);
    assert.throws(()=>run('payment',payment),/closed/);
});
test('reminder candidates exclude disputed, paid, not yet due and unapplied-payment review',t=>{
    const {l,run}=setup(t);
    run('invoice',invoice);
    run('invoice',{...invoice,due:date});
    assert.deepEqual(l.reminders(clerk).map(i=>i.id),[1]);
    run('hold',{invoiceId:1,active:true,reason:'Disputed amount'});
    assert.deepEqual(l.reminders(clerk),[]);
    run('hold',{invoiceId:1,active:false,reason:'Reviewed'});
    run('payment',{...payment,fund:'building',method:'cash',reference:'',allocations:[]});
    assert.equal(l.reminders(clerk).length,1);
    const {id}=run('payment',{...payment,allocations:[]});
    assert.deepEqual(l.reminders(clerk),[]);
    run('apply',{receiptId:id,date,allocations:payment.allocations});
    assert.equal(l.reminders(clerk)[0].open,6000);
    run('credit',{householdId:1,fund:'bais',amount:6000,date,description:'Correction',allocations:payment.allocations});
    assert.deepEqual(l.reminders(clerk),[]);
});
test('deposit matching is atomic, rejects duplicates and keeps fees outside household balances',t=>{
    const {l,run}=setup(t);
    run('invoice',invoice);
    run('payment',payment);
    const batch={items:[{entryId:2,fee:175}],settled:date,batch:'DEP1',net:5825};
    assert.throws(()=>run('reconcile',{...batch,net:6000}),/does not match/);
    assert.throws(()=>run('reconcile',{...batch,items:[...batch.items,...batch.items]}),/Already/);
    assert.equal(l.reconciliation(clerk)[0].batch,null);
    assert.equal(run('reconcile',batch).net,5825);
    assert.throws(()=>run('reconcile',{...batch,batch:'DEP2'}),/Already/);
    assert.equal(l.reconciliation(clerk)[0].fee,175);
    assert.equal(l.statement(clerk,1).open,6000);
    const result=run('return',{receiptId:2,date,reason:'Bank returned check'});
    run('reconcile',{items:[{entryId:result.id,fee:0}],settled:date,batch:'DEP3',net:-6000});
    assert.deepEqual(l.reconciliation(clerk).map(r=>r.amount),[6000,-6000]);
    assert.equal(l.statement(clerk,1).open,12000);
});
test('stopping a paused schedule preserves issued invoices and permanently ends catch-up',t=>{
    const {l,run}=setup(t);
    const {id:scheduleId}=run('schedule',schedule);
    run('run');
    run('pause',{scheduleId,paused:true});
    const stop={scheduleId,reason:'Replaced by a new plan'};
    assert.throws(()=>run('stop',stop,clerk),denied);
    run('stop',stop);
    assert.throws(()=>run('schedule',schedule),/matching schedule/);
    const pending=run('schedule',{...schedule,description:'Another schedule'}).id;
    run('stop',{...stop,scheduleId:pending});
    run('close',{through:date});
    assert.equal(run('run').generated,0);
    assert.throws(()=>run('pause',{scheduleId,paused:false}),/ended/);
    assert.deepEqual(l.office(clerk).schedules.map(s=>s.upcoming),[[],[]]);
    assert.equal(l.statement(clerk,1).open,10800);
});
test('one check stays together during matching, manual corrections and period close',t=>{
    const {l,run}=setup(t);
    const parts=[{fund:'bais',amount:4000},{fund:'ravs',amount:1000}];
    const split={householdId:1,method:'check',reference:'007',amount:5000,date,parts};
    const {ids}=run('split',split);
    assert.throws(()=>run('split',{...split,reference:'7'}),/already/);
    const items=ids.map(entryId=>({entryId,fee:0}));
    const match={items,net:5000,batch:'deposit-1',settled:date};
    assert.throws(()=>run('reconcile',{...match,items:[items[0]],net:4000}),/all parts/);
    assert.throws(()=>run('reconcile',{...match,items:[{...items[0],fee:4100},items[1]],net:900}),/Fee/);
    run('reconcile',match);
    const correction={batch:'DEPOSIT-1',reason:'Wrong settlement report'};
    assert.throws(()=>run('unmatch',correction,clerk),denied);
    run('unmatch',correction);
    assert(l.reconciliation(clerk).every(e=>e.batch===null));
    assert.throws(()=>run('reconcile',{...match,batch:'DEPOSIT-1'}),/already/);
    run('reconcile',{...match,batch:'deposit-2'});
    assert(l.reconciliation(clerk).every(e=>e.batch==='deposit-2'));
    run('close',{through:date});
    assert.throws(()=>run('unmatch',{...correction,batch:'deposit-2'}),/closed/);
});
test('file-backed ledger survives restart, controls mutation and restores a consistent private snapshot',t=>{
    const path=privatePath(t);
    const {l,run}=setup(t,{path,create:true});
    run('invoice',invoice);
    run('payment',payment);
    const expected=l.statement(clerk,1);
    const file=path+'.backup';
    assert.throws(()=>l.backup(clerk,file),denied);
    l.backup(manager,file);
    if(process.platform!=='win32') assert.equal(statSync(file).mode & 0o077,0);
    assert.throws(()=>l.backup(manager,file),/EEXIST/);
    const copy=openLedger({clock,path:file});
    t.after(()=>copy.close());
    assert.deepEqual(copy.statement(clerk,1),expected);
    assert.deepEqual(copy.audit(manager),l.audit(manager));
    run('return',{receiptId:2,reason:'Test',date});
    assert.equal(copy.report(clerk).open,6000);
    const again=openLedger({clock,path});
    assert.equal(again.report(clerk).open,12000);
    again.close();
    const raw=new DatabaseSync(path);
    try {
        assert.throws(()=>raw.exec('UPDATE entries SET amount=1'),/append-only/);
        assert.throws(()=>raw.exec('DELETE FROM commands'),/append-only/);
        assert.equal(raw.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
    } finally { raw.close(); }
});

test('independent simultaneous writers cannot duplicate a retry or over-allocate',async t=>{
    const path=privatePath(t);
    const {l,run}=setup(t,{path,create:true});
    run('invoice',invoice);
    const script=`
        const {workerData, parentPort}=require('node:worker_threads');
        (async()=>{
            const {openLedger}=await import(workerData.url);
            const ledger=openLedger({path:workerData.path, clock:()=>new Date(workerData.time)});
            try{parentPort.postMessage(ledger.command(workerData.actor,workerData.cmd))}
            catch(error){parentPort.postMessage({status:error.status})}
            finally{ledger.close()}
        })()
    `;
    function write(cmd) {
        return new Promise((resolve,reject)=>{
            const worker=new Worker(script,{eval:true,workerData:{url:new URL('../engine.mjs',import.meta.url).href,
                path,time:clock().getTime(),actor:clerk,cmd}});
            let result;
            worker.on('message',message=>{result=message});
            worker.on('error',reject);
            worker.on('exit',code=>code?reject(new Error('Worker failed')):resolve(result));
        });
    }
    const c={...payment,key:'simultaneous',type:'payment'};
    const duplicates=await Promise.all(Array.from({length:4},()=>write(c)));
    assert.deepEqual(duplicates,Array(4).fill({id:2}));
    const rivals=await Promise.all(['rivalOne','rivalTwo'].map(key=>write({...c,key,reference:key})));
    assert.equal(rivals.filter(r=>r.status===409).length,1);
    assert.equal(l.report(clerk).open,0);
    assert.equal(l.statement(clerk,1).receipts.length,2);
});

test('an incomplete restore cannot be interpreted as empty books',t=>{
    const path=privatePath(t);
    assert.throws(()=>openLedger({path}),/ENOENT/);
    writeFileSync(path,'',{mode:0o600});
    assert.throws(()=>openLedger({path}),/complete/);
    assert.throws(()=>openLedger({path,create:true}),/EEXIST/);
    const {l}=setup(t);
    assert.throws(()=>l.backup(manager,path),/EEXIST/);
    assert.deepEqual(readdirSync(dirname(path)),['example.sqlite']);
    assert.equal(statSync(path).size,0);
});
test('a mistaken entry and an actual returned check have different reconciliation and duplicate rules', t=>{
    const {l,run}=setup(t);
    run('invoice',invoice);
    const {id}=run('payment',payment);
    const correction={receiptId:id,date,reason:'Wrong fund recorded'};
    assert.throws(()=>run('voidPayment',correction,clerk),denied);
    run('reconcile',{settled:date,batch:'DX1',net:6000,items:[{entryId:id,fee:0}]});
    assert.throws(()=>run('voidPayment',correction),/matched/);
    run('unmatch',{batch:'DX1',reason:'Correction'});
    run('voidPayment',correction);
    assert.equal(l.statement(clerk,1).open,12000);
    assert.equal(l.report(clerk).funds[0].received,0);
    assert.equal(l.report(clerk).funds[0].voided,6000);
    assert.equal(l.report(clerk,payment.date).funds[0].received,6000);
    assert.equal(l.reconciliation(clerk).length,0);
    assert.throws(()=>run('reconcile',{settled:date,batch:'DX2',net:6000,items:[{entryId:id,fee:0}]}),/Voided/);
    const correct={...payment,fund:'building',date,allocations:[]};
    assert.throws(()=>run('payment',{...correct,date:payment.date}),/already/);
    const receipt=run('payment',correct);
    assert.equal(l.reconciliation(clerk).length,1);
    run('return',{receiptId:receipt.id,date,reason:'Bank return'});
    assert.throws(()=>run('payment',correct),/already/);
    assert.equal(l.reconciliation(clerk).length,2);
});
test('the optional scheduler issues missed bills once and cannot create a new file',async t=>{
    const {spawnSync}=await import('node:child_process');
    const {fileURLToPath}=await import('node:url');
    const path=privatePath(t);
    const job=fileURLToPath(new URL('../run-due.mjs',import.meta.url));
    const runJob=()=>spawnSync(process.execPath,[job,path],{encoding:'utf8'});
    assert.notEqual(runJob().status,0);
    const {l,run}=setup(t,{path,create:true});
    run('schedule',{...schedule,start:'2001-11-01',occurrences:3});
    assert.deepEqual(JSON.parse(runJob().stdout),{generated:3});
    assert.deepEqual(JSON.parse(runJob().stdout),{generated:0});
    assert.equal(l.statement(clerk,1).open,10800);
    assert.deepEqual(l.reconciliation(clerk),[]);
});

for (const version of [1,2]) test(`v${version} upgrade retains linked bills, payments, access and history while allowing groups`,async t=>{
    const {readFileSync}=await import('node:fs');
    const {protectHistory,installGroups}=await import('../schema.mjs');
    const {ledgerFor}=await import('../ledger.mjs');
    const {transaction}=await import('../storage.mjs');
    const path=privatePath(t);
    // Reconstruct the two v1 constraints without depending on git or a database fixture.
    const v2=readFileSync(new URL('../schema.sql',import.meta.url),'utf8');
    const v1=v2
        .replace(/(CREATE TABLE (?:households|schedules) \([\s\S]*?commandKey TEXT NOT NULL) REFERENCES/g,'$1 UNIQUE REFERENCES')
        .replace(/CREATE INDEX schedule_households [^;]+;/,'');
    writeFileSync(path,'',{mode:0o600});
    const raw=new DatabaseSync(path);
    let statement, history, journal;
    try {
        raw.exec(version===1 ? v1 : v2);
        protectHistory(raw);
        installGroups(raw); // Allow current query helpers to seed the legacy fixture.
        raw.exec('PRAGMA user_version='+version);
        const old=ledgerFor(raw,{clock,transaction});
        let seq=0;
        const add=(type,body)=>old.command(manager,{key:'legacy_update_'+(++seq),type,...body});
        add('household',{name:'Fictional family'});
        add('invoice',invoice);
        add('payment',payment);
        add('schedule',{...schedule,description:'Seat installments'});
        add('run',{});
        add('approval',{householdId:1,subject:member.id,allowed:true});
        if (version===1) assert.throws(()=>raw.exec("INSERT INTO households (name,commandKey) SELECT name,commandKey FROM households"),/UNIQUE/);
        if (version===1) assert.throws(()=>raw.exec("INSERT INTO schedules (householdId,fund,description,amount,start,frequency,terms,occurrences,commandKey) SELECT householdId,fund,description,amount,start,frequency,terms,occurrences,commandKey FROM schedules"),/UNIQUE/);
        statement=old.statement(clerk,1);
        history=old.audit(manager);
        journal=old.exportJournal(manager);
        raw.exec('DROP VIEW effective_group_exits; DROP TABLE group_exits; DROP TABLE group_members; DROP TABLE billing_groups;');
    } finally { raw.close(); }

    const upgraded=openLedger({clock,path});
    try {
        assert.deepEqual(upgraded.statement(clerk,1),statement);
        assert.equal(upgraded.statement(member,1).open,16800);
        assert.deepEqual(upgraded.audit(manager),history);
        assert.equal(upgraded.exportJournal(manager),journal);
        const commit=(key,cmd)=>upgraded.command(manager,{...cmd,key,review:upgraded.preview(manager,cmd).review});
        const householdIds=commit('group_add',{type:'importHouseholds',names:['Sample A','Sample B']}).ids;
        assert.deepEqual(householdIds,[2,3]);
        const group=commit('group_plans',{type:'bulkSchedule',householdIds,description:'Dues',fund:'bais',
            amount:1800,start:date,frequency:'monthly',occurrences:3,terms:10});
        assert.deepEqual(group,{created:2,generated:2,ids:[2,3]});
        assert.deepEqual(upgraded.office(manager).groups,[]);
        commit('named_plans',{type:'createGroup',householdIds,description:'Annual seats',fund:'bais',
            name:'Seats',amount:3600,start:'2027-01-01',frequency:'yearly',occurrences:3,terms:10});
        commit('skip_seats',{type:'groupChange',householdIds:[2],action:'skip',groupId:1,month:'2027-01'});
        assert.deepEqual(upgraded.statement(clerk,1),statement);
    } finally { upgraded.close(); }
    const check=new DatabaseSync(path);
    try {
        assert.equal(check.prepare('PRAGMA user_version').get().user_version,3);
        assert.equal(check.prepare('PRAGMA foreign_key_check').get(),undefined);
        assert.equal(check.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
        assert.throws(()=>check.exec("UPDATE households SET name='Changed'"),/append-only/);
        assert.throws(()=>check.exec('DELETE FROM schedules'),/append-only/);
        for (const table of ['billing_groups','group_members','group_exits']) {
            assert.throws(()=>check.exec('DELETE FROM '+table),/append-only/);
        }
    } finally { check.close(); }
    const reopened=openLedger({clock,path});
    try {
        assert.equal(reopened.report(manager).open,20400);
        const [seats]=reopened.office(manager).groups;
        assert.equal(seats.name,'Seats');
        assert.deepEqual(seats.members.filter(m=>m.nextDate).map(m=>[m.householdId,m.nextDate]),
            [[2,'2028-01-01'],[3,'2027-01-01']]);
        assert.equal(reopened.command(manager,{type:'run',key:'repeat_run'}).generated,0);
    } finally { reopened.close(); }
});
