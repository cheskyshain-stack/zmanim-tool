import { daysBetween } from './calendar.mjs';
import { check, date as validDate, money } from './policy.mjs';

function add(a, b) {
    const total = a + b;
    check(Number.isSafeInteger(total), 'Ledger total exceeds the supported range.');
    return total;
}

function linked(index, id, entry) {
    const original = index.get(id);
    check(original && original.householdId === entry.householdId && original.fund === entry.fund,
        'A linked posting must follow its original in the same account and fund.');
    return original;
}

function bucket(days) {
    if (days <= 0) return 'current';
    if (days <= 30) return 'd1_30';
    if (days <= 60) return 'd31_60';
    if (days <= 90) return 'd61_90';
    return 'd91plus';
}

// Replay in effective date / entry ID order. Check every step so that a
// backdated change cannot create a temporary overdraft hidden by later rows.
export function summarize(rows, asOf) {
    validDate(asOf);
    const invoices = new Map();
    const receipts = new Map();
    const seen = new Set();
    const activity = [];
    let balance = 0;
    for (const entry of rows) {
        const { id, householdId, date, kind, fund, description, amount,
            invoiceId = null, receiptId = null, method, reference = null, due } = entry;
        if (validDate(date) > asOf) continue;
        const last = activity.at(-1);
        check(!seen.has(id) && (!last || last.date < date || (last.date === date && last.id < id)),
            'Expected a unique, chronological ledger.');
        seen.add(id);
        money(amount);
        let delta;
        switch (kind) {
            case 'invoice':
                check(validDate(due) >= date, 'Invoice due before its issue date.');
                invoices.set(id, { id, householdId, fund, description, date, due, amount, open: amount });
                delta = amount;
                break;
            case 'payment':
            case 'credit':
                receipts.set(id, { id, householdId, fund, method, reference, date, amount,
                    available: amount, refunded: 0, allocations: new Map() });
                delta = -amount;
                break;
            case 'apply':
            case 'unapply': {
                const invoice = linked(invoices, invoiceId, entry);
                const receipt = linked(receipts, receiptId, entry);
                const applied = kind === 'apply' ? amount : -amount;
                const net = (receipt.allocations.get(invoiceId) ?? 0) + applied;
                check(net >= 0, 'Cannot remove more than this receipt applied to the invoice.');
                check(applied <= receipt.available && applied <= invoice.open,
                    'Allocation exceeds the available credit or invoice balance.');
                if (net) receipt.allocations.set(invoiceId, net);
                else receipt.allocations.delete(invoiceId);
                invoice.open -= applied;
                receipt.available -= applied;
                // Allocation moves the same amount out of both open and
                // unapplied. The original payment already reduced the balance.
                delta = 0;
                break;
            }
            case 'void':
            case 'writeOff': {
                const invoice = linked(invoices, invoiceId, entry);
                check(amount === invoice.open, 'Adjustment must equal the open balance.');
                if (kind === 'void') check(amount === invoice.amount, 'Void must reverse the entire invoice.');
                invoice.open -= amount;
                if (!invoice.open) invoice.status = kind === 'void' ? 'void' : 'written off';
                delta = -amount;
                break;
            }
            case 'refund':
            case 'return':
            case 'voidPayment':
            case 'cancelCredit': {
                const receipt = linked(receipts, receiptId, entry);
                check(amount <= receipt.available, 'Reversal exceeds the unapplied amount.');
                check((kind === 'cancelCredit') === (receipt.method === 'credit'), 'Wrong type of receipt reversal.');
                if (kind !== 'refund') check(amount === receipt.amount, 'Expected a full reversal.');
                if (kind==='voidPayment') receipt.voided = true;
                receipt.refunded += amount;
                receipt.available -= amount;
                delta = amount;
                break;
            }
            default:
                check(false, 'Unknown ledger entry.');
        }
        balance = add(balance, delta);
        activity.push({ id, date, kind, description, fund, delta, balance, amount,
            invoiceId: kind === 'invoice' ? id : invoiceId,
            receiptId: kind === 'payment' || kind === 'credit' ? id : receiptId });
    }

    const aging = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d91plus: 0 };
    let open = 0, available = 0;
    for (const invoice of invoices.values()) {
        const key = bucket(daysBetween(invoice.due, asOf));
        if (!invoice.open) invoice.status ??= 'paid';
        else if (key !== 'current') invoice.status = 'overdue';
        else invoice.status = invoice.open < invoice.amount ? 'partial' : 'open';
        open = add(open, invoice.open);
        aging[key] += invoice.open;
    }
    for (const receipt of receipts.values()) {
        available = add(available, receipt.available);
        receipt.allocations = Array.from(receipt.allocations, ([invoiceId, amount]) => ({ invoiceId, amount }));
    }
    check(balance === open - available, 'Invoice and receipt totals do not reconcile.');
    return { open, overdue: open - aging.current, available, balance, aging,
        invoices: [...invoices.values()], receipts: [...receipts.values()], activity };
}

function csvCell(value) {
    let text = String(value ?? '');
    // Quotes handle separators, but do not stop a spreadsheet evaluating formulas.
    if (/^[\s\p{Cf}]*[=+@\-＝＋＠－]/u.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
}

// A row is a balanced pair. Export only bookkeeper-facing fields and label
// the integer amount explicitly to avoid ambiguity about units.
export function journalCsv(rows) {
    const lines = ['entry_id,date,household_id,fund,kind,description,debit_account,credit_account,amount_cents,' +
        'invoice_id,receipt_id,due,method,reference,schedule_id,slot,actor,recorded_at'];
    for (const row of rows) {
        lines.push([row.id, row.date, row.householdId, row.fund, row.kind, row.description,
            row.debit, row.credit, money(row.amount), row.invoiceId, row.receiptId, row.due,
            row.method, row.reference, row.scheduleId, row.slot, row.actor, row.recordedAt]
            .map(csvCell).join(','));
    }
    return lines.join('\r\n') + '\r\n';
}
