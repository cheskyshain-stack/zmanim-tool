import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase,transaction} from '../storage.mjs';
import {ledgerFor,BillingError} from '../ledger.mjs';
import {installPayments,paymentAction} from '../lab-payments.mjs';
import {installGateway,guardManualGateway,gatewayAction,gatewayState,gatewayHold,guardPayment} from '../lab-gateway.mjs';

const start='2027-01-31';
const direct={type:'simulate',origin:'direct',scenario:'approved',reference:'TEST-AB12',day:start,amount:1800,fund:'bais'};
const vault={type:'simulate',origin:'vault',scenario:'normal',reference:'TEST-CD34',householdId:1,
    consent:true,amount:1800,fund:'bais',customer:'SIM-BAIS-C1',method:'SIM-BAIS-M1',cardId:1};
const sync={type:'sync'};
const conflict=e=>e instanceof BillingError && e.status===409;

function setup(t){
    const db=openDatabase(':memory:');
    t.after(()=>db.close());
    installPayments(db);
    installGateway(db);
    const ctx={db,today:start,accounting:true},clock=()=>new Date(ctx.today+'T16:00:00Z');
    ctx.actor={role:'manager',id:'demo-accountant',get verifiedAt(){return clock().getTime();}};
    ctx.ledger=ledgerFor(db,{clock,transaction:(_,fn)=>fn()});
    let n=0;
    const call=(fn,b)=>transaction(db,()=>fn(ctx,{key:'gateway-test-'+(++n),...b}),true);
    const office=b=>call(({ledger,actor},body)=>ledger.command(actor,body),b);
    const act=b=>call(gatewayAction,b),pay=b=>call(paymentAction,b);
    for(const name of ['Fixture One','Fixture Two'])office({type:'household',name});
    const invoiceId=office({type:'invoice',householdId:1,description:'Dues',date:start,due:start,
        amount:4000,fund:'bais'}).id;
    for(const profile of ['approved','declined'])pay({type:'saveCard',householdId:1,profile});
    return {ctx,office,act,pay,invoiceId,state:()=>gatewayState(ctx),
        statement:()=>ctx.ledger.statement(ctx.actor,1)};
}

test('direct imports require explicit review and deduplicate per merchant across history replays',t=>{
    const {act,statement,state,invoiceId}=setup(t);
    const {id}=act(direct);
    assert.equal(state().events[0].status,'waiting');
    assert.deepEqual(act(direct),{id,duplicate:true});
    assert.throws(()=>act({...direct,amount:1801}),conflict);
    const second=act({...direct,fund:'building'}).id;
    assert.notEqual(second,id);
    const cmd={type:'match',kind:'invoice',id,householdId:1,invoiceId};
    assert.throws(()=>act(cmd),conflict);
    assert.deepEqual(act(sync),{imported:2,recovered:0,duplicates:0});
    assert.equal(state().events.at(-1).householdId,null);
    assert.equal(statement().receipts.length,0);
    assert.throws(()=>act({...cmd,householdId:2}),BillingError);
    assert.throws(()=>act({...cmd,id:second}),BillingError);
    const post=act({...cmd,key:'test-post-once'});
    assert.deepEqual(act({...cmd,key:'test-post-once'}),post);
    assert.throws(()=>act(cmd),conflict);
    assert.equal(act(sync).duplicates,2);
    assert.equal(statement().balance,2200);
    assert.equal(statement().receipts.length,1);
    assert.equal(state().merchants.find(m=>m.id==='bais').net,1800);
});

test('an ambiguous saved-profile result blocks another attempt, then reconciles without a second payment',t=>{
    const {ctx,act,state,statement,invoiceId,office}=setup(t);
    assert.throws(()=>act({...vault,consent:false}),BillingError);
    assert.throws(()=>act({...vault,fund:'building'}),conflict);
    assert.throws(()=>act({...vault,householdId:2}),BillingError);
    const {id}=act({...vault,invoiceId,scenario:'timeout'});
    assert.equal(state().events[0].status,'unknown');
    assert.equal(statement().receipts.length,0);
    assert.throws(()=>act({...vault,reference:'TEST-CD35',invoiceId}),conflict);
    const source={invoiceId,fund:'bais',householdId:1};
    assert.throws(()=>guardPayment(ctx,source),conflict);
    assert.equal(act(sync).recovered,1);
    const match={type:'match',kind:'invoice',id,householdId:1,invoiceId};
    office({type:'close',through:start});
    assert.throws(()=>act(match),conflict);
    ctx.today='2027-02-01';
    act(match);
    const row=state().events[0];
    assert.equal(row.day,start);
    assert.equal(row.postedDay,ctx.today);
    assert.equal(gatewayHold(ctx,source),false);
    assert.equal(statement().receipts.length,1);
});

test('review links an existing transfer without issuing another receipt',t=>{
    const {act,state,statement,office}=setup(t);
    const manual=office({type:'payment',householdId:1,method:'transfer',amount:1800,reference:'TEST-AB12',
        date:start,fund:'bais',allocations:[]}).id;
    const {id}=act(direct);
    act(sync);
    assert.equal(state().events[0].candidates[0].id,manual);
    const cmd={type:'match',householdId:1,kind:'existing',id,paymentId:manual};
    assert.throws(()=>act({...cmd,householdId:2}),conflict);
    assert.throws(()=>act({...cmd,kind:'gift'}),conflict);
    assert.equal(act(cmd).paymentId,manual);
    assert.equal(statement().receipts.length,1);
});

test('external schedules suppress competing collection and require explicit release',t=>{
    const {act,pay,ctx,state}=setup(t);
    const {id}=act({type:'watch',householdId:1,fund:'bais'});
    const plan={type:'schedule',householdId:1,fund:'bais',description:'Test gift',amount:2500,cardId:1,
        frequency:'monthly',occurrences:3,start:'2027-02-01'};
    assert.throws(()=>pay(plan),conflict);
    assert.throws(()=>act(vault),conflict);
    const event=act({...direct,origin:'recurring',watchId:id});
    act(sync);
    assert.equal(state().events[0].householdId,1);
    assert.throws(()=>act({type:'release',id}),BillingError);
    act({type:'release',id,confirmed:true});
    assert.equal(gatewayHold(ctx,plan),true);
    act({type:'match',id:event.id,kind:'gift',householdId:1});
    assert.equal(gatewayHold(ctx,plan),false);
    pay(plan);
    assert.throws(()=>act({type:'watch',householdId:1,fund:'bais'}),conflict);
});

test('declines, expired profiles, untrusted payloads and unauthorized attempts are never posted',t=>{
    const {ctx,act,statement}=setup(t);
    assert.throws(()=>act({...direct,cardNumber:'invalid'}),BillingError);
    assert.throws(()=>act({...direct,reference:'1234567890123456'}),BillingError);
    assert.throws(()=>act({...direct,amount:1.1}),BillingError);
    const expired={...vault,scenario:'expired',key:'same-operation'};
    assert.equal(act(expired).status,'expired');
    assert.throws(()=>act({...expired,reference:'TEST-NEXT'}),conflict);
    assert.equal(act({...vault,cardId:2,method:'SIM-BAIS-M2',reference:'TEST-NEXT'}).status,'declined');
    assert.equal(statement().receipts.length,0);
    ctx.accounting=false;
    assert.throws(()=>act(expired),e=>e.status===403);
    assert.throws(()=>gatewayState(ctx),e=>e.status===403);
});

test('merchant adjustments preserve gift balances, reopen invoices and reject stale double refunds',t=>{
    const {act,state,statement,invoiceId}=setup(t);
    const {id}=act(vault);
    assert.equal(statement().balance,4000);
    const refund={type:'refund',id,expected:1800,amount:500};
    act(refund);
    assert.throws(()=>act(refund),conflict);
    assert.equal(statement().balance,4000);
    assert.equal(state().events[0].reversed,500);
    const second=act({...vault,reference:'TEST-0002',invoiceId});
    assert.equal(statement().balance,2200);
    act({type:'return',id:second.id,expected:1800,amount:1800});
    assert.equal(statement().balance,4000);
    const third=act({...vault,reference:'TEST-0003'});
    act({type:'voidPayment',id:third.id,expected:1800,amount:1800});
    assert.equal(statement().balance,4000);
    assert.equal(state().merchants.find(m=>m.id==='bais').net,1300);
});

test('manual transfers cannot duplicate a posted raw or qualified reference for the same fund',t=>{
    const {ctx,act}=setup(t);
    const {id}=act(direct);
    act(sync);
    act({type:'match',id,kind:'gift',householdId:1});
    const body={type:'payment',method:'transfer',fund:'bais',reference:'test-ab12',key:'manual_duplicate'};
    assert.throws(()=>guardManualGateway(ctx,body),conflict);
    assert.throws(()=>guardManualGateway(ctx,{...body,type:'split',parts:[{fund:'bais'},{fund:'building'}],
        reference:'GW-SIM-BAIS-TEST-AB12'}),conflict);
    assert.doesNotThrow(()=>guardManualGateway(ctx,{...body,fund:'ravs'}));
});

test('a timed-out decline must be checked before another saved-profile attempt',t=>{
    const {act,ctx,state}=setup(t);
    act({...vault,scenario:'timeout',cardId:2,method:'SIM-BAIS-M2'});
    assert.equal(gatewayHold(ctx,vault),true);
    assert.throws(()=>act({...vault,reference:'TEST-NEWW'}),conflict);
    act(sync);
    assert.equal(gatewayHold(ctx,vault),false);
    assert.equal(state().events[0].status,'declined');
});

test('a manual entry on a later day can match the exact reference and replay its original key',t=>{
    const {ctx,act,office,state,statement}=setup(t);
    const manual={type:'payment',method:'transfer',amount:1800,householdId:1,fund:'bais',
        date:start,allocations:[],reference:'TEST-AB12',key:'gateway-manual-earlier'};
    const {id:paymentId}=office(manual);
    const {id}=act({...direct,day:'2027-01-30'});
    act(sync);
    assert.equal(state().events[0].candidates[0].date,start);
    act({type:'match',id,kind:'existing',paymentId,householdId:1});
    guardManualGateway(ctx,manual);
    assert.equal(office(manual).id,paymentId);
    assert.equal(statement().receipts.length,1);
});

test('an unapplied timeout recovery does not display a linked invoice',t=>{
    const {act,state,invoiceId,statement}=setup(t);
    const {id}=act({...vault,invoiceId,scenario:'timeout'});
    act(sync);
    act({type:'match',id,kind:'unapplied',householdId:1});
    assert.equal(state().events[0].invoiceId,null);
    assert.equal(statement().open,4000);
    assert.equal(statement().available,1800);
});

test('an incorrect, voided transfer no longer blocks the matching gateway payment',t=>{
    const {act,office,state}=setup(t);
    const payment=office({type:'payment',method:'transfer',amount:2000,householdId:1,fund:'bais',
        date:start,allocations:[],reference:direct.reference});
    office({type:'voidPayment',date:start,receiptId:payment.id,reason:'Incorrect manual amount'});
    const {id}=act(direct);
    act(sync);
    const result=act({type:'match',kind:'unapplied',householdId:1,id});
    assert.notEqual(payment.id,result.paymentId);
    assert.equal(state().events[0].status,'posted');
});
