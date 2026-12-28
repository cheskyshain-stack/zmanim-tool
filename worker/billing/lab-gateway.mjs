// Fictional gateway ledger. The router supplies a verified actor and wraps the
// event, its accounting commands, the replay key and the audit in one transaction.
// Source rows model provider history. Importing never initiates a new charge.
import {createHash,randomUUID} from 'node:crypto';
import {allowed,check,date,fields,fund,funds,integer,money} from './policy.mjs';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const merchantFor = id => 'SIM-' + fund(id).toUpperCase();
const ref = row => 'GW-' + row.merchant + '-' + row.reference;
// These aliases exist only in the simulator. A real adapter must resolve
// verified, merchant-scoped vault records and keep opaque secrets server-side.
const customerRef=(merchant,id)=>merchant+'-C'+id;
const methodRef=(merchant,id)=>merchant+'-M'+id;
function accountant(ctx) {
    allowed(ctx.actor,['manager','clerk']);
    check(ctx.accounting===true,'Accounting access required.',403);
}

export function installGateway(db) {
    db.exec(`CREATE TABLE IF NOT EXISTS lab_gateway_watch (
        id INTEGER PRIMARY KEY, householdId INTEGER NOT NULL REFERENCES households,
        fund TEXT NOT NULL, started TEXT NOT NULL, ended TEXT
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS lab_gateway_active ON lab_gateway_watch(householdId,fund) WHERE ended IS NULL;
    CREATE TABLE IF NOT EXISTS lab_gateway_source (
        id INTEGER PRIMARY KEY, merchant TEXT NOT NULL, reference TEXT NOT NULL,
        origin TEXT NOT NULL, fund TEXT NOT NULL, amount INTEGER NOT NULL, day TEXT NOT NULL,
        result TEXT NOT NULL, householdId INTEGER REFERENCES households, cardId INTEGER,
        invoiceId INTEGER, watchId INTEGER REFERENCES lab_gateway_watch,
        fingerprint TEXT NOT NULL, UNIQUE(merchant,reference),
        FOREIGN KEY(cardId,householdId) REFERENCES lab_cards(id,householdId),
        FOREIGN KEY(invoiceId,householdId,fund) REFERENCES entries(id,householdId,fund)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS lab_gateway_household ON lab_gateway_source(householdId,fund);
    CREATE TABLE IF NOT EXISTS lab_gateway_events (
        id INTEGER PRIMARY KEY REFERENCES lab_gateway_source, status TEXT NOT NULL,
        householdId INTEGER REFERENCES households, invoiceId INTEGER REFERENCES entries,
        paymentId INTEGER UNIQUE REFERENCES entries, postedDay TEXT, kind TEXT,
        reviewedBy TEXT, importedDay TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS lab_gateway_requests (
        token TEXT PRIMARY KEY, actor TEXT NOT NULL, fingerprint TEXT NOT NULL, result TEXT NOT NULL
    ) STRICT;`);
}

function member(db,id) {
    check(db.prepare('SELECT 1 FROM households WHERE id=?').get(integer(id)),'Household not found.',404);
    return id;
}
function watch(db,householdId,fund) {
    return db.prepare('SELECT id FROM lab_gateway_watch WHERE householdId=? AND fund=? AND ended IS NULL')
        .get(householdId,fund);
}
function localPlan(db,householdId,fund) {
    return db.prepare('SELECT 1 FROM lab_payment_plans WHERE householdId=? AND fund=? AND nextDate IS NOT NULL')
        .get(householdId,fund);
}

// Do not infer a customer's identity from a name, amount, email, or last four.
// Until an approval is resolved, avoid collecting the same obligation locally.
export function gatewayHold({db},{householdId,fund,invoiceId=null}) {
    return Boolean(watch(db,householdId,fund) || db.prepare(`SELECT 1 FROM lab_gateway_source s
        LEFT JOIN lab_gateway_events e ON e.id=s.id
        WHERE s.householdId=? AND s.fund=? AND (s.result='approved' OR e.status='unknown')
        AND (s.invoiceId IS NULL OR s.invoiceId=?)
        AND (e.status IS NULL OR e.status IN ('unknown','review')) LIMIT 1`)
        .get(householdId,fund,invoiceId));
}
export function guardPayment(ctx,source,recurring=false) {
    const tracked=watch(ctx.db,source.householdId,source.fund);
    check(!tracked,
        'An external schedule is tracked for this household and fund. Check Gateway activity first.',409);
    check(!gatewayHold(ctx,source),
        'A gateway payment is pending review. Check Gateway activity before paying again.',409);
}

const activity = `SELECT s.id,s.day,s.merchant,s.reference,s.fund,s.amount,s.origin,s.cardId,s.watchId,
    COALESCE(e.status,'waiting') AS status,e.paymentId,e.postedDay,e.importedDay,e.kind,
    COALESCE(e.householdId,s.householdId) AS householdId,CASE WHEN e.status='posted' THEN e.invoiceId ELSE s.invoiceId END AS invoiceId,
    COALESCE((SELECT SUM(amount) FROM entries WHERE receiptId=e.paymentId
        AND kind IN ('refund','return','voidPayment')),0) AS reversed,
    (SELECT kind FROM entries WHERE receiptId=e.paymentId AND kind IN ('refund','return','voidPayment')
        ORDER BY id DESC LIMIT 1) AS correction
    FROM lab_gateway_source s LEFT JOIN lab_gateway_events e ON e.id=s.id`;
export function gatewayState(ctx) {
    accountant(ctx);
    const {db,today}=ctx;
    const events=db.prepare(activity+' ORDER BY s.id DESC').all().map(row=>({
        ...row,ledgerRef:ref(row),
        customer:row.householdId?customerRef(row.merchant,row.householdId):null,
        method:row.cardId?methodRef(row.merchant,row.cardId):null,
        candidates:row.status==='review'?candidates(db,row):[]
    }));
    const merchants=funds.map(f=>{
        const rows=events.filter(r=>r.fund===f.id);
        return {...f,merchant:merchantFor(f.id),count:rows.length,
            net:rows.reduce((n,r)=>n+(r.status==='posted'?r.amount-r.reversed:0),0)};
    });
    return {
        today,merchants,events,
        watches:db.prepare('SELECT * FROM lab_gateway_watch WHERE ended IS NULL ORDER BY id').all(),
        cards:db.prepare('SELECT id,householdId,profile FROM lab_cards WHERE removed=0 ORDER BY householdId,id')
            .all().map(({id,householdId,profile})=>({id,householdId,last4:profile==='approved'?'4242':'0002',profile,
                aliases:merchants.map(({merchant})=>({merchant,customer:customerRef(merchant,householdId),method:methodRef(merchant,id)}))}))
    };
}

// Full history replay handles missed notifications, late arrivals and lost
// responses. The original provider date survives a later accounting close.
export function runGatewaySync({db,today}) {
    const counts={imported:0,recovered:0,duplicates:0};
    for(const row of db.prepare(`SELECT s.id,s.result,e.status FROM lab_gateway_source s
        LEFT JOIN lab_gateway_events e ON s.id=e.id ORDER BY s.id`).all()){
        const status=row.result==='approved'?'review':row.result;
        if(!row.status){
            db.prepare('INSERT INTO lab_gateway_events(id,status,importedDay) VALUES (?,?,?)').run(row.id,status,today);
            counts.imported++;
        }else if(row.status==='unknown'){
            db.prepare('UPDATE lab_gateway_events SET status=? WHERE id=?').run(status,row.id);
            counts.recovered++;
        }else counts.duplicates++;
    }
    return counts;
}

function invoice(ctx,householdId,invoiceId,target,amount) {
    const row=ctx.ledger.statement(ctx.actor,householdId).invoices.find(i=>i.id===integer(invoiceId));
    check(row && row.fund===target,'Choose an invoice for this household and fund.');
    check(!row.held && row.open>=amount,'Review this invoice. It is held or has less left to pay.',409);
    return row.id;
}
function simulate(ctx,b) {
    const {db,today}=ctx;
    const {origin,reference,scenario}=b;
    const vault=origin==='vault',recurring=origin==='recurring';
    check(vault || recurring || origin==='direct','Choose a test transaction source.');
    fields(b,['type','key','origin','reference','scenario','fund','amount',
        ...(recurring?['watchId']:['householdId','invoiceId']),...(vault?['consent','cardId','customer','method']:['day'])]);
    check(typeof reference==='string' && /^TEST-[A-Z0-9]{4,10}$/.test(reference),'Use a reference such as TEST-AB12.');
    const merchant=merchantFor(b.fund);
    // A second delivery of a provider identifier must agree on every detail.
    const fingerprint=digest(Object.keys(b).sort().filter(k=>k!=='key').map(k=>[k,b[k]]));
    const existing=db.prepare('SELECT id,fingerprint FROM lab_gateway_source WHERE merchant=? AND reference=?')
        .get(merchant,reference);
    if(existing){
        check(existing.fingerprint===fingerprint,'This reference has conflicting details. Review the original payment.',409);
        return {id:existing.id,duplicate:true};
    }
    const day=vault?today:date(b.day);
    check(day<=today,'Use a gateway date through the current demo date.');
    const amount=money(b.amount);
    let householdId=null,invoiceId=null,watchId=null,cardId=null;
    let result=scenario;
    if(recurring){
        const record=db.prepare('SELECT * FROM lab_gateway_watch WHERE id=? AND ended IS NULL').get(integer(b.watchId));
        check(record && record.fund===b.fund && record.started<=day,'Choose an active external schedule for this fund and date.',409);
        householdId=record.householdId;
        watchId=record.id;
    }else if(b.householdId!==undefined){
        householdId=member(db,b.householdId);
        if(b.invoiceId!==undefined) invoiceId=invoice(ctx,householdId,b.invoiceId,b.fund,amount);
    }else check(b.invoiceId===undefined,'Select the correct household for this invoice.');
    if(vault){
        check(b.consent===true,'Confirm permission for this simulated payment.');
        check(['normal','timeout','expired'].includes(scenario),'Choose a saved profile scenario.');
        const card=db.prepare('SELECT * FROM lab_cards WHERE id=? AND householdId=? AND removed=0')
            .get(integer(b.cardId),integer(householdId));
        check(card,'Choose an active saved test profile for this household.');
        check(b.customer===customerRef(merchant,householdId) && b.method===methodRef(merchant,card.id),
            'Choose a matching customer and card for this test merchant.',409);
        check(!localPlan(db,householdId,b.fund) && !gatewayHold(ctx,{householdId,fund:b.fund,invoiceId}),
            'Review existing plans and pending payments before starting another test payment.',409);
        cardId=card.id;
        result=scenario==='expired'?'expired':card.profile;
    }else check(['approved','declined','expired'].includes(scenario),'Choose an external test result.');
    const id=db.prepare(`INSERT INTO lab_gateway_source
        (merchant,reference,origin,fund,amount,day,result,householdId,cardId,invoiceId,watchId,fingerprint)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(merchant,reference,origin,b.fund,amount,day,result,householdId,
            cardId,invoiceId,watchId,fingerprint).lastInsertRowid;
    // A saved-profile test happens inside the office. If the response is lost,
    // block a retry and look up the original transaction on the next sync.
    if(vault){
        const status=scenario==='timeout'?'unknown':result==='approved'?'review':result;
        db.prepare('INSERT INTO lab_gateway_events(id,status,importedDay) VALUES (?,?,?)').run(id,status,today);
        // If a manual receipt already exists, keep both records intact for review.
        if(status==='review' && !candidates(db,{householdId,fund:b.fund,amount,day,merchant,reference}).length)
            return match(ctx,{id,householdId,invoiceId,kind:invoiceId?'invoice':'gift'});
        return {id,status};
    }
    return {id,status:'waiting'};
}

// Once a provider reference is recorded, entering only its raw ID manually
// must not credit the same fund again. Existing keys still reach normal replay.
export function guardManualGateway({db},body) {
    // A gift uses an automatically generated invoice. Only Gateway activity
    // can reverse the receipt and the related gift income together. Protect
    // any allowance created for a partial refund in the same way.
    if(['unapply','refund','return','voidPayment','cancelCredit'].includes(body?.type)){
        const receiptId=integer(body.receiptId);
        const linked=db.prepare(`SELECT 1 FROM lab_gateway_events g
            WHERE g.kind='gift' AND g.status='posted' AND
                (g.paymentId=? OR EXISTS(SELECT 1 FROM entries a
                    WHERE a.invoiceId=g.invoiceId AND a.receiptId=? AND a.kind='apply')) LIMIT 1`)
            .get(receiptId,receiptId);
        check(!linked,'Use Gateway activity → Adjust for this gift. Its payment and donation must be corrected together.',409);
        return;
    }
    if(!['payment','split'].includes(body?.type) || body.method!=='transfer'
        || typeof body.reference!=='string' || typeof body.key!=='string')return;
    const reference=body.reference.trim().toUpperCase();
    if(!reference.startsWith('TEST-') && !reference.startsWith('GW-'))return;
    if(db.prepare('SELECT 1 FROM commands WHERE key=?').get(body.key))return;
    const targets=body.type==='payment'?[body.fund]:
        (Array.isArray(body.parts)?body.parts.map(item=>item?.fund):[]);
    const prior=db.prepare(`SELECT s.fund FROM lab_gateway_source s LEFT JOIN lab_gateway_events e ON e.id=s.id
        WHERE (s.result='approved' OR e.status='unknown') AND (s.reference=? OR 'GW-'||s.merchant||'-'||s.reference=?)`)
        .all(reference,reference);
    check(!prior.some(p=>targets.includes(p.fund)),'This gateway transfer was already recorded. Check Gateway activity.',409);
}

function candidates(db,row) {
    // A payer may have reported a transfer before the feed caught up. Link
    // only an unambiguous, previously recorded manual receipt after review.
    return db.prepare(`SELECT p.id,p.householdId,p.date FROM entries p
        WHERE p.kind='payment' AND p.method='transfer' AND p.fund=? AND p.amount=?
        AND (p.date=? OR upper(p.reference) IN (?,?))
        AND (? IS NULL OR p.householdId=?)
        AND NOT EXISTS (SELECT 1 FROM entries n WHERE n.commandKey=p.commandKey AND n.kind='payment' AND n.id<>p.id)
        AND NOT EXISTS (SELECT 1 FROM lab_gateway_events g WHERE g.paymentId=p.id)
        AND NOT EXISTS (SELECT 1 FROM lab_receipts r WHERE r.paymentId=p.id)
        AND NOT EXISTS (SELECT 1 FROM entries n WHERE n.receiptId=p.id AND n.kind IN ('refund','return','voidPayment'))
        ORDER BY p.id`).all(row.fund,row.amount,row.day,ref(row),row.reference,row.householdId,row.householdId);
}
function match(ctx,b) {
    const {db,actor,today,ledger}=ctx;
    const row=db.prepare(activity+' WHERE s.id=?').get(integer(b.id));
    check(row?.status==='review','Refresh the gateway list. Only confirmed approvals can be matched once.',409);
    const householdId=member(db,b.householdId);
    check(!row.householdId || row.householdId===householdId,'This payment belongs to another household.',409);
    const {kind}=b;
    check(['invoice','gift','existing','unapplied'].includes(kind),'Choose where to record the payment.');
    check(!row.invoiceId || (kind==='invoice' && b.invoiceId===row.invoiceId) || kind==='existing' || kind==='unapplied',
        'Use the original invoice or leave this payment unapplied.');
    check(row.origin!=='vault' || row.invoiceId || ['gift','existing'].includes(kind),'Review the saved profile gift.');
    const previous=candidates(db,row).filter(p=>p.householdId===householdId);
    const {fund,amount,id}=row;
    const line={householdId,fund,amount,date:today};
    const key='gateway_'+randomUUID();
    let paymentId,invoiceId=null;
    if(kind==='existing'){
        check(previous.some(p=>p.id===integer(b.paymentId)),'Choose a matching manual transfer and check its allocation.',409);
        paymentId=b.paymentId;
    }else{
        check(!previous.length || b.distinct===true,'A manual transfer may already match. Link it or confirm a distinct transaction.',409);
        check(!db.prepare(`SELECT 1 FROM entries p WHERE p.kind='payment' AND p.method='transfer'
            AND p.fund=? AND upper(p.reference) IN (?,?)
            AND NOT EXISTS (SELECT 1 FROM entries v WHERE v.receiptId=p.id AND v.kind='voidPayment')`).get(fund,ref(row),row.reference),
            'The gateway reference is already on a receipt. Review that transfer before posting.',409);
        if(kind==='invoice')invoiceId=invoice(ctx,householdId,b.invoiceId,fund,amount);
        if(kind==='gift')invoiceId=ledger.command(actor,{type:'invoice',key:key+'_gift',...line,
            description:'Gateway donation',due:today}).id;
        paymentId=ledger.command(actor,{type:'payment',key,...line,method:'transfer',reference:ref(row),
            allocations:invoiceId?[{invoiceId,amount}]:[]}).id;
    }
    db.prepare(`UPDATE lab_gateway_events SET status='posted',householdId=?,invoiceId=?,paymentId=?,
        postedDay=?,kind=?,reviewedBy=? WHERE id=?`).run(householdId,invoiceId,paymentId,today,kind,actor.id,id);
    return {id,paymentId,status:'posted',invoiceId,kind};
}

function adjust(ctx,b) {
    const {db,actor,today,ledger}=ctx;
    allowed(actor,['manager']);
    const row=db.prepare(activity+' WHERE s.id=?').get(integer(b.id));
    check(row?.status==='posted' && row.kind!=='existing','Choose a gateway receipt. Correct linked manual receipts in the account.');
    const {paymentId:receiptId,invoiceId,id}=row;
    const remaining=row.amount-row.reversed;
    check(remaining>0 && remaining===b.expected,'The receipt changed. Review the remaining amount.',409);
    const amount=money(b.amount);
    check(amount<=remaining,'The amount exceeds the remaining payment.');
    const reason='Gateway '+({refund:'refund',return:'chargeback',voidPayment:'void'})[b.type]+' '+ref(row);
    const prefix='gw_adjust_'+randomUUID();
    const post=(type,body)=>ledger.command(actor,{type,key:prefix+'_'+type,date:today,reason,...body});
    if(b.type==='refund'){
        if(invoiceId)post('unapply',{receiptId,invoiceId,amount});
        post('refund',{receiptId,amount});
    }else{
        check(!row.reversed && amount===row.amount,'Chargebacks and voids must apply to the entire original payment.');
        post(b.type,{receiptId});
    }
    // A refunded gift must not become an amount the family owes. Reverse
    // the matching gift invoice or apply a matching allowance for a partial.
    if(row.kind==='gift'){
        if(amount===row.amount)post('void',{invoiceId});
        else ledger.command(actor,{type:'credit',key:prefix+'_offset',householdId:row.householdId,
            date:today,fund:row.fund,description:reason,amount,allocations:[{invoiceId,amount}]});
    }
    return {id,amount,remaining:remaining-amount,status:b.type};
}

function action(ctx,b) {
    const {today,db}=ctx;
    const base=['type','key'];
    switch(b.type){
        case 'sync':
            fields(b,base);
            return runGatewaySync(ctx);
        case 'watch': {
            fields(b,[...base,'householdId','fund']);
            const hh=member(db,b.householdId),target=fund(b.fund);
            check(!watch(db,hh,target),'Already tracking this external schedule.',409);
            check(!localPlan(db,hh,target),'Resolve the existing local plan in Payments before tracking an external schedule.',409);
            const id=db.prepare('INSERT INTO lab_gateway_watch(householdId,fund,started) VALUES (?,?,?)')
                .run(hh,target,today).lastInsertRowid;
            return {id,status:'tracking'};
        }
        case 'release':
            fields(b,[...base,'id','confirmed']);
            check(b.confirmed===true,'Confirm the external schedule was ended.');
            check(db.prepare('SELECT id FROM lab_gateway_watch WHERE id=? AND ended IS NULL').get(integer(b.id)),
                'Review the current external schedules.',409);
            db.prepare('UPDATE lab_gateway_watch SET ended=? WHERE id=?').run(today,b.id);
            return {id:b.id,status:'released'};
        case 'simulate':
            return simulate(ctx,b);
        case 'match':
            fields(b,[...base,'id','householdId','kind','invoiceId','paymentId','distinct']);
            return match(ctx,b);
        case 'refund':
        case 'return':
        case 'voidPayment':
            fields(b,[...base,'id','amount','expected']);
            return adjust(ctx,b);
        default:
            check(false,'Choose a gateway action.');
    }
}
export function gatewayAction(ctx,body) {
    accountant(ctx);
    check(typeof body?.key==='string' && /^[a-zA-Z0-9_-]{8,100}$/.test(body.key),'Use a unique gateway operation key.');
    const token=digest(body.key),fingerprint=digest(Object.keys(body).sort().map(k=>[k,body[k]]));
    const prior=ctx.db.prepare('SELECT * FROM lab_gateway_requests WHERE token=?').get(token);
    if(prior){
        check(prior.actor===ctx.actor.id && prior.fingerprint===fingerprint,'This gateway request key is already in use.',409);
        return JSON.parse(prior.result);
    }
    const result=action(ctx,body);
    ctx.db.prepare('INSERT INTO lab_gateway_requests(token,actor,fingerprint,result) VALUES (?,?,?,?)')
        .run(token,ctx.actor.id,fingerprint,JSON.stringify(result));
    return result;
}
