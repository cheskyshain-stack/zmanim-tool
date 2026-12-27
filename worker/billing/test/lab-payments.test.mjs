import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase, transaction } from '../storage.mjs';
import { ledgerFor, BillingError } from '../ledger.mjs';
import { installPayments, paymentAction, paymentState, runPayments, seedPayments } from '../lab-payments.mjs';

function fixture(t) {
    const db = openDatabase(':memory:');
    t.after(()=>db.close());
    installPayments(db);
    let n=0;
    const tx = fn => transaction(db,fn,true);
    const ctx = {db,today:'2027-01-31'};
    const clock = ()=>new Date(ctx.today+'T16:00:00Z');
    ctx.actor = {id:'office',role:'manager',get verifiedAt(){return clock().getTime();}};
    ctx.ledger = ledgerFor(db,{transaction:(_,fn)=>fn(),clock});
    const office = (type,data={})=>tx(()=>ctx.ledger.command(ctx.actor,{type,key:'office-test-'+(++n),...data}));
    for (const name of ['Sample A','Sample B','Sample C']) office('household',{name});
    const act = body=>tx(()=>paymentAction(ctx,{key:'payment-test-'+(++n),...body}));
    const card = (householdId=1,profile='approved')=>act({type:'saveCard',householdId,profile}).cardId;
    const invoice = (householdId=1,amount=12000)=>office('invoice',{householdId,amount,fund:'ravs',
        description:'Sample balance',date:ctx.today,due:ctx.today}).id;
    const statement = (id=1)=>ctx.ledger.statement(ctx.actor,id);
    const advance = day=>{ctx.today=day;return tx(()=>runPayments(ctx));};
    return {ctx,tx,office,act,card,invoice,statement,advance,state:()=>paymentState(ctx)};
}
const donation={type:'donate',householdId:1,fund:'building',amount:1800,description:'Building pledge'};
const monthly={type:'schedule',householdId:1,start:'2027-01-31',frequency:'monthly',occurrences:6};
const conflict = e=>e instanceof BillingError && e.status===409;

test('sample profiles and confirmed past donations can be seeded twice without altering other balances',t=>{
    const {ctx,tx,invoice,statement,state}=fixture(t);
    invoice();
    tx(()=>seedPayments(ctx));
    const original=state();
    assert.deepEqual(original.cards.map(c=>[c.householdId,c.last4]),[[1,'4242'],[1,'0002'],[2,'4242'],[3,'4242']]);
    assert.deepEqual(original.receipts.map(r=>[r.date,r.amount]),[['2027-01-28',1800],['2027-01-23',3600]]);
    assert.equal(statement().open,12000);
    assert.equal(statement(2).balance,0);
    tx(()=>{ installPayments(ctx.db); seedPayments(ctx); });
    assert.deepEqual(state(),original);
});

test('test profiles reject arbitrary credentials, duplicate saves, crossed households and untrusted actors',t=>{
    const {ctx,act,card,state,invoice}=fixture(t);
    const cardId=card(), invoiceId=invoice(2);
    assert.throws(()=>card(),conflict);
    assert.throws(()=>card(2,'custom'),BillingError);
    const pay={type:'pay',cardId,amount:1000,invoiceId};
    for (const cmd of [{...pay,householdId:1},{...pay,householdId:2},
        {...donation,cardId,invoiceId},{...donation,cardId,cardNumber:'test'},
        {...donation,cardId,description:'1111.2222.3333.4444'},
        {...donation,cardId,amount:3.5},{...donation,cardId,fund:'secret'},
        {type:'removeCard',householdId:2,cardId},{type:'saveCard',profile:'approved',householdId:3,last4:'5555'}]) {
        assert.throws(()=>act(cmd),BillingError);
    }
    for (const role of ['member','viewer','scheduler']) {
        const other={...ctx,actor:{role,id:'test'}};
        assert.throws(()=>paymentAction(other,{...donation,cardId,key:'other-test'}),e=>e.status===403);
        assert.throws(()=>paymentState(other),e=>e.status===403);
        assert.throws(()=>runPayments(other),e=>e.status===403);
    }
    assert.equal(state().cards.length,1);
    assert.equal(state().receipts.length,0);
});

test('one donation is paired with one transfer and allocation, with key replay and no decline posting',t=>{
    const {ctx,act,card,state,statement}=fixture(t);
    const cardId=card(), decline=card(1,'declined');
    const failed=act({...donation,cardId:decline}).receipt;
    assert.equal(failed.status,'declined');
    assert.equal(failed.invoiceId,null);
    assert.equal(failed.paymentId,null);
    assert.equal(statement().activity.length,0);
    const cmd={...donation,key:'donation-retry',cardId};
    const result=act(cmd);
    assert.deepEqual(act(cmd),result);
    assert.throws(()=>act({...cmd,amount:1}),conflict);
    const {receipt:r}=result;
    const s=statement();
    assert.equal(s.balance,0);
    assert.equal(s.open,0);
    assert.equal(s.available,0);
    assert.equal(s.receipts[0].method,'transfer');
    assert.equal(s.receipts[0].reference,r.reference);
    assert.equal(s.receipts[0].id,r.paymentId);
    assert.equal(s.invoices[0].status,'paid');
    assert.deepEqual(s.receipts[0].allocations,[{invoiceId:r.invoiceId,amount:1800}]);
    assert.equal(ctx.ledger.report(ctx.actor).funds.find(f=>f.id==='building').received,1800);
    act({type:'removeCard',householdId:1,cardId});
    assert.throws(()=>act({...donation,cardId}),conflict);
    assert.notEqual(card(),cardId);
    assert.deepEqual(state().receipts,[r,failed]);
});

test('a stale or held balance cannot be charged and no payment can cross households or funds',t=>{
    const {act,card,invoice,statement,office,state}=fixture(t);
    const cardId=card(),invoiceId=invoice();
    const pay={type:'pay',householdId:1,amount:7000,cardId,invoiceId};
    const paid=act(pay).receipt;
    assert.equal(paid.fund,'ravs');
    assert.equal(paid.invoiceId,invoiceId);
    assert.equal(statement().open,5000);
    assert.throws(()=>act(pay),conflict);
    office('hold',{invoiceId,active:true,reason:'Verify'});
    assert.throws(()=>act({...pay,amount:5000}),conflict);
    office('hold',{invoiceId,active:false,reason:'Confirmed'});
    act({...pay,amount:5000});
    assert.throws(()=>act({...pay,amount:1}),conflict);
    assert.equal(statement().balance,0);
    assert.equal(state().receipts.length,2);
});

test('monthly installments follow the original anchor and stop after the reduced final balance',t=>{
    const {act,card,invoice,office,statement,state,advance}=fixture(t);
    const cardId=card(),invoiceId=invoice();
    const plan={...monthly,amount:5000,cardId,invoiceId,key:'monthly-plan'};
    const first=act(plan);
    assert.deepEqual(act(plan),first);
    assert.equal(first.receipt.amount,5000);
    assert.equal(state().schedules[0].nextDate,'2027-02-28');
    assert.throws(()=>act({...plan,key:'second-plan'}),conflict);
    assert.throws(()=>act({type:'removeCard',householdId:1,cardId}),conflict);
    assert.equal(advance('2027-01-31').approved,0);
    assert.equal(advance('2027-02-28').approved,1);
    assert.equal(state().schedules[0].nextDate,'2027-03-31');
    office('payment',{date:'2027-02-28',fund:'ravs',householdId:1,amount:800,method:'cash',
        allocations:[{invoiceId,amount:800}]});
    assert.equal(advance('2027-03-31').approved,1);
    assert.equal(advance('2027-04-30').approved,0);
    assert.deepEqual(state().receipts.map(r=>r.amount),[1200,5000,5000]);
    assert.equal(state().schedules[0].nextDate,null);
    assert.equal(state().schedules[0].processed,3);
    assert.equal(statement().open,0);
    act({type:'removeCard',householdId:1,cardId});
});

test('office settlement or hold ends authorization permanently even after reopening an invoice',t=>{
    const {ctx,act,card,invoice,office,state,advance,statement}=fixture(t);
    const cardId=card();
    const a=invoice(),b=invoice(),c=invoice();
    for (const invoiceId of [a,b,c]) act({...monthly,cardId,invoiceId,start:'2027-02-28',amount:1800});
    const payment=office('payment',{date:ctx.today,householdId:1,fund:'ravs',method:'cash',amount:12000,
        allocations:[{invoiceId:a,amount:12000}]});
    office('unapply',{date:ctx.today,receiptId:payment.id,invoiceId:a,amount:12000,reason:'Review'});
    office('hold',{invoiceId:b,active:true,reason:'Review'});
    office('hold',{invoiceId:b,active:false,reason:'Released'});
    office('void',{invoiceId:c,date:ctx.today,reason:'Correction'});
    assert.ok(state().schedules.every(p=>p.nextDate===null));
    assert.equal(advance('2027-02-28').approved,0);
    assert.equal(statement().open,24000);
    assert.equal(state().receipts.length,0);
});

test('a reversal cannot expand the authorized maximum or silently change the reviewed balance',t=>{
    const {ctx,act,card,invoice,office,state,advance,statement}=fixture(t);
    const cardId=card(), invoiceId=invoice();
    const payment=office('payment',{date:ctx.today,householdId:1,fund:'ravs',method:'cash',amount:5000,
        allocations:[{invoiceId,amount:5000}]});
    const plan={...monthly,cardId,invoiceId,amount:4000,expectedOpen:7000};
    assert.throws(()=>act({...plan,expectedOpen:12000}),conflict);
    assert.equal(act(plan).receipt.amount,4000);
    office('unapply',{date:ctx.today,receiptId:payment.id,invoiceId,amount:5000,reason:'Correct payment'});
    assert.equal(statement().open,8000);
    assert.equal(advance('2027-02-28').approved,1);
    assert.equal(advance('2027-03-31').approved,0);
    assert.deepEqual(state().receipts.map(r=>r.amount),[3000,4000]);
    assert.equal(state().schedules[0].nextDate,null);
    assert.equal(statement().open,5000);
});

test('quarterly declining plan consumes each slot once and cancellation preserves receipt history',t=>{
    const {act,card,invoice,state,advance,statement}=fixture(t);
    const cardId=card(1,'declined'),invoiceId=invoice();
    const {scheduleId,receipt}=act({...monthly,frequency:'quarterly',amount:1200,cardId,invoiceId});
    assert.equal(receipt.status,'declined');
    assert.equal(advance('2027-04-30').declined,1);
    assert.equal(advance('2027-04-30').declined,0);
    assert.equal(state().schedules[0].nextDate,'2027-07-31');
    const cancel={type:'cancel',key:'cancel-plan',scheduleId,householdId:1};
    assert.throws(()=>act({...cancel,householdId:2}),conflict);
    assert.deepEqual(act(cancel),act(cancel));
    assert.equal(state().schedules[0].canceled,true);
    act({type:'removeCard',householdId:1,cardId});
    assert.equal(advance('2027-07-31').declined,0);
    assert.equal(state().receipts.length,2);
    assert.equal(statement().open,12000);
});

test('annual donations return to leap day and reject overlapping duplicates or invalid dates',t=>{
    const {act,card,state,advance,statement}=fixture(t);
    const plan={...donation,...monthly,frequency:'yearly',start:'2028-02-29',cardId:card(),occurrences:5};
    for (const bad of [{start:'2027-01-30'},{frequency:'daily'},{occurrences:0},{occurrences:601},{start:'2027-02-29'}]) {
        assert.throws(()=>act({...plan,...bad}),BillingError);
    }
    assert.equal(act(plan).receipt,null);
    assert.throws(()=>act({...plan,start:'2029-02-28'}),conflict);
    for (const d of ['2028-02-29','2029-02-28','2030-02-28','2031-02-28','2032-02-29']) {
        assert.equal(advance(d).approved,1);
    }
    assert.equal(state().schedules[0].nextDate,null);
    assert.equal(state().receipts.length,5);
    assert.equal(statement().open,0);
    assert.equal(advance('2033-02-28').approved,0);
});

test('a failed second posting rolls back the donation invoice and the same key can be retried',t=>{
    const {ctx,card,act,state,statement}=fixture(t);
    const cmd={...donation,key:'retry-after-error',cardId:card()};
    ctx.db.exec(`CREATE TRIGGER lab_test_failure BEFORE INSERT ON entries WHEN NEW.kind='payment'
        BEGIN SELECT RAISE(ABORT,'simulated failure'); END;`);
    assert.throws(()=>act(cmd),/simulated failure/);
    assert.equal(statement().invoices.length,0);
    assert.equal(state().receipts.length,0);
    ctx.db.exec('DROP TRIGGER lab_test_failure');
    assert.equal(act(cmd).receipt.status,'approved');
    assert.equal(statement().invoices.length,1);
});
