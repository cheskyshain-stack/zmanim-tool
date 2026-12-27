import { check } from './policy.mjs';

// The first invoice at confirmation and every later scheduled invoice use
// the same fund, account pair and unique (schedule, slot) constraint.
export function issueInstallment(db, key, schedule, { date, due, index }) {
    check(index >= 0 && index < schedule.occurrences, 'Invalid invoice occurrence.');
    return db.prepare(`INSERT INTO entries(commandKey,householdId,fund,date,kind,description,amount,
        debit,credit,due,scheduleId,slot) VALUES(?,?,?,?,'invoice',?,?,'receivable','billed',?,?,?)`)
        .run(key,schedule.householdId,schedule.fund,date,schedule.description,schedule.amount,due,schedule.id,index).lastInsertRowid;
}
