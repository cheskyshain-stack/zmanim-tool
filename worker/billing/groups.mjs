import { addDays, isDate, occurrence } from './calendar.mjs';
import { check, integer } from './policy.mjs';
import { issueInstallment } from './installment.mjs';

const groupColumns = 'id,name,description,amount,frequency,fund,terms,start,occurrences';
const monthNumber = date => 12 * Number(date.slice(0,4)) + Number(date.slice(5,7));
const dateAt = (group, slot) => slot < group.occurrences
    ? occurrence(group.start, group.frequency, slot) : null;

// All segments keep the original start and use absolute slot numbers. Joining
// on the February bill must not change a January 31 anchor to the 28th.
function nextSlot(group, earliest) {
    const months = {monthly:1, quarterly:3, yearly:12}[group.frequency];
    const slot = Math.max(0, Math.ceil((monthNumber(earliest) - monthNumber(group.start)) / months));
    if (slot >= group.occurrences) return group.occurrences;
    return dateAt(group, slot) < earliest ? slot + 1 : slot;
}

function segments(db, groupId = null) {
    return db.prepare(`SELECT m.groupId,m.scheduleId,s.householdId,m.firstSlot,x.endSlot,
        COALESCE((SELECT MAX(slot)+1 FROM entries WHERE scheduleId=s.id),m.firstSlot) AS nextIndex
        FROM group_members m JOIN schedules s ON m.scheduleId=s.id
        LEFT JOIN effective_group_exits x ON x.scheduleId=s.id
        WHERE ? IS NULL OR m.groupId=? ORDER BY m.groupId,s.householdId,m.firstSlot,s.id`).all(groupId,groupId);
}

export function billingGroups(db, today) {
    const groups = db.prepare('SELECT ' + groupColumns + ' FROM billing_groups ORDER BY id').all();
    const byId = new Map();
    for (const group of groups) {
        const slot = nextSlot(group, today);
        group.nextDate = dateAt(group, slot);
        group.lastDate = dateAt(group, group.occurrences - 1);
        group.members = [];
        byId.set(group.id, { group, slot });
    }
    if (!byId.size) return groups;
    for (const s of segments(db)) {
        const { group, slot } = byId.get(s.groupId);
        const end = s.endSlot ?? group.occurrences;
        const next = Math.max(slot, s.nextIndex);
        const lastDate = end > s.firstSlot ? dateAt(group, end - 1) : null;
        group.members.push({
            householdId:s.householdId, scheduleId:s.scheduleId,
            firstDate:dateAt(group, s.firstSlot), lastDate,
            nextDate:next < end ? dateAt(group, next) : null,
            stopped:s.endSlot !== null && (!lastDate || lastDate < today), paused:false,
        });
    }
    return groups;
}

export function createGroup(db, key, name, plan) {
    return db.prepare(`INSERT INTO billing_groups
        (name,description,amount,frequency,fund,terms,start,occurrences,commandKey)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(name,plan.description,plan.amount,plan.frequency,
            plan.fund,plan.terms,plan.start,plan.occurrences,key).lastInsertRowid;
}

// A bare bulk schedule and a named group share exactly the same invoice path.
export function enrollmentWriter(db, key, plan, groupId) {
    const insert = db.prepare(`INSERT INTO schedules
        (householdId,fund,description,amount,start,frequency,terms,occurrences,commandKey)
        VALUES (?,?,?,?,?,?,?,?,?)`);
    const link = groupId && db.prepare('INSERT INTO group_members (scheduleId,groupId,firstSlot) VALUES (?,?,?)');
    return (householdId, firstSlot, issueNow) => {
        const id = insert.run(householdId,plan.fund,plan.description,plan.amount,plan.start,
            plan.frequency,plan.terms,plan.occurrences,key).lastInsertRowid;
        if (link) link.run(id, groupId, firstSlot);
        if (issueNow) issueInstallment(db,key,{...plan,id,householdId},issueNow);
        return id;
    };
}

// Preview and confirm perform the same selection inside the ledger transaction.
// Keep the target schedule IDs in the review digest, never supplied by a client.
export function reviewGroupChange(db, cmd, selected, today, conflicts) {
    const { groupId, action, month } = cmd;
    const group = db.prepare('SELECT ' + groupColumns + ' FROM billing_groups WHERE id=?').get(integer(groupId));
    check(group, 'Billing group not found.', 404);
    check(['add','remove','skip'].includes(action), 'Choose add, remove or skip.');
    check(typeof month === 'string' && isDate(month + '-01'), 'Choose a billing month.');
    check(month >= today.slice(0,7), 'Choose this month or a later one.');
    const index = nextSlot(group, month === today.slice(0,7) ? today : month + '-01');
    const effectiveDate = dateAt(group, index);
    check(effectiveDate, 'There are no more billing dates in this group for the selected month or later.', 409);
    const closed = db.prepare('SELECT MAX(through) AS day FROM periods').get().day;
    check(!closed || effectiveDate > closed, 'This accounting period is closed.', 409);
    const nextDate = dateAt(group, index + 1);
    const remaining = group.occurrences - index;
    const overlap = action === 'add' && conflicts(db, selected.map(h => h.id),
        {...group, start:effectiveDate, occurrences:remaining});
    const roster = new Map();
    for (const segment of segments(db, groupId)) {
        if (!roster.has(segment.householdId)) roster.set(segment.householdId, []);
        roster.get(segment.householdId).push(segment);
    }
    const eligible = [], skipped = [], targets = [];
    const end = s => s.endSlot ?? group.occurrences;
    let canceledRejoins = 0, removedCycles = 0;
    for (const h of selected) {
        const spans = roster.get(h.id) ?? [];
        const current = spans.find(s => s.firstSlot <= index && index < end(s));
        const affected = spans.filter(s => end(s) > Math.max(index,s.firstSlot));
        let reason;
        if (action === 'add') {
            if (affected.length) {
                reason = 'Already enrolled in this group for part or all of the selected period.';
            } else reason = overlap.get(h.id);
        } else if (!current) {
            reason = 'Not scheduled for this billing date.';
        } else if (affected.some(s => s.nextIndex > Math.max(index,s.firstSlot))) {
            reason = 'Already invoiced for this date. Review the invoice separately or choose a later month.';
        }
        if (reason) skipped.push({...h, reason});
        else if (action === 'skip') {
            // Split only the interval containing this bill. If it ends here,
            // a later interval may already exist after a gap or prior removal.
            const until = end(current);
            const resume = index + 1 < until ? index + 1 : affected.find(s=>s.firstSlot > index)?.firstSlot;
            eligible.push({...h, resumeDate:resume === undefined ? null : dateAt(group,resume)});
            targets.push({scheduleId:current.scheduleId, cutoff:index, householdId:h.id, until});
        } else {
            eligible.push(h);
            if (action === 'remove') {
                // Cut off every later rejoin too. Only count live slots, never
                // the gaps left by a previously scheduled skip or removal.
                for (const s of affected) {
                    const cutoff = Math.max(index,s.firstSlot);
                    targets.push({scheduleId:s.scheduleId,cutoff});
                    removedCycles += end(s) - cutoff;
                    if (s.firstSlot > index) canceledRejoins++;
                }
            }
        }
    }
    const perCycle = group.amount * eligible.length;
    const total = action === 'remove' ? group.amount * removedCycles : perCycle * (action === 'skip' ? 1 : remaining);
    const result = { eligible, skipped, groupId, action, month, effectiveDate, perCycle,
        now:effectiveDate === today ? perCycle : 0, total, nextDate };
    if (action === 'remove') result.canceledRejoins = canceledRejoins;
    return {result, context:{group,index,targets}};
}

export function commitGroupChange(db, key, result, context) {
    const {groupId,action,eligible,effectiveDate,now} = result;
    const {group,index,targets} = context;
    const enroll = enrollmentWriter(db,key,group,groupId);
    let created = 0, generated = 0;
    if (action === 'add') {
        const dueNow = now ? {index,date:effectiveDate,due:addDays(effectiveDate,group.terms)} : null;
        for (const h of eligible) enroll(h.id,index,dueNow);
        created = eligible.length;
        if (dueNow) generated = created;
    } else {
        // A skip leaves a permanent one-slot gap between immutable segments.
        // Missed invoices before the gap can still be issued by the normal job.
        const stop = db.prepare('INSERT INTO group_exits (scheduleId,endSlot,commandKey) VALUES (?,?,?)');
        for (const {scheduleId,cutoff,householdId,until} of targets) {
            stop.run(scheduleId,cutoff,key);
            if (action !== 'skip' || index + 1 >= until) continue;
            const resumed = enroll(householdId,index + 1,null);
            // Carry over the previously scheduled exit or skip unchanged.
            if (until < group.occurrences) stop.run(resumed,until,key);
            created++;
        }
    }
    return {groupId,action,effectiveDate,householdIds:eligible.map(h => h.id),created,generated,changed:eligible.length,
        ...(action === 'remove' ? {canceledRejoins:result.canceledRejoins} : {})};
}
