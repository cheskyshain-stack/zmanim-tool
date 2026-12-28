import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase,transaction} from '../storage.mjs';
import {sandbox} from '../lab.mjs';

const start='2027-02-01';
const owner={id:'operator-owner',role:'manager'};
const clerk={id:'operator-clerk',role:'clerk',accessRevision:5};
const error=status=>err=>err.status===status;

function demo(t) {
    const db=openDatabase(':memory:');
    t.after(()=>db.close());
    const lab=sandbox(db,transaction,{start});
    const get=(path,actor=owner)=>lab.dispatch(actor,'GET','lab/'+path);
    const post=(path,body,actor=owner)=>lab.dispatch(actor,'POST','lab/'+path,body);
    let n=0;
    const gateway=(body,actor)=>post('gateway',{key:'test_gateway_'+(++n),...body},actor);
    return {db,get,post,gateway};
}

test('accounting delegation is checked on every action and cannot return after a change of access',t=>{
    const {get,post}=demo(t);
    const grant={id:clerk.id,enabled:true,accessRevision:5,revision:0};
    assert.throws(()=>post('team',grant,clerk),error(403));
    assert.throws(()=>get('books',clerk),error(403));
    const result=post('team',grant);
    assert.ok(result.operator);
    assert.throws(()=>post('team',grant),error(409));
    const before=get('books',clerk);
    assert.equal(before.trial.debit,before.trial.credit);
    assert.equal(get('gateway',clerk).merchants.length,6);
    const changed={...clerk,accessRevision:6};
    assert.throws(()=>get('books',changed),error(403));
    assert.throws(()=>post('gateway',{type:'sync',key:'changed_0123'},changed),error(403));
    post('team',{...grant,enabled:false,revision:result.revision});
    assert.throws(()=>get('books',clerk),error(403));
    assert.equal(get('log')[0].action,'Removed demo accounting');
    assert.ok(get('log')[0].operator);
});

test('a direct payment pauses a matching installment before collection and never creates catch-up charges',t=>{
    const {get,post,gateway}=demo(t);
    const {id:cardId}=get('payments').cards.find(c=>c.householdId===1&&c.profile==='approved');
    const invoice=get('invoices').find(i=>i.id===1);
    const plan=post('payments',{type:'schedule',key:'hold_plan_1',householdId:1,invoiceId:1,
        amount:1800,cardId,frequency:'monthly',start:'2027-02-02',occurrences:3,expectedOpen:invoice.open});
    const {id}=gateway({type:'simulate',origin:'direct',scenario:'approved',reference:'TEST-HOLD',
        householdId:1,invoiceId:1,day:start,amount:1800,fund:'bais'});
    const month=post('clock',{from:start,to:'2027-02-03'});
    assert.equal(month.held,1);
    assert.equal(month.gateway,1);
    const payments=()=>get('payments').receipts.filter(r=>r.scheduleId===plan.scheduleId);
    assert.equal(payments().length,0);
    const resume={type:'resume',scheduleId:plan.scheduleId,householdId:1,key:'resume_plan_1',
        expectedHeld:'2027-02-02',asOf:month.today};
    assert.throws(()=>post('payments',resume,clerk),error(403));
    assert.throws(()=>post('payments',resume),error(409));
    gateway({type:'match',id,kind:'invoice',invoiceId:1,householdId:1});
    assert.equal(get('invoices').find(i=>i.id===1).open,invoice.open-1800);
    assert.equal(get('payments').receipts.filter(r=>r.external).length,1);
    const resumed=post('payments',resume);
    assert.equal(resumed.next,'2027-03-02');
    assert.equal(resumed.skipped,1);
    assert.deepEqual(post('payments',resume),resumed);
    post('clock',{from:month.today,to:resumed.next});
    assert.equal(payments().length,1);
    assert.equal(get('invoices').find(i=>i.id===1).open,invoice.open-3600);
});

test('review, gift posting, fee and bank match tie out to the same fund once',t=>{
    const {get,post,gateway,db}=demo(t);
    const report=()=>post('books',{type:'report',fund:'chasunah'});
    const net=report().income.net;
    const donated=get('overview').donations;
    const {id}=gateway({type:'simulate',origin:'direct',scenario:'approved',reference:'TEST-DIRECT',
        day:start,amount:10000,fund:'chasunah'});
    const coverage=()=>get('gateway').merchants.find(m=>m.id==='chasunah').coverage;
    assert.equal(coverage().missing,1);
    assert.equal(coverage().approved,0);
    gateway({type:'sync'});
    assert.equal(coverage().difference,10000);
    assert.equal(report().income.net,net);
    const gift=gateway({type:'match',id,kind:'gift',householdId:1});
    assert.equal(gateway({type:'sync'}).duplicates,1);
    assert.equal(coverage().difference,0);
    assert.equal(coverage().booked,10000);
    assert.equal(report().income.net,net+10000);
    assert.equal(get('overview').donations,donated+10000);
    assert.ok(get('payments').receipts.find(r=>r.paymentId===gift.paymentId&&r.kind==='donation'));
    const bank={type:'reconcile',key:'test_gateway_bank',batch:'Gateway batch 1',settled:start,
        items:[{entryId:gift.paymentId,fee:300}],net:9700};
    post('books',bank);
    const after=report();
    assert.equal(after.income.net,net+9700);
    assert.equal(after.trial.debit,after.trial.credit);
    assert.ok(!after.unmatched.some(i=>i.entryId===gift.paymentId));
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
});
