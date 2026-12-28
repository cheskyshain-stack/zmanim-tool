// Shared by the authenticated demo and the private, in-memory rehearsal server.
// The caller supplies an isolated database. No public payment or mail client exists here.
import {installTeam,hasBooksAccess,recordOperator,teamAction,teamState} from './lab-team.mjs';
import {installBooks,booksAction,booksState} from './lab-books.mjs';
import {gatewayAction,gatewayState,runGatewaySync,guardManualGateway} from './lab-gateway.mjs';
import {summarize} from './reports.mjs';
import {ledgerFor} from './ledger.mjs';
import {schedules} from './posting.mjs';
import {addDays,newYorkDay,daysBetween,occurrence} from './calendar.mjs';
import {allowed,BillingError,check,date,fields} from './policy.mjs';
import {installPayments,seedPayments,paymentState,paymentAction,runPayments} from './lab-payments.mjs';
import {installContacts,seedContacts,profiles,contactState,contactAction,runNotices} from './lab-contacts.mjs';
import {installIssues,recordIssue,serverIssue,issues,setResolved} from './lab-issues.mjs';

export const workspaces=Object.freeze({commons:'Lakewood Commons',maple:'Maple Hill Shul'});
const supported=new Set(['household','invoice','payment','split','credit','apply','unapply','refund','void','voidPayment',
    'return','cancelCredit','schedule','pause','stop','run','hold','importHouseholds','bulkSchedule','createGroup','groupChange']);
const sampleNames=()=>{
    const families=('Adler Alpert Appel Atlas Baum Beck Bender Berg Berman Blau Bloom Braun Breuer Cohen Davis Deutsch Eisen Epstein '+
        'Falk Feldman Fine Fischer Frank Friedman Geller Gold Gordon Green Gross Haas Halpern Hirsch Hoffman Isaac Katz Keller '+
        'Klein Kramer Landau Levy Lewis Lieber Linden Marcus Meyer Miller Moskovitz Newman Perl Rosen').split(' ');
    const couples=['Dovid & Chaya','Ari & Dina','Binyamin & Sara','Daniel & Chana','Eli & Leah','Yosef & Rivka','Shimon & Esther','Tamar'];
    return couples.flatMap((_,i)=>families.map((f,j)=>f+', '+couples[(i+j)%couples.length]));
};

function seed(ctx,space) {
    const {ledger,actor,today}=ctx;
    let n=0;
    const command=data=>ledger.command(actor,{...data,key:'sample_seed_'+(++n)});
    const confirm=data=>command({...data,review:ledger.preview(actor,data).review});
    const names=sampleNames();
    const ids=confirm({type:'importHouseholds',names:space==='commons'?names:names.slice(75,123)}).ids;
    const bill=(id,fund,description,amount,due)=>command({type:'invoice',householdId:id,fund,description,amount,
        date:addDays(today,Math.min(due-15,-1)),due:addDays(today,due)}).id;
    const first=bill(1,'bais','Membership dues',12000,-15);
    command({type:'payment',householdId:1,date:addDays(today,-5),fund:'bais',amount:3600,
        reference:'DEMO-001',method:'check',allocations:[{invoiceId:first,amount:3600}]});
    bill(1,'building','Building pledge',18000,7);
    bill(2,'bais','High Holiday seats',24000,0);
    bill(3,'bais','Membership dues',12000,3);
    for(const id of ids.slice(3,51)) {
        const i=bill(id,'bais','Membership dues',12000,[0,7,-33,-65,-94,21][id%6]);
        if(id%4===0) command({type:'payment',householdId:id,fund:'bais',method:'zelle',reference:'DEMO-Z-'+id,
            amount:9000,date:today,allocations:[{invoiceId:i,amount:9000}]});
    }
    const next=occurrence(today.slice(0,7)+'-01','monthly',1);
    for (const [name,description,fund,amount,frequency,start,count] of [
        ['Family membership','Membership dues','bais',12000,'monthly',next,300],
        ['Building pledges','Building pledge','building',3600,'quarterly',addDays(today,7),85],
        ['Annual seats','High Holiday seats','bais',18000,'yearly',addDays(today,75),152],
    ]) confirm({type:'createGroup',householdIds:ids.slice(0,count),name,description,fund,amount,frequency,start,terms:14,
        occurrences:{monthly:12,quarterly:4,yearly:3}[frequency]});
    seedContacts(ctx);
    seedPayments(ctx);
    runNotices(ctx);
}
const sampleInstant=day=>new Date(day+'T16:00:00Z');
function context(db,actor,today) {
    // Role checks are real. The synthetic clock applies only inside the isolated ledger.
    const clock=()=>sampleInstant(today);
    return {db,today,actor:{...actor,verifiedAt:clock().getTime()},ledger:ledgerFor(db,{transaction:(_,fn)=>fn(),clock})};
}
function saveEvent(ctx,action,summary='') {
    const event=ctx.db.prepare('INSERT INTO lab_log (day,recorded,actor,action,summary) VALUES (?,?,?,?,?)')
        .run(ctx.today,new Date().toISOString(),ctx.accounting&&ctx.actor.role==='clerk'?'accountant':ctx.actor.role,action,summary);
    recordOperator(ctx,event.lastInsertRowid);
}
function advance(ctx,body) {
    fields(body,['from','to']);
    const {db,actor,today}=ctx;
    check(body.from===today,'Another tester changed the date. Refresh before continuing.',409);
    const days=daysBetween(today,date(body.to));
    check(days>0 && days<=93,'Advance between 1 and 93 days.');
    const result={invoices:0,approved:0,declined:0,notices:0,today:body.to};
    // Replay the provider history once before the daily loop. A clock jump
    // cannot add new provider records while this transaction holds the ledger.
    const sync=runGatewaySync(ctx);
    if(sync.imported || sync.recovered) result.gateway=sync.imported+sync.recovered;
    let next;
    for(let index=0;index<=days;index++){
        const day=addDays(today,index);
        const row=context(db,actor,day);
        if(!next || day>=next){
            result.invoices+=row.ledger.command(row.actor,{type:'run',key:'lab_clock_'+today+'_'+day}).generated;
            const future=schedules(db).filter(s=>!s.paused && s.upcoming.length)
                .map(s=>s.upcoming[0].date).sort();
            next=future[0] || '3000-01-01';
        }
        const runs=runPayments(row);
        if(runs.held) result.held=(result.held||0)+runs.held;
        result.approved+=runs.approved;
        result.declined+=runs.declined;
        result.notices+=runNotices(row);
    }
    db.prepare('UPDATE lab_clock SET day=? WHERE id=1').run(body.to);
    return result;
}

// Keep the opening dashboard small even when thousands of payments have posted.
// Use the same ledger replay as the individual invoices and aging register.
function overview(db,today,data) {
    const outstanding=data.invoices.filter(i=>i.open).sort((a,b)=>a.due.localeCompare(b.due)||a.id-b.id);
    const {plans,attempts,notices}=db.prepare(`SELECT
        (SELECT COUNT(*) FROM lab_payment_plans WHERE nextDate IS NOT NULL) AS plans,
        ((SELECT COUNT(*) FROM lab_receipts)+(SELECT COUNT(*) FROM lab_gateway_events WHERE status='posted')) AS attempts,
        (SELECT COUNT(*) FROM lab_notices) AS notices`).get();
    const gifts=new Set(db.prepare("SELECT paymentId FROM lab_receipts WHERE kind='donation' AND paymentId IS NOT NULL UNION SELECT paymentId FROM lab_gateway_events WHERE kind='gift' AND status='posted'").all().map(r=>r.paymentId));
    let received=0,donations=0,giftCount=0;
    for(const receipt of data.receipts) {
        if(receipt.method==='credit')continue;
        const net=receipt.amount-receipt.refunded;
        received+=net;
        if(gifts.has(receipt.id) && net>0){donations+=net;giftCount++;}
    }
    return {open:data.open,overdue:data.overdue,aging:data.aging,unpaid:outstanding.length,
        late:outstanding.filter(i=>i.due<today).length,oldest:outstanding.slice(0,6),
        plans,attempts,notices,received,donations,giftCount};
}

// Compare the simulated merchant report with actual receipt postings, not
// just queue flags. A lost response stays unresolved until a history pull.
function gatewayReport(ctx) {
    const data=gatewayState(ctx);
    const rows=ctx.db.prepare(`SELECT s.merchant,COUNT(*) AS reported,
        SUM(CASE WHEN e.status IS NULL OR e.status='unknown' THEN 1 ELSE 0 END) AS missing,
        SUM(CASE WHEN e.status='review' THEN 1 ELSE 0 END) AS review,
        SUM(CASE WHEN e.status IN ('posted','review') AND s.result='approved' THEN s.amount ELSE 0 END) AS approved,
        SUM(CASE WHEN p.kind='payment' THEN p.amount ELSE 0 END) AS booked
        FROM lab_gateway_source s LEFT JOIN lab_gateway_events e ON e.id=s.id
        LEFT JOIN entries p ON p.id=e.paymentId AND p.fund=s.fund AND p.householdId=e.householdId
        GROUP BY s.merchant`).all();
    for(const m of data.merchants){
        const r=rows.find(row=>row.merchant===m.merchant);
        m.coverage=r?{...r,difference:r.approved-r.booked}:
            {reported:0,missing:0,review:0,approved:0,booked:0,difference:0};
    }
    return data;
}

export function sandbox(db,transaction,{space='commons',start=newYorkDay()}={}) {
    check(Object.hasOwn(workspaces,space),'Unknown demo workspace.');
    transaction(db,()=>{
        db.exec(`CREATE TABLE IF NOT EXISTS lab_clock (id INTEGER PRIMARY KEY CHECK(id=1), day TEXT NOT NULL, space TEXT NOT NULL) STRICT;
        CREATE TABLE IF NOT EXISTS lab_log (id INTEGER PRIMARY KEY, day TEXT NOT NULL, recorded TEXT NOT NULL,
            actor TEXT NOT NULL, action TEXT NOT NULL, summary TEXT NOT NULL) STRICT;`);
        installTeam(db);
        installBooks(db);
        installContacts(db);
        installPayments(db);
        installIssues(db);
        const state=db.prepare('SELECT * FROM lab_clock WHERE id=1').get();
        if(state) return check(state.space===space,'Wrong demo workspace.');
        check(!db.prepare('SELECT 1 FROM households LIMIT 1').get(),'Refusing to seed a populated database.');
        db.prepare('INSERT INTO lab_clock(id,day,space) VALUES(1,?,?)').run(date(start),space);
        const ctx=context(db,{id:'demo_setup',role:'manager'},start);
        seed(ctx,space);
        saveEvent(ctx,'Demo opened','Fictional households and sample bills');
    },true);

    function dispatch(actor,method,path,body) {
        allowed(actor,['manager','clerk']);
        if(space!=='commons') allowed(actor,['manager']);
        const owner=actor.role==='manager';
        try {
            return transaction(db,()=>{
                const today=db.prepare('SELECT day FROM lab_clock WHERE id=1').get().day;
                const ctx=context(db,actor,today);
                const {ledger,actor:user}=ctx;
                ctx.accounting=hasBooksAccess(db,user);
                if(path==='lab/books'||path==='lab/gateway')check(ctx.accounting,'Accounting access required.',403);
                if(method==='GET') {
                    if(path==='access')return {role:user.role,accounting:ctx.accounting};
                    if(path==='office') {
                        const office=ledger.office(user);
                        const pending=owner?db.prepare('SELECT COUNT(*) AS n FROM lab_issues WHERE resolved=0').get().n:null;
                        return {...office,lab:{space,title:workspaces[space],owner,pending,accounting:ctx.accounting}};
                    }
                    if(['lab/overview','lab/invoices','lab/receipts'].includes(path)) {
                        const data=summarize(db.prepare('SELECT * FROM entries WHERE date<=? ORDER BY date,id').all(today),today);
                        if(path==='lab/overview')return overview(db,today,data);
                        if(path==='lab/receipts') return data.receipts;
                        const held=new Set(db.prepare(`SELECT invoiceId FROM holds WHERE active=1
                            AND id IN (SELECT MAX(id) FROM holds GROUP BY invoiceId)`).all().map(x=>x.invoiceId));
                        return data.invoices.map(i=>({...i,held:held.has(i.id)}));
                    }
                    if(path==='report')return ledger.report(user);
                    if(path==='journal.csv')return ledger.exportJournal(user);
                    if(path==='lab/books')return booksState(ctx);
                    if(path==='lab/gateway')return gatewayReport(ctx);
                    if(path==='lab/team')return teamState(ctx);
                    if(path==='lab/profiles')return profiles(ctx);
                    if(path==='lab/contacts')return contactState(ctx);
                    if(path==='lab/payments')return paymentState(ctx);
                    if(path==='lab/issues'){allowed(user,['manager']);return issues(db);}
                    if(path==='lab/log')return db.prepare('SELECT l.*,o.operator FROM lab_log l LEFT JOIN lab_event_operator o ON l.id=o.event ORDER BY l.id DESC LIMIT 150').all();
                    const match=path.match(/^households\/([1-9]\d*)$/);
                    if(match)return ledger.statement(user,Number(match[1]));
                } else if(method==='POST') {
                    if(path==='preview')return ledger.preview(user,body);
                    if(path==='lab/issues')return recordIssue(db,body);
                    let result,action,summary='';
                    if(path==='commands') {
                        check(supported.has(body?.type),'Unsupported demo action.',422);
                        guardManualGateway(ctx,body);
                        result=ledger.command(user,body);
                        action=body.type;
                        if(['invoice','bulkSchedule','createGroup','groupChange','run'].includes(action))runNotices(ctx);
                    } else if(path==='lab/team') {
                        result=teamAction(ctx,body);
                        action=result.enabled?'Granted demo accounting':'Removed demo accounting';
                        summary='Operator #'+result.operator;
                    } else if(path==='lab/books') {
                        result=booksAction(ctx,body);
                        if(body.type==='report')return result;
                        action='Accounting · '+body.type;
                        summary=body.fund || '';
                    } else if(path==='lab/gateway') {
                        result=gatewayAction(ctx,body);
                        action='Gateway · '+body.type;
                        summary=body.fund || '';
                    } else if(path==='lab/payments') {
                        result=paymentAction(ctx,body);
                        action='payments · '+body.type;
                        summary=result.receipt?.status ?? '';
                    } else if(path==='lab/contacts') {
                        result=contactAction(ctx,body);
                        if(['preview','outbox'].includes(body.type))return result;
                        action='contacts · '+body.type;
                    } else if(path==='lab/clock') {
                        result=advance(ctx,body);
                        action='Advanced to '+result.today;
                        summary=result.invoices+' bills · '+result.approved+' payments · '+result.declined+' declined · '+result.notices+' previews';
                    } else if(path==='lab/resolve') {
                        allowed(user,['manager']);
                        result=setResolved(db,body);
                        action=body.resolved?'Resolved report':'Reopened report';
                        summary='Report #'+body.id;
                    } else throw new BillingError('Page not found.',404);
                    saveEvent(ctx,action,summary);
                    return result;
                }
                throw new BillingError('Page not found.',404);
            },method==='POST');
        } catch(e) {
            if(!(e instanceof BillingError))serverIssue(db,path);
            throw e;
        }
    }
    return {dispatch,close:()=>db.close()};
}
