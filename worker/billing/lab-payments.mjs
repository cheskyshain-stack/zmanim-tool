// Demo DB only. The host wraps each action and its nested ledger commands in
// one synchronous transaction. No gateway configuration or payment credentials.
import { createHash, randomUUID } from 'node:crypto';
import { installGateway, guardPayment, gatewayHold } from './lab-gateway.mjs';
import { addDays, occurrence } from './calendar.mjs';
import { allowed, BillingError, check, date, fields, fund, funds, integer, label, money } from './policy.mjs';

const lastFour = {approved:'4242', declined:'0002'};
const staff = ['manager','clerk'];
const hash = value => createHash('sha256').update(value).digest('hex');

export function installPayments(db) {
    installGateway(db);
    db.exec(`CREATE TABLE IF NOT EXISTS lab_cards (
        id INTEGER PRIMARY KEY, householdId INTEGER NOT NULL REFERENCES households,
        profile TEXT NOT NULL CHECK(profile IN ('approved','declined')),
        removed INTEGER NOT NULL DEFAULT 0, UNIQUE(id,householdId)
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS lab_active_card ON lab_cards(householdId,profile) WHERE removed=0;
    CREATE TABLE IF NOT EXISTS lab_payment_plans (
        id INTEGER PRIMARY KEY, householdId INTEGER NOT NULL, cardId INTEGER NOT NULL,
        invoiceId INTEGER, fund TEXT NOT NULL, description TEXT NOT NULL, amount INTEGER NOT NULL,
        frequency TEXT NOT NULL, start TEXT NOT NULL, occurrences INTEGER NOT NULL,
        remaining INTEGER NOT NULL CHECK(remaining>=0), processed INTEGER NOT NULL DEFAULT 0,
        nextDate TEXT, canceled INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY(cardId,householdId) REFERENCES lab_cards(id,householdId),
        FOREIGN KEY(invoiceId,householdId,fund) REFERENCES entries(id,householdId,fund)
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS lab_invoice_plan ON lab_payment_plans(invoiceId)
        WHERE nextDate IS NOT NULL;
    CREATE INDEX IF NOT EXISTS lab_next_payment ON lab_payment_plans(nextDate);
    CREATE TABLE IF NOT EXISTS lab_plan_pauses (
        planId INTEGER PRIMARY KEY REFERENCES lab_payment_plans, held TEXT,
        skipped INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS lab_receipts (
        id INTEGER PRIMARY KEY, householdId INTEGER NOT NULL, cardId INTEGER NOT NULL,
        date TEXT NOT NULL, kind TEXT NOT NULL, fund TEXT NOT NULL, description TEXT NOT NULL,
        amount INTEGER NOT NULL, reference TEXT NOT NULL UNIQUE, invoiceId INTEGER, paymentId INTEGER UNIQUE,
        scheduleId INTEGER REFERENCES lab_payment_plans, slot INTEGER, UNIQUE(scheduleId,slot),
        FOREIGN KEY(cardId,householdId) REFERENCES lab_cards(id,householdId),
        FOREIGN KEY(invoiceId,householdId,fund) REFERENCES entries(id,householdId,fund),
        FOREIGN KEY(paymentId,householdId,fund) REFERENCES entries(id,householdId,fund)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS lab_payment_requests (
        keyHash TEXT PRIMARY KEY, actor TEXT NOT NULL, fingerprint TEXT NOT NULL, result TEXT NOT NULL
    ) STRICT;
    -- End the authorization even if the invoice was paid in the office.
    -- A later reversal or release of a hold does not restore consent.
    CREATE TRIGGER IF NOT EXISTS lab_end_paid_plan AFTER INSERT ON entries
        WHEN NEW.invoiceId IS NOT NULL AND NEW.kind IN ('apply','void','writeOff')
        AND EXISTS(SELECT 1 FROM lab_payment_plans WHERE invoiceId=NEW.invoiceId AND nextDate IS NOT NULL)
        BEGIN
          UPDATE lab_payment_plans SET nextDate=NULL WHERE invoiceId=NEW.invoiceId AND nextDate IS NOT NULL
            AND (SELECT amount FROM entries WHERE id=NEW.invoiceId)=
                (SELECT SUM(CASE WHEN kind='unapply' THEN -amount ELSE amount END)
                   FROM entries WHERE invoiceId=NEW.invoiceId);
        END;
    CREATE TRIGGER IF NOT EXISTS lab_end_held_plan AFTER INSERT ON holds WHEN NEW.active=1
        BEGIN
          UPDATE lab_payment_plans SET nextDate=NULL WHERE invoiceId=NEW.invoiceId AND nextDate IS NOT NULL;
        END;`);
}

const receiptRows = `SELECT r.id,r.householdId,r.cardId,r.date,r.kind,r.fund,r.description,r.amount,
    r.reference,r.invoiceId,r.paymentId,r.scheduleId,c.profile
    FROM lab_receipts r JOIN lab_cards c ON c.id=r.cardId`;
function receipt({profile,...row}) {
    return {...row,last4:lastFour[profile],status:row.paymentId ? 'approved' : 'declined'};
}
export function paymentState({db,actor,today}) {
    allowed(actor,staff);
    const cards = db.prepare('SELECT id,householdId,profile FROM lab_cards WHERE removed=0 ORDER BY id')
        .all().map(c=>({...c,last4:lastFour[c.profile]}));
    const schedules = db.prepare(`SELECT p.*,h.held,COALESCE(h.skipped,0) AS skipped
        FROM lab_payment_plans p LEFT JOIN lab_plan_pauses h ON p.id=h.planId ORDER BY p.id DESC`).all()
        .map(p=>({...p,canceled:Boolean(p.canceled),kind:p.invoiceId ? 'invoice':'donation'}));
    const receipts = db.prepare(receiptRows+' ORDER BY r.date DESC,r.id DESC').all().map(receipt);
    // A matched import refers to an existing ledger posting. Display it once
    // without copying it into lab_receipts or exposing the gateway queue.
    const external=db.prepare(`SELECT 'G'||e.id AS id,e.householdId,p.date,s.fund,s.amount,
        e.invoiceId,e.paymentId,e.kind,s.reference,i.description,s.day AS gatewayDate,
        (SELECT SUM(amount) FROM entries WHERE receiptId=p.id AND kind IN ('refund','return','voidPayment')) AS reversed
        FROM lab_gateway_events e JOIN lab_gateway_source s ON s.id=e.id
        JOIN entries p ON p.id=e.paymentId LEFT JOIN entries i ON i.id=e.invoiceId
        WHERE e.status='posted' ORDER BY e.id DESC`).all();
    for(const row of external) receipts.push({...row,external:true,status:'approved',
        kind:row.kind==='gift'?'donation':row.kind,description:row.description||'Gateway payment'});
    return {today,funds,cards,schedules,receipts};
}

function cardFor(db,householdId,id) {
    const card = db.prepare('SELECT profile FROM lab_cards WHERE id=? AND householdId=? AND removed=0')
        .get(integer(id),householdId);
    check(card,'Choose an active test card for this household.',409);
    return card;
}
function invoiceFor(ctx,householdId,invoiceId) {
    const invoice = ctx.ledger.statement(ctx.actor,householdId).invoices.find(i=>i.id===invoiceId);
    check(invoice,'Choose an invoice for this household.',404);
    check(invoice.open>0 && !invoice.held,'This invoice is settled or on hold. Review the balance.',409);
    return invoice;
}

// A decline produces a test attempt only. An approved donation opens and
// settles its own invoice. No payment can spill onto another invoice.
function charge(ctx,source,day,slot=null) {
    const {db,actor,ledger} = ctx;
    const {householdId,cardId,fund,description,amount} = source;
    const card = cardFor(db,householdId,cardId);
    // Keep numeric UUID chunks apart for the ledger's account-number filter.
    const reference = 'DEMO-'+randomUUID().replaceAll('-','_');
    const kind = source.invoiceId ? 'invoice' : 'donation';
    let invoiceId = source.invoiceId, paymentId = null;
    if (card.profile==='approved') {
        const line = {householdId,fund,amount,date:day};
        if (!invoiceId) invoiceId = ledger.command(actor,{...line,type:'invoice',key:reference+'-bill',
            description,due:day}).id;
        paymentId = ledger.command(actor,{...line,type:'payment',key:reference+'-pay',
            method:'transfer',reference,allocations:[{invoiceId,amount}]}).id;
    }
    const id = db.prepare(`INSERT INTO lab_receipts
        (householdId,cardId,date,kind,fund,description,amount,reference,invoiceId,paymentId,scheduleId,slot)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(householdId,cardId,day,kind,fund,description,amount,
            reference,invoiceId,paymentId,slot===null?null:source.id,slot).lastInsertRowid;
    return receipt(db.prepare(receiptRows+' WHERE r.id=?').get(id));
}

function installment(ctx,plan) {
    const {id,processed,householdId,invoiceId,nextDate} = plan;
    const due = invoiceId ? invoiceFor(ctx,householdId,invoiceId).open : null;
    // Reopening a past payment can increase the invoice balance, but never
    // increases the authorized total shown when this plan was confirmed.
    const amount = Math.min(plan.amount,plan.remaining,due ?? plan.amount);
    const result = charge(ctx,{...plan,amount},nextDate,processed);
    const paid = result.status==='approved' && amount===due;
    const remaining = plan.remaining-(result.status==='approved' ? amount : 0);
    const following = !paid && remaining && processed+1<plan.occurrences
        ? occurrence(plan.start,plan.frequency,processed+1) : null;
    ctx.db.prepare('UPDATE lab_payment_plans SET processed=?,nextDate=?,remaining=? WHERE id=?')
        .run(processed+1,following,remaining,id);
    return result;
}

// The simulator advances one civil day at a time. An unresolved approval
// blocks collection without freeing the invoice for a second schedule.
export function runPayments(ctx) {
    allowed(ctx.actor,staff);
    const counts = {approved:0,declined:0};
    const due = ctx.db.prepare('SELECT * FROM lab_payment_plans WHERE nextDate=? ORDER BY id').all(date(ctx.today));
    for (const plan of due) {
        if (ctx.db.prepare('SELECT 1 FROM lab_plan_pauses WHERE planId=? AND held IS NOT NULL').get(plan.id)) continue;
        if (gatewayHold(ctx,plan)) {
            ctx.db.prepare(`INSERT INTO lab_plan_pauses(planId,held) VALUES(?,?)
                ON CONFLICT(planId) DO UPDATE SET held=excluded.held`).run(plan.id,ctx.today);
            counts.held=(counts.held||0)+1;
        } else counts[installment(ctx,plan).status]++;
    }
    return counts;
}

function schedule(ctx,source,body) {
    const {db,today} = ctx;
    const {householdId,cardId,fund,description,amount,invoiceId} = source;
    const {frequency,start,occurrences} = body;
    check(date(start)>=today,'Choose today or a later start date.');
    integer(occurrences,600,'number of payments');
    const end = occurrence(start,frequency,occurrences-1);
    const existing = db.prepare(`SELECT * FROM lab_payment_plans
        WHERE householdId=? AND nextDate IS NOT NULL AND invoiceId IS ?`).all(householdId,invoiceId);
    const overlaps = existing.some(p=>invoiceId || (p.fund===fund && p.description.toLowerCase()===description.toLowerCase()
        && p.amount===amount && p.nextDate<=end && start<=occurrence(p.start,p.frequency,p.occurrences-1)));
    check(!overlaps,'A matching payment plan is active. Review or cancel it first.',409);
    const remaining = Math.min(amount*occurrences,source.open ?? amount*occurrences);
    const scheduleId = db.prepare(`INSERT INTO lab_payment_plans
        (householdId,cardId,fund,description,amount,invoiceId,frequency,start,occurrences,nextDate,remaining)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(householdId,cardId,fund,description,amount,invoiceId,
            frequency,start,occurrences,start,remaining).lastInsertRowid;
    const plan = db.prepare('SELECT * FROM lab_payment_plans WHERE id=?').get(scheduleId);
    return {scheduleId,receipt:start===today ? installment(ctx,plan) : null};
}

function action(ctx,body) {
    const {db,today} = ctx;
    const {type,householdId,cardId,scheduleId,profile} = body;
    const base = ['type','key','householdId'];
    check(db.prepare('SELECT 1 FROM households WHERE id=?').get(integer(householdId)),'Household not found.',404);
    if (type==='saveCard') {
        fields(body,[...base,'profile']);
        check(profile==='approved' || profile==='declined','Choose an approved or declined demo profile.');
        check(!db.prepare('SELECT 1 FROM lab_cards WHERE householdId=? AND profile=? AND removed=0')
            .get(householdId,profile),'This test card is already saved.',409);
        return {cardId:db.prepare('INSERT INTO lab_cards (householdId,profile) VALUES (?,?)')
            .run(householdId,profile).lastInsertRowid};
    }
    if (type==='resume') {
        fields(body,[...base,'scheduleId','expectedHeld','asOf']);
        check(ctx.accounting===true,'Accounting access required.',403);
        const p=db.prepare(`SELECT p.*,h.held FROM lab_payment_plans p JOIN lab_plan_pauses h ON h.planId=p.id
            WHERE p.id=? AND p.householdId=? AND p.nextDate IS NOT NULL AND h.held IS NOT NULL`)
            .get(integer(scheduleId),householdId);
        check(p && p.held===body.expectedHeld && body.asOf===today,'The plan changed. Refresh it before continuing.',409);
        check(!gatewayHold(ctx,p),'Resolve the gateway activity before resuming this plan.',409);
        // Resume only the original future installments. Never catch up old charges.
        let i=p.processed, next=null;
        for(;i<p.occurrences;i++){
            const day=occurrence(p.start,p.frequency,i);
            if(day>today){next=day;break;}
        }
        const skipped=i-p.processed;
        db.prepare('UPDATE lab_payment_plans SET processed=?,nextDate=? WHERE id=?').run(i,next,p.id);
        db.prepare('UPDATE lab_plan_pauses SET held=NULL,skipped=skipped+? WHERE planId=?').run(skipped,p.id);
        return {scheduleId:p.id,next,skipped};
    }
    if (type==='cancel') {
        fields(body,[...base,'scheduleId']);
        check(db.prepare('SELECT 1 FROM lab_payment_plans WHERE id=? AND householdId=? AND nextDate IS NOT NULL')
            .get(integer(scheduleId),householdId),'Choose an active payment plan for this household.',409);
        db.prepare('UPDATE lab_payment_plans SET canceled=1,nextDate=NULL WHERE id=?').run(scheduleId);
        return {scheduleId};
    }
    cardFor(db,householdId,cardId);
    if (type==='removeCard') {
        fields(body,[...base,'cardId']);
        check(!db.prepare('SELECT 1 FROM lab_payment_plans WHERE cardId=? AND nextDate IS NOT NULL').get(cardId),
            'Cancel active plans before removing this test card.',409);
        db.prepare('UPDATE lab_cards SET removed=1 WHERE id=?').run(cardId);
        return {cardId};
    }
    check(['schedule','pay','donate'].includes(type),'Unknown test payment action.');
    const recurring = type==='schedule';
    const collecting = type==='pay' || (recurring && Object.hasOwn(body,'invoiceId'));
    fields(body,[...base,'cardId','amount',...(collecting ? ['invoiceId'] : ['fund','description']),
        ...(recurring ? ['frequency','start','occurrences'] : []),
        ...(recurring && collecting ? ['expectedOpen'] : [])]);
    const source = {householdId,cardId,amount:money(body.amount),invoiceId:null};
    if (collecting) {
        const inv = invoiceFor(ctx,householdId,integer(body.invoiceId));
        if (Object.hasOwn(body,'expectedOpen')) {
            check(body.expectedOpen===inv.open,'The invoice balance changed. Review the payment plan again.',409);
        }
        check(source.amount<=inv.open,'Amount exceeds the open balance. Refresh the invoice.',409);
        Object.assign(source,{invoiceId:inv.id,fund:inv.fund,description:inv.description,open:inv.open});
    } else {
        const description = label(body.description);
        check(description.replace(/\P{Nd}/gu,'').length<13,'Keep payment details out of the description.');
        Object.assign(source,{fund:fund(body.fund),description});
    }
    guardPayment(ctx,source,recurring);
    if (recurring) return schedule(ctx,source,body);
    return {receipt:charge(ctx,source,today)};
}

export function paymentAction(ctx,body) {
    allowed(ctx.actor,staff);
    if(body?.type==='resume')check(ctx.accounting===true,'Accounting access required.',403);
    check(typeof body?.key==='string' && /^[a-zA-Z0-9_-]{8,100}$/.test(body.key),'Use a unique payment request key.');
    const key = hash(body.key);
    // Requests are flat and strictly whitelisted. Keep no untrusted raw payload.
    const fingerprint = hash(JSON.stringify(Object.keys(body).sort().map(k=>[k,body[k]])));
    const prior = ctx.db.prepare('SELECT * FROM lab_payment_requests WHERE keyHash=?').get(key);
    if (prior) {
        check(prior.actor===ctx.actor.id && prior.fingerprint===fingerprint,'Payment request key already used.',409);
        return JSON.parse(prior.result);
    }
    let result;
    try { result=action(ctx,body); }
    catch (error) {
        if (error instanceof RangeError) throw new BillingError(error.message);
        throw error;
    }
    ctx.db.prepare('INSERT INTO lab_payment_requests (keyHash,actor,fingerprint,result) VALUES (?,?,?,?)')
        .run(key,ctx.actor.id,fingerprint,JSON.stringify(result));
    return result;
}

export function seedPayments(ctx) {
    const people = ctx.db.prepare('SELECT id FROM households ORDER BY id LIMIT 3').all();
    const closed = ctx.db.prepare('SELECT MAX(through) AS day FROM periods').get().day;
    for (const [i,{id:householdId}] of people.entries()) {
        const key = 'demo-seed-card-'+householdId;
        const {cardId} = paymentAction(ctx,{type:'saveCard',profile:'approved',householdId,key});
        if (!i) paymentAction(ctx,{type:'saveCard',profile:'declined',householdId,key:key+'-decline'});
        if (i>1) continue;
        const day = addDays(ctx.today,i ? -3 : -8);
        if (!closed || day>closed) paymentAction({...ctx,today:day},{type:'donate',key:key+'-donate',
            householdId,cardId,fund:i?'neileich':'bais',description:'Sample donation',amount:i?1800:3600});
    }
}
