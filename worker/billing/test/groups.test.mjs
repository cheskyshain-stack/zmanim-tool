import test from 'node:test';
import assert from 'node:assert/strict';
import { openLedger, BillingError } from '../engine.mjs';

const start = '2027-01-31';
const template = {type:'createGroup',name:'Regular families',fund:'bais',description:'Membership dues',
    amount:12000,start,frequency:'monthly',terms:15,occurrences:6};
const conflict = error => error instanceof BillingError && error.status === 409;

function fixture(t, count = 4) {
    let day = '2027-01-01', seq = 0;
    const clock = () => new Date(day+'T16:00:00Z');
    const ledger = openLedger({clock});
    t.after(() => ledger.close());
    const actor = {id:'office',role:'manager',get verifiedAt() { return clock().getTime(); }};
    const run = cmd => ledger.command(actor,{key:'group_cmd_'+(++seq),...cmd});
    const preview = cmd => ledger.preview(actor,cmd);
    const commit = cmd => run({...cmd,review:preview(cmd).review});
    const ids = commit({type:'importHouseholds',names:Array.from({length:count},(_,i)=>'Example household '+(i+1))}).ids;
    const create = (householdIds, changes={}) => commit({...template,householdIds,...changes});
    const office = () => ledger.office(actor);
    const account = id => ledger.statement(actor,id);
    const bills = id => account(id).invoices.map(b=>b.date);
    const issue = () => run({type:'run'}).generated;
    return {on(date){day=date;},run,preview,commit,ids,create,office,account,bills,issue,ledger,actor};
}
const change = (action,month,householdIds,groupId=1) => ({type:'groupChange',action,month,householdIds,groupId});

test('named groups use the reviewed list and keep invoices and ungrouped schedules independent',t=>{
    const {create,run,on,issue,preview,office,account,bills} = fixture(t);
    on(start);
    const {type,name,...single} = template;
    run({type:'schedule',...single,householdId:3});
    const result = create([1,2,3]);
    assert.equal(result.groupId,1);
    assert.equal(result.generated,2);
    assert.equal(result.created,2);
    const [g] = office().groups;
    assert.equal(g.name,template.name);
    assert.equal(g.lastDate,'2027-06-30');
    assert.deepEqual(g.members.map(m=>m.householdId),[1,2]);
    assert.equal(g.members[0].nextDate,'2027-02-28');
    assert.equal(account(1).schedules[0].groupId,g.id);
    assert.deepEqual(bills(3),[]);
    assert.equal(issue(),1);
    assert.equal(issue(),0);
    assert.throws(()=>create([4],{name:'REGULAR   families'}),conflict);
    assert.throws(()=>preview({...template,householdIds:[4],name:'x'.repeat(81)}),BillingError);
    assert.throws(()=>run({type:'pause',scheduleId:result.ids[0],paused:true}),conflict);
    assert.throws(()=>run({type:'stop',scheduleId:result.ids[0],reason:'Change'}),conflict);
    run({type:'pause',scheduleId:account(3).schedules[0].id,paused:true});
    assert.equal(account(3).schedules[0].paused,true);
});

test('join on February 28 keeps the January 31 anchor; remove and rejoin retain existing invoices',t=>{
    const {create,preview,commit,on,issue,bills,office,account} = fixture(t);
    create([1]);
    on('2027-02-28');
    const join = change('add','2027-02',[1,2]);
    const review = preview(join);
    assert.deepEqual(review.eligible.map(h=>h.id),[2]);
    assert.deepEqual(review.skipped.map(h=>h.id),[1]);
    assert.equal(review.effectiveDate,'2027-02-28');
    assert.equal(review.nextDate,'2027-03-31');
    assert.equal(review.now,12000);
    assert.equal(review.total,60000);
    assert.equal(commit(join).generated,1);
    assert.deepEqual(bills(2),['2027-02-28']);
    assert.equal(account(2).invoices[0].due,'2027-03-15');
    assert.equal(issue(),2);
    const remove = change('remove','2027-04',[2,3]);
    assert.equal(preview(remove).total,36000);
    assert.equal(commit(remove).changed,1);
    assert.equal(commit(change('add','2027-06',[2])).generated,0);
    on('2027-06-30');
    assert.equal(issue(),6);
    assert.equal(issue(),0);
    assert.deepEqual(bills(2),['2027-02-28','2027-03-31','2027-06-30']);
    const segments = office().groups[0].members.filter(m=>m.householdId===2);
    assert.deepEqual(segments.map(s=>[s.firstDate,s.lastDate]),[
        ['2027-02-28','2027-03-31'],['2027-06-30','2027-06-30'],
    ]);
    assert.deepEqual(bills(3),[]);
});

test('skip consumes precisely one slot, preserves older catch-up and never restarts a removed household',t=>{
    const {create,commit,preview,on,issue,bills,office,run} = fixture(t);
    create([1,2,3]);
    const skip = change('skip','2027-03',[1]);
    assert.equal(preview(skip).total,12000);
    assert.equal(preview(skip).now,0);
    assert.equal(commit(skip).changed,1);
    assert.throws(()=>commit(skip),conflict);
    const adjacent = change('skip','2027-02',[1]);
    assert.equal(preview(adjacent).eligible[0].resumeDate,'2027-04-30');
    assert.equal(commit(adjacent).changed,1);
    commit(change('remove','2027-05',[1]));
    commit(change('skip','2027-01',[2]));
    const last = change('skip','2027-06',[3]);
    assert.equal(preview(last).nextDate,null);
    assert.equal(preview(last).eligible[0].resumeDate,null);
    assert.equal(commit(last).created,0);
    on('2027-07-01');
    assert.throws(()=>run({type:'close',through:'2027-06-30'}),/Generate all scheduled bills/);
    assert.equal(issue(),12);
    assert.equal(issue(),0);
    assert.deepEqual(bills(1),['2027-01-31','2027-04-30']);
    assert.deepEqual(bills(2),['2027-02-28','2027-03-31','2027-04-30','2027-05-31','2027-06-30']);
    assert.deepEqual(bills(3),['2027-01-31','2027-02-28','2027-03-31','2027-04-30','2027-05-31']);
    assert.equal(office().groups[0].nextDate,null);
    run({type:'close',through:'2027-06-30'});
    assert.equal(issue(),0);
});

test('a batch skip respects each later skip, removal and planned return, including no further bills',t=>{
    const {create,commit,preview,on,issue,bills} = fixture(t);
    create([1,2,3,4]);
    commit(change('skip','2027-05',[1]));
    commit(change('remove','2027-04',[2]));
    commit(change('remove','2027-03',[3,4]));
    commit(change('add','2027-06',[4]));
    on('2027-02-28');
    const skip = change('skip','2027-02',[1,2,3,4]);
    const draft = preview(skip);
    assert.deepEqual(draft.eligible.map(h=>[h.id,h.resumeDate]),[
        [1,'2027-03-31'],[2,'2027-03-31'],[3,null],[4,'2027-06-30'],
    ]);
    assert.equal(draft.skipped.length,0);
    for (const field of ['now','perCycle','total']) assert.equal(draft[field],4*template.amount);
    assert.equal(commit(skip).changed,4);
    assert.equal(issue(),4);
    on('2027-06-30');
    assert.equal(issue(),5);
    assert.equal(issue(),0);
    assert.deepEqual(bills(1),[start,'2027-03-31','2027-04-30','2027-06-30']);
    assert.deepEqual(bills(2),[start,'2027-03-31']);
    assert.deepEqual(bills(3),[start]);
    assert.deepEqual(bills(4),[start,'2027-06-30']);
});

test('a changed restart date invalidates the entire skip preview before any household is changed',t=>{
    const {create,commit,preview,run,on,issue,bills} = fixture(t);
    create([1,2]);
    const skip = change('skip','2027-02',[1,2]);
    const initial = preview(skip);
    assert.deepEqual(initial.eligible.map(h=>h.resumeDate),['2027-03-31','2027-03-31']);
    commit(change('skip','2027-03',[2]));
    assert.throws(()=>run({...skip,review:initial.review}),conflict);
    const revised = preview(skip);
    assert.equal(revised.total,initial.total);
    assert.deepEqual(revised.eligible.map(h=>h.resumeDate),['2027-03-31','2027-04-30']);
    assert.notEqual(revised.review,initial.review);
    on('2027-04-30');
    assert.equal(issue(),7);
    assert.deepEqual(bills(1),[start,'2027-02-28','2027-03-31','2027-04-30']);
    assert.deepEqual(bills(2),[start,'2027-02-28','2027-04-30']);
});

test('earlier removal cancels all future rejoins, counts only planned bills and keeps prior invoices',t=>{
    const {create,preview,commit,run,on,office,issue,bills,ledger,actor} = fixture(t);
    on(start);
    create([1,2], {occurrences:12});
    commit(change('skip','2027-04',[1]));
    commit(change('skip','2027-07',[1]));
    commit(change('remove','2027-10',[1]));
    commit(change('remove','2027-06',[2]));
    const remove = change('remove','2027-02',[1,2,3]);
    const stale = preview(remove);
    commit(change('add','2027-12',[1]));
    assert.throws(()=>run({...remove,review:stale.review}),conflict);
    const draft = preview(remove);
    assert.equal(draft.total,11*template.amount);
    assert.equal(draft.perCycle,2*template.amount);
    assert.equal(draft.canceledRejoins,3);
    assert.deepEqual(draft.skipped.map(h=>h.id),[3]);
    const result = commit(remove);
    assert.equal(result.changed,2);
    assert.equal(result.canceledRejoins,3);
    assert.equal(result.effectiveDate,'2027-02-28');
    assert.equal(result.action,'remove');
    assert.deepEqual(result.householdIds,[1,2]);
    assert.deepEqual(ledger.audit(actor).at(-1).result,result);
    assert.deepEqual(office().groups[0].members.filter(m=>m.lastDate).map(m=>m.lastDate),[start,start]);
    assert.equal(office().schedules.filter(s=>s.upcoming.length).length,0);
    // The shortened interval releases coverage for a different dues group.
    assert.equal(create([2],{name:'Replacement',start:'2027-02-15',occurrences:1}).created,1);
    on('2027-12-31');
    assert.equal(issue(),1);
    assert.deepEqual(bills(1),[start]);
    assert.deepEqual(bills(2),[start,'2027-02-15']);
    assert.equal(issue(),0);
});

test('annual and quarterly edits use the next actual cycle and preserve the leap-day anniversary',t=>{
    const {create,commit,preview,on,issue,bills} = fixture(t);
    const annual = create([1],{start:'2028-02-29',frequency:'yearly',occurrences:5});
    const join = change('add','2028-09',[2],annual.groupId);
    assert.equal(preview(join).effectiveDate,'2029-02-28');
    commit(join);
    commit(change('skip','2030-01',[2],annual.groupId));
    const quarterly = create([3],{name:'Holiday events',description:'Events',frequency:'quarterly',occurrences:4});
    const q = change('remove','2027-02',[3],quarterly.groupId);
    assert.equal(preview(q).effectiveDate,'2027-04-30');
    assert.equal(preview(q).nextDate,'2027-07-31');
    commit(q);
    on('2032-02-29');
    issue();
    assert.deepEqual(bills(2),['2029-02-28','2031-02-28','2032-02-29']);
    assert.deepEqual(bills(3),['2027-01-31']);
});

test('an issued slot cannot be skipped or erased; current-month changes after its date target the next bill',t=>{
    const {create,run,commit,preview,on,issue,bills} = fixture(t);
    create([1],{start:'2027-01-10'});
    on('2027-01-10');
    const cmd = change('skip','2027-01',[1]);
    const original = preview(cmd);
    assert.equal(original.now,12000);
    assert.equal(issue(),1);
    assert.throws(()=>run({...cmd,review:original.review}),conflict);
    assert.match(preview(cmd).skipped[0].reason,/invoiced/);
    assert.throws(()=>commit(change('remove','2027-01',[1])),conflict);
    assert.deepEqual(bills(1),['2027-01-10']);
    run({type:'close',through:'2027-01-10'});
    assert.throws(()=>commit(change('add','2027-01',[2])),conflict);
    on('2027-01-11');
    assert.equal(preview(cmd).effectiveDate,'2027-02-10');
    commit(cmd);
    on('2027-03-10');
    assert.equal(issue(),1);
    assert.deepEqual(bills(1),['2027-01-10','2027-03-10']);
});

test('duplicate checks understand the gap between segments and exclude other funds',t=>{
    const {create,commit,preview,run} = fixture(t);
    create([1,2]);
    commit(change('skip','2027-03',[1]));
    commit(change('remove','2027-01',[2]));
    const {type,name,...plan} = template;
    const manual = {type:'schedule',...plan,amount:1,start:'2027-03-01',occurrences:1};
    run({...manual,householdId:1});
    assert.throws(()=>run({...manual,householdId:1,start:'2027-04-20'}),conflict);
    run({...manual,householdId:2});
    run({...manual,householdId:3,fund:'building'});
    const join = change('add','2027-02',[1,2,3,4]);
    assert.deepEqual(preview(join).eligible.map(h=>h.id),[3,4]);
    assert.deepEqual(preview(join).skipped.map(h=>h.id),[1,2]);
    assert.equal(commit(join).created,2);
});

test('same households can have separate programs while overlapping dues are caught across all cadences',t=>{
    const {create,commit,preview,on,issue,account} = fixture(t);
    const annual = create([1,2], {name:'Annual families',description:'Annual membership',frequency:'yearly',
        amount:144000,occurrences:2});
    const quarterly = create([3], {name:'Quarterly families',description:'Quarterly dues',frequency:'quarterly',
        amount:36000,occurrences:8});
    const monthly = create([4], {name:'Monthly families',occurrences:24});
    create([1,2,3,4], {name:'Seats',description:'Seats',frequency:'yearly',amount:18000,occurrences:2});
    create([1,2,3,4], {name:'Youth',description:'Youth club dues',frequency:'quarterly',amount:7500,occurrences:8});
    assert.equal(preview(change('add','2027-01',[1,2,3],monthly.groupId)).skipped.length,3);
    assert.equal(preview(change('add','2027-01',[1,2,4],quarterly.groupId)).skipped.length,3);
    assert.equal(preview(change('add','2027-01',[3,4],annual.groupId)).skipped.length,2);
    on(start);
    assert.equal(issue(),12);
    // January's annual and quarterly invoices still cover February after removal.
    commit(change('remove','2027-02',[1],annual.groupId));
    commit(change('remove','2027-02',[3],quarterly.groupId));
    assert.equal(preview(change('add','2027-02',[1,3],monthly.groupId)).skipped.length,2);
    assert.equal(preview(change('add','2027-03',[3],monthly.groupId)).skipped.length,1);
    assert.equal(commit(change('add','2027-04',[3],monthly.groupId)).changed,1);
    assert.equal(preview(change('add','2027-12',[1],monthly.groupId)).skipped.length,1);
    assert.equal(commit(change('add','2028-01',[1],monthly.groupId)).changed,1);
    on('2028-12-31');
    issue();
    assert.equal(issue(),0);
    for (const id of [1,2,3,4]) assert.equal(account(id).open,2*144000+2*18000+8*7500);
});

test('group changes reject stale concurrent edits and invalid selections, and retry exactly once',t=>{
    const {create,run,commit,preview,ledger,office} = fixture(t);
    create([1]);
    const add = change('add','2027-02',[2,3]);
    const review = preview(add).review;
    commit(change('add','2027-02',[2]));
    assert.throws(()=>run({...add,review}),conflict);
    assert.equal(office().groups[0].members.length,2);
    const cmd = {...add,key:'retry_group',review:preview(add).review};
    const result = run(cmd);
    assert.equal(result.changed,1);
    assert.deepEqual(run(cmd),result);
    assert.equal(office().groups[0].members.length,3);
    for (const bad of [{month:'2026-12'},{month:'2027-00'},{month:'2027-1'},{month:'2027-07'},
        {groupId:77},{action:'clear'},{householdIds:[1,1]},{householdIds:[10]},{householdIds:[]}]) {
        assert.throws(()=>preview({...add,...bad}),BillingError);
    }
    for (const role of ['member','scheduler','viewer']) {
        const actor={role,id:'visitor'};
        assert.throws(()=>ledger.preview(actor,add),e=>e.status===403);
        assert.throws(()=>ledger.command(actor,cmd),e=>e.status===403);
    }
});

test('a 400-family group keeps one-off skips and removals separate from ongoing dues',t=>{
    const {create,commit,on,issue,bills,run,office,ids} = fixture(t,400);
    create(ids);
    commit(change('remove','2027-01',ids.slice(0,100)));
    commit(change('skip','2027-01',ids.slice(100,200)));
    on(start);
    assert.equal(issue(),200);
    run({type:'close',through:start});
    on('2027-02-28');
    assert.equal(issue(),300);
    assert.equal(issue(),0);
    assert.equal(office().households.reduce((n,h)=>n+h.open,0),500*template.amount);
    assert.deepEqual(bills(1),[]);
    assert.deepEqual(bills(101),['2027-02-28']);
    assert.deepEqual(bills(201),[start,'2027-02-28']);
});
