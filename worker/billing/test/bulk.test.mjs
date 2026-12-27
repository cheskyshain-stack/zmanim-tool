import test from 'node:test';
import assert from 'node:assert/strict';
import { openLedger, BillingError } from '../engine.mjs';

const day = '2026-12-31';
const template = {
    fund:'bais', description:'Membership dues', amount:12345, start:day,
    frequency:'monthly', terms:14, occurrences:12,
};
const group = (ids, changes = {}) => ({ type:'bulkSchedule', householdIds:ids, ...template, ...changes });
const roster = names => ({ type:'importHouseholds', names });
const names = n => Array.from({length:n}, (_,i) => 'Example family ' + (i+1));
const conflict = e => e instanceof BillingError && e.status === 409;
const denied = e => e instanceof BillingError && e.status === 403;

function setup(t) {
    let today = day, seq = 0;
    const clock = () => new Date(today + 'T17:00:00Z');
    const ledger = openLedger({clock});
    t.after(() => ledger.close());
    const manager = { id:'test_manager', role:'manager', get verifiedAt() { return clock().getTime(); } };
    const preview = cmd => ledger.preview(manager, cmd);
    const run = cmd => ledger.command(manager, {key:'request_' + ++seq, ...cmd});
    const commit = cmd => run({...cmd, review:preview(cmd).review});
    return { ledger, manager, preview, run, commit, on(date) { today = date; } };
}

test('roster review never links, merges or bills matching names', t => {
    const {ledger, manager, run, preview, commit} = setup(t);
    run({type:'household', name:'Green, David'});
    const add = roster([' GREEN   david ', '  Weiss, Chaim ', 'Weiss, Chaim', 'שמעון כהן', 'שמעון  כהן']);
    const review = preview(add);
    assert.deepEqual(review.eligible, [{name:'Weiss, Chaim'}, {name:'שמעון כהן'}]);
    assert.equal(review.skipped.length, 3);
    assert.match(review.skipped[0].reason, /already/);
    assert.match(review.skipped[1].reason, /Repeated/);
    assert.equal(ledger.office(manager).households.length, 1);
    assert.deepEqual(commit(add), {created:2,generated:0,ids:[2,3]});
    assert.equal(preview(add).eligible.length, 0);
    assert.throws(() => commit(add), conflict);
    assert.equal(ledger.office(manager).households.length, 3);
    assert.equal(ledger.report(manager).open, 0);
    assert.throws(() => ledger.statement({id:'test',role:'member'},2), denied);
});

test('400 selected households receive exactly the first bill, unrelated plans stay untouched', t => {
    const {ledger, manager, run, preview, commit, on} = setup(t);
    const all = commit(roster(names(403))).ids;
    run({type:'schedule', householdId:1, ...template});
    const selected = all.slice(1,401).reverse();
    const cmd = group(selected);
    const p = preview(cmd);
    assert.deepEqual(p.eligible.map(h => h.id), selected);
    assert.deepEqual(p.skipped, []);
    assert.equal(p.now, 4938000);
    assert.equal(p.perCycle, 4938000);
    assert.equal(p.total, 59256000);
    assert.deepEqual(p.upcoming, [
        {index:0,date:day,due:'2027-01-14'},
        {index:1,date:'2027-01-31',due:'2027-02-14'},
        {index:2,date:'2027-02-28',due:'2027-03-14'},
    ]);
    assert.equal(ledger.report(manager).open, 0);
    const submit = {...cmd, key:'bill_400', review:p.review};
    const result = run(submit);
    assert.equal(result.created, 400);
    assert.equal(result.generated, 400);
    assert.equal(new Set(result.ids).size, 400);
    assert.deepEqual(run(submit), result);
    assert.throws(() => run({...submit,key:'race_400'}), conflict);
    assert.equal(ledger.report(manager).open, p.now);
    assert.equal(ledger.reconciliation(manager).length, 0);
    const office = ledger.office(manager);
    assert.equal(office.schedules.length, 401);
    for (const h of office.households) assert.equal(h.open, selected.includes(h.id) ? 12345 : 0);
    assert.equal(ledger.statement(manager,401).schedules[0].id, result.ids[0]);
    assert.equal(run({type:'run'}).generated, 1); // Unrelated schedule only.
    on('2027-01-31');
    assert.equal(run({type:'run'}).generated, 401);
    assert.equal(run({type:'run'}).generated, 0);
    assert.equal(ledger.report(manager).open, 401 * 2 * 12345);
});

test('1,000 future enrollments use whole cents and generate zero invoices today', t => {
    const {ledger, manager, run, preview, commit, on} = setup(t);
    const ids = commit(roster(names(1000))).ids;
    const cmd = group(ids, {start:'2027-01-01', amount:999999999, occurrences:600});
    assert.equal(preview(cmd).total, 599999999400000);
    assert.equal(preview(cmd).now, 0);
    assert.equal(commit(cmd).generated, 0);
    assert.equal(ledger.report(manager).open, 0);
    on('2027-01-01');
    assert.equal(run({type:'run'}).generated, 1000);
    assert.equal(ledger.report(manager).open, 999999999000);
});

test('overlapping periods block dues even with a changed name, amount, frequency or issue day', t => {
    const {ledger, manager, run, preview, commit} = setup(t);
    const ids = commit(roster(names(7))).ids;
    const schedule = (householdId, changes) => run({type:'schedule', ...template, householdId, ...changes}).id;
    const existing = {start:'2026-02-01',frequency:'yearly',occurrences:1,amount:1,description:'SHUL dues'};
    const plan = schedule(1, existing);
    run({type:'pause',scheduleId:plan,paused:true});
    schedule(2, {...existing, fund:'building'});
    schedule(3, {...existing, description:'Choir dues'});
    schedule(4, {...existing, start:'2025-12-01'});
    schedule(5, {...existing, start:'2026-12-01'});
    const ended = schedule(6, existing);
    run({type:'stop',scheduleId:ended,reason:'Cancelled before billing'});
    const old = schedule(7, existing);
    run({type:'run'});
    run({type:'stop',scheduleId:old,reason:'Stopped after invoicing'});
    const newPlan = group(ids, {start:'2027-01-31'});
    const p = preview(newPlan);
    assert.deepEqual(p.skipped.map(h => h.id), [1,5,7]);
    assert.deepEqual(p.eligible.map(h => h.id), [2,3,4,6]);
    assert.equal(p.perCycle, template.amount * 4);
    assert.equal(p.now, 0);
    assert.equal(commit(newPlan).created, 4);
    assert.throws(() => schedule(2, {start:'2027-06-15',description:'Annual membership',amount:1800}), conflict);
    assert.equal(ledger.statement(manager,1).schedules.length, 1);
    assert.equal(preview(group([1], {start:'2027-02-01'})).eligible.length, 1);
});

test('one-off invoices block duplicates, including paid invoices, but voids release them', t => {
    const {preview, run, commit} = setup(t);
    const ids = commit(roster(names(3))).ids;
    const invoice = {type:'invoice',amount:500,fund:'bais',date:'2026-12-01',due:day,description:'Dues'};
    const {id} = run({...invoice, householdId:1});
    run({type:'payment',date:day,method:'cash',householdId:1,fund:'bais',amount:500,
        allocations:[{invoiceId:id,amount:500}]});
    const second = run({...invoice,householdId:2});
    run({type:'void',invoiceId:second.id,reason:'Duplicate',date:day});
    const p = preview(group(ids));
    assert.deepEqual(p.skipped.map(h => h.id), [1]);
    assert.deepEqual(p.eligible.map(h => h.id), [2,3]);
    assert.equal(commit(group(ids)).generated, 2);
});

test('annual dues carry across year end, without merging two distinct dues programs', t => {
    const {preview, run, commit} = setup(t);
    const ids = commit(roster(names(2))).ids;
    const invoice = {type:'invoice',amount:500,fund:'bais',date:'2026-10-01',due:day};
    run({...invoice, householdId:1, description:'Annual dues'});
    run({...invoice, householdId:2, description:'Youth club dues'});
    assert.deepEqual(preview(group(ids, {start:'2027-09-01'})).skipped.map(h => h.id), [1]);
    assert.equal(preview(group(ids, {start:'2027-10-01'})).eligible.length, 2);
    run({type:'schedule',householdId:2,...template,description:'Youth club dues'});
    assert.equal(preview(group([2], {description:'Choir dues'})).eligible.length, 1);
    assert.equal(preview(group([2], {description:'Youth Club annual dues'})).eligible.length, 0);
});

test('changed inputs, concurrent plans, a changed directory or midnight require a fresh preview', t => {
    const {ledger, manager, preview, run, commit, on} = setup(t);
    const add = roster(names(4));
    const stale = preview(add);
    run({type:'household',name:'Example family 1'});
    assert.throws(() => run({...add,review:stale.review}), conflict);
    assert.equal(ledger.office(manager).households.length, 1);
    const ids = commit(add).ids;
    const cmd = group(ids);
    const {review} = preview(cmd);
    for (const change of [{amount:1},{terms:0},{fund:'building'},{description:'Seats'},
        {householdIds:ids.slice(1)},{householdIds:ids.toReversed()},{review:'stale'}]) {
        assert.throws(() => run({...cmd,review,...change}), conflict);
    }
    run({type:'schedule',householdId:ids[1],...template});
    assert.throws(() => run({...cmd,review}), conflict);
    assert.equal(ledger.office(manager).schedules.length, 1);
    const later = group(ids, {start:'2027-12-31'});
    const future = preview(later);
    on('2027-01-01');
    assert.throws(() => run({...later,review:future.review}), conflict);
    assert.equal(ledger.report(manager).open, 0);
});

test('invalid recipients, dates, amounts, permissions and backbilling are rejected', t => {
    const {ledger, preview, commit, run} = setup(t);
    commit(roster(['Sample']));
    const regular = group([1]);
    const review = preview(regular).review;
    for (const role of ['member','scheduler','viewer']) {
        const actor = {role,id:'person'};
        assert.throws(() => ledger.preview(actor,regular), denied);
        assert.throws(() => ledger.command(actor,{...regular,review,key:'not_allowed'}), denied);
    }
    for (const bad of [group([]), group([1,1]), group(['1']), group([99]), group([1],{amount:0}),
        group([1],{start:'2026-12-30'}),group([1],{start:'2027-02-29'}),group([1],{frequency:'weekly'}),
        group([1],{fund:'fake'}), group([1],{all:true}), roster([]), roster(names(1001)),
        roster([null]), roster(['']), roster(['4111 1111 1111 1111']), roster([{name:'Sample'}])]) {
        assert.throws(() => preview(bad), BillingError);
    }
    assert.throws(() => run(regular), conflict);
    run({type:'close',through:day});
    assert.throws(() => run({...regular,review}), conflict);
    assert.equal(preview(group([1], {start:'2027-01-01'})).eligible.length, 1);
});

test('400 accounts accrue unpaid dues for 12 months and a separate annual charge, with no extra renewal', t => {
    const {ledger, manager, run, commit, on} = setup(t);
    const ids = commit(roster(names(400))).ids;
    const monthly = commit(group(ids,{amount:12000}));
    assert.equal(monthly.generated,400);
    const annual = commit(group(ids,{amount:18000,description:'Annual seats',frequency:'yearly',start:'2027-09-01',occurrences:3}));
    assert.equal(annual.generated,0);
    const invoiceId = ledger.statement(manager,1).invoices[0].id;
    run({type:'payment',householdId:1,fund:'bais',method:'check',reference:'SAMPLE-001',amount:12000,date:day,
        allocations:[{invoiceId,amount:12000}]});
    on('2027-01-31');
    assert.equal(run({type:'run'}).generated,400);
    assert.equal(ledger.statement(manager,1).open,12000);
    assert.equal(ledger.statement(manager,2).open,24000);
    // Simulate an extended interruption. Ten monthly bills and the first
    // annual bill per family are due, even if the scheduler runs twice.
    on('2027-12-31');
    assert.equal(run({type:'run'}).generated,4400);
    assert.equal(run({type:'run'}).generated,0);
    const total = (12*12000 + 18000)*400 - 12000;
    assert.equal(ledger.report(manager).open,total);
    assert.equal(ledger.statement(manager,400).invoices.length,13);
    on('2030-09-01');
    assert.equal(run({type:'run'}).generated,800);
    assert.equal(ledger.report(manager).open,total + 800*18000);
    assert.equal(ledger.statement(manager,400).invoices.length,15);
    assert.equal(run({type:'run'}).generated,0);
});
