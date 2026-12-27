// Sandbox accounting. Read existing household postings in place, including
// unapplied money and adjustments. Nothing here talks to a bank or a processor.
import {createHash} from 'node:crypto';
import {allowed, check, date, fields, fund, label, money} from './policy.mjs';

// The controlled balances tie directly to the receivables ledger.
// A manual journal must never change an invoice, a receipt or clearing.
const defaults = [
    ['1000', 'Bank', 'asset'],
    ['1010', 'Payments in clearing', 'asset', 'clearing'],
    ['1100', 'Accounts receivable', 'asset', 'receivable'],
    ['1200', 'Other current assets', 'asset'],
    ['1500', 'Equipment', 'asset'],
    ['2000', 'Accounts payable', 'liability'],
    ['2100', 'Unapplied receipts and credits', 'liability', 'unapplied'],
    ['2200', 'Other liabilities', 'liability'],
    ['3000', 'Opening net assets', 'equity'],
    ['3100', 'Restricted net assets', 'equity'],
    ['4000', 'Billed income', 'income', 'billed'],
    ['4100', 'Other contributions', 'income'],
    ['4900', 'Allowances', 'income', 'allowances'],
    ['5000', 'Processing fees', 'expense'],
    ['5100', 'Receivables written off', 'expense', 'write_off'],
    ['5200', 'Operating expenses', 'expense'],
];
const controls = new Map(defaults.filter(r=>r[3]).map(([code,,,key])=>[key,code]));
const categories = ['','asset','liability','equity','income','expense','expense','expense','expense','expense'];

export function installBooks(db) {
    db.exec(`CREATE TABLE IF NOT EXISTS lab_gl_accounts (
        code TEXT PRIMARY KEY, name TEXT COLLATE NOCASE NOT NULL UNIQUE, category TEXT NOT NULL,
        actor TEXT NOT NULL, commandKey TEXT NOT NULL UNIQUE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS lab_gl_journal (
        id INTEGER PRIMARY KEY, date TEXT NOT NULL, fund TEXT NOT NULL, description TEXT NOT NULL,
        lines TEXT NOT NULL, reverses INTEGER UNIQUE REFERENCES lab_gl_journal,
        actor TEXT NOT NULL, commandKey TEXT NOT NULL UNIQUE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS lab_gl_statements (
        id INTEGER PRIMARY KEY, through TEXT NOT NULL, ending INTEGER NOT NULL, movements INTEGER NOT NULL,
        actor TEXT NOT NULL, commandKey TEXT NOT NULL UNIQUE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS lab_gl_commands (
        key TEXT PRIMARY KEY, actor TEXT NOT NULL, type TEXT NOT NULL, recordedAt TEXT NOT NULL,
        digest TEXT NOT NULL, result TEXT NOT NULL
    ) STRICT;`);
    for (const table of ['accounts','journal','statements','commands']) {
        for (const action of ['DELETE','UPDATE']) {
            db.exec('CREATE TRIGGER IF NOT EXISTS preserve_gl_'+table+'_'+action+' BEFORE '+action+' ON lab_gl_'+table+
                " BEGIN SELECT RAISE(ABORT,'Post a correction instead of changing history'); END");
        }
    }
}

function authorized(ctx) {
    allowed(ctx.actor,['manager','clerk']);
    check(ctx.accounting===true, 'Accounting access is required.',403);
}

function cents(value) {
    check(Number.isSafeInteger(value),'Enter whole cents within the supported range.');
    return value;
}

function chart(db) {
    const rows = defaults.map(([code,name,type,control])=>({code,name,type,manual:!control}));
    const custom = db.prepare('SELECT code,name,category AS type FROM lab_gl_accounts').all();
    for (const item of custom) rows.push({...item,manual:true});
    return rows.sort((a,b)=>a.code.localeCompare(b.code));
}

const line = (code,signed) => ({code,debit:Math.max(signed,0),credit:Math.max(-signed,0)});
const opposite = lines => lines.map(({code,credit,debit})=>({code,debit:credit,credit:debit}));
const closed = db => db.prepare('SELECT MAX(through) AS day FROM periods').get().day;

// One entry per source posting. A payment first credits unapplied receipts.
// Only its allocation reduces receivables. Neither step recognizes income again.
function sources(db) {
    const journal = [];
    const unmatched = [];
    const deposits = new Map();
    const entries = db.prepare(`SELECT e.id,e.date,e.kind,e.fund,e.householdId,e.reference,e.description,
        e.amount,e.debit,e.credit,c.actor,h.name AS householdName,p.reference AS originalReference,
        EXISTS(SELECT 1 FROM entries v WHERE v.receiptId=e.id AND v.kind='voidPayment') AS voided,
        EXISTS(SELECT 1 FROM active_matches m WHERE m.entryId=e.id) AS matched
        FROM entries e JOIN households h ON h.id=e.householdId JOIN commands c ON c.key=e.commandKey
        LEFT JOIN entries p ON p.id=e.receiptId ORDER BY e.id`).all();
    for (const e of entries) {
        const {date,fund,householdId,householdName,description,actor,kind} = e;
        const reference = e.reference || e.originalReference || '';
        const debit = controls.get(e.debit), credit = controls.get(e.credit);
        check(debit && credit,'Unknown receivables posting. Review the chart before continuing.',409);
        journal.push({id:'AR-'+e.id,date,fund,description,actor,source:'billing',kind,reference,householdId,
            reversible:false,lines:[line(debit,e.amount),line(credit,-e.amount)]});
        if (!e.voided && !e.matched && ['payment','refund','return'].includes(kind)) {
            unmatched.push({entryId:e.id,date,fund,kind,householdId,householdName,reference,
                amount:kind==='payment'?e.amount:-e.amount});
        }
    }

    // Record settlement by original fund even when a bank deposit spans funds.
    // Unmatching in an open period adds an opposite entry on the settlement day.
    const matches = db.prepare(`SELECT m.*,e.fund,e.amount,e.kind,c.actor,u.reason,undo.actor AS undoActor
        FROM matches m JOIN entries e ON e.id=m.entryId JOIN commands c ON c.key=m.commandKey
        LEFT JOIN unmatched u ON u.batch=m.batch LEFT JOIN commands undo ON undo.key=u.commandKey
        ORDER BY m.id`).all();
    for (const m of matches) {
        const {settled,batch,entryId,fee,fund,actor} = m;
        const gross = m.kind==='payment' ? m.amount : -m.amount;
        const net = gross-fee;
        const lines = [line('1010',-gross)];
        if (fee) lines.push(line('5000',fee));
        if (net) lines.push(line('1000',net));
        const base = {date:settled,fund,reference:batch,reversible:false};
        journal.push({...base,id:'SET-'+m.id,source:'settlement',actor,lines,description:'Bank settlement for AR-'+entryId});
        if (m.undoActor) journal.push({...base,id:'UNDO-'+m.id,source:'reversal',actor:m.undoActor,
            description:'Unmatched SET-'+m.id+' · '+m.reason,lines:opposite(lines)});
        if (!deposits.has(batch)) deposits.set(batch,{batch,settled,net:0,fee:0,active:!m.undoActor,items:[]});
        const deposit = deposits.get(batch);
        deposit.net = cents(deposit.net+net);
        deposit.fee = cents(deposit.fee+fee);
        deposit.items.push({entryId,fee});
    }
    const manual = db.prepare(`SELECT j.*,r.id AS reversedBy FROM lab_gl_journal j
        LEFT JOIN lab_gl_journal r ON r.reverses=j.id ORDER BY j.id`).all();
    for (const row of manual) {
        const {id,date,fund,description,actor,reverses,reversedBy} = row;
        journal.push({id:'JE-'+id,date,fund,description,actor,lines:JSON.parse(row.lines),
            source:reverses?'reversal':'manual',reference:reverses?'JE-'+reverses:'',
            reversible:!reverses && !reversedBy});
    }
    journal.sort((a,b)=>a.date.localeCompare(b.date));
    return {journal,unmatched,deposits:[...deposits.values()].reverse()};
}

function bankThrough(journal,through) {
    let current=0,movements=0;
    for (const item of journal) {
        if (item.date>through) break;
        for (const l of item.lines) if (l.code==='1000') {
            current=cents(current+l.debit-l.credit);
            movements++;
        }
    }
    return {current,movements};
}

// The date range controls journal activity and the income statement. Opening
// balances include earlier activity. Trial balance and balance sheet are as of
// 'to'. Bank matching and closing are always organization-wide.
export function booksState(ctx,options={}) {
    authorized(ctx);
    fields(options,['type','from','to','fund']);
    const {db,today} = ctx;
    const from = options.from ? date(options.from) : '';
    const to = options.to ? date(options.to) : today;
    const filter = options.fund ? fund(options.fund) : '';
    check(from<=to && to<=today,'Select a valid date range through the demo date.');
    const all = sources(db);
    const accounts = chart(db).map(a=>({...a,opening:0,debit:0,credit:0,balance:0}));
    const account = new Map(accounts.map(a=>[a.code,a]));
    const journal = [];
    for (const entry of all.journal) {
        if (entry.date>to) break;
        if (filter && entry.fund!==filter) continue;
        const previous=entry.date<from;
        if (!previous) journal.push(entry);
        for (const l of entry.lines) {
            const a = account.get(l.code);
            check(a,'A journal line has no chart account.',409);
            if (previous) a.opening=cents(a.opening+(l.debit-l.credit));
            else {
                a.debit=cents(a.debit+l.debit);
                a.credit=cents(a.credit+l.credit);
            }
            a.balance=cents(a.balance+(l.debit-l.credit));
        }
    }
    const trial={debit:0,credit:0};
    const income={revenue:0,expenses:0};
    const balanceSheet={assets:0,liabilities:0,equity:0,earnings:0};
    for (const a of accounts) {
        const total=a.balance;
        trial.debit=cents(trial.debit+Math.max(0,total));
        trial.credit=cents(trial.credit+Math.max(0,-total));
        switch (a.type) {
            case 'asset': balanceSheet.assets=cents(balanceSheet.assets+total); break;
            case 'liability': balanceSheet.liabilities=cents(balanceSheet.liabilities-total); break;
            case 'equity': balanceSheet.equity=cents(balanceSheet.equity-total); break;
            case 'income':
                income.revenue=cents(income.revenue+(a.credit-a.debit));
                balanceSheet.earnings=cents(balanceSheet.earnings-total);
                break;
            case 'expense':
                income.expenses=cents(income.expenses+(a.debit-a.credit));
                balanceSheet.earnings=cents(balanceSheet.earnings-total);
                break;
        }
    }
    income.net=cents(income.revenue-income.expenses);
    check(trial.debit===trial.credit,'Journal is out of balance. Review before continuing.',409);
    const periods=db.prepare(`SELECT p.through,c.actor FROM periods p JOIN commands c ON c.key=p.commandKey
        ORDER BY p.through DESC`).all();
    const statements = db.prepare(`SELECT id,through,ending,actor,movements FROM lab_gl_statements
        ORDER BY id DESC`).all().map(({movements,...s})=>{
        const now=bankThrough(all.journal,s.through);
        return {...s,current:now.current,stale:s.ending!==now.current || movements!==now.movements};
    });
    return {today,from,to,fund:filter,closedThrough:periods[0]?.through ?? null,
        accounts,journal,trial,income,balanceSheet,unmatched:all.unmatched,deposits:all.deposits,periods,statements};
}

function journal(ctx,body) {
    const {db,today,actor}=ctx;
    const {type,key}=body;
    const reverse=type==='reverse';
    fields(body,reverse ? ['type','key','date','id','reason'] : ['type','key','date','fund','description','lines']);
    const day=date(body.date);
    const last=closed(db);
    check(day<=today,'A journal entry cannot be dated in the future.');
    check(!last || day>last,'This accounting period is closed.',409);
    let sourceId=null,category,description,lines;
    if (reverse) {
        check(typeof body.id==='string' && /^JE-[1-9][0-9]{0,14}$/.test(body.id),'Choose a manual entry to reverse.');
        sourceId=Number(body.id.slice(3));
        const entry=db.prepare('SELECT * FROM lab_gl_journal WHERE id=?').get(sourceId);
        check(entry && !entry.reverses,'Choose an original manual entry.',404);
        check(day>=entry.date,'A reversal cannot predate its original entry.');
        check(!db.prepare('SELECT 1 FROM lab_gl_journal WHERE reverses=?').get(sourceId),'Already reversed.',409);
        category=entry.fund;
        description=label(body.reason,160,'reason');
        lines=opposite(JSON.parse(entry.lines));
    } else {
        category=fund(body.fund);
        description=label(body.description);
        check(Array.isArray(body.lines) && body.lines.length>=2 && body.lines.length<=100,'Use 2 to 100 lines.');
        const available=new Set(chart(db).filter(a=>a.manual).map(a=>a.code));
        let difference=0;
        lines=body.lines.map(item=>{
            fields(item,['code','debit','credit']);
            const {code,debit,credit}=item;
            check(available.delete(code),'Use a different manual account for each line.');
            check((debit===0 && money(credit)) || (credit===0 && money(debit)),'Choose a debit or a credit on each line.');
            difference=cents(difference+(debit-credit));
            return {code,debit,credit};
        });
        check(difference===0,'Total debits and credits must match.');
    }
    const id=db.prepare(`INSERT INTO lab_gl_journal (date,fund,description,lines,reverses,actor,commandKey)
        VALUES (?,?,?,?,?,?,?)`).run(day,category,description,JSON.stringify(lines),sourceId,actor.id,key).lastInsertRowid;
    return {id:'JE-'+id};
}

function record(ctx,body) {
    const {db,actor,today,ledger}=ctx;
    const {type,key}=body;
    if (type==='account') {
        fields(body,['type','key','code','name','category']);
        const {category,code}=body;
        check(typeof code==='string' && /^[1-9][0-9]{3}$/.test(code) && categories[code[0]]===category,
            'Choose a four-digit code starting with 1 for assets, 2 liabilities, 3 equity, 4 income or 5–9 expenses.');
        const name=label(body.name,80,'account name');
        check(!chart(db).some(a=>a.code===code || a.name.toLowerCase()===name.toLowerCase()),
            'Account code or name already in use.',409);
        db.prepare('INSERT INTO lab_gl_accounts(code,name,category,actor,commandKey) VALUES (?,?,?,?,?)')
            .run(code,name,category,actor.id,key);
        return {code};
    }
    if (type==='journal' || type==='reverse') return journal(ctx,body);
    if (type==='statement') {
        fields(body,['type','key','through','ending']);
        const through=date(body.through), ending=cents(body.ending);
        check(through<=today,'Verify statements through the current demo date only.');
        const {current,movements}=bankThrough(sources(db).journal,through);
        check(ending===current,'The ending balance does not match the bank account through this date.',409);
        const prior=db.prepare('SELECT movements FROM lab_gl_statements WHERE through=? ORDER BY id DESC LIMIT 1').get(through);
        check(prior?.movements!==movements,'This statement has already been verified.',409);
        const id=db.prepare(`INSERT INTO lab_gl_statements (through,ending,movements,actor,commandKey)
            VALUES (?,?,?,?,?)`).run(through,ending,movements,actor.id,key).lastInsertRowid;
        return {id,through,ending};
    }
    // Reuse the same serialized AR commands and dates. Delegate only these
    // three operations after an explicit sandbox accounting check.
    check(['close','reconcile','unmatch'].includes(type),'Unknown accounting action.');
    if (type==='reconcile') cents(body.net);
    return ledger.command({...actor,role:'manager'},{...body,key:'books_'+hash(key)});
}

function hash(value) {
    return createHash('sha256').update(value).digest('hex');
}

// The sandbox dispatch wraps both the posting and the retry receipt in the
// same transaction. A retry cannot produce a duplicate entry or bypass access.
export function booksAction(ctx,body) {
    authorized(ctx);
    if (body?.type==='report') return booksState(ctx,body);
    const {db,actor}=ctx;
    check(typeof body?.key==='string' && /^[A-Za-z0-9_-]{8,100}$/.test(body.key),'Supply a unique operation key.');
    const digest=hash(JSON.stringify(body,(_,v)=>!v || typeof v!=='object' || Array.isArray(v)
        ? v : Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]]))));
    const prior=db.prepare('SELECT actor,digest,result FROM lab_gl_commands WHERE key=?').get(body.key);
    if (prior) {
        check(prior.actor===actor.id && prior.digest===digest,'Operation key already used for a different request.',409);
        return JSON.parse(prior.result);
    }
    const result=record(ctx,body);
    db.prepare(`INSERT INTO lab_gl_commands (key,actor,type,recordedAt,digest,result)
        VALUES (?,?,?,?,?,?)`).run(body.key,actor.id,body.type,new Date().toISOString(),digest,JSON.stringify(result));
    return result;
}
