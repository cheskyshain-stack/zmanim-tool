import test from 'node:test';
import assert from 'node:assert/strict';
import { BillingError, openLedger } from '../engine.mjs';

// Exercise the same public operations the private office uses, with a fresh
// in-memory database per example. All amounts below are integer USD cents.
const clock = () => new Date('2027-04-01T17:00:00Z');
const manager = { id: 'office-test', role: 'manager', verifiedAt: clock().getTime() };
const line = (invoiceId, amount) => ({ invoiceId, amount });

function setup(t, name = 'Test Household') {
    const ledger = openLedger({ clock });
    t.after(() => ledger.close());
    let sequence = 0;
    const post = (type, data) => ledger.command(manager, { key: 'workflow-' + ++sequence, type, ...data });
    const householdId = post('household', { name }).id;
    const invoice = (description, amount, fund = 'bais', due = '2027-04-01', date = '2027-03-01') =>
        post('invoice', { householdId, description, amount, fund, date, due }).id;
    const statement = asOf => ledger.statement(manager, householdId, asOf);
    const report = asOf => ledger.report(manager, asOf);
    const fundReport = (id, asOf) => report(asOf).funds.find(f => f.id === id);
    // A rejected second line must not leave a valid first line in the journal.
    function reject(type, data, status) {
        const before = ledger.exportJournal(manager);
        assert.throws(() => post(type, data), e => e instanceof BillingError && e.status === status);
        assert.equal(ledger.exportJournal(manager), before);
    }
    return { ledger, post, reject, householdId, invoice, statement, report, fundReport };
}

function checkTotals(row, open, overdue, available = 0) {
    assert.equal(row.open, open);
    assert.equal(row.overdue, overdue);
    assert.equal(row.available, available);
    assert.equal(row.balance, open - available);
    assert.equal(Object.values(row.aging).reduce((sum, value) => sum + value, 0), open);
}

test('Green household • two payments, one returned check and unchanged earlier statements', t => {
    const { ledger, post, householdId, invoice, statement, report, fundReport } = setup(t, 'Green');
    const dues = invoice('Dues', 12000, 'bais', '2027-03-10');
    invoice('Building pledge', 18000, 'building', '2027-05-01');
    const check = post('payment', { householdId, fund: 'bais', date: '2027-03-11',
        method: 'check', reference: 'G-251', amount: 5000, allocations: [line(dues, 5000)] });
    const first = statement('2027-03-11');
    checkTotals(first, 25000, 7000);
    post('payment', { householdId, fund: 'bais', date: '2027-03-12',
        method: 'cash', amount: 2000, allocations: [line(dues, 2000)] });
    checkTotals(statement(), 23000, 5000);
    post('return', { receiptId: check.id, date: '2027-03-13', reason: 'Bank returned the check' });
    assert.deepEqual(statement('2027-03-11'), first);
    checkTotals(report('2027-03-12'), 23000, 5000);
    checkTotals(ledger.office(manager).households[0], 28000, 10000);
    checkTotals(fundReport('bais'), 10000, 10000);
    checkTotals(fundReport('building'), 18000, 0);
    assert.deepEqual(statement().invoices.map(i => i.open), [10000, 18000]);
    assert.deepEqual(statement().receipts.map(r => r.allocations), [[], [line(dues, 2000)]]);
    assert.deepEqual(fundReport('bais').trial, {
        receivable: { debit: 17000, credit: 7000 },
        billed: { debit: 0, credit: 12000 },
        clearing: { debit: 7000, credit: 5000 },
        unapplied: { debit: 12000, credit: 12000 },
    });
});

test('ShulStation example • four pledges, three payments, five applications, one split check returned', t => {
    const { post, reject, householdId, invoice, statement, report, fundReport } = setup(t, 'David Weiss');
    const membership = invoice('Membership', 18000);
    const kiddush = invoice('Kiddush', 3600);
    const building = invoice('Building', 1800, 'building');
    const ravs = invoice('Rabbi’s fund', 3600, 'ravs');
    const check = { householdId, method: 'check', date: '2027-03-20' };
    post('payment', { ...check, fund: 'bais', reference: 'DW-001', amount: 5400,
        allocations: [line(membership, 5400)] });
    post('payment', { householdId, date: check.date, method: 'cash', fund: 'bais', reference: 'DW-002', amount: 16200,
        allocations: [line(membership, 12600), line(kiddush, 3600)] });
    const split = { ...check, reference: 'DW-003', amount: 5400, parts: [
        { fund: 'building', amount: 1800, allocations: [line(building, 1800)] },
        { fund: 'ravs', amount: 3600, allocations: [line(ravs, 3600)] },
    ] };
    const { ids } = post('split', split);
    assert.equal(ids.length, 2);
    const paid = statement();
    assert.equal(new Set(paid.receipts.map(r => r.reference)).size, 3);
    assert.equal(paid.receipts.flatMap(r => r.allocations).length, 5);
    assert.deepEqual(paid.invoices.map(i => i.status), ['paid', 'paid', 'paid', 'paid']);
    assert.deepEqual(['bais', 'building', 'ravs'].map(id => fundReport(id).received), [21600, 1800, 3600]);
    checkTotals(report(), 0, 0);
    reject('payment', { ...check, reference: 'dw-003', fund: 'chasunah', amount: 5400 }, 409);
    const returned = { receiptId: ids[1], date: '2027-03-21', reason: 'Returned by bank' };
    assert.equal(post('return', returned).ids.length, 2);
    assert.deepEqual(statement().invoices.map(i => i.open), [0, 0, 1800, 3600]);
    assert.deepEqual(['bais', 'building', 'ravs'].map(id => fundReport(id).returned), [0, 1800, 3600]);
    checkTotals(report('2027-03-20'), 0, 0);
    checkTotals(report(), 5400, 0);
    reject('return', { ...returned, receiptId: ids[0] }, 409);
});

test('fund splits are all-or-nothing, including a return blocked by a partial refund', t => {
    const { post, reject, householdId, invoice, statement, report } = setup(t);
    const dues = invoice('Dues', 1000);
    const receipt = { householdId, method: 'transfer', reference: 'TEST-SPLIT', amount: 1500, date: '2027-03-05' };
    const part = { fund: 'bais', amount: 1000, allocations: [line(dues, 1000)] };
    const second = { fund: 'ravs', amount: 500, allocations: [] };
    for (const bad of [
        { ...second, amount: 501 },
        { ...second, fund: 'bais' },
        { ...second, fund: 'unknown' },
        { ...second, allocations: [line(dues, 100)] },
    ]) reject('split', { ...receipt, parts: [part, bad] }, 422);
    const { ids } = post('split', { ...receipt, parts: [part, second] });
    post('refund', { receiptId: ids[1], amount: 100, date: '2027-03-06', reason: 'Excess returned' });
    reject('return', { receiptId: ids[0], date: '2027-03-07', reason: 'Whole transfer returned' }, 409);
    assert.equal(statement().invoices[0].status, 'paid');
    checkTotals(report(), 0, 0, 400);
});

test('move a mistaken allocation between invoices, then refund only the released funds', t => {
    const { post, reject, householdId, invoice, statement, fundReport } = setup(t);
    const first = invoice('Seats', 8000);
    const second = invoice('Dues', 6000);
    const { id: receiptId } = post('payment', { householdId, fund: 'bais', date: '2027-03-02',
        method: 'zelle', reference: 'TEST-Z', amount: 8000, allocations: [line(first, 8000)] });
    const adjustment = { receiptId, date: '2027-03-03', reason: 'Applied to wrong bill' };
    reject('refund', { ...adjustment, amount: 1 }, 409);
    reject('unapply', { ...adjustment, amount: 1, invoiceId: second }, 409);
    post('unapply', { ...adjustment, invoiceId: first, amount: 4501 });
    checkTotals(statement(), 10501, 0, 4501);
    post('apply', { receiptId, date: '2027-03-04', allocations: [line(second, 4000)] });
    reject('refund', { ...adjustment, amount: 501 }, 409); // Earlier than the last allocation.
    const refund = { receiptId, date: '2027-03-05', reason: 'Cash returned to payer' };
    reject('refund', { ...refund, amount: 502 }, 409);
    post('refund', { ...refund, amount: 500 });
    post('refund', { ...refund, amount: 1 });
    reject('refund', { ...refund, amount: 1 }, 409);
    const result = statement();
    checkTotals(result, 6501, 0);
    assert.deepEqual(result.receipts[0].allocations, [line(first, 3499), line(second, 4000)]);
    assert.equal(result.receipts[0].refunded, 501);
    assert.deepEqual(fundReport('bais').trial.clearing, { debit: 8000, credit: 501 });
});

test('allowances cannot become cash and canceling one restores only its own applications', t => {
    const { post, reject, householdId, invoice, statement, fundReport } = setup(t);
    const id = invoice('Seats', 7500);
    const date = '2027-03-10';
    post('payment', { householdId, date, fund: 'bais', method: 'cash',
        amount: 2000, allocations: [line(id, 2000)] });
    const credit = post('credit', { householdId, date, fund: 'bais',
        description: 'Reduced seat rate', amount: 6000, allocations: [line(id, 5500)] });
    checkTotals(statement(), 0, 0, 500);
    const reversal = { receiptId: credit.id, date, reason: 'Wrong discount' };
    reject('refund', { ...reversal, amount: 500 }, 422);
    reject('return', reversal, 422);
    post('cancelCredit', reversal);
    reject('cancelCredit', reversal, 409);
    const fund = fundReport('bais');
    checkTotals(fund, 5500, 0);
    assert.deepEqual(fund.trial.allowances, { debit: 6000, credit: 6000 });
    assert.deepEqual(fund.trial.clearing, { debit: 2000, credit: 0 });
    assert.equal(statement().invoices[0].status, 'partial');
});

test('void a duplicate in full and write off only the unpaid remainder of a different bill', t => {
    const { post, reject, householdId, invoice, statement, fundReport } = setup(t);
    const id = invoice('Seats', 10000);
    const duplicate = invoice('Duplicate seats', 10000);
    const date = '2027-03-20';
    post('payment', { householdId, date, fund: 'bais', method: 'cash', amount: 3500, allocations: [line(id, 3500)] });
    reject('void', { date, invoiceId: id, reason: 'Partially paid' }, 409);
    post('void', { date, invoiceId: duplicate, reason: 'Duplicate' });
    post('writeOff', { date, invoiceId: id, reason: 'Approved loss' });
    for (const invoiceId of [duplicate, id]) {
        reject('writeOff', { date, invoiceId, reason: 'Already closed' }, 409);
    }
    assert.deepEqual(statement().invoices.map(i => i.status), ['written off', 'void']);
    const fund = fundReport('bais');
    checkTotals(fund, 0, 0);
    assert.deepEqual(fund.trial.write_off, { debit: 6500, credit: 0 });
    assert.deepEqual(fund.trial.billed, { debit: 10000, credit: 20000 });
    assert.deepEqual(fund.trial.clearing, { debit: 3500, credit: 0 });
});

test('one valid allocation cannot mask a wrong household, fund, duplicate line or overpayment', t => {
    const { post, reject, householdId, invoice, statement, report } = setup(t);
    const first = invoice('Dues', 1000);
    const second = invoice('Seats', 1000);
    const restricted = invoice('Chasunah pledge', 1000, 'chasunah');
    const other = post('household', { name: 'Another family' }).id;
    const foreign = post('invoice', { householdId: other, fund: 'bais', description: 'Seats',
        amount: 1000, date: '2027-03-01', due: '2027-03-01' }).id;
    const { id: receiptId } = post('payment', { householdId, fund: 'bais', amount: 1200,
        method: 'daf', reference: 'TEST-DAF', date: '2027-03-11' });
    const allocate = allocations => ({ receiptId, date: '2027-03-12', allocations });
    for (const id of [restricted, foreign, first]) {
        reject('apply', allocate([line(first, 100), line(id, 100)]), 422);
    }
    reject('apply', allocate([line(first, 100), line(second, 1001)]), 409);
    reject('apply', allocate([line(first, 600), line(second, 601)]), 409);
    checkTotals(statement(), 3000, 0, 1200);
    post('apply', allocate([line(first, 600), line(second, 600)]));
    checkTotals(statement(), 1800, 0);
    checkTotals(report(), 2800, 1000);
});

test('aging follows original due dates, with restricted unused credits reported separately', t => {
    const { post, householdId, invoice, statement, fundReport } = setup(t);
    for (const [i, due] of ['2027-04-01', '2027-03-02', '2027-03-01', '2027-01-30', '2026-12-31'].entries()) {
        invoice('Installment ' + (i + 1), (i + 1) * 100, 'bais', due, '2026-12-01');
    }
    post('credit', { householdId, date: '2027-04-01', fund: 'neileich', description: 'Credit memo', amount: 400 });
    const row = statement();
    assert.deepEqual(row.aging, { current: 100, d1_30: 200, d31_60: 300, d61_90: 400, d91plus: 500 });
    checkTotals(row, 1500, 1400, 400);
    checkTotals(fundReport('bais'), 1500, 1400);
    checkTotals(fundReport('neileich'), 0, 0, 400);
    checkTotals(statement('2027-03-01'), 1500, 900);
});
