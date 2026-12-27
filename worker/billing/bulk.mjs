import { createHash } from 'node:crypto';
import { previewSchedule } from './calendar.mjs';
import { issueInstallment } from './installment.mjs';
import { BillingError, check, fund, integer, label, money } from './policy.mjs';

export const bulkFields = {
    importHouseholds: ['names'],
    bulkSchedule: ['householdIds','fund','description','amount','start','frequency','terms','occurrences'],
};

function batch(items) {
    check(Array.isArray(items) && items.length >= 1 && items.length <= 1000,
        'Choose between 1 and 1,000 households.');
    return items;
}

// Matching a name can only stop a bulk import. It never links people,
// selects a household to bill, or updates an existing account.
function words(value) {
    return value.normalize('NFKC').toLowerCase().replace(/\p{Cf}/gu, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function roster(db, names) {
    const existing = new Set(db.prepare('SELECT name FROM households').all().map(h => words(h.name)));
    const seen = new Set(), eligible = [], skipped = [];
    for (const name of names) {
        const normalized = words(name);
        check(normalized, 'Enter a household name with letters or numbers.');
        if (existing.has(normalized)) skipped.push({ name, reason: 'Name already on file. Review the household separately.' });
        else if (seen.has(normalized)) skipped.push({ name, reason: 'Repeated name in this list.' });
        else eligible.push({ name });
        seen.add(normalized);
    }
    return { eligible, skipped };
}

const span = { monthly: 1, quarterly: 3, yearly: 12 };
const month = day => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
const monthStart = n => Math.floor(n / 12) + '-' + String(n % 12 + 1).padStart(2, '0') + '-01';
const duesTerms = /^(?:dues|memberships?|shul|family|household|individual|annual|yearly|monthly|quarterly|renewal|for|\d+)$/;
function category(description) {
    const clean = words(description);
    if (!/\b(?:dues|memberships?)\b/.test(clean)) return clean;
    // A renamed or re-priced membership is still dues, but the same fund
    // might separately bill, for example, youth club and choir dues.
    const group = clean.split(' ').filter(part => !duesTerms.test(part)).join(' ');
    return 'dues:' + group;
}

function coveredMonths(invoice) {
    if (invoice.frequency) return span[invoice.frequency];
    // A manual invoice has no formal cadence. Honor explicit annual/quarterly
    // dues in its description, otherwise use only the month of issue.
    const text = words(invoice.description);
    if (/\b(?:dues|memberships?)\b/.test(text)) {
        if (/\b(?:annual|yearly)\b/.test(text)) return 12;
        if (/\bquarterly\b/.test(text)) return 3;
    }
    return 1;
}

// Same-fund dues cover calendar months, independent of amount, payment
// status or exact issue day. An annual slot starting July covers July–June.
// Future slots count while paused. A stopped schedule contributes only its
// already issued, non-void invoices. A renewal may start in the next period.
function conflicts(db, ids, plan) {
    const found = new Map();
    const what = category(plan.description);
    const first = month(plan.start);
    const end = first + plan.occurrences * span[plan.frequency];
    function compare(row, from, until, reason) {
        if (from < end && first < until && category(row.description) === what && !found.has(row.householdId)) {
            found.set(row.householdId, reason);
        }
    }
    // At most 100 SQL parameters, including the fund and both boundaries.
    // Only the past 11 months can carry into the new period on an annual bill.
    for (let offset = 0; offset < ids.length; offset += 97) {
        const group = ids.slice(offset, offset + 97);
        const marks = group.map(() => '?').join(',');
        const plans = db.prepare(`SELECT s.id,s.householdId,s.description,s.frequency,s.start,s.occurrences,
            COALESCE((SELECT MAX(slot)+1 FROM entries WHERE scheduleId=s.id),0) AS nextIndex
            FROM schedules s WHERE s.fund=? AND s.householdId IN (${marks})
            AND NOT EXISTS (SELECT 1 FROM stops WHERE scheduleId=s.id) ORDER BY s.id`).all(plan.fund,...group);
        for (const s of plans) {
            if (s.nextIndex >= s.occurrences) continue;
            const anchor = month(s.start), step = span[s.frequency];
            compare(s, anchor + s.nextIndex * step, anchor + s.occurrences * step,
                `A matching schedule (#${s.id}) overlaps this period.`);
        }
        const issued = db.prepare(`SELECT e.id,e.householdId,e.description,e.date,s.frequency
            FROM entries e LEFT JOIN schedules s ON s.id=e.scheduleId
            WHERE e.kind='invoice' AND e.fund=? AND e.householdId IN (${marks})
            AND e.date>=? AND e.date<?
            AND NOT EXISTS (SELECT 1 FROM entries WHERE invoiceId=e.id AND kind='void')
            ORDER BY e.id`).all(plan.fund,...group,monthStart(first - 11),monthStart(end));
        for (const bill of issued) {
            const date = month(bill.date);
            const reason = bill.frequency ? `A matching schedule already issued invoice #${bill.id}.`
                : `Invoice #${bill.id} already covers this period.`;
            compare(bill, date, date + coveredMonths(bill), reason);
        }
    }
    return found;
}

export function scheduleConflict(db, plan) {
    return conflicts(db, [plan.householdId], plan).get(plan.householdId) ?? null;
}

function schedulePlan(cmd) {
    return {
        fund: fund(cmd.fund), description: label(cmd.description), amount: money(cmd.amount),
        start: cmd.start, frequency: cmd.frequency, terms: cmd.terms, occurrences: cmd.occurrences,
    };
}

function groupSchedule(db, ids, plan, today) {
    let upcoming;
    try { upcoming = previewSchedule(plan); }
    catch (error) {
        if (error instanceof RangeError) throw new BillingError(error.message);
        throw error;
    }
    check(plan.start >= today, 'Group billing must start today or later.');
    const closed = db.prepare('SELECT MAX(through) AS day FROM periods').get().day;
    check(!closed || plan.start > closed, 'The schedule starts in a closed period.', 409);
    check(new Set(ids).size === ids.length, 'Select each household only once.');
    const directory = new Map(db.prepare('SELECT id,name FROM households').all().map(h => [h.id, h.name]));
    check(ids.every(id => directory.has(id)), 'A selected household is missing. Review the list.', 409);
    const blocked = conflicts(db, ids, plan);
    const eligible = [], skipped = [];
    for (const id of ids) {
        const name = directory.get(id);
        if (blocked.has(id)) skipped.push({ id, name, reason: blocked.get(id) });
        else eligible.push({ id, name });
    }
    const perCycle = eligible.length * plan.amount;
    return { eligible, skipped, upcoming, now: plan.start === today ? perCycle : 0,
        perCycle, total: perCycle * plan.occurrences };
}

// This digest binds the review to the exact normalized inputs and outcomes.
// Authorization is enforced by the caller, independently of the digest.
export function previewBulk(db, cmd, today) {
    let input, result;
    if (cmd.type === 'importHouseholds') {
        const names = Array.from(batch(cmd.names), name => label(name, 100, 'household name'));
        input = { names };
        result = roster(db, names);
    } else {
        check(cmd.type === 'bulkSchedule', 'Unknown batch operation.');
        const householdIds = Array.from(batch(cmd.householdIds), id => integer(id));
        const plan = schedulePlan(cmd);
        input = { householdIds, plan };
        result = groupSchedule(db, householdIds, plan, today);
    }
    const review = createHash('sha256')
        .update(JSON.stringify({ type: cmd.type, today, input, result })).digest('hex');
    return { ...result, review };
}

// Called inside the same serialized write transaction as the command record.
// Recalculate eligibility here so two simultaneous reviews cannot double bill.
export function commitBulk(db, cmd, today) {
    const { eligible, review, upcoming, now } = previewBulk(db, cmd, today);
    check(cmd.review === review, 'The preview changed. Review the list and totals again.', 409);
    check(eligible.length > 0, 'No eligible households to process.', 409);
    const ids = [];
    if (cmd.type === 'importHouseholds') {
        const insert = db.prepare('INSERT INTO households (name,commandKey) VALUES (?,?)');
        for (const { name } of eligible) ids.push(insert.run(name, cmd.key).lastInsertRowid);
    } else {
        const plan = schedulePlan(cmd);
        const insert = db.prepare(`INSERT INTO schedules
            (householdId,fund,description,amount,start,frequency,terms,occurrences,commandKey)
            VALUES (?,?,?,?,?,?,?,?,?)`);
        for (const { id: householdId } of eligible) {
            const id = insert.run(householdId, plan.fund, plan.description, plan.amount, plan.start,
                plan.frequency, plan.terms, plan.occurrences, cmd.key).lastInsertRowid;
            ids.push(id);
            if (now) issueInstallment(db, cmd.key, { ...plan, id, householdId }, upcoming[0]);
        }
    }
    return { created: ids.length, generated: now ? ids.length : 0, ids };
}
