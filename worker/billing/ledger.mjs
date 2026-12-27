import { createHash } from 'node:crypto';
import { bulkFields, previewBulk, commitBulk } from './bulk.mjs';
import { billingGroups } from './groups.mjs';
import { BillingError, allowed, check, date, fields, funds, integer } from './policy.mjs';
import { newYorkDay } from './calendar.mjs';
import { operations, elevated, post, schedules } from './posting.mjs';
import { summarize, journalCsv } from './reports.mjs';

export { BillingError, funds };
const staff = ['manager','clerk','viewer'];
const managers = ['manager'];

function fingerprint(command) {
    const json = JSON.stringify(command, (key, value) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
        return Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]]));
    });
    return createHash('sha256').update(json).digest('hex');
}

function cutoff(asOf, today) {
    if (asOf === undefined) return today;
    check(date(asOf)<=today, 'Use a reporting date through today.');
    return asOf;
}

function totals(report) {
    const { open, overdue, available, aging } = report;
    return { open, overdue, available, aging, balance:open-available };
}
function groupBy(rows, key) {
    const groups = new Map();
    for (const row of rows) {
        if (!groups.has(row[key])) groups.set(row[key],[]);
        groups.get(row[key]).push(row);
    }
    return groups;
}
function journal(db, asOf) {
    return db.prepare(`SELECT e.*,c.actor,c.recordedAt FROM entries e
        JOIN commands c ON c.key=e.commandKey WHERE e.date<=? ORDER BY e.date,e.id`).all(asOf);
}

// The host supplies an authenticated principal separately on every call.
// No credential, identity or permission is accepted in a billing command.
export function ledgerFor(db, {transaction, snapshot, clock=()=>new Date()}) {
    function read(fn) {
        return transaction(db,()=>fn(newYorkDay(clock())));
    }
    function preview(actor, cmd) {
        allowed(actor,['manager','clerk']);
        check(typeof cmd?.type==='string' && Object.hasOwn(bulkFields,cmd.type),'Unknown preview.');
        fields(cmd,['type',...bulkFields[cmd.type]]);
        return read(today => {
            try { return previewBulk(db,cmd,today); }
            catch (error) {
                if (error instanceof RangeError) throw new BillingError(error.message);
                throw error;
            }
        });
    }
    function command(actor, cmd) {
        const now = clock();
        const today = newYorkDay(now);
        const bulk=typeof cmd?.type==='string' && Object.hasOwn(bulkFields,cmd.type);
        check(bulk || (typeof cmd?.type==='string' && Object.hasOwn(operations,cmd.type)), 'Unknown billing operation.');
        const sensitive = elevated.has(cmd.type);
        allowed(actor, sensitive ? managers : cmd.type==='run' ? ['manager','clerk','scheduler'] : ['manager','clerk'],
            sensitive ? now : null);
        fields(cmd,bulk ? ['key','type','review',...bulkFields[cmd.type]] : ['key','type',...operations[cmd.type]]);
        check(typeof cmd.key==='string' && /^[a-zA-Z0-9_-]{8,100}$/.test(cmd.key), 'A unique operation key is required.');
        const digest = fingerprint(cmd);
        return transaction(db,()=>{
            const prior=db.prepare('SELECT actor,fingerprint,result FROM commands WHERE key=?').get(cmd.key);
            if (prior) {
                check(prior.actor===actor.id && prior.fingerprint===digest,'Operation key already used for a different request.',409);
                return JSON.parse(prior.result);
            }
            let result;
            try { result=bulk ? commitBulk(db,cmd,today) : post(db,cmd,today); }
            catch (error) {
                if (error instanceof RangeError) throw new BillingError(error.message);
                throw error;
            }
            db.prepare('INSERT INTO commands(key,actor,type,recordedAt,fingerprint,result) VALUES (?,?,?,?,?,?)')
                .run(cmd.key,actor.id,cmd.type,now.toISOString(),digest,JSON.stringify(result));
            return result;
        },true);
    }

    function statement(actor, householdId, asOf) {
        allowed(actor,[...staff,'member']);
        integer(householdId);
        return read(today=>{
            const day=cutoff(asOf,today);
            if (actor.role==='member') {
                const link = db.prepare(`SELECT allowed FROM approvals WHERE subject=? AND householdId=?
                    ORDER BY id DESC LIMIT 1`).get(actor.id,householdId);
                check(link?.allowed===1,'Household access denied.',403);
            }
            const account=db.prepare('SELECT id,name FROM households WHERE id=?').get(householdId);
            check(account,'Household not found.',404);
            const rows=db.prepare('SELECT * FROM entries WHERE householdId=? AND date<=? ORDER BY date,id').all(householdId,day);
            const report=summarize(rows,day);
            const summary={...account,asOf:day,...totals(report)};
            if (actor.role==='member') {
                // Keep internal correction notes, payment references and staff IDs private.
                const receipts=report.receipts.map(({reference,...rest})=>rest);
                const activity=report.activity.map(e=>({...e,description:e.kind==='invoice'?e.description:e.kind}));
                return {...summary,invoices:report.invoices,receipts,activity};
            }
            if (asOf===undefined) {
                const held=heldInvoices(db);
                for (const inv of report.invoices) inv.held=held.has(inv.id);
            }
            return {...summary,...report,schedules:asOf===undefined?schedules(db,householdId):[]};
        });
    }
    function office(actor, asOf) {
        allowed(actor,staff);
        return read(today=>{
            const day=cutoff(asOf,today);
            const rows = db.prepare('SELECT * FROM entries WHERE date<=? ORDER BY date,id').all(day);
            const accounts=groupBy(rows,'householdId');
            const households=db.prepare('SELECT id,name FROM households ORDER BY name COLLATE NOCASE,id').all()
                .map(h=>({...h,...totals(summarize(accounts.get(h.id) || [],day))}));
            return { today, asOf:day, funds, households, schedules:asOf===undefined?schedules(db):[],
                groups:asOf===undefined?billingGroups(db,today):[],
                closedThrough:db.prepare('SELECT MAX(through) AS day FROM periods').get().day };
        });
    }
    function heldInvoices(db) {
        return new Set(db.prepare(`SELECT invoiceId FROM holds h WHERE active=1 AND
            id=(SELECT MAX(id) FROM holds WHERE invoiceId=h.invoiceId)`).all().map(h=>h.invoiceId));
    }
    function reminders(actor) {
        allowed(actor,['manager','clerk']);
        return read(today=>{
            const invoices=summarize(db.prepare('SELECT * FROM entries WHERE date<=? ORDER BY date,id').all(today),today).invoices;
            const held=heldInvoices(db);
            // Never nudge a household until unused money for that fund is reviewed.
            const unused = db.prepare(`SELECT householdId,fund FROM entries WHERE date<=? GROUP BY householdId,fund
                HAVING SUM(CASE WHEN credit='unapplied' THEN amount WHEN debit='unapplied' THEN -amount ELSE 0 END)>0`).all(today);
            const review=new Set(unused.map(x=>x.householdId+':'+x.fund));
            return invoices.filter(i=>i.open>0 && i.due<today && !held.has(i.id) && !review.has(i.householdId+':'+i.fund));
        });
    }
    function report(actor, asOf) {
        allowed(actor,staff);
        return read(today=>{
            const day=cutoff(asOf,today);
            const rows=db.prepare('SELECT * FROM entries WHERE date<=? ORDER BY date,id').all(day);
            const byFund=groupBy(rows,'fund');
            const breakdown=funds.map(f=>{
                const items=byFund.get(f.id) || [];
                const trial={};
                for (const row of items) {
                    for (const side of ['debit','credit']) {
                        const account=trial[row[side]] ??= {debit:0,credit:0};
                        account[side]+=row.amount;
                        check(Number.isSafeInteger(account[side]),'Ledger total is too large.');
                    }
                }
                const voided=items.reduce((n,row)=>n+(row.kind==='voidPayment'?row.amount:0),0);
                const figures=totals(summarize(items,day));
                const net=account=>(trial[account]?.debit||0)-(trial[account]?.credit||0);
                check(net('receivable')===figures.open && -net('unapplied')===figures.available,
                    'Account totals need review.');
                return {...f,...figures,received:(trial.clearing?.debit||0)-voided,
                    returned:(trial.clearing?.credit||0)-voided,voided,trial};
            });
            return {asOf:day,...totals(summarize(rows,day)),funds:breakdown};
        });
    }
    function reconciliation(actor) {
        allowed(actor,['manager','clerk']);
        return read(()=>db.prepare(`SELECT e.id,e.householdId,e.fund,e.kind,e.date,
            COALESCE(e.method,r.method) AS method, COALESCE(e.reference,r.reference) AS reference,
            CASE WHEN e.kind='payment' THEN e.amount ELSE -e.amount END AS amount,
            m.batch,m.settled,m.fee FROM entries e
            LEFT JOIN entries r ON e.receiptId=r.id LEFT JOIN active_matches m ON m.entryId=e.id
            WHERE e.kind IN ('payment','refund','return')
            AND NOT EXISTS(SELECT 1 FROM entries v WHERE v.receiptId=e.id AND v.kind='voidPayment')
            ORDER BY e.date,e.id`).all());
    }
    function exportJournal(actor, asOf) {
        allowed(actor,managers,clock());
        return read(today=>journalCsv(journal(db,cutoff(asOf,today))));
    }
    function audit(actor) {
        allowed(actor,managers,clock());
        return read(()=>db.prepare('SELECT key,actor,type,recordedAt,result FROM commands ORDER BY rowid').all()
            .map(row=>({...row,result:JSON.parse(row.result)})));
    }
    function backup(actor, destination) {
        allowed(actor,managers,clock());
        check(snapshot,'Backups are managed by the private host.');
        snapshot(db,destination);
    }
    return Object.freeze({backup,preview,command,statement,office,report,reminders,reconciliation,exportJournal,audit,close:()=>db.close()});
}
