import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase, transaction } from '../storage.mjs';
import { ledgerFor, BillingError } from '../ledger.mjs';
import { addDays, previewSchedule } from '../calendar.mjs';
import { sandbox } from '../lab.mjs';

const start='2026-12-31';
const manager={id:'office-owner',role:'manager'};
const clerk={id:'office-tester',role:'clerk'};
const status=code=>e=>e instanceof BillingError && e.status===code;

function fixture(t,space='commons') {
    const db=openDatabase(':memory:');
    t.after(()=>db.close());
    const lab=sandbox(db,transaction,{space,start});
    const get=(path,actor=manager)=>lab.dispatch(actor,'GET',path);
    const post=(path,body,actor=manager)=>lab.dispatch(actor,'POST',path,body);
    const advance=(from,to,actor)=>post('lab/clock',{from,to},actor);
    return {db,get,post,advance};
}

test('a demo reopens the same households, refuses populated books, and never crosses organizations',t=>{
    const a=fixture(t), b=fixture(t,'maple');
    const before=b.get('office');
    assert.equal(before.households.length,48);
    assert.equal(a.get('office',clerk).households.length,400);
    assert.throws(()=>b.get('office',clerk),status(403));
    assert.throws(()=>b.advance(start,addDays(start,1),clerk),status(403));
    for (const role of ['viewer','member','scheduler']) {
        assert.throws(()=>a.get('lab/profiles',{id:'other',role}),status(403));
    }
    const command={type:'household',key:'demo-family',name:'New sample family'};
    a.post('commands',command,clerk);
    const updated=a.get('office');
    assert.equal(updated.households.length,401);
    assert.throws(()=>sandbox(a.db,transaction,{space:'maple'}),/Wrong demo workspace/);
    assert.throws(()=>sandbox(a.db,transaction,{space:'unknown'}),/Unknown demo workspace/);
    const reopen=sandbox(a.db,transaction,{start:'2028-06-15'});
    assert.deepEqual(reopen.dispatch(manager,'GET','office'),updated);
    assert.deepEqual(b.get('office'),before);

    const occupied=openDatabase(':memory:');
    t.after(()=>occupied.close());
    const books=ledgerFor(occupied,{transaction});
    books.command(manager,command);
    const original=books.office(manager);
    assert.throws(()=>sandbox(occupied,transaction,{start}),/populated database/);
    assert.deepEqual(books.office(manager),original);
    assert.equal(occupied.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE name GLOB 'lab_*'").get().n,0);
});

test('a new clock advance rechecks the previous end date without replaying its invoice count or staff identity',t=>{
    const {get,post,advance}=fixture(t);
    const jan=n=>addDays(start,n);
    const first=advance(start,jan(1),clerk);
    assert.equal(first.invoices,300);
    assert.throws(()=>advance(start,jan(1)),status(409));
    // The new schedule starts on a day already processed by another tester.
    post('commands',{type:'schedule',key:'after-clock-run',householdId:400,fund:'ravs',amount:1800,
        description:'Sample sponsorship',start:jan(1),frequency:'yearly',terms:0,occurrences:1});
    assert.equal(advance(jan(1),jan(2),manager).invoices,1);
    assert.deepEqual(get('households/400').invoices.map(i=>i.date),[jan(1)]);
    assert.equal(advance(jan(2),jan(7)).invoices,85);
    const bills=()=>get('lab/invoices').map(({id,open})=>({id,open}));
    const original=bills();
    assert.equal(advance(jan(7),jan(8)).invoices,0);
    assert.deepEqual(bills(),original);
    const records=get('lab/log');
    for (const to of [jan(7),jan(8),jan(102),'2027-02-29','not-a-date']) {
        assert.throws(()=>advance(jan(8),to),status(422));
    }
    assert.throws(()=>advance(start,jan(9)),status(409));
    assert.equal(get('office').today,jan(8));
    assert.deepEqual(get('lab/log'),records);
    assert.deepEqual(get('lab/issues'),[]);
});

test('93 days with 400 recurring plans post one monthly installment per family and leave notices deduplicated',t=>{
    const {get,post,advance,db}=fixture(t);
    const office=get('office');
    const before=get('report');
    const payments=get('lab/payments');
    const notices=get('lab/contacts').count;
    const tomorrow=addDays(start,1), end=addDays(start,93);
    const cards=new Map(payments.cards.filter(c=>c.profile==='approved').map(c=>[c.householdId,c.id]));
    const pay=data=>post('lab/payments',data,clerk);
    for (const {id:householdId} of office.households) {
        const cardId=cards.get(householdId) ?? pay({type:'saveCard',householdId,profile:'approved',key:'card-'+householdId+'-new'}).cardId;
        pay({type:'schedule',householdId,cardId,amount:1800,fund:'neileich',description:'Monthly sponsorship',
            frequency:'monthly',occurrences:12,start:tomorrow,key:'plan-'+householdId+'-new'});
    }
    let invoices=0, charges=0;
    for (const group of office.groups) {
        const periods=previewSchedule(group,group.occurrences).filter(r=>r.date<=end).length;
        invoices+=periods*group.members.length;
        charges+=periods*group.members.length*group.amount;
    }
    const result=advance(start,end,clerk);
    assert.equal(result.today,'2027-04-03');
    assert.equal(result.invoices,invoices);
    assert.equal(result.approved,1600);
    assert.equal(result.declined,0);
    assert.ok(result.notices>0);
    assert.equal(get('lab/contacts').count,notices+result.notices);
    const after=get('lab/payments');
    assert.equal(after.schedules.length,400);
    assert.ok(after.schedules.every(p=>p.processed===4 && p.nextDate==='2027-05-01'));
    const paid=after.receipts.filter(r=>r.scheduleId);
    assert.equal(paid.length,result.approved);
    assert.equal(new Set(paid.map(r=>r.reference)).size,paid.length);
    assert.ok(paid.every(r=>r.amount===1800 && r.status==='approved'));
    for (const day of ['2027-01-01','2027-02-01','2027-03-01','2027-04-01']) {
        assert.equal(new Set(paid.filter(r=>r.date===day).map(r=>r.householdId)).size,400);
    }
    // A paid sponsorship settles before reminders run and contributes no open balance.
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM lab_notices WHERE body LIKE '%Monthly sponsorship%'").get().n,0);
    const report=get('report');
    assert.equal(report.open,before.open+charges);
    assert.equal(report.available,before.available);
    const received=r=>r.funds.find(f=>f.id==='neileich').received;
    assert.equal(received(report)-received(before),result.approved*1800);
    assert.throws(()=>advance(start,end),status(409));
    assert.equal(get('lab/payments').receipts.length,payments.receipts.length+paid.length);
    assert.equal(get('lab/contacts').count,notices+result.notices);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
});

test('a failure at the end of the clock transaction rolls back payments, invoices, notices and schedules together',t=>{
    const {db,get,post,advance}=fixture(t);
    const end=addDays(start,1);
    const cardId=get('lab/payments').cards.find(c=>c.householdId===1 && c.profile==='approved').id;
    post('lab/payments',{type:'schedule',key:'lab-retry-payment',householdId:1,cardId,amount:1800,
        fund:'building',description:'Sample pledge',frequency:'monthly',start:end,occurrences:2});
    const snapshot=()=>['journal.csv','lab/payments','lab/contacts','lab/log','report'].map(path=>get(path));
    const before=snapshot();
    // Simulate a storage error after all new postings but before the new date is saved.
    db.exec(`CREATE TEMP TRIGGER break_advance BEFORE UPDATE OF day ON lab_clock
        BEGIN SELECT RAISE(ABORT,'private fixture detail'); END`);
    assert.throws(()=>advance(start,end),/private fixture detail/);
    assert.equal(get('office').today,start);
    assert.deepEqual(snapshot(),before);
    const [issue]=get('lab/issues');
    assert.equal(issue.source,'service');
    assert.equal(issue.section,'clock');
    assert.equal(issue.status,500);
    assert.doesNotMatch(JSON.stringify(issue),/private fixture detail/);
    db.exec('DROP TRIGGER break_advance');
    const retried=advance(start,end);
    assert.equal(retried.invoices,300);
    assert.equal(retried.approved,1);
    assert.equal(get('lab/payments').receipts.filter(r=>r.scheduleId).length,1);
    assert.equal(get('lab/contacts').count,before[2].count+retried.notices);
});

test('diagnostics accept bounded layout data only, restrict review to owners and retain the latest 100 reports',t=>{
    const {get,post}=fixture(t,'commons');
    const data={section:'reports',code:'browser',browser:'Firefox',online:true,width:390,height:844,
        blocks:[[0,0,99,14,1],[10,20,80,40,4]],status:0};
    const file=fields=>post('lab/issues',{...data,...fields},clerk);
    for (const bad of [{section:'other/path'},{code:'error message'},{browser:'phone model'},
        {stack:'private stack'},{text:'private text'},{url:'https://example.test/'},{height:10001},{width:0},
        {status:200},{online:1},{blocks:Array(61).fill([1,1,1,1,1])},{blocks:[[0,1,1,'text',4]]},
        {blocks:[[101,1,1,1,1]]},{blocks:[[1,1,1,1,5]]}]) assert.throws(()=>file(bad),status(422));
    assert.deepEqual(get('lab/issues'),[]);
    const {id}=file({});
    file({section:'invoices'});
    assert.throws(()=>get('lab/issues',clerk),status(403));
    assert.equal(get('office',clerk).lab.pending,null);
    assert.equal(get('office').lab.pending,2);
    const resolve={id,resolved:true};
    assert.throws(()=>post('lab/resolve',resolve,clerk),status(403));
    post('lab/resolve',resolve);
    assert.equal(get('office').lab.pending,1);
    const [latest,first]=get('lab/issues');
    assert.equal(Boolean(first.resolved),true);
    assert.equal(latest.section,'invoices');
    for (const [key,value] of Object.entries(data)) assert.deepEqual(first[key],value);
    assert.ok(!JSON.stringify(first).includes(clerk.id));
    for (let i=0;i<100;i++) file({code:'test'});
    const retained=get('lab/issues');
    assert.equal(retained.length,100);
    assert.ok(retained.every(issue=>issue.id>latest.id));
    assert.throws(()=>post('lab/resolve',resolve),status(404));
});

test('overview includes all methods, excludes credits, nets reversed donations and limits details',t=>{
    const {get,post}=fixture(t);
    const verify=()=>{
        const view=get('lab/overview');
        const report=get('report');
        const open=get('lab/invoices').filter(i=>i.open);
        assert.equal(view.open,report.open);
        assert.equal(view.overdue,report.overdue);
        assert.deepEqual(view.aging,report.aging);
        assert.equal(view.received,report.funds.reduce((n,f)=>n+f.received-f.returned,0));
        assert.equal(view.unpaid,open.length);
        assert.equal(view.late,open.filter(i=>i.due<start).length);
        assert.equal(view.oldest.length,6);
        assert.equal(view.notices,get('lab/contacts').count);
        return view;
    };
    const startView=verify();
    assert.equal(startView.giftCount,2);
    const gift=get('lab/payments').receipts.find(p=>p.kind==='donation');
    post('commands',{type:'voidPayment',receiptId:gift.paymentId,date:start,reason:'Reversed demo gift',key:'reverse-example'});
    const after=verify();
    assert.equal(after.giftCount,1);
    assert.equal(after.donations,startView.donations-gift.amount);
    post('commands',{type:'credit',fund:'bais',amount:123,allocations:[],householdId:1,
        date:start,description:'Demo credit',key:'test-credit'});
    assert.equal(verify().received,after.received);
});
