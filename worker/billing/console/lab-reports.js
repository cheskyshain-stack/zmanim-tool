import { daysBetween } from './calendar.mjs';

const ageBands = [
    ['current','Current'],['d1_30','1–30 days'],['d31_60','31–60 days'],
    ['d61_90','61–90 days'],['d91plus','91+ days'],
];
const methods = {check:'Check',cash:'Cash',zelle:'Zelle',daf:'DAF',transfer:'Transfer',credit:'Credit memo'};
const reports = {reports:'Overview',aging:'Receivables aging',funds:'By fund',receipts:'Payment receipts'};
const sum = (rows,key) => rows.reduce((n,row)=>n+row[key],0);
const title = text => text.charAt(0).toUpperCase()+text.slice(1);
const printButton = `<button data-print aria-label="Print" title="Print"><span>Print</span><svg aria-hidden="true" viewBox="0 0 24 24">
    <path d="M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6zM17 11.5h1"/></svg></button>`;
const tools = printButton+`<button data-export aria-label="Export CSV" title="Export CSV"><span>Export CSV</span>
    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></svg></button>`;
const stamp = day => '<small class="lr-stamp">Simulation only · As of '+day+'</small>';
let drill = null;
let printing;

// Escape both CSV syntax and formulas, including full-width operators.
function exportRows(name,columns,rows) {
    function cell(v) {
        let text = String(v ?? '');
        if (typeof v==='string' && (/^[\s\p{Cf}]*[=+@\-＝＋＠－]/u.test(text) || /^[\t\r\n]/.test(text))) text="'"+text;
        return '"'+text.replaceAll('"','""')+'"';
    }
    const lines = [columns.map(([label])=>cell(label)).join(','),
        ...rows.map(r=>columns.map(([,value])=>cell(value(r))).join(','))];
    const file = new Blob(['\uFEFF',lines.join('\r\n'),'\r\n'],{type:'text/csv;charset=utf-8'});
    const a = document.createElement('a');
    a.href=URL.createObjectURL(file);
    a.download='Demo-'+name+'.csv';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

export async function mountReports({screen,route,office,esc,day,usd,option,navigate,read,openForm,current}) {
    const [base,part] = route.slice(1).split('/');
    const invoices = base==='invoices';
    const page = invoices ? 'invoices' : part || 'reports';
    const {today} = office;
    const initial = drill?.space===office.lab?.space && drill?.page===page ? drill : {};
    drill=null;
    const names = new Map(office.households.map(h=>[h.id,h.name]));
    const funds = new Map(office.funds.map(f=>[f.id,f.name]));
    const family = id => names.get(id) ?? 'Household #'+id;
    const fund = id => funds.get(id) ?? id;
    const account = id => `<a href="#household/${id}">${esc(family(id))}</a>`;
    const link = id => `<a href="#invoices/${id}">#${id}</a>`;
    const printDate = day(today);
    const openInvoice = '<button data-create="invoice" class="primary">New invoice</button>';
    const receiptButton = '<button data-create="payment">Receive payment</button>';
    const heading = (name,subtitle,actions='') => `<div class="lr-head"><div><h1>${name}</h1>
        <p>${subtitle}</p>${stamp(printDate)}</div><div class="lr-actions">${actions}</div></div>`;
    const metric = (label,value,style='') => `<div><span>${label}</span><strong class="${style}">${usd(value)}</strong></div>`;
    const flag = i => `<span class="lr-badge lr-${i.held && i.open?'held':i.status.split(' ')[0]}">${i.held && i.open?'On hold':title(i.status)}</span>`;
    const tabs = `<div role="navigation" aria-label="Accounting reports" class="lr-tabs">${Object.entries(reports).map(([key,label])=>
        `<a href="#reports${key==='reports'?'':'/'+key}" ${page===key?'aria-current="page"':''}>${label}</a>`).join('')}</div>`;
    const root=document.createElement('div');
    root.className='lr';
    const get=selector=>root.querySelector(selector);
    const mount=html=>{
        if (location.hash!==route || !current()) return false;
        printing?.abort();
        root.innerHTML=html;
        screen.replaceChildren(root);
        for (const button of root.querySelectorAll('[data-create]')) button.onclick=()=>openForm(button.dataset.create);
        get('[data-print]').onclick=()=>window.print();
        return true;
    };
    const goFund=(target,key)=>{
        drill={space:office.lab?.space,page:target,fund:key};
        navigate(target==='invoices'?'invoices':'reports/'+target);
    };

    if (page==='reports' || page==='funds') {
        const report=await read('report');
        const summary=`<div class="lr-summary">
            ${metric('Unpaid invoices',report.open)}${metric('Past due',report.overdue,'late')}
            ${metric('Unapplied funds',report.available)}${metric('Net balance',report.balance)}</div>`;
        if (page==='reports') {
            const rows=ageBands.map(([key,label])=>({label,value:report.aging[key]}));
            if (!mount(heading('Reports','Account balances as of '+printDate,tools)+tabs+summary+`
                <div class="lr-grid">
                    <div class="lr-box"><h2>Unpaid balances by age</h2>
                        ${rows.map(r=>`<div class="lr-band"><span>${r.label}</span>
                            <progress max="${report.open || 1}" value="${r.value}" aria-label="${r.label}"></progress>
                            <b>${usd(r.value)}</b></div>`).join('')}
                        <a href="#reports/aging">See balances by household →</a>
                    </div>
                    <div class="lr-box"><h2>Payments by fund</h2>
                        ${report.funds.map(f=>`<div class="lr-stat"><span>${esc(f.name)}</span><b>${usd(f.received-f.returned)}</b></div>`).join('')}
                        <a href="#reports/funds">See fund balances →</a>
                    </div>
                </div><p>Current includes invoices due today. Net balance subtracts unapplied funds from unpaid invoices.
                Payments exclude voids and subtract refunds and returns.</p>`)) return;
            get('[data-export]').onclick=()=>exportRows('Summary-'+today,[['As of',()=>today],['Measure',r=>r.label],['USD cents',r=>r.value]],
                [...rows,{label:'Unpaid invoices',value:report.open},{label:'Past due',value:report.overdue},
                    {label:'Unapplied funds',value:report.available},{label:'Net balance',value:report.balance},
                    ...report.funds.map(f=>({label:f.name+' net payments',value:f.received-f.returned}))]);
            return;
        }
        const cols=[['received','Received'],['returned','Returned'],['net','Net receipts'],['open','Unpaid'],
            ['available','Unapplied'],['balance','Balance']];
        const rows=report.funds.map(f=>({...f,net:f.received-f.returned}));
        const amounts=r=>cols.map(([k,label])=>`<td data-label="${label}" class="lr-num">${usd(r[k])}</td>`).join('');
        const totals=Object.fromEntries(cols.map(([k])=>[k,sum(rows,k)]));
        if (!mount(heading('Fund balances','All activity through '+printDate,tools)+tabs+summary+
            `<div class="lr-table"><table aria-label="Fund balances"><thead><tr><th>Fund</th>
                ${cols.map(([,label])=>`<th class="lr-num">${label}</th>`).join('')}</tr></thead><tbody>
                ${rows.map(f=>`<tr><th scope="row">${esc(f.name)}
                    <div class="lr-drill"><button data-fund="${esc(f.id)}" data-page="invoices">Invoices</button>
                    <button data-fund="${esc(f.id)}" data-page="receipts">Receipts</button></div></th>${amounts(f)}</tr>`).join('')}
                </tbody><tfoot><tr><th scope="row">All funds</th>${amounts(totals)}</tr></tfoot></table></div>
                <p>Received excludes voids. Returned includes refunds. Balance is unpaid invoices less unapplied payments and credits within each fund.</p>`)) return;
        for(const b of root.querySelectorAll('[data-fund]')) b.onclick=()=>goFund(b.dataset.page,b.dataset.fund);
        get('[data-export]').onclick=()=>exportRows('Funds-'+today,[['As of',()=>today],['Fund',f=>f.name],
            ...cols.map(([k,label])=>[label+' (cents)',f=>f[k]])],rows);
        return;
    }

    const receipts=page==='receipts';
    const aging=page==='aging';
    const data=await read(receipts?'lab/receipts':'lab/invoices');
    if (location.hash!==route) return;
    const preset=invoices && ['unpaid','overdue'].includes(part);
    if (invoices && part && !preset) {
        const record=data.find(i=>i.id===Number(part));
        const back='<a class="back" href="#invoices">‹ All invoices</a>';
        const details=record && await read('households/'+record.householdId);
        const i=details?.invoices.find(r=>r.id===record.id);
        if (!i) { mount(back+heading('Invoice not found','Choose another invoice from the list.',printButton));return; }
        const payments=new Map(details.receipts.map(r=>[r.id,r]));
        const events={invoice:'Invoice issued',apply:'Applied',unapply:'Unapplied',void:'Voided',writeOff:'Written off'};
        let balance=0;
        const activity=details.activity.filter(e=>e.invoiceId===i.id).map(e=>{
            const payment=payments.get(e.receiptId);
            const note=payment ? (methods[payment.method] ?? payment.method)+' #'+payment.id : e.description;
            const change=['invoice','unapply'].includes(e.kind)?e.amount:-e.amount;
            balance+=change;
            return {date:e.date,event:events[e.kind],note,change,balance};
        });
        const receive=i.open?'<button id="lr-receive">Receive payment</button>':'';
        const pay=i.open && !i.held ? `<a class="action primary" href="#member/${i.householdId}/pay/${i.id}">Preview member payment</a>`:'';
        const adjustment=activity.filter(e=>['Voided','Written off'].includes(e.event)).reduce((n,e)=>n-e.change,0);
        if (!mount(back+heading('Invoice #'+i.id,'Issued '+day(i.date)+' · Due '+day(i.due),tools+receive+pay)+`
            <div class="lr-box lr-document"><div><small>Billed to</small><h2>${account(i.householdId)}</h2>
            <p>${esc(fund(i.fund))} · ${esc(i.description)}</p></div>
            <div>${flag(i)}<strong>${usd(i.open)}</strong><small>Balance due</small></div></div>
            <div class="lr-summary">${metric('Invoice amount',i.amount)}${metric('Payments & credits',i.amount-i.open-adjustment)}
            ${metric('Adjustments',adjustment)}${metric('Outstanding',i.open)}</div>
            <div class="lr-table"><table aria-label="Invoice activity"><thead><tr><th>Date</th><th>Activity</th><th>Details</th>
                <th class="lr-num">Change</th><th class="lr-num">Balance</th></tr></thead><tbody>
                ${activity.map(e=>`<tr><td>${day(e.date)}</td><td data-label="Activity">${e.event}</td>
                 <td data-label="Details">${esc(e.note)}</td><td class="lr-num" data-label="Change">${usd(e.change)}</td>
                 <td class="lr-num" data-label="Balance">${usd(e.balance)}</td></tr>`).join('')}</tbody></table></div>
            <div class="lr-links"><a href="#household/${i.householdId}">Open household ledger →</a>
            <a href="#contacts/${i.householdId}">Contact details</a><a href="#notices/${i.householdId}">Preview notices</a></div>`)) return;
        if(receive)get('#lr-receive').onclick=()=>openForm('payment',i);
        get('[data-export]').onclick=()=>exportRows('Invoice-'+i.id+'-'+today,[['Invoice',()=>i.id],['Household',()=>family(i.householdId)],
            ['Fund',()=>fund(i.fund)],['Due',()=>i.due],['Date',e=>e.date],['Activity',e=>e.event],['Details',e=>e.note],
            ['Change (cents)',e=>e.change],['Balance (cents)',e=>e.balance]],activity);
        return;
    }

    const statuses=[['','All statuses'],['unpaid','Unpaid'],['overdue','Overdue'],['partial','Partially paid'],
        ['held','On hold'],['paid','Paid'],['void','Voided'],['written off','Written off']];
    const filters=aging ? [['','All ages'],...ageBands] : receipts ? [['','All methods'],...Object.entries(methods).filter(([key])=>key!=='credit')] : statuses;
    const subject=aging?'Receivables aging':receipts?'Payment receipts':'Invoices';
    const intro=aging?'Unpaid amounts grouped by days past due on '+printDate:receipts?
        'Payments received through '+printDate+' · Credit memos excluded':'All households · As of '+printDate;
    if (!mount(heading(subject,intro,tools+(invoices?receiptButton+openInvoice:receipts?receiptButton:''))+
        (invoices?'':tabs)+'<div class="lr-summary" id="lr-summary"></div>'+
        `<div class="lr-filters">
            <label>Search<input id="lr-query" type="search" placeholder="${aging?'Household or account #':receipts?'Household or reference':'Invoice #, name or description'}" autocomplete="off"></label>
            <button id="lr-more" aria-expanded="false">Filters</button>
            <label>${aging?'Age':receipts?'Method':'Status'}<select id="lr-filter">${filters.map(([k,v])=>option(k,v)).join('')}</select></label>
            <label>Fund<select id="lr-fund">${option('','All funds')+office.funds.map(f=>option(f.id,f.name)).join('')}</select></label>
            ${aging?'':`<label>${receipts?'Received':'Issued'} from<input type="date" max="${today}" id="lr-from"></label>
                <label>Through<input type="date" max="${today}" id="lr-to"></label>`}
            <button id="lr-clear">Reset</button>
        </div>
        <div id="lr-meta" role="status"></div>
        <label class="lr-mobile-sort">Sort by<select id="lr-sort"></select></label>
        <div class="lr-table lr-${page}"><table aria-label="${subject}"><thead></thead><tbody></tbody><tfoot></tfoot></table></div>
        <div class="lr-pages"><button id="lr-prev">Previous</button><span id="lr-page"></span><button id="lr-next">Next</button></div>
        <p>${aging?'Current includes invoices due today. Unapplied credits are separate until assigned to invoices.':
            receipts?'Each fund share appears separately. Voided payments are excluded from totals. Refunds and returns are shown against the original receipt as of '+printDate+'.':
            'Invoice totals exclude voids. Unpaid includes held invoices. Select an invoice number to review activity.'}</p>`)) return;
    const q=get('#lr-query'), choice=get('#lr-filter'), selected=get('#lr-fund'), from=get('#lr-from'), to=get('#lr-to');
    selected.value=initial.fund || '';
    if (preset) choice.value=part;
    const source=data.filter(r=>aging?r.open>0:!receipts || r.method!=='credit').map(r=>{
        const name=family(r.householdId);
        const base={...r,name,fundName:fund(r.fund)};
        if (aging) {
            const n=daysBetween(r.due,today);
            return {...base,band:ageBands[n<=0?0:n<=30?1:n<=60?2:n<=90?3:4][0]};
        }
        if (receipts) return {...base,received:r.voided?0:r.amount,returned:r.voided?0:r.refunded,net:r.amount-r.refunded,applied:r.allocations[0]?.invoiceId ?? 0,
            methodName:methods[r.method] || r.method};
        return {...base,billed:r.status==='void'?0:r.amount};
    });
    const money=(key,label)=>[key,label,r=>usd(r[key]),true];
    const person=['name','Household',r=>account(r.householdId)];
    const columns=aging ? [person,...ageBands.map(([k,label])=>money(k,label)),money('open','Total')] : receipts ?
        [['date','Received',r=>day(r.date)+'<small>#'+r.id+'</small>'],person,
         ['methodName','Method',r=>esc(r.methodName)+'<small>'+esc(r.reference||'')+'</small>'],
         ['fundName','Fund',r=>esc(r.fundName)],money('received','Amount'),money('returned','Returned'),money('net','Net'),
         ['applied','Applied to',r=>r.voided?'Voided':r.allocations.map(a=>link(a.invoiceId)).join(', ')||'—']] :
        [['id','Invoice',r=>link(r.id)],['date','Issued',r=>day(r.date)],
         ['name','Household',r=>account(r.householdId)+'<small>'+esc(r.description)+'</small>'],
         ['fundName','Fund',r=>esc(r.fundName)],['due','Due',r=>day(r.due)],['status','Status',flag],
         money('amount','Amount'),money('open','Balance')];
    const csv=[['Household ID',r=>r.householdId],['Household',r=>r.name]];
    if (aging) csv.push(['As of',()=>today],['Fund',()=>selected.value?fund(selected.value):'All funds'],
        ...ageBands.map(([k,label])=>[label+' (cents)',r=>r[k]]),['Open (cents)',r=>r.open]);
    else if (receipts) csv.push(['Receipt',r=>r.id],['Received',r=>r.date],['Method',r=>r.methodName],['Reference',r=>r.reference],
        ['Fund',r=>r.fundName],['Voided',r=>r.voided?'Yes':'No'],['Amount (cents)',r=>r.amount],['Returned (cents)',r=>r.returned],
        ['Net (cents)',r=>r.net],['Unapplied (cents)',r=>r.available],['Invoice IDs',r=>r.allocations.map(a=>a.invoiceId).join(', ')]);
    else csv.push(['Invoice',r=>r.id],['Issued',r=>r.date],['Due',r=>r.due],['Fund',r=>r.fundName],
        ['Description',r=>r.description],['Status',r=>r.status],['Held',r=>r.held?'Yes':'No'],['Amount (cents)',r=>r.amount],['Balance (cents)',r=>r.open]);
    let rows=[], index=0, sort=aging?'open':'date', reverse=true;
    const size=50;
    const mobileSort=get('#lr-sort');
    mobileSort.innerHTML=columns.map(([k,label])=>option(k+'-asc',label+' ↑')+option(k+'-desc',label+' ↓')).join('');
    mobileSort.onchange=()=>{
        const [key,direction]=mobileSort.value.split('-');
        sort=key;reverse=direction==='desc';refresh();
    };
    function draw(print=false) {
        mobileSort.value=sort+(reverse?'-desc':'-asc');
        const visible=print ? rows:rows.slice(index*size,(index+1)*size);
        get('thead').innerHTML='<tr>'+columns.map(([k,label,,num])=>
            `<th scope="col" aria-sort="${sort===k?reverse?'descending':'ascending':'none'}" class="${num?'lr-num':''}">
            <button data-sort="${k}">${label}${sort===k?reverse?' ↓':' ↑':''}</button></th>`).join('')+'</tr>';
        get('tbody').innerHTML=visible.map(r=>'<tr>'+columns.map(([,label,render,num])=>
            `<td class="${num?'lr-num':''}" data-label="${label}">${render(r)}</td>`).join('')+'</tr>').join('') ||
            `<tr><td class="lr-empty" colspan="${columns.length}">No matches. Try another filter.</td></tr>`;
        get('tfoot').innerHTML=!rows.length?'':'<tr>'+columns.map(([k,,,num],i)=>num?
            `<td class="lr-num">${usd(sum(rows,k==='amount'?'billed':k))}</td>`:i?'<td></td>':'<th scope="row">Total</th>').join('')+'</tr>';
        get('#lr-prev').disabled=index===0;
        get('#lr-next').disabled=(index+1)*size>=rows.length;
        get('#lr-page').textContent='Page '+(index+1)+' of '+Math.max(1,Math.ceil(rows.length/size));
        get('.lr-pages').hidden=rows.length<=size;
        get('[data-export]').disabled=!rows.length;
    }
    const compare=new Intl.Collator('en-US',{numeric:true,sensitivity:'base'});
    function refresh() {
        const term=q.value.trim().toLowerCase();
        const invalid=from && (from.value && to.value && from.value>to.value || !from.validity.valid || !to.validity.valid);
        const matches=r=>{
            if (invalid || selected.value && r.fund!==selected.value) return false;
            if (from && ((from.value && r.date<from.value) || (to.value && r.date>to.value))) return false;
            const words=aging?[r.name,'#'+r.householdId]:[r.name,'#'+r.id,r.description,r.reference,r.fundName];
            if (/^#\d+$/.test(term) ? Number(term.slice(1))!==(aging?r.householdId:r.id)
                : term && !words.join(' ').toLowerCase().includes(term)) return false;
            const key=choice.value;
            if (!key) return true;
            if (aging) return r.band===key;
            if (receipts) return r.method===key;
            if (key==='unpaid') return r.open>0;
            if (key==='held') return r.held && r.open;
            if (key==='partial') return r.open>0 && r.open<r.amount;
            return r.status===key;
        };
        rows=source.filter(matches);
        if (aging) {
            const totals=new Map();
            for (const r of rows) {
                if (!totals.has(r.householdId)) totals.set(r.householdId,{name:r.name,householdId:r.householdId,open:0,
                    current:0,d1_30:0,d31_60:0,d61_90:0,d91plus:0});
                const h=totals.get(r.householdId);
                h.open+=r.open;
                h[r.band]+=r.open;
            }
            rows=[...totals.values()];
        }
        rows.sort((a,b)=>{
            const delta=typeof a[sort]==='number'?a[sort]-b[sort]:compare.compare(a[sort],b[sort]);
            return (delta || (a.id??a.householdId)-(b.id??b.householdId)) * (reverse?-1:1);
        });
        const n=rows.length;
        const noun=aging?'household':receipts?'receipt':'invoice';
        get('#lr-meta').textContent=invalid?'Choose an ordered date range ending by '+printDate+'.':
            n+' '+noun+(n===1?'':'s')+' · '+[q.value.trim(),choice.value&&choice.selectedOptions[0].text,
                selected.value?fund(selected.value):'All funds',from?.value && 'from '+day(from.value),to?.value && 'through '+day(to.value)].filter(Boolean).join(' · ');
        const open=receipts?0:sum(rows,'open');
        get('#lr-summary').innerHTML=aging?
            metric('Outstanding',open)+metric('Current',sum(rows,'current'))+metric('Overdue',open-sum(rows,'current'),'late')+metric('91+ days',sum(rows,'d91plus')):
            receipts?metric('Received',sum(rows,'received'))+metric('Refunds & returns',sum(rows,'returned'))+
            metric('Net receipts',sum(rows,'net'),'paid')+metric('Unapplied',sum(rows,'available')):
            metric('Billed',sum(rows,'billed'))+metric('Unpaid',open)+metric('Overdue',sum(rows.filter(i=>i.due<today),'open'),'late')+
            metric('Due today',sum(rows.filter(i=>i.due===today),'open'));
        index=0;
        draw();
    }
    get('.lr-filters').oninput=refresh;
    get('#lr-more').onclick=e=>{
        const expanded = root.classList.toggle('lr-expanded');
        e.currentTarget.setAttribute('aria-expanded',String(expanded));
        e.currentTarget.textContent=expanded?'Less':'Filters';
    };
    get('#lr-clear').onclick=()=>{for(const f of [q,choice,selected,from,to]) if(f) f.value='';refresh();q.focus();};
    get('thead').onclick=e=>{
        const target=e.target.closest('[data-sort]');
        if (!target) return;
        const key=target.dataset.sort;
        reverse=key===sort ? !reverse : false;
        sort=key;refresh();
        get('[data-sort="'+sort+'"]').focus({preventScroll:true});
    };
    for (const [name,step] of [['prev',-1],['next',1]]) get('#lr-'+name).onclick=()=>{
        index+=step;draw();get('.lr-table').scrollIntoView({block:'start'});
    };
    get('[data-export]').onclick=()=>exportRows(subject.replaceAll(' ','-')+'-'+today,csv,rows);
    printing=new AbortController();
    const {signal}=printing;
    window.addEventListener('beforeprint',()=>draw(true),{signal});
    window.addEventListener('afterprint',()=>draw(),{signal});
    window.addEventListener('hashchange',()=>printing.abort(),{once:true,signal});
    refresh();
}
