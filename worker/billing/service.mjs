// No HTTP routes. Only the account service may call the private RPC method.
// The scheduled trigger runs after midnight in New York, with a second pass
// an hour later for recovery. Each invoice has a unique schedule and slot.
import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
import schema from './schema.sql';
import { protectHistory } from './schema.mjs';
import { ledgerFor } from './ledger.mjs';
import { BillingError, VerificationRequired, allowed, check } from './policy.mjs';

function database(storage) {
    const sql=storage.sql;
    const db={
        exec:query=>sql.exec(query),
        prepare(query) {
            return {
                get(...args) { return sql.exec(query,...args).next().value; },
                all(...args) { return sql.exec(query,...args).toArray(); },
                run(...args) {
                    // DML that creates an integer key returns it on the same statement.
                    if (/^INSERT INTO (?:commands|periods)\b/i.test(query)) {
                        sql.exec(query,...args);
                        return {};
                    }
                    const row=sql.exec(query+' RETURNING rowid AS id',...args).one();
                    return {lastInsertRowid:row.id};
                },
            };
        },
    };
    storage.transactionSync(()=>{
        sql.exec('CREATE TABLE IF NOT EXISTS billing_schema(version INTEGER PRIMARY KEY)');
        const installed=sql.exec('SELECT version FROM billing_schema').toArray();
        if (!installed.length) {
            sql.exec(schema);
            protectHistory(db);
            sql.exec('INSERT INTO billing_schema VALUES (2)');
        } else if (installed.length!==1 || installed[0].version!==2) {
            throw Error('Unrecognized billing schema');
        }
    });
    return db;
}

// Use a narrow API here. Customer data never accepts a submitted actor, role,
// trigger date, bank credential, database path or household login approval.
const commands = new Set(['household','invoice','payment','split','credit','apply','unapply',
    'refund','void','voidPayment','return','cancelCredit','schedule','pause','stop',
    'run','hold','importHouseholds','bulkSchedule']);
const response=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});

export class HouseholdLedger extends DurableObject {
    constructor(ctx,env) {
        super(ctx,env);
        this.ledger=ledgerFor(database(ctx.storage),{transaction:(_,fn)=>ctx.storage.transactionSync(fn)});
    }
    ready() {
        // Validate the installed schema without reading a single household.
        return this.ctx.storage.sql.exec('SELECT version FROM billing_schema').one().version === 2;
    }
    issueDue() {
        return this.ledger.command({role:'scheduler',id:'billing-job'},{type:'run',key:crypto.randomUUID()});
    }
    dispatch(actor,method,path,body) {
        try {
            allowed(actor,['manager','clerk']);
            const ledger=this.ledger;
            if (method==='GET') {
                if(path==='office') return response(ledger.office(actor));
                if(path==='report') return response(ledger.report(actor));
                const match=/^households\/([1-9]\d*)$/.exec(path);
                if(match) return response(ledger.statement(actor,Number(match[1])));
                if(path==='journal.csv') {
                    return new Response(ledger.exportJournal(actor),{headers:{
                        'Content-Type':'text/csv; charset=utf-8','Cache-Control':'no-store',
                        'Content-Disposition':'attachment; filename="billing-journal.csv"'}});
                }
            }
            if (method==='POST') {
                if(path==='preview') return response(ledger.preview(actor,body));
                if(path==='commands') {
                    check(commands.has(body?.type),'This operation is not available on the website.',403);
                    // Confirm identity again before a large change on a remembered login.
                    if (body.type==='bulkSchedule' || body.type==='importHouseholds') {
                        allowed(actor,['manager','clerk'],new Date());
                    }
                    return response(ledger.command(actor,body));
                }
            }
            return response({error:'Billing page not found.'},404);
        } catch (error) {
            if (!(error instanceof BillingError)) throw error;
            if (error instanceof VerificationRequired) {
                return response({error:'Confirm your password to continue.'},428);
            }
            return response({error:error.message},error.status);
        }
    }
}

export default class BillingService extends WorkerEntrypoint {
    fetch() { return new Response('Not found',{status:404}); }
    ready() {
        return this.env.BOOKS.getByName('lakewood-commons').ready();
    }
    billing(actor,method,path,body) {
        return this.env.BOOKS.getByName('lakewood-commons').dispatch(actor,method,path,body);
    }
    async scheduled() {
        await this.env.BOOKS.getByName('lakewood-commons').issueDue();
    }
}
