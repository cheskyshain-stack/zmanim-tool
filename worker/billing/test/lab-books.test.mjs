import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase, transaction} from '../storage.mjs';
import {ledgerFor, BillingError} from '../ledger.mjs';
import {booksAction, booksState, installBooks} from '../lab-books.mjs';

const day='2027-01-31', feb='2027-02-01', today='2027-02-28';
const error=status=>e=>e instanceof BillingError && e.status===status;
const amount=(state,code)=>state.accounts.find(a=>a.code===code).balance;
const line=(code,debit=0,credit=0)=>({code,debit,credit});
const paid=(id,fee=0)=>({entryId:id,fee});
function fixture(t) {
    const db=openDatabase(':memory:');
    t.after(()=>db.close());
    const clock=()=>new Date(today+'T16:00:00Z');
    const actor={id:'accountant',role:'clerk',verifiedAt:clock().getTime()};
    const ledger=ledgerFor(db,{clock,transaction:(_,fn)=>fn()});
    const ctx={db,actor,today,accounting:true,ledger};
    let n=0;
    const key=()=>'demo_book_'+(++n);
    const post=cmd=>transaction(db,()=>ledger.command({...actor,role:'manager'},{key:key(),...cmd}),true);
    const doBooks=(body,testing=ctx)=>transaction(db,()=>booksAction(testing,
        body.type==='report'?body:{key:key(),...body}),true);
    const report=(opts={})=>doBooks({type:'report',...opts});
    const {id:householdId}=post({type:'household',name:'Demo Family'});
    const shared={householdId,fund:'bais',date:day};
    const invoice=amount=>post({...shared,type:'invoice',amount,due:day,description:'Monthly membership'}).id;
    const payment=(amount,allocations=[])=>post({...shared,type:'payment',amount,method:'transfer',
        reference:'GW-TEST-'+key(),allocations}).id;
    return {ctx,post,doBooks,report,shared,invoice,payment};
}

test('one AR source of truth, unmatched funds, settlement fees and statement verification',t=>{
    const {ctx,doBooks,report,invoice,payment}=fixture(t);
    const invoiceId=invoice(10000);
    const entryId=payment(12000,[{invoiceId,amount:10000}]);
    installBooks(ctx.db);
    installBooks(ctx.db); // reopen a working demo without reposting receipts
    const before=booksState(ctx);
    assert.equal(before.journal.length,3);
    assert.deepEqual(before.income,{revenue:10000,expenses:0,net:10000});
    assert.equal(amount(before,'1010'),12000);
    assert.equal(amount(before,'1100'),0);
    assert.equal(amount(before,'2100'),-2000);
    assert.equal(before.unmatched[0].entryId,entryId);
    assert.match(before.unmatched[0].reference,/^GW-/);
    const settle={type:'reconcile',batch:'Deposit 01',settled:feb,items:[paid(entryId,300)],net:11700};
    assert.throws(()=>doBooks({...settle,net:11701}),error(409));
    assert.equal(report().deposits.length,0);
    doBooks(settle);
    assert.throws(()=>doBooks({...settle,batch:'Repeat'}),error(409));
    const state=report();
    assert.deepEqual(state.trial,{debit:12000,credit:12000});
    assert.deepEqual(state.balanceSheet,{assets:11700,liabilities:2000,equity:0,earnings:9700});
    assert.equal(amount(state,'1010'),0);
    assert.equal(amount(state,'1000'),11700);
    assert.equal(state.unmatched.length,0);
    assert.equal(report({to:day}).income.net,10000);
    const february=report({from:feb,to:today});
    assert.equal(february.accounts.find(a=>a.code==='1010').opening,12000);
    assert.equal(february.income.net,-300);
    assert.equal(february.journal.length,1);
    assert.throws(()=>doBooks({type:'statement',through:feb,ending:12000}),error(409));
    const verify={type:'statement',through:feb,ending:11700};
    doBooks(verify);
    assert.throws(()=>doBooks(verify),error(409));
    assert.equal(report().statements[0].stale,false);
    doBooks({type:'unmatch',batch:'DEPOSIT 01',reason:'Correct deposit batch'});
    const corrected=report();
    assert.equal(corrected.statements[0].stale,true);
    assert.equal(corrected.statements[0].current,0);
    assert.equal(corrected.deposits[0].active,false);
    assert.equal(corrected.unmatched[0].entryId,entryId);
    assert.equal(corrected.income.net,10000);
    doBooks({...settle,batch:'Replacement'});
    assert.equal(report().statements[0].stale,true,'Offsetting changes still require a new comparison');
    doBooks(verify);
    assert.equal(report().statements[0].stale,false);
});

test('settling split receipts and refunds preserves each fund and does not recognize new income',t=>{
    const {ctx,post,doBooks,report,shared}=fixture(t);
    installBooks(ctx.db);
    const {ids}=post({type:'split',date:day,householdId:shared.householdId,amount:9000,method:'check',
        reference:'DEMO-SPLIT',parts:[{fund:'bais',amount:3500},{fund:'building',amount:5500}]});
    const settle={type:'reconcile',batch:'Joint deposit',settled:feb,items:[paid(ids[0])],net:3500};
    assert.throws(()=>doBooks(settle),error(409));
    doBooks({...settle,items:[paid(ids[0],100),paid(ids[1],150)],net:8750});
    const {id}=post({type:'refund',receiptId:ids[1],amount:1500,date:feb,reason:'Partial return'});
    assert.equal(report().unmatched[0].amount,-1500);
    doBooks({type:'reconcile',batch:'Bank debit',settled:feb,items:[paid(id,50)],net:-1550});
    const building=report({fund:'building'}),bais=report({fund:'bais'});
    assert.deepEqual(building.balanceSheet,{assets:3800,liabilities:4000,equity:0,earnings:-200});
    assert.deepEqual(bais.balanceSheet,{assets:3400,liabilities:3500,equity:0,earnings:-100});
    assert.equal(report().income.net,-300);
    assert.equal(report().trial.credit,report().trial.debit);
    assert.equal(report({fund:'neileich'}).journal.length,0);
});

test('delegation, control accounts, idempotency, manual correction and immutable history',t=>{
    const {ctx,doBooks,report}=fixture(t);
    installBooks(ctx.db);
    const clerk={...ctx,accounting:false};
    assert.throws(()=>booksState(clerk),error(403));
    assert.throws(()=>doBooks({type:'report'},clerk),error(403));
    const add={type:'account',code:'5750',name:'Utilities',category:'expense'};
    doBooks(add);
    assert.throws(()=>doBooks({...add,code:'5751',name:'utilities'}),error(409));
    assert.throws(()=>doBooks({...add,code:'1750'}),error(422));
    assert.throws(()=>doBooks({...add,code:'5751',name:'1234567890123456'}),error(422));
    const je={type:'journal',fund:'building',date:day,description:'Electricity',
        lines:[line('5750',2500),line('1000',0,1000),line('2000',0,1500)]};
    for (const lines of [
        [line('5750',100),line('2000',0,90)],
        [line('5750',100),line('5750',0,100)],
        [line('5750',99.9),line('2000',0,99.9)],
        [line('5750',100),line('1100',0,100)],
        [line('1010',100),line('1000',0,100)],
        [line('9999',100),line('1000',0,100)],
    ]) assert.throws(()=>doBooks({...je,lines}),error(422));
    assert.throws(()=>doBooks({...je,role:'manager'}),error(422));
    assert.equal(report().journal.length,0);
    const original={...je,key:'original_entry'};
    const {id}=doBooks(original);
    assert.equal(doBooks(original).id,id);
    assert.throws(()=>doBooks(original,clerk),error(403));
    assert.throws(()=>doBooks({...original,description:'Changed'}),error(409));
    assert.throws(()=>ctx.db.exec('DELETE FROM lab_gl_journal'),/correction/);
    const reverse={type:'reverse',id,date:feb,reason:'Duplicate charge'};
    assert.throws(()=>doBooks({...reverse,date:'2027-01-01'}),error(422));
    const r=doBooks(reverse);
    assert.throws(()=>doBooks(reverse),error(409));
    assert.throws(()=>doBooks({...reverse,id:r.id}),error(404));
    assert.equal(report().journal.length,2);
    assert.equal(report().trial.debit,0);
    assert.equal(report({to:day}).income.expenses,2500);
    assert.equal(report({from:feb}).income.expenses,-2500);
    assert.throws(()=>report({from:today,to:day}),error(422));
    assert.throws(()=>report({to:'2027-03-01'}),error(422));
});

test('one closing boundary protects receivables, scheduled charges, matches and journals',t=>{
    const {ctx,post,doBooks,report,shared,invoice,payment}=fixture(t);
    installBooks(ctx.db);
    const entryId=payment(200);
    doBooks({type:'reconcile',batch:'Closed',settled:day,items:[paid(entryId)],net:200});
    const je={type:'journal',date:day,description:'Start',fund:'bais',
        lines:[line('1000',500),line('3000',0,500)]};
    const {id}=doBooks(je);
    post({type:'schedule',householdId:shared.householdId,fund:'building',amount:2500,start:day,
        description:'Building dues',terms:0,frequency:'monthly',occurrences:2});
    assert.throws(()=>doBooks({type:'close',through:day}),/scheduled bills/);
    post({type:'run'});
    doBooks({type:'close',through:day});
    assert.equal(report().closedThrough,day);
    assert.throws(()=>invoice(50),error(409));
    assert.throws(()=>doBooks(je),error(409));
    assert.throws(()=>doBooks({type:'unmatch',batch:'Closed',reason:'Undo'}),error(409));
    assert.throws(()=>doBooks({type:'reverse',date:day,id,reason:'Late'}),error(409));
    doBooks({type:'reverse',date:feb,id,reason:'Current-period correction'});
    assert.equal(amount(report({to:day}),'1000'),700);
    assert.equal(amount(report(),'1000'),200);
});
