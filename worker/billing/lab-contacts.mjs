// Simulator only. A notice is a row of text in this lab's SQLite database.
// There is deliberately no delivery client, transport hook or payment link.
import { createHash } from 'node:crypto';
import { addDays } from './calendar.mjs';
import { allowed, check, fields, flag, funds, integer, label } from './policy.mjs';
import { summarize } from './reports.mjs';

const kinds = ['invoice', 'due', 'quarterly'];
const channels = ['email', 'sms'];
const recipientFields = ['name','relationship','phone','email'];
const staff = actor => allowed(actor, ['manager','clerk']);
const empty = {address:'',phone:'',email:'',sms:'',emailOptIn:false,smsOptIn:false,hold:false,relatives:[]};
const money = new Intl.NumberFormat('en-US', {style:'currency',currency:'USD'});
const usd = cents => money.format(cents/100);
const fundName = Object.fromEntries(funds.map(f=>[f.id,f.name]));

export function installContacts(db) {
    db.exec(`CREATE TABLE IF NOT EXISTS lab_profiles (
        householdId INTEGER PRIMARY KEY REFERENCES households, version INTEGER NOT NULL, data TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS lab_notice_settings (
        id INTEGER PRIMARY KEY CHECK(id=1), invoice INTEGER NOT NULL, due INTEGER NOT NULL, quarterly INTEGER NOT NULL
    ) STRICT;
    INSERT OR IGNORE INTO lab_notice_settings VALUES(1,1,1,1);
    CREATE TABLE IF NOT EXISTS lab_notices (
        id INTEGER PRIMARY KEY, event TEXT NOT NULL UNIQUE, householdId INTEGER NOT NULL REFERENCES households,
        name TEXT NOT NULL, kind TEXT NOT NULL, channel TEXT NOT NULL, recipient TEXT NOT NULL,
        subject TEXT NOT NULL, body TEXT NOT NULL, date TEXT NOT NULL, source TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS lab_bill_due ON entries(due) WHERE kind='invoice';`);
}

function allProfiles(db) {
    const rows = db.prepare(`SELECT h.id, h.name, p.version, p.data FROM households h
        LEFT JOIN lab_profiles p ON p.householdId=h.id ORDER BY h.name COLLATE NOCASE,h.id`).all();
    return rows.map(({id,name,version,data})=>({name,profile:{
        householdId:id,version:version ?? 0,...(data ? JSON.parse(data) : {...empty,relatives:[]}),
    }}));
}

export function profiles({db,actor}) {
    staff(actor);
    return Object.fromEntries(allProfiles(db).map(({profile:p})=>[p.householdId,p]));
}

const insertProfile = db => db.prepare(`INSERT INTO lab_profiles(householdId,version,data)
    VALUES(?,1,?) ON CONFLICT(householdId) DO UPDATE SET data=excluded.data,version=version+1`);

export function seedContacts({db,actor}) {
    staff(actor);
    const insert = insertProfile(db);
    const streets = ['Lantern Lane','Orchard Path','Meadow Court','Brookfield Way'];
    const areas = [732,848,201,609,973,908,551,862,856,640];
    const phone = i => '('+areas[Math.floor(i/100)%areas.length]+') 555-01'+String(i%100).padStart(2,'0');
    for (const {name,profile} of allProfiles(db)) {
        if (profile.version) continue;
        const id=profile.householdId;
        const relatives=id%4===1 ? [{
            name:'Miriam '+name.split(',')[0].slice(0,60),relationship:'Sister',
            email:'relative'+id+'@example.test',phone:phone(800+Math.floor(id/4)),
        }] : [];
        insert.run(id,JSON.stringify({
            address:(1+Math.floor((id-1)/streets.length))+' '+streets[(id-1)%streets.length]+', Example Township, NJ',
            phone:phone(id-1),email:'family'+id+'@example.test',emailOptIn:id%13!==0,
            sms:phone(399+id),smsOptIn:id%3===1,hold:false,relatives,
        }));
    }
}

function optional(value,max,title) {
    return value===undefined || value==='' ? '' : label(value,max,title);
}
function phone(value) {
    const number=optional(value,24,'demo phone number');
    check(!number || /^(?:\+?1[ .-]?)?(?:\([2-9]\d\d\)|[2-9]\d\d)[ .-]?555[ .-]?01\d\d$/.test(number),
        'Use a fictional phone number like (732) 555-0101.');
    return number;
}
function email(value) {
    const address=optional(value,100,'demo email');
    check(!address || /^[a-z0-9][a-z0-9._+-]*@example\.test$/i.test(address),
        'Use an address ending in @example.test.');
    return address;
}
function saveProfile(db,p) {
    fields(p,['householdId','version',...Object.keys(empty)]);
    const id=integer(p.householdId);
    check(db.prepare('SELECT id FROM households WHERE id=?').get(id),'Household not found.',404);
    const version=db.prepare('SELECT version FROM lab_profiles WHERE householdId=?').get(id)?.version ?? 0;
    check(p.version===version,'Contact details changed. Reopen this household and try again.',409);
    const data={address:optional(p.address,175,'address'),phone:phone(p.phone),email:email(p.email),sms:phone(p.sms)};
    for (const key of ['emailOptIn','smsOptIn','hold']) data[key]=Boolean(flag(p[key]===undefined ? false : p[key]));
    check(!data.emailOptIn || data.email,'Enter an email address or turn off email notices.');
    check(!data.smsOptIn || data.sms,'Enter a text number or turn off text notices.');
    const relatives=p.relatives===undefined ? [] : p.relatives;
    check(Array.isArray(relatives) && relatives.length<=12,'Add up to 12 family contacts.');
    data.relatives=relatives.map(r=>{
        fields(r,recipientFields);
        return {name:label(r.name,90,'family contact name'),relationship:optional(r.relationship,50,'relationship'),
            phone:phone(r.phone),email:email(r.email)};
    });
    insertProfile(db).run(id,JSON.stringify(data));
    return {householdId:id,version:version+1,...data};
}

function settings(db) {
    const row=db.prepare('SELECT invoice,due,quarterly FROM lab_notice_settings WHERE id=1').get();
    return Object.fromEntries(kinds.map(k=>[k,Boolean(row[k])]));
}
function quarter(today) {
    const [year,month]=today.split('-').map(Number);
    const n=Math.floor((month-1)/3);
    const y=n ? year : year-1;
    const start=y+'-'+String((n || 4)*3-2).padStart(2,'0')+'-01';
    const next=year+'-'+String(n*3+1).padStart(2,'0')+'-01';
    return {start,end:addDays(next,-1),label:'Q'+(n || 4)+' '+y};
}

function outbox(db,search='',offset=0,limit=40) {
    check(typeof search==='string' && search.length<=120,'Use a shorter search.');
    check(Number.isSafeInteger(offset) && offset>=0,'Invalid page.');
    const filter=`WHERE instr(lower(name || ' ' || recipient || ' ' || subject || ' ' || channel || ' ' || date),lower(?))>0`;
    const total=db.prepare('SELECT COUNT(*) AS n FROM lab_notices '+filter).get(search).n;
    const rows=db.prepare(`SELECT id,householdId,name,kind,channel,recipient AS "to",subject,body,date,source
        FROM lab_notices ${filter} ORDER BY id DESC LIMIT ? OFFSET ?`).all(search,limit,offset);
    return {rows,total,offset};
}

export function contactState({db,actor,today}) {
    staff(actor);
    const {rows,total}=outbox(db,'',0,5);
    return {today,quarter:quarter(today),settings:settings(db),outbox:rows,count:total};
}

// Build one statement using the quarter-end ledger, even when a later receipt
// has paid the bill. Only public financial amounts appear in the summary.
function statement(rows,q) {
    const report=summarize(rows,q.end);
    const current=report.activity.filter(e=>e.date>=q.start);
    if (!current.length && !report.balance) return null;
    const total=kind=>current.reduce((a,e)=>a+(e.kind===kind ? e.delta : 0),0);
    const billed=total('invoice'), paid=-total('payment');
    const opening=current.length ? current[0].balance-current[0].delta : report.balance;
    const other=report.balance-opening-billed+paid;
    return {id:q.start,subject:q.label+' statement',
        text:[q.start+' to '+q.end,'Opening balance  '+usd(opening),'Invoices  '+usd(billed),
            'Payments  '+usd(paid),'Other adjustments  '+usd(other),'Closing balance  '+usd(report.balance)].join('\n')};
}

function invoiceText(bill,kind,today) {
    const title=kind==='invoice' ? 'Invoice' : bill.due<today ? 'Past due reminder' : 'Due today';
    return {id:bill.id,subject:title+' #'+bill.id,
        text:[fundName[bill.fund]+' • '+bill.description,'Issued '+bill.date+' · Due '+bill.due,
            'Original amount  '+usd(bill.amount),'Remaining as of '+today+'  '+usd(bill.open)].join('\n')};
}

function noticePlan({db,today},selected,kindsToRun,channel,source) {
    const automatic=source==='automatic';
    const q=quarter(today);
    const recipients=allProfiles(db).filter(({profile:p})=>!selected || selected.has(p.householdId));
    check(!selected || recipients.length===selected.size,'Household not found.',404);
    const rows=db.prepare('SELECT * FROM entries WHERE date<=? ORDER BY date,id').all(today);
    const accounts=Map.groupBy(rows,e=>e.householdId);
    const held=new Set(db.prepare(`SELECT invoiceId FROM holds h WHERE active=1
        AND id=(SELECT MAX(id) FROM holds WHERE invoiceId=h.invoiceId)`).all().map(x=>x.invoiceId));
    const known=new Set(db.prepare('SELECT event FROM lab_notices').all().map(x=>x.event));
    const messages=[],skipped=[];
    for (const {name,profile:p} of recipients) {
        const {householdId}=p;
        const history=accounts.get(householdId) || [];
        const skip=reason=>{ if (!automatic) skipped.push({householdId,name,reason}); };
        if (p.hold) { skip('Household on hold'); continue; }
        const enabled=channels.filter(c=>(channel==='both' || c===channel) && p[c] && p[c+'OptIn']);
        if (!enabled.length) { skip('No opted-in destination'); continue; }
        const report=summarize(history,today);
        const credits=new Set(report.receipts.filter(r=>r.available>0).map(r=>r.fund));
        const blocked=b=>held.has(b.id) || credits.has(b.fund);
        for (const kind of kindsToRun) {
            const docs=[];
            if (kind==='quarterly') {
                if (report.invoices.some(b=>held.has(b.id)) || credits.size) {
                    skip('Review invoice hold or unapplied funds'); continue;
                }
                const doc=statement(history,q);
                if (doc) docs.push(doc);
            } else {
                const candidates=report.invoices.filter(b=>b.open && (kind==='invoice'
                    ? !automatic || b.date===today : automatic ? b.due===today : b.due<=today));
                if (candidates.some(blocked)) skip('Invoice on hold or unapplied funds in the same fund');
                for (const bill of candidates) if (!blocked(bill)) docs.push(invoiceText(bill,kind,today));
                if (candidates.length && !docs.length) continue;
            }
            if (!docs.length) { skip(kind==='quarterly' ? 'No activity or balance this quarter' :
                kind==='due' ? 'No unpaid invoices due yet' : 'No open invoices'); continue; }
            let added=0;
            for (const doc of docs) for (const c of enabled) {
                const key=householdId+'/'+doc.id+'/'+c;
                const event=kind+'/'+key;
                if (known.has(event)) continue;
                // A bill due on issue day should create a single automatic copy.
                if (automatic && kind==='due' && known.has('invoice/'+key)
                    && report.invoices.some(b=>b.id===doc.id && b.date===today)) continue;
                known.add(event);
                const subject='Demo · '+doc.subject;
                const body=c==='sms' ? 'Demo · '+name+' — '+doc.subject+'. Please review your billing statement.'
                    : 'Demo · '+name+'\n\n'+doc.text+'\n\nShul office · Simulated copy';
                messages.push({event,householdId,name,kind,channel:c,to:p[c],subject,body,date:today,source});
                added++;
            }
            if (!added) skip('Already in the demo outbox');
        }
    }
    return {messages,skipped};
}

function record(db,messages) {
    const insert=db.prepare(`INSERT INTO lab_notices(event,householdId,name,kind,channel,recipient,subject,body,date,source)
        VALUES(?,?,?,?,?,?,?,?,?,?)`);
    for (const m of messages) insert.run(m.event,m.householdId,m.name,m.kind,m.channel,m.to,m.subject,m.body,m.date,m.source);
    return messages.length;
}

export function runNotices(ctx) {
    const {db,today,actor}=ctx;
    staff(actor);
    const enabled=settings(db);
    const due=[];
    if (enabled.invoice && db.prepare("SELECT 1 FROM entries WHERE date=? AND kind='invoice' LIMIT 1").get(today)) due.push('invoice');
    if (enabled.due && db.prepare("SELECT 1 FROM entries WHERE due=? AND kind='invoice' LIMIT 1").get(today)) due.push('due');
    if (enabled.quarterly && /^\d{4}-(01|04|07|10)-01$/.test(today)) due.push('quarterly');
    if (!due.length) return 0;
    const plan=noticePlan(ctx,null,due,'both','automatic');
    return record(db,plan.messages);
}

export function contactAction(ctx,body) {
    const {db,today,actor}=ctx;
    staff(actor);
    switch (body?.type) {
        case 'save':
            fields(body,['type','profile']);
            return saveProfile(db,body.profile);
        case 'settings':
            fields(body,['type','settings']);
            fields(body.settings,kinds);
            db.prepare('UPDATE lab_notice_settings SET invoice=?, due=?, quarterly=? WHERE id=1')
                .run(...kinds.map(k=>flag(body.settings[k])));
            return settings(db);
        case 'outbox':
            fields(body,['type','search','offset']);
            return outbox(db,body.search,body.offset);
        case 'preview':
        case 'queue': {
            fields(body,['type','kind','channel','householdIds','review']);
            const {kind,channel,householdIds}=body;
            check(kinds.includes(kind) && [...channels,'both'].includes(channel),'Choose a notice and delivery method.');
            let selected=null;
            if (householdIds!==undefined) {
                check(Array.isArray(householdIds) && householdIds.length>0 && householdIds.length<=5000,'Choose at least one household.');
                selected=new Set(householdIds.map(id=>integer(id)));
            }
            const plan=noticePlan(ctx,selected,[kind],channel,'manual');
            const review=createHash('sha256').update(JSON.stringify([today,kind,channel,plan])).digest('hex');
            if (body.type==='preview') return {...plan,review};
            check(body.review===review,'Notice details changed. Preview again before adding copies.',409);
            check(plan.messages.length,'No notices to add.');
            return {queued:record(db,plan.messages)};
        }
        default: check(false,'Unknown contact action.');
    }
}
