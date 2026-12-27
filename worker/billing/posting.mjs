import { scheduleConflict } from './bulk.mjs';
import { issueInstallment } from './installment.mjs';
import { check, integer, date, money, flag, fund, label, fields, subject } from './policy.mjs';
import { previewSchedule } from './calendar.mjs';

// Each posting moves value between two accounts within one fund. "Billed"
// is an AR control account, not a determination of tax-deductible income.
const accounts = {
    invoice:      ['receivable', 'billed'],
    void:         ['billed', 'receivable'],
    writeOff:     ['write_off', 'receivable'],
    payment:      ['clearing', 'unapplied'],
    credit:       ['allowances', 'unapplied'],
    apply:        ['unapplied', 'receivable'],
    unapply:      ['receivable', 'unapplied'],
    refund:       ['unapplied', 'clearing'],
    return:       ['unapplied', 'clearing'],
    voidPayment:  ['unapplied', 'clearing'],
    cancelCredit: ['unapplied', 'allowances'],
};
export const operations = {
    household: ['name'],
    invoice: ['householdId','fund','description','amount','date','due'],
    payment: ['householdId','fund','method','reference','amount','date','allocations'],
    split: ['householdId','method','reference','amount','date','parts'],
    credit: ['householdId','fund','description','amount','date','allocations'],
    apply: ['receiptId','date','allocations'],
    unapply: ['receiptId','invoiceId','date','amount','reason'],
    refund: ['receiptId','date','amount','reason'],
    return: ['receiptId','date','reason'],
    voidPayment: ['receiptId','date','reason'],
    cancelCredit: ['receiptId','date','reason'],
    void: ['invoiceId','date','reason'],
    writeOff: ['invoiceId','date','reason'],
    hold: ['invoiceId','active','reason'],
    schedule: ['householdId','fund','description','amount','frequency','start','terms','occurrences'],
    run: [],
    pause: ['scheduleId','paused'],
    stop: ['scheduleId','reason'],
    unmatch: ['batch','reason'],
    approval: ['subject','householdId','allowed'],
    close: ['through'],
    reconcile: ['batch','settled','items','net'],
};
export const elevated = new Set(['refund','return','voidPayment','cancelCredit','void','writeOff','unapply','credit','approval','close','reconcile','stop','unmatch']);

export function schedules(db, householdId = null) {
    const rows = db.prepare(`SELECT s.id, s.householdId, s.fund, s.description, s.amount, s.start,
        s.frequency, s.terms, COALESCE(x.endSlot,s.occurrences) AS occurrences,
        m.groupId, COALESCE(m.firstSlot,0) AS firstSlot,
        COALESCE((SELECT MAX(slot)+1 FROM entries WHERE scheduleId=s.id),m.firstSlot,0) AS nextIndex,
        EXISTS(SELECT 1 FROM stops WHERE scheduleId=s.id) AS stopped,
        COALESCE((SELECT paused FROM pauses WHERE scheduleId=s.id ORDER BY id DESC LIMIT 1),0) AS paused
        FROM schedules s LEFT JOIN group_members m ON m.scheduleId=s.id
        LEFT JOIN effective_group_exits x ON x.scheduleId=s.id
        WHERE (? IS NULL OR s.householdId=?) AND (x.endSlot IS NULL OR x.endSlot>m.firstSlot)
        ORDER BY s.id`).all(householdId,householdId);
    // A canceled enrollment that had no bills remains in the group history.
    // Standalone schedules keep the same response as before groups were added.
    return rows.map(({groupId,firstSlot,...s}) => ({
        ...s,...(groupId ? {groupId,firstSlot} : {}),
        stopped:Boolean(s.stopped),paused:Boolean(s.paused) && !s.stopped,
        upcoming:s.stopped || s.nextIndex >= s.occurrences ? [] : previewSchedule(s),
    }));
}

function list(items, max = 100, min = 1) {
    check(Array.isArray(items) && items.length >= min && items.length <= max, 'Invalid number of items.');
    return items;
}

export function post(db, cmd, today) {
    const { key, type } = cmd;
    const one = (sql, ...params) => db.prepare(sql).get(...params);
    const insert = (sql, ...params) => db.prepare(sql).run(...params).lastInsertRowid;
    const closed = one('SELECT MAX(through) AS day FROM periods').day;
    const postingDay = day => {
        check(date(day) <= today, 'A financial entry cannot be dated in the future.');
        check(!closed || day > closed, 'This accounting period is closed.', 409);
        return day;
    };
    if (operations[type].includes('householdId')) {
        check(one('SELECT id FROM households WHERE id=?',integer(cmd.householdId)), 'Household not found.',404);
    }
    if (operations[type].includes('fund')) fund(cmd.fund);
    if (operations[type].includes('date')) postingDay(cmd.date);

    const add = db.prepare(`INSERT INTO entries
        (commandKey,householdId,fund,date,kind,description,amount,debit,credit,invoiceId,receiptId,
         due,method,reference) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    function entry(kind, source, amount, description, options = {}) {
        const {invoiceId=null,receiptId=null,due=null,method=null,reference=null}=options;
        return add.run(key,source.householdId,source.fund,postingDay(options.date ?? cmd.date),kind,
            description,money(amount),...accounts[kind],invoiceId,receiptId,due,method,reference).lastInsertRowid;
    }
    // Updates must follow the last change on each affected document. A late
    // correction cannot make an earlier statement negative, even temporarily.
    function original(id, receipt = false) {
        const row = one('SELECT * FROM entries WHERE id=?',integer(id));
        check(row && (receipt ? ['payment','credit'].includes(row.kind) : row.kind==='invoice'),
            receipt ? 'Receipt not found.' : 'Invoice not found.',404);
        const column = receipt ? 'receiptId' : 'invoiceId';
        const totals = one(`SELECT MAX(date) AS last, COALESCE(SUM(CASE WHEN kind='unapply'
            THEN -amount ELSE amount END),0) AS used FROM entries WHERE ${column}=?`,id);
        if (cmd.date !== undefined) {
            check(cmd.date >= (totals.last || row.date),'Use a date on or after the latest activity on this document.',409);
        }
        return {...row, remaining:row.amount-totals.used};
    }
    function allocate(receiptId, lines, required) {
        const seen = new Set();
        const receipt = original(receiptId,true);
        for (const line of list(lines,100,required ? 1 : 0)) {
            fields(line,['invoiceId','amount']);
            const inv = original(line.invoiceId);
            check(!seen.has(inv.id),'Combine repeated allocations to the same invoice.');
            seen.add(inv.id);
            check(inv.householdId===receipt.householdId && inv.fund===receipt.fund,
                'Use a receipt from the same household and fund as the bill.');
            check(money(line.amount)<=inv.remaining,'The invoice has less left to pay.',409);
            check(line.amount<=receipt.remaining,'There is not enough unapplied credit.',409);
            receipt.remaining -= line.amount;
            entry('apply',receipt,line.amount,'Applied to invoice #'+inv.id,{receiptId,invoiceId:inv.id});
        }
    }
    function receive(source) {
        const credit = type==='credit';
        const method = credit ? 'credit' : cmd.method;
        check(credit || ['check','cash','zelle','daf','transfer'].includes(method),'Choose a confirmed manual payment method.');
        let reference = credit ? label(cmd.description)
            : method==='cash' && !cmd.reference ? '' : label(cmd.reference,64,'payment reference');
        if (method==='check' && /^\d+$/.test(reference)) reference=reference.replace(/^0+(?=\d)/,'');
        if (!credit && reference) {
            const duplicate = one(`SELECT 1 FROM entries p WHERE kind='payment' AND reference<>'' AND method=?
                AND lower(reference)=lower(?) AND (method!='check' OR householdId=?) AND commandKey<>?
                AND NOT EXISTS (SELECT 1 FROM entries v WHERE v.receiptId=p.id AND v.kind='voidPayment' AND v.date<=?)`,
                method,reference,cmd.householdId,key,cmd.date);
            check(!duplicate,'This payment reference has already been recorded.',409);
        }
        const id = entry(credit?'credit':'payment',source,source.amount,
            credit ? reference : ({check:'Check',cash:'Cash',transfer:'Transfer',zelle:'Zelle',daf:'DAF'})[method]+' payment',
            {method,reference});
        allocate(id,source.allocations ?? [],false);
        return id;
    }
    function release(receipt, invoiceId, amount, reason) {
        const inv = original(invoiceId);
        const { applied } = one(`SELECT COALESCE(SUM(CASE WHEN kind='apply' THEN amount ELSE -amount END),0) AS applied
            FROM entries WHERE receiptId=? AND invoiceId=?`,receipt.id,inv.id);
        check(money(amount)<=applied,'Amount exceeds the existing allocation.',409);
        entry('unapply',receipt,amount,reason,{receiptId:receipt.id,invoiceId:inv.id});
    }
    switch (type) {
        case 'household':
            return {id:insert('INSERT INTO households (name,commandKey) VALUES (?,?)',label(cmd.name,100,'household name'),key)};
        case 'invoice': {
            check(date(cmd.due)>=cmd.date,'Due date precedes the invoice.');
            return {id:entry(type,cmd,cmd.amount,label(cmd.description),{due:cmd.due})};
        }
        case 'credit':
        case 'payment':
            return {id:receive(cmd)};
        case 'split': {
            const ids = [], funds = new Set();
            let total = 0;
            for (const part of list(cmd.parts,6,2)) {
                fields(part,['fund','amount','allocations']);
                check(!funds.has(fund(part.fund)),'Use one part per fund.');
                funds.add(part.fund);
                total += money(part.amount);
                ids.push(receive({...part,householdId:cmd.householdId}));
            }
            check(total===money(cmd.amount),'The fund amounts must add up to the receipt.');
            return {id:ids[0],ids};
        }
        case 'apply':
            allocate(cmd.receiptId,cmd.allocations,true);
            return {id:cmd.receiptId};
        case 'unapply':
            release(original(cmd.receiptId,true),cmd.invoiceId,cmd.amount,label(cmd.reason));
            return {id:cmd.receiptId};
        case 'refund': {
            const r=original(cmd.receiptId,true);
            check(r.kind==='payment','An allowance cannot be refunded as money.');
            check(money(cmd.amount)<=r.remaining,'Release the applied amount before recording the refund.',409);
            return {id:entry(type,r,cmd.amount,label(cmd.reason),{receiptId:r.id})};
        }
        case 'return':
        case 'voidPayment':
        case 'cancelCredit': {
            const r=original(cmd.receiptId,true);
            check(r.kind===(type==='cancelCredit'?'credit':'payment'),'Choose the correct type of reversal.');
            const reason=label(cmd.reason);
            // A returned split check reopens every affected bill in one transaction.
            const ids=[];
            for (const item of db.prepare('SELECT id FROM entries WHERE commandKey=? AND kind=?').all(r.commandKey,r.kind)) {
                const part=original(item.id,true);
                check(!one(`SELECT 1 FROM entries WHERE receiptId=? AND kind IN ('return','refund','voidPayment','cancelCredit')`,part.id),
                    'Already reversed or refunded. Review this receipt.',409);
                if(type==='voidPayment') {
                    check(!one('SELECT 1 FROM active_matches WHERE entryId=?',item.id),
                        'Review the matched deposit before voiding a payment.',409);
                }
                const allocated=db.prepare(`SELECT invoiceId,SUM(CASE WHEN kind='apply' THEN amount ELSE -amount END) AS n
                    FROM entries WHERE receiptId=? AND invoiceId IS NOT NULL GROUP BY invoiceId HAVING n>0`).all(part.id);
                for (const {invoiceId,n} of allocated) release(part,invoiceId,n,reason);
                ids.push(entry(type,part,part.amount,reason,{receiptId:part.id}));
            }
            return {id:ids[0],ids};
        }
        case 'void':
        case 'writeOff': {
            const inv=original(cmd.invoiceId);
            check(inv.remaining>0,'This invoice is already closed.',409);
            check(type!=='void'||inv.remaining===inv.amount,'Release payments before voiding an invoice.',409);
            return {id:entry(type,inv,inv.remaining,label(cmd.reason),{invoiceId:inv.id})};
        }
        case 'hold': {
            const inv=original(cmd.invoiceId);
            check(inv.remaining>0,'This invoice is already closed.',409);
            return {id:insert('INSERT INTO holds(invoiceId,active,reason,commandKey) VALUES (?,?,?,?)',
                inv.id,flag(cmd.active),label(cmd.reason),key)};
        }
        case 'schedule': {
            const upcoming=previewSchedule(cmd);
            check(!closed || cmd.start>closed,'The schedule starts in a closed period.');
            const description=label(cmd.description);
            money(cmd.amount);
            const duplicate=scheduleConflict(db,cmd);
            check(!duplicate,'A matching schedule or invoice already exists. Review the existing bills before scheduling again.',409);
            const id=insert(`INSERT INTO schedules(householdId,fund,description,amount,start,frequency,terms,occurrences,commandKey)
                VALUES(?,?,?,?,?,?,?,?,?)`,cmd.householdId,cmd.fund,description,cmd.amount,
                cmd.start,cmd.frequency,cmd.terms,cmd.occurrences,key);
            return {id,upcoming};
        }
        case 'stop':
        case 'pause':
            check(one('SELECT id FROM schedules WHERE id=?',integer(cmd.scheduleId)),'Schedule not found.',404);
            check(!one('SELECT 1 FROM group_members WHERE scheduleId=?',cmd.scheduleId),
                'Use the billing group to change this household’s schedule.',409);
            check(!one('SELECT 1 FROM stops WHERE scheduleId=?',cmd.scheduleId),'This schedule has ended.',409);
            if(type==='stop') {
                insert('INSERT INTO stops(scheduleId,reason,commandKey) VALUES(?,?,?)',cmd.scheduleId,label(cmd.reason),key);
                return {id:cmd.scheduleId};
            }
            insert('INSERT INTO pauses(scheduleId,paused,commandKey) VALUES(?,?,?)',cmd.scheduleId,flag(cmd.paused),key);
            return {id:cmd.scheduleId};
        case 'run': {
            let generated = 0;
            for (const schedule of schedules(db)) {
                if (schedule.paused || !schedule.upcoming.length || schedule.upcoming[0].date>today) continue;
                // Most runs need just the first slot. Only expand the rest when catching up.
                const due = schedule.upcoming.at(-1).date < today && schedule.upcoming.length < schedule.occurrences-schedule.nextIndex
                    ? previewSchedule(schedule,600) : schedule.upcoming;
                for (const item of due) {
                    if (item.date>today) break;
                    postingDay(item.date);
                    issueInstallment(db,key,schedule,item);
                    generated++;
                }
            }
            return {generated};
        }
        case 'approval':
            return {id:insert('INSERT INTO approvals(subject,householdId,allowed,commandKey) VALUES (?,?,?,?)',
                subject(cmd.subject),cmd.householdId,flag(cmd.allowed),key)};
        case 'close': {
            postingDay(cmd.through);
            check(!schedules(db).some(s => s.upcoming[0]?.date<=cmd.through),
                'Generate all scheduled bills through the closing date first, including paused schedules.');
            insert('INSERT INTO periods(through,commandKey) VALUES (?,?)',cmd.through,key);
            return {through:cmd.through};
        }
        case 'unmatch': {
            const batch=label(cmd.batch,64,'deposit reference');
            const match=one('SELECT settled FROM active_matches WHERE batch=? COLLATE NOCASE',batch);
            check(match,'Active deposit not found.',404);
            postingDay(match.settled);
            return {id:insert('INSERT INTO unmatched(batch,reason,commandKey) VALUES(?,?,?)',batch,label(cmd.reason),key)};
        }
        case 'reconcile': {
            const batch=label(cmd.batch,64,'deposit reference');
            postingDay(cmd.settled);
            check(!one('SELECT 1 FROM matches WHERE batch=? COLLATE NOCASE',batch),'Deposit already recorded.',409);
            let net=0;
            const ids=[];
            const items=list(cmd.items,1000);
            for(const item of items) fields(item,['entryId','fee']);
            const included=new Set(items.map(i=>integer(i.entryId)));
            for(const item of items) {
                const e=one('SELECT * FROM entries WHERE id=?',integer(item.entryId));
                check(e && ['payment','refund','return'].includes(e.kind),'Match only money received or returned.');
                check(!one("SELECT 1 FROM entries WHERE receiptId=? AND kind='voidPayment'",e.id),
                    'Voided payments cannot be matched.',409);
                check(cmd.settled>=e.date,'Deposit predates the payment.');
                check(!one('SELECT 1 FROM active_matches WHERE entryId=?',e.id),'Already matched to a deposit.',409);
                const siblings=db.prepare('SELECT id FROM entries WHERE commandKey=? AND kind=?').all(e.commandKey,e.kind);
                check(siblings.every(part=>included.has(part.id)),'Match all parts of one split payment together.',409);
                const fee=item.fee===0?0:money(item.fee);
                check(fee<=e.amount,'Fee exceeds the transaction amount. Review the deposit.');
                net+=(e.kind==='payment'?e.amount:-e.amount)-fee;
                ids.push(insert('INSERT INTO matches(entryId,batch,settled,fee,commandKey) VALUES(?,?,?,?,?)',
                    e.id,batch,cmd.settled,fee,key));
            }
            check(net===cmd.net,'Deposit does not match receipts less refunds and fees.',409);
            return {ids,net};
        }
    }
}
