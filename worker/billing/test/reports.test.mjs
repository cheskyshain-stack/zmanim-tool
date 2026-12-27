import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../calendar.mjs';
import { BillingError } from '../policy.mjs';
import { journalCsv, summarize } from '../reports.mjs';

const date = '2026-12-01';
const tomorrow = addDays(date, 1);
function entry(id, kind, amount, fields = {}) {
    return Object.freeze({ id, householdId: 1, fund: 'bais', date, kind, description: 'Example',
        amount, commandKey: 'sensitive-key', fingerprint: 'internal-value', actor: 'staff',
        recordedAt: '2026-12-01T13:10:00Z', ...fields });
}
const invoice = entry(1, 'invoice', 12000, { due: date, description: 'Dues' });
const pledge = entry(2, 'invoice', 18000, { due: tomorrow, description: 'Pledge' });
const check = entry(3, 'payment', 5000, { method: 'check', reference: '123' });
const link = { invoiceId: 1, receiptId: 3 };
const apply = entry(4, 'apply', 5000, link);

test('the household statement uses only postings effective on the requested day', () => {
    const rows = Object.freeze([invoice, pledge, check, apply,
        entry(5, 'payment', 2000, { date: tomorrow, method: 'cash' }),
        entry(6, 'apply', 2000, { date: tomorrow, invoiceId: 1, receiptId: 5 })]);
    const before = summarize(rows, addDays(date, -1));
    assert.equal(before.open, 0);
    assert.deepEqual(before.activity, []);
    const first = summarize(rows, date);
    assert.equal(first.open, 25000);
    assert.equal(first.overdue, 0);
    assert.deepEqual(first.invoices.map(i => i.status), ['partial', 'open']);
    assert.deepEqual(first.receipts, [{ id: 3, householdId: 1, fund: 'bais', date,
        method: 'check', reference: '123', amount: 5000, available: 0, refunded: 0,
        allocations: [{ invoiceId: 1, amount: 5000 }] }]);
    const after = summarize(rows, tomorrow);
    assert.equal(after.open, 23000);
    assert.equal(after.balance, 23000);
    assert.equal(after.overdue, 5000);
    assert.deepEqual(after.activity.map(a => a.invoiceId), [1, 2, null, 1, null, 1]);
    assert.deepEqual(after.activity.map(a => a.receiptId), [null, null, 3, 3, 5, 5]);
    assert.deepEqual(after.invoices.map(i => i.status), ['overdue', 'open']);
    assert.deepEqual(after.activity.map(a => a.delta), [12000, 18000, -5000, 0, -2000, 0]);
    assert.deepEqual(after.activity.map(a => a.balance), [12000, 30000, 25000, 25000, 23000, 23000]);
    assert.doesNotMatch(JSON.stringify(after), /sensitive-key|internal-value|commandKey|staff|recordedAt/);
});

test('due today is current and unapplied funds never hide late invoices in another household', () => {
    const asOf = '2027-04-01';
    const rows = [-1, 0, 1, 30, 31, 60, 61, 90, 91].map((days, i) =>
        entry(i + 1, 'invoice', 2 ** i, { due: addDays(asOf, -days) }));
    rows.push(entry(10, 'credit', 900, { householdId: 2, method: 'credit' }));
    const summary = summarize(rows, asOf);
    assert.deepEqual(summary.aging, { current: 3, d1_30: 12, d31_60: 48, d61_90: 192, d91plus: 256 });
    assert.equal(summary.open, 511);
    assert.equal(summary.overdue, 508);
    assert.equal(summary.available, 900);
    assert.equal(summary.activity.at(-1).balance, -389);
});

test('split receipts, unapplications, refunds and returns preserve the cent balance', () => {
    const rows = [invoice, pledge, check, entry(4, 'apply', 2001, link),
        entry(5, 'apply', 2999, { invoiceId: 2, receiptId: 3 }),
        entry(6, 'unapply', 2001, link), entry(7, 'refund', 1, { receiptId: 3 }),
        entry(8, 'apply', 1000, { invoiceId: 2, receiptId: 3 }),
        entry(9, 'refund', 500, { receiptId: 3 }),
        entry(10, 'payment', 800, { method: 'check' }),
        entry(11, 'return', 800, { receiptId: 10 })];
    const result = summarize(rows, date);
    assert.deepEqual(result.receipts[0].allocations, [{ invoiceId: 2, amount: 3999 }]);
    assert.equal(result.receipts[0].refunded, 501);
    assert.equal(result.receipts[1].refunded, 800);
    assert.equal(result.available, 500);
    assert.equal(result.open, 26001);
    assert.equal(result.activity.at(-1).balance, 25501);
});

test('credits, write-offs and voids have distinct closing histories', () => {
    const rows = [invoice, pledge, check, apply, entry(5, 'writeOff', 7000, { invoiceId: 1 }),
        entry(6, 'void', 18000, { invoiceId: 2 }), entry(7, 'invoice', 1500, { due: date }),
        entry(8, 'credit', 1500, { method: 'credit' }), entry(9, 'apply', 1500, { receiptId: 8, invoiceId: 7 }),
        entry(10, 'credit', 500, { method: 'credit' }), entry(11, 'cancelCredit', 500, { receiptId: 10 })];
    const result = summarize(rows, tomorrow);
    assert.deepEqual(result.invoices.map(i => i.status), ['written off', 'void', 'paid']);
    assert.equal(result.open, 0);
    assert.equal(result.available, 0);
    assert.equal(result.activity.at(-1).balance, 0);
});

test('corrupt or incomplete history fails closed even if a later transaction would mask it', () => {
    for (const rows of [
        [invoice, invoice], [check, invoice], [entry(1, 'unknown', 1)], [entry(1, 'credit', 0)],
        [invoice, apply], [check, apply], [invoice, check, { ...apply, householdId: 2 }],
        [invoice, check, { ...apply, fund: 'ravs' }], [invoice, check, { ...apply, amount: 5001 }],
        [invoice, check, { ...apply, kind: 'unapply' }, entry(5, 'apply', 5000, link)],
        [invoice, check, apply, entry(5, 'refund', 1, { receiptId: 3 })],
        [invoice, check, apply, entry(5, 'writeOff', 7001, { invoiceId: 1 })],
        [invoice, check, apply, entry(5, 'unapply', 1, { invoiceId: 2, receiptId: 3 })],
    ]) assert.throws(() => summarize(rows, date), BillingError);
    assert.throws(() => summarize([], '2026-02-31'), BillingError);
});

test('journal exports balanced accounts in cents and makes spreadsheet formulas inert', () => {
    const csv = journalCsv([{ ...check, description: '=1,"two"', debit: 'Checks', credit: 'Unapplied',
        reference: '  @SUM(1,2)', actor: '-example' }]);
    assert.match(csv, /debit_account,credit_account,amount_cents/);
    assert.ok(csv.includes(`"'=1,""two""","Checks","Unapplied","5000"`));
    assert.ok(csv.includes(`"'  @SUM(1,2)"`));
    assert.ok(csv.endsWith(`"'-example","2026-12-01T13:10:00Z"\r\n`));
    assert.doesNotMatch(csv, /sensitive-key|internal-value/);
});
