import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase, transaction } from '../storage.mjs';
import { ledgerFor, BillingError } from '../ledger.mjs';
import { installContacts, seedContacts, profiles, contactState, contactAction, runNotices } from '../lab-contacts.mjs';

function fixture(t,n=3) {
    const db=openDatabase(':memory:');
    t.after(()=>db.close());
    const tx=fn=>transaction(db,fn,true);
    const ctx={db,today:'2026-12-23'};
    const clock=()=>new Date(ctx.today+'T16:00:00Z');
    ctx.actor={role:'clerk',id:'office'};
    ctx.ledger=ledgerFor(db,{transaction:(_,fn)=>fn(),clock});
    let seq=0;
    const office=(type,body)=>tx(()=>ctx.ledger.command(ctx.actor,{type,key:'demo-office-'+(++seq),...body}));
    const batch={type:'importHouseholds',names:Array.from({length:n},(_,i)=>'Example '+(i+1))};
    office(batch.type,{...batch,review:ctx.ledger.preview(ctx.actor,batch).review});
    tx(()=>{ installContacts(db); seedContacts(ctx); });
    const act=body=>tx(()=>contactAction(ctx,body));
    const bill=(householdId=1,fields={})=>office('invoice',{amount:12000,householdId,date:ctx.today,due:'2026-12-31',
        fund:'bais',description:'Membership dues',...fields}).id;
    const pay=(invoiceId,amount,householdId=1)=>office('payment',{householdId,amount,date:ctx.today,fund:'bais',
        method:'check',reference:'INTERNAL-'+seq,allocations:invoiceId?[{invoiceId,amount}]:[]});
    const preview=(options={})=>act({type:'preview',kind:'invoice',channel:'both',...options});
    const queue=(review,options={})=>act({type:'queue',kind:'invoice',channel:'both',review,...options});
    const tick=today=>{ ctx.today=today; return tx(()=>runNotices(ctx)); };
    return {ctx,tx,office,act,bill,pay,tick,preview,queue,
        book:()=>profiles(ctx),state:()=>contactState(ctx),save:profile=>act({type:'save',profile})};
}

const conflict=e=>e instanceof BillingError && e.status===409;
test('400 fictional contacts, family details, unlisted households and version checks stay isolated from balances',t=>{
    const {ctx,tx,book,office,save}=fixture(t,400);
    const original=ctx.ledger.office(ctx.actor);
    const before=book();
    assert.equal(Object.keys(before).length,400);
    for (const p of Object.values(before)) {
        for (const r of [p,...p.relatives]) {
            assert.match(r.phone,/555-01\d\d$/);
            assert.match(r.email,/@example\.test$/);
        }
        assert.match(p.sms,/555-01\d\d$/);
    }
    const edited=save({...before[1],address:'2 Example Street',relatives:[{name:'Rachel Example',relationship:'Parent'}]});
    assert.throws(()=>save(before[1]),conflict);
    tx(()=>{installContacts(ctx.db); seedContacts(ctx);});
    assert.deepEqual(book()[1],edited);
    assert.deepEqual(book()[2],before[2]);
    assert.deepEqual(ctx.ledger.office(ctx.actor),original);
    const {id}=office('household',{name:'New household'});
    const fresh=book()[id];
    assert.equal(fresh.version,0);
    assert.equal(fresh.emailOptIn,false);
    assert.equal(fresh.smsOptIn,false);
    assert.deepEqual(save(fresh),{...fresh,version:1});
});

test('only demo office roles and fictional contact methods are accepted',t=>{
    const {ctx,act,book,save}=fixture(t);
    const initial=book();
    for (const patch of [{email:'office@example.org'},{phone:'555'},{sms:'(732) 555-0999'},
        {sms:''},{email:''},{hold:'no'},{relatives:[{name:'Sample',email:'s@example.org'}]},
        {relatives:[{name:'Sample',emailOptIn:true}]},{relatives:null},{userId:'x'},
        {householdId:555},{smsOptIn:null},{address:'0000 0000 0000 0000'}]) {
        assert.throws(()=>save({...initial[1],...patch}),BillingError);
    }
    assert.deepEqual(book(),initial);
    for (const role of ['member','viewer','scheduler']) {
        const other={...ctx,actor:{role,id:'other'}};
        for (const fn of [profiles,contactState,runNotices,seedContacts,contactAction]) {
            assert.throws(()=>fn(other,{type:'outbox'}),e=>e.status===403);
        }
    }
    assert.throws(()=>act({type:'queue',today:'2027-02-01'}),BillingError);
    assert.throws(()=>act({type:'settings',settings:{invoice:1}}),BillingError);
});

test('manual preview, audience, consent, duplicate submissions, per-recipient copies and stale changes',t=>{
    const {bill,pay,preview,queue,state,save,book}=fixture(t);
    const invoice=bill();
    bill(2);
    const options={householdIds:[1,1]};
    const draft=preview(options);
    assert.equal(state().count,0);
    assert.equal(draft.messages.length,2);
    assert.equal(draft.messages[0].to,book()[1].email);
    assert.ok(!draft.messages[1].body.includes('$'));
    assert.ok(draft.messages.every(m=>m.body.includes('Example 1') && !m.body.includes('Example 2')));
    assert.throws(()=>queue(draft.review),conflict);
    pay(invoice,2000);
    assert.throws(()=>queue(draft.review,options),conflict);
    const second=preview(options);
    assert.match(second.messages[0].body,/\$100\.00/);
    assert.ok(!second.messages[0].body.includes('INTERNAL'));
    save({...book()[1],smsOptIn:false});
    assert.throws(()=>queue(second.review,options),conflict);
    const third=preview(options);
    assert.equal(third.messages.length,1);
    assert.equal(queue(third.review,options).queued,1);
    assert.throws(()=>queue(third.review,options),conflict);
    assert.equal(state().outbox[0].body,third.messages[0].body);
    assert.deepEqual(preview().messages.map(m=>m.householdId),[2]);
    assert.throws(()=>preview({householdIds:[]}),BillingError);
    assert.throws(()=>preview({householdIds:[3,5]}),BillingError);
});

test('household holds, invoice holds, full payment and unapplied funds exclude the affected copies',t=>{
    const {bill,pay,office,book,save,preview,tick,state}=fixture(t);
    const held=bill();
    office('hold',{invoiceId:held,active:true,reason:'Reviewing amount'});
    bill(1,{fund:'ravs'});
    bill(2);
    pay(undefined,600,2);
    const settled=bill(3);
    pay(settled,12000,3);
    assert.equal(preview().messages.length,2);
    save({...book()[1],hold:true});
    assert.equal(tick('2026-12-23'),0);
    assert.equal(preview().messages.length,0);
    save({...book()[1],hold:false});
    assert.equal(tick('2026-12-31'),2);
    assert.ok(state().outbox.every(m=>m.kind==='due' && m.householdId===1));
    assert.equal(tick('2026-12-31'),0);
    assert.equal(preview({kind:'due'}).messages.length,0);
    assert.equal(tick('2027-01-01'),1);
    assert.equal(state().outbox[0].householdId,3);
    assert.match(state().outbox[0].body,/Closing balance +\$0.00/);
});

test('same-day issue and due dates generate one automatic copy per method, with saved switches and pagination',t=>{
    const {ctx,act,bill,preview,tick,state}=fixture(t,60);
    const settings={invoice:true,due:true,quarterly:false};
    act({type:'settings',settings});
    assert.deepEqual(state().settings,settings);
    for (let id=1;id<=60;id++) bill(id,{due:ctx.today});
    const n=preview().messages.length;
    assert.equal(tick(ctx.today),n);
    assert.equal(tick(ctx.today),0);
    assert.equal(state().count,n);
    const first=act({type:'outbox'}),second=act({type:'outbox',offset:40});
    assert.equal(first.rows.length,40);
    assert.equal(first.total,n);
    assert.equal(new Set([...first.rows,...second.rows].map(m=>m.id)).size,n);
    assert.equal(act({type:'outbox',search:'family1@example.test'}).total,1);
    assert.equal(act({type:'outbox',search:'%'}).total,0);
    assert.equal(tick('2027-01-01'),0);
});

test('statements reconcile as of quarter end and omit subsequent payments, empty households and private references',t=>{
    const {ctx,bill,pay,preview,tick,state,queue}=fixture(t);
    ctx.today='2026-09-18';
    const invoice=bill();
    ctx.today='2026-12-31';
    pay(invoice,3000);
    ctx.today='2027-01-01';
    pay(invoice,9000);
    assert.deepEqual(state().quarter,{start:'2026-10-01',end:'2026-12-31',label:'Q4 2026'});
    const options={kind:'quarterly',channel:'email'};
    const draft=preview(options);
    assert.equal(draft.messages.length,1);
    assert.match(draft.messages[0].body,/Opening balance +\$120\.00[\s\S]+Payments +\$30\.00[\s\S]+Closing balance +\$90\.00/);
    assert.ok(!draft.messages[0].body.includes('INTERNAL'));
    queue(draft.review,options);
    assert.equal(tick(ctx.today),1);
    assert.equal(tick(ctx.today),0);
    assert.equal(state().count,2);
    assert.equal(state().outbox[0].channel,'sms');
    assert.equal(state().outbox[0].source,'automatic');
});
