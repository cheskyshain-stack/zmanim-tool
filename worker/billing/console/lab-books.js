import {addDays} from './calendar.mjs';

// The authenticated sandbox service supplies accounting data and validates every write.
const sections = {
    ledger:'General ledger', chart:'Chart of accounts', journal:'Journal entry',
    trial:'Trial balance', balance:'Balance sheet', income:'Income statement',
    bank:'Bank reconciliation', close:'Close period',
};
const types = {asset:'Assets',liability:'Liabilities',equity:'Equity',income:'Income',expense:'Expenses'};
const reportPages = ['ledger','chart','trial','balance','income'];
const dollars = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
const money = cents => dollars.format(cents === 0 ? 0 : cents / 100);
const sum = (rows,field) => rows.reduce((n,row)=>n+row[field],0);
const normal = type => ['asset','expense'].includes(type) ? 1 : -1;
const amountCell = n => `<td class="bk-value">${n ? money(n) : '—'}</td>`;
const total = (title,amount) => `<div><small>${title}</small><strong>${money(amount)}</strong></div>`;
const firstDay='1900-01-01';
const closedMessage='<p class="bk-pad card">The books are closed through today. <a href="#clock">Advance the demo date</a> before posting an entry, a reversal or a deposit.</p>';

function cents(input,signed=false) {
    const s=input.value.trim();
    if(!/^-?(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(s) || (!signed&&s.startsWith('-'))) {
        input.focus();
        throw new Error('Enter a dollar amount with up to two decimal places.');
    }
    const [whole,part='']=s.replace('-','').split('.');
    const n=Number(whole)*100 + Number(part.padEnd(2,'0'));
    if (!Number.isSafeInteger(n)) throw new Error('Enter a smaller amount.');
    return s.startsWith('-') ? -n : n;
}

function download(name,rows) {
    const cell=value=>{
        let s=String(value??'');
        if(typeof value==='string' && (/^[\s\p{Cf}]*[=+\-@＝＋－＠]/u.test(s)||/^[\t\r\n]/.test(s)))s="'"+s;
        return '"'+s.replaceAll('"','""')+'"';
    };
    const csv=rows.map(row=>row.map(cell).join(',')).join('\r\n');
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob(['\uFEFF',csv,'\r\n'],{type:'text/csv;charset=utf-8'}));
    a.download='Demo-'+name+'.csv';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1500);
}

// Retries of the same submission must have the same operation key, even if
// the first response was lost. The service posts the entire entry atomically.
function save(ctx,form,build,message) {
    let previous,key,busy=false;
    form.onsubmit=async event=>{
        event.preventDefault();
        if(busy || !ctx.current())return;
        const error=form.querySelector('[role=alert]');
        const fields=form.querySelector('fieldset');
        error.textContent='';
        try {
            const data=build(form.elements);
            const signature=JSON.stringify(data);
            if(signature!==previous){key=crypto.randomUUID();previous=signature;}
            busy=fields.disabled=true;
            await ctx.post('lab/books',{...data,key});
            if(ctx.current())ctx.refresh(message);
        } catch(err) {
            busy=fields.disabled=false;
            error.textContent=err.message || 'Could not confirm this change. Try the same entry again.';
            error.focus();
        }
    };
}

function form(id,body,label) {
    return `<form class="bk-form" id="books-${id}"><fieldset>${body}
        <button class="primary" type="submit">${label}</button></fieldset>
        <p tabindex="-1" role="alert"></p></form>`;
}

function table(headers,rows,footer='') {
    return `<div class="bk-scroll" tabindex="0"><table class="bk-table">
        <thead><tr>${headers.map(h=>`<th scope="col" class="${h.startsWith('$')?'bk-value':''}">${h.replace(/^\$/,'')}</th>`).join('')}</tr></thead>
        <tbody>${rows}</tbody>${footer ? `<tfoot>${footer}</tfoot>` : ''}</table></div>`;
}

export async function mountBooks(ctx) {
    const {screen,office,route,esc,day,read,post,current,option,navigate}=ctx;
    const [slug,query]=(route.split('/')[1]||'ledger').split('?');
    const page=Object.hasOwn(sections,slug)?slug:'ledger';
    const params=new URLSearchParams(query);
    const report=reportPages.includes(page);
    const from=report && ['ledger','income'].includes(page)?params.get('from')||'':'';
    const to=report?params.get('to')||'':'';
    const fund=report && office.funds.some(f=>f.id===params.get('fund'))?params.get('fund'):'';
    const account=params.get('account')||'';
    const caption=id=>office.funds.find(f=>f.id===id)?.name || id || 'All funds';
    const funds=office.funds.map(f=>option(f.id,f.name)).join('');
    const target=(next,code='')=>{
        const q=new URLSearchParams();
        if(reportPages.includes(next)){
            if(fund)q.set('fund',fund);
            if(from && ['ledger','income'].includes(next))q.set('from',from);
            if(to)q.set('to',to);
            if(next==='ledger'&&code)q.set('account',code);
        }
        return 'books/'+next+(q.size?'?'+q:'');
    };
    const top=`<div class="bk-head"><div><small>Accounting</small><h1>${sections[page]}</h1></div>
        ${report?'<div class="actions"><button id="books-print">Print</button><button id="books-csv">Export CSV</button></div>':''}</div>
        <nav aria-label="Accounting sections">${Object.entries(sections).map(([id,name])=>
            `<a href="#${esc(target(id))}" ${id===page?'aria-current="page"':''}>${name}</a>`).join('')}</nav>
        <label class="bk-switch">Accounting section<select>${Object.entries(sections).map(([id,name])=>option(target(id),name)).join('')}</select></label>`;
    let data;
    try {
        data=from||to||fund ? await post('lab/books',{type:'report',from,to,fund}) : await read('lab/books');
    } catch(err) {
        if(current())screen.innerHTML=`<section class="card pad"><h1>Accounting</h1><p role="alert">${esc(err.message)}</p>
          <a href="#books/ledger" class="link">Show all dates and funds</a> <button data-action="refresh">Try again</button></section>`;
        return;
    }
    if(!current())return;
    const {today,closedThrough,accounts}=data;
    const labels=new Map(accounts.map(a=>[a.code,a.name]));
    const asOf=day(data.to);
    const period=from?day(from)+' to '+asOf:(['ledger','income'].includes(page)?'Through ':'As of ')+asOf;
    const filters=report?`<form id="books-filter" class="bk-grid card">
        <label>Fund<select name="fund">${option('','All funds')+funds}</select></label>
        ${['ledger','income'].includes(page)?`<label>From<input type="date" name="from" min="${firstDay}" max="${today}" value="${esc(from)}"></label>`:''}
        <label>Through<input type="date" name="to" min="${firstDay}" max="${today}" value="${esc(data.to)}" required></label>
        <button type="submit">Apply</button><a class="link" href="#books/${page}">Reset</a>
        <span role="alert" tabindex="-1"></span></form>
        <p class="bk-caption">${esc(caption(fund))} · ${period}</p>`:'';
    const env={...ctx,data,funds,fund,account,labels,caption,target};
    screen.innerHTML=`<section id="books">${top}
      <p class="bk-stamp">${esc(office.lab.title)} · Fictional records · ${closedThrough?'Closed through '+day(closedThrough):'No closed periods'}</p>
      ${closedThrough===today&&['ledger','journal','bank'].includes(page)?closedMessage:''}
      ${filters}<div id="books-body"></div></section>`;
    const $=s=>screen.querySelector(s);
    const select=$('.bk-switch select');
    select.selectedIndex=Object.keys(sections).indexOf(page);
    select.onchange=()=>navigate(select.value);
    const body=$('#books-body');
    const view={ledger,chart,journal,trial:statement,balance:statement,income:statement,bank,close:closing};
    const reportData=view[page](body,env,page);
    if(!report)return;
    const filter=$('#books-filter'),fields=filter.elements;
    fields.fund.value=fund;
    filter.onsubmit=e=>{
        e.preventDefault();
        const error=filter.querySelector('[role=alert]');
        if(fields.from?.value>fields.to.value){error.textContent='Choose a start date on or before the end date.';error.focus();return;}
        const q=new URLSearchParams(new FormData(filter));
        if(!q.get('fund'))q.delete('fund');
        if(!q.get('from'))q.delete('from');
        const code=$('#books-which')?.value;
        if(code)q.set('account',code);
        const url='books/'+page+'?'+q;
        if(route==='#'+url)ctx.refresh();
        else navigate(url);
    };
    $('#books-csv').onclick=()=>download(page+'-'+data.to,[
        ['Demo',office.lab.title], [sections[page],caption(fund),period], ...reportData.csv()
    ]);
    $('#books-print').onclick=()=>{
        reportData.before?.();
        try{window.print();}finally{reportData.after?.();}
    };
}

function accountLink(ctx,a) {
    return `<a href="#${ctx.esc(ctx.target('ledger',a.code))}">${ctx.esc(a.code+' · '+a.name)}</a>`;
}

function chart(body,ctx) {
    const {data,option}=ctx;
    const rows=data.accounts;
    body.innerHTML=`<section class="card bk-pad">
        <h2>Add an account</h2>
        <p>Choose a four-digit code starting with 1 for assets, 2 for liabilities, 3 for equity, 4 for income, or 5–9 for expenses.</p>
        ${form('account',`<div class="bk-grid">
            <label>Account code<input name="code" inputmode="numeric" pattern="[1-9][0-9]{3}" maxlength="4" required></label>
            <label>Account name<input name="name" required maxlength="80"></label>
            <label>Category<select name="category" required>${option('','Choose a category')+
                Object.entries(types).map(([value,label])=>option(value,label)).join('')}</select></label></div>`,'Add account')}
        </section>
        <section class="card"><div class="bk-pad"><h2>${rows.length} accounts</h2>
        <p>Select an account to see its entries. Protected accounts update automatically from office transactions.</p></div>
        ${table(['Account','Category','Posting','$Balance'],rows.map(a=>`<tr><th scope="row">${accountLink(ctx,a)}</th>
            <td>${types[a.type]}</td><td>${a.manual?'Manual allowed':'Protected'}</td>
            <td class="bk-value">${money(Math.abs(a.balance))}${a.balance? a.balance>0?' Dr':' Cr':''}</td></tr>`).join(''))}</section>`;
    save(ctx,body.querySelector('form'),f=>({type:'account',code:f.code.value,name:f.namedItem('name').value.trim(),category:f.category.value}),'Account added to the chart.');
    return {csv:()=>[['Code','Account','Category','Manual allowed','Debit balance','Credit balance'],
        ...rows.map(a=>[a.code,a.name,types[a.type],a.manual?'Yes':'No',Math.max(0,a.balance)/100,Math.max(0,-a.balance)/100])]};
}

function statement(body,ctx,page) {
    const {data}=ctx,{accounts,income,balanceSheet:b,trial:t}=data;
    if(page==='trial'){
        const difference=t.debit-t.credit;
        body.innerHTML=`<div class="bk-stats card">${total('Debits',t.debit)}${total('Credits',t.credit)}${total('Difference',difference)}</div>
            <section class="card">
            ${table(['Account','$Debit','$Credit'],accounts.map(a=>`<tr><th scope="row">${accountLink(ctx,a)}</th>
                ${amountCell(Math.max(0,a.balance))}${amountCell(Math.max(0,-a.balance))}</tr>`).join(''),
                `<tr><th scope="row">Total</th>${amountCell(t.debit)}${amountCell(t.credit)}</tr>`)}</section>`;
        return {csv:()=>[['Code','Account','Debit','Credit'],...accounts.map(a=>[a.code,a.name,Math.max(0,a.balance)/100,Math.max(0,-a.balance)/100]),
            ['','Total',t.debit/100,t.credit/100]]};
    }
    const incomePage=page==='income';
    const rows=[['Category','Code','Account','Amount']];
    const categories=incomePage?['income','expense']:['asset','liability','equity'];
    const parts=categories.map(type=>{
        const group=accounts.filter(a=>a.type===type);
        const amount=a=>normal(type)*(incomePage?a.debit-a.credit:a.balance);
        const subtotal=group.reduce((s,a)=>s+amount(a),0);
        const html=group.map(a=>{
            rows.push([types[type],a.code,a.name,amount(a)/100]);
            return `<tr><th scope="row">${accountLink(ctx,a)}</th><td class="bk-value">${money(amount(a))}</td></tr>`;
        }).join('');
        rows.push(['','','Total '+types[type].toLowerCase(),subtotal/100]);
        return `<section class="card">${table([types[type],'$Amount'],html,
            `<tr><th scope="row">Total ${types[type].toLowerCase()}</th><td class="bk-value">${money(subtotal)}</td></tr>`)}</section>`;
    });
    if(incomePage) {
        rows.push(['','','Net income',income.net/100]);
        body.innerHTML=`<div class="bk-stats card">${total('Income',income.revenue)}${total('Expenses',income.expenses)}
            ${total('Net income',income.net)}</div>${parts.join('')}`;
    } else {
        const totalRight=b.liabilities+b.equity+b.earnings;
        rows.push(['','','Cumulative earnings',b.earnings/100],['','','Liabilities, equity and earnings',totalRight/100],
            ['','','Difference',(b.assets-totalRight)/100]);
        body.innerHTML=`<div class="bk-stats card">${total('Assets',b.assets)}${total('Liabilities and net assets',totalRight)}
            ${total('Difference',b.assets-totalRight)}</div>${parts.join('')}
            <section class="card">${table(['Net assets and liabilities','$Amount'],
                `<tr><th scope="row">Equity</th><td class="bk-value">${money(b.equity)}</td></tr>
                <tr><th scope="row">Cumulative earnings</th><td class="bk-value">${money(b.earnings)}</td></tr>
                <tr><th scope="row">Liabilities</th><td class="bk-value">${money(b.liabilities)}</td></tr>`,
                `<tr><th scope="row">Liabilities and net assets</th><td class="bk-value">${money(totalRight)}</td></tr>`)}</section>`;
    }
    return {csv:()=>rows};
}

function ledger(body,ctx) {
    const {data,esc,option,labels,caption,day}=ctx;
    const all=[...data.journal].reverse();
    const households=new Map(ctx.office.households.map(h=>[h.id,h.name]));
    const family=j=>households.get(j.householdId)||'';
    const pageSize=25;
    let rows=all,offset=0;
    body.innerHTML=`<section class="card">
        <div class="bk-pad bk-grid bk-controls">
        <label>Account<select id="books-which">${option('','All accounts')+data.accounts.map(a=>option(a.code,a.code+' · '+a.name)).join('')}</select></label>
        <label>Find an entry<input id="books-find" type="search" placeholder="Household, description, ID or reference"></label>
        ${data.closedThrough===data.today?'':'<a class="link" href="#books/journal">+ Journal entry</a>'}</div>
        <div id="books-reversal"></div>
        <div id="books-roll"></div><div id="books-ledger"></div></section>`;
    const $=s=>body.querySelector(s),which=$('#books-which'),search=$('#books-find'),list=$('#books-ledger');
    if(labels.has(ctx.account))which.value=ctx.account;
    function display(printing=false){
        const code=which.value;
        const range=printing?rows:rows.slice(offset,offset+pageSize);
        const info=code?esc(code+' · '+labels.get(code))+' · ':'';
        const term=search.value.trim();
        const draw=(j,index)=>`<article class="bk-book">
            <div class="bk-book-head"><div><strong>${esc(j.description||j.kind||j.source)}</strong>
            ${family(j)?`<small><a href="#household/${j.householdId}">${esc(family(j))} · #${j.householdId}</a></small>`:''}
            <small>${day(j.date)} · ${esc(caption(j.fund))} · ${esc(j.id)} · ${esc(j.source)}</small>
            <small>${esc([j.reference,j.actor].filter(Boolean).join(' · '))}</small></div>
            ${j.reversible&&!printing&&data.closedThrough!==data.today?`<button type="button" data-reverse="${index}">Reverse</button>`:''}</div>
            ${table(['Account','$Debit','$Credit'],j.lines.map(l=>`<tr${code===l.code?' class="bk-found"':''}>
                <td>${esc(l.code+' · '+labels.get(l.code))}</td>${amountCell(l.debit)}${amountCell(l.credit)}</tr>`).join(''))}</article>`;
        const count=rows.length;
        const control=`<div class="bk-pager"><span role="status">${info}${term?'“'+esc(term)+'” · ':''}${count&& !printing?`${offset+1}–${offset+range.length} of `:''}${count} ${count===1?'entry':'entries'}</span>
            ${count>pageSize&&!printing?`<div class="actions">
             <button data-page="-1" ${offset?'':'disabled'}>Previous</button>
             <button data-page="1" ${offset+pageSize<count?'':'disabled'}>Next</button></div>`:''}</div>`;
        list.innerHTML=control+(count?range.map(draw).join(''):'<p class="empty">No matching entries. Try a different date, account or fund.</p>');
        list.querySelectorAll('[data-page]').forEach(btn=>btn.onclick=()=>{
            offset+=Number(btn.dataset.page)*pageSize;
            display();
            const move=list.querySelector('[data-page="'+btn.dataset.page+'"]:enabled')||list.querySelector('button:enabled');
            move?.focus();
        });
        list.querySelectorAll('[data-reverse]').forEach(btn=>btn.onclick=()=>{
            const entry=range[Number(btn.dataset.reverse)];
            correction($('#books-reversal'),ctx,entry);
        });
    }
    function filter(){
        const term=search.value.trim().toLowerCase();
        const a=data.accounts.find(a=>a.code===which.value);
        rows=all.filter(j=>(!a||j.lines.some(l=>l.code===a.code)) &&
            (!term||[j.id,j.description,j.reference,j.actor,family(j),j.householdId?'#'+j.householdId:''].join(' ').toLowerCase().includes(term)));
        $('#books-roll').innerHTML=a&&!term?`<div class="bk-stats">
            ${total('Opening (debit less credit)',a.opening)}${total('Debits',a.debit)}${total('Credits',a.credit)}${total('Closing (debit less credit)',a.balance)}</div>`:'';
        offset=0;
        display();
    }
    which.onchange=search.oninput=filter;
    filter();
    return {before:()=>display(true),after:()=>display(),
        csv:()=>[['Entry','Date','Fund','Household','Household ID','Source','Description','Reference','Actor','Code','Account','Debit','Credit'],
            ...rows.flatMap(j=>j.lines.map(l=>[j.id,j.date,caption(j.fund),family(j),j.householdId,j.source,j.description,j.reference,j.actor,l.code,labels.get(l.code),l.debit/100,l.credit/100]))]};
}

function dateInput(data,name='date',value=data.today) {
    const min=data.closedThrough?addDays(data.closedThrough,1):firstDay;
    return `<input name="${name}" type="date" required min="${min}" max="${data.today}" value="${value}">`;
}

function correction(el,ctx,entry) {
    const {esc,data}=ctx;
    const manual=!!entry.id;
    const label=manual?'Reverse entry':'Undo deposit match';
    const subject=manual?entry.id+' · '+entry.description:entry.batch+' · '+money(entry.net);
    el.innerHTML=`<section class="bk-pad bk-alert">
        <h2>${label}</h2><p>${esc(subject)}</p>
        <p>${manual?'The original entry stays in the ledger. A new entry offsets its debits and credits.':
        'The selected transactions return to the unmatched list. This changes the demo ledger only.'}</p>
        ${form('correct',`<div class="bk-grid">
            ${manual?`<label>Reversal date${dateInput(data)}</label>`:''}
            <label>Reason<input name="reason" required maxlength="160"></label><button type="button">Cancel</button></div>`,label)}
        </section>`;
    el.querySelector('button[type=button]').onclick=()=>el.replaceChildren();
    el.querySelector('input[name=reason]').focus();
    save(ctx,el.querySelector('form'),f=>({
        ...manual?{type:'reverse',id:entry.id,date:f.date.value}:{type:'unmatch',batch:entry.batch},
        reason:f.reason.value.trim()
    }),manual?'Reversal posted to the general ledger.':'Deposit match undone.');
}

function journal(body,ctx) {
    if(ctx.data.closedThrough===ctx.data.today)return;
    const {data,option,funds}=ctx;
    const manual=data.accounts.filter(a=>a.manual);
    const choices=option('','Choose account')+manual.map(a=>option(a.code,a.code+' · '+a.name)).join('');
    body.innerHTML=`<section class="card bk-pad">
        <h2>New journal entry</h2>
        <p>Use one fund per entry. For example, debit operating expenses and credit the bank for an expense. Record member payments in Payments.</p>
        ${form('journal',`<div class="bk-grid">
            <label>Entry date${dateInput(data)}</label>
            <label>Fund<select name="fund" required>${option('','Choose fund')+funds}</select></label></div>
            <label>Description<input name="description" maxlength="160" required placeholder="Purpose of this entry"></label>
            <div id="books-lines"></div><button type="button" id="books-add">+ Add line</button>
            <div class="bk-stats" id="books-check" role="status"></div>`,'Post entry')}</section>`;
    const lines=body.querySelector('#books-lines');
    const add=body.querySelector('#books-add');
    const check=body.querySelector('#books-check');
    function addLine(){
        if(lines.children.length>=100)return;
        const line=document.createElement('div');
        line.className='bk-line';
        line.innerHTML=`<label>Account<select name="code" required>${choices}</select></label>
            <label>Debit ($)<input name="debit" inputmode="decimal" placeholder="0.00"></label>
            <label>Credit ($)<input name="credit" inputmode="decimal" placeholder="0.00"></label>
            <button type="button" aria-label="Remove journal line">×</button>`;
        lines.append(line);
        line.querySelector('button').onclick=()=>{line.remove();update();add.focus();};
        update();
        return line;
    }
    function amounts(){
        return [...lines.children].map(line=>{
            const [d,c]=line.querySelectorAll('input');
            return {code:line.querySelector('select').value,debit:d.value?cents(d):0,credit:c.value?cents(c):0};
        });
    }
    function update(){
        add.disabled=lines.children.length>=100;
        for(const button of lines.querySelectorAll('button'))button.disabled=lines.children.length<=2;
        const inputs=[...lines.querySelectorAll('input')];
        if(inputs.some(i=>i.value && !/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(i.value.trim()))){
            check.textContent='Use dollars and cents, such as 125.50.';
            return;
        }
        try {
            const rows=amounts(),debit=sum(rows,'debit'),credit=sum(rows,'credit');
            check.innerHTML=total('Total debits',debit)+total('Total credits',credit)+total('Difference',debit-credit);
        }catch(err){check.textContent=err.message;}
    }
    addLine();addLine();
    add.onclick=()=>addLine()?.querySelector('select').focus();
    lines.oninput=update;
    save(ctx,body.querySelector('form'),f=>{
        const lines=amounts();
        if(lines.some(l=>!!l.debit===!!l.credit))throw new Error('Enter either a debit or a credit on each line.');
        if(new Set(lines.map(l=>l.code)).size!==lines.length)throw new Error('Combine amounts for each account onto one line.');
        if(sum(lines,'debit')!==sum(lines,'credit'))throw new Error('Debits and credits must balance before posting.');
        return {type:'journal',description:f.description.value.trim(),date:f.date.value,fund:f.fund.value,lines};
    },'Entry posted. Review it in General ledger.');
}

function closing(body,ctx) {
    const {data,day,esc}=ctx;
    const {periods,closedThrough,today}=data;
    const available=closedThrough!==today;
    body.innerHTML=`<section class="card bk-pad">
        <h2>Close the books for all funds</h2>
        <p>Check the <a href="#books/trial">trial balance</a> and <a href="#books/bank">bank reconciliation</a> before closing. Review pending invoices, deposits and adjustments for this period.</p>
        ${available?form('close',`<label>Close through${dateInput(data,'through')}</label>
            <label class="bk-confirm"><input name="confirm" type="checkbox" required>
            I understand this permanently locks the selected date and all earlier dates for everyone in this demo workspace.</label>`,'Close period'):
        '<p>The books are closed through today. Advance the demo date to start the next period.</p>'}</section>
        <section class="card"><div class="bk-pad"><h2>Closing history</h2></div>
        ${periods.length?table(['Through','Closed by'],periods.map(p=>`<tr><td>${day(p.through)}</td><td>${esc(p.actor)}</td></tr>`).join('')):
            '<p class="empty">No closed periods yet.</p>'}</section>`;
    if(available){
        const form=body.querySelector('form');
        form.elements.through.oninput=()=>{form.elements.confirm.checked=false;};
        save(ctx,form,f=>({type:'close',through:f.through.value}),'Period closed for all funds.');
    }
}

function bank(body,ctx) {
    const {data,esc,day,caption}=ctx;
    const {unmatched,deposits,statements,today}=data;
    const closed=data.closedThrough===today;
    const bankAccount=data.accounts.find(a=>a.code==='1000');
    const line=row=>`<div class="bk-item">
        <label class="bk-confirm"><input type="checkbox" name="entryId" value="${row.entryId}">
            <span>${esc(row.householdName||'Household #'+row.householdId)} · ${money(row.amount)}
            <small>${day(row.date)} · ${esc(caption(row.fund))} · ${esc(row.kind)} #${row.entryId}</small>
            ${row.reference?`<small>${esc(row.reference)}</small>`:''}</span></label>
        <label>Fee ($)<input name="fee" inputmode="decimal" placeholder="0.00" disabled></label>
        </div>`;
    body.innerHTML=`<div class="bk-stats card">${total('Bank as of '+day(today),bankAccount.balance)}
        ${total('Unmatched activity',sum(unmatched,'amount'))}
        <div><small>Transactions to match</small><strong>${unmatched.length}</strong></div></div>
        <section class="card bk-pad"><h2>Match a bank deposit</h2>
        <p>Select the payments and returns included in one deposit, then enter each processing fee. Use a fictional reference and the net amount shown on the test statement.</p>
        ${closed?'<p>Unmatched transactions stay in clearing until the next open period.</p>':unmatched.length?form('reconcile',`<div class="bk-grid">
            <label>Deposit reference<input name="batch" maxlength="64" placeholder="DEMO-BATCH-1" required></label>
            <label>Settlement date${dateInput(data,'settled')}</label></div>
            <label>Find a transaction<input type="search" placeholder="Name, fund, ID or reference"></label>
            <div class="bk-pool">${unmatched.map(line).join('')}</div>
            <small id="books-count"></small>
            <div class="bk-stats" id="books-net" role="status"></div>
            <label>Net on statement ($)<input name="net" required placeholder="0.00"></label>`,'Match deposit'):
          '<p class="empty">No unmatched transactions. Record a test payment and return here to match it.</p>'}</section>
        <section class="card"><div class="bk-pad"><h2>Deposit history</h2></div><div id="books-undo"></div>
        ${deposits.length?table(['Reference','Settled','$Fees','$Net','Status'],deposits.map((d,i)=>`<tr>
            <td><details><summary>${esc(d.batch)}</summary>${d.items.map(item=>`<small>#${item.entryId} · ${money(item.fee)} fee</small>`).join('')}</details></td>
            <td>${day(d.settled)}</td>${amountCell(d.fee)}${amountCell(d.net)}
            <td>${!d.active?'Undone':d.settled<=data.closedThrough?'Closed':`<button type="button" data-unmatch="${i}">Undo match</button>`}</td>
            </tr>`).join('')):'<p class="empty">No deposit matches yet.</p>'}</section>
        <section class="card bk-pad"><h2>Check the bank statement</h2>
        <p>Compare the statement’s ending balance with the bank ledger across all funds on the same date. A later entry may change a previously verified balance.</p>
        ${form('statement',`<div class="bk-grid"><label>Statement through<input type="date" name="through" value="${today}" min="${firstDay}" max="${today}" required></label>
            <label>Ending balance ($)<input name="ending" required placeholder="0.00"></label></div>`,'Verify statement')}
        ${statements.length?table(['Through','$Statement','$Books','Status'],statements.map(row=>`<tr>
           <td>${day(row.through)}<small>${esc(row.actor)}</small></td>
           <td class="bk-value">${money(row.ending)}</td><td class="bk-value">${money(row.current)}</td>
           <td class="${row.stale?'late':'paid'}">${row.stale?'Review again':'Matched'}</td></tr>`).join('')):''}</section>`;
    body.querySelectorAll('[data-unmatch]').forEach(btn=>btn.onclick=()=>{
        correction(body.querySelector('#books-undo'),ctx,deposits[Number(btn.dataset.unmatch)]);
    });
    save(ctx,body.querySelector('#books-statement'),f=>({
        type:'statement',through:f.through.value,ending:cents(f.ending,true)
    }),'Statement balance verified.');
    const match=body.querySelector('#books-reconcile');
    if(!match)return;
    const items=[...match.querySelectorAll('.bk-item')].map((line,i)=>({
        line,row:unmatched[i],check:line.querySelector('[name=entryId]'),fee:line.querySelector('[name=fee]'),
        text:line.textContent.toLowerCase()
    }));
    const query=match.querySelector('[type=search]');
    const count=match.querySelector('#books-count'),summary=match.querySelector('#books-net');
    function calculate(){
        let gross=0,fees=0;
        const selected=[];
        for(const {row,check,fee} of items){
            if(!check.checked)continue;
            const amount=fee.value?cents(fee):0;
            if(amount>Math.abs(row.amount))throw new Error('The fee for #'+row.entryId+' exceeds its amount.');
            selected.push({entryId:row.entryId,fee:amount});
            gross+=row.amount;fees+=amount;
        }
        return {selected,gross,fees,net:gross-fees};
    }
    function update(){
        const term=query.value.trim().toLowerCase();
        let shown=0,marked=0;
        for(const {line,text,check,fee} of items){
            line.hidden=!check.checked&&!text.includes(term);
            if(!line.hidden)shown++;
            if(check.checked)marked++;
            fee.disabled=!check.checked;
        }
        count.textContent=`Showing ${shown} of ${items.length}. ${marked} selected. Selected items remain visible.`;
        try{
            const t=calculate();
            summary.innerHTML=total('Gross',t.gross)+total('Fees',t.fees)+total('Expected net',t.net);
        }catch(err){summary.textContent=err.message;}
    }
    match.oninput=update;
    update();
    save(ctx,match,f=>{
        const {selected,net}=calculate();
        if(!selected.length||selected.length>1000)throw new Error('Choose 1 to 1,000 transactions in this deposit.');
        if(cents(f.net,true)!==net)throw new Error('Check the deposit amount, transactions and fees. The statement must match the expected net.');
        return {type:'reconcile',batch:f.batch.value.trim(),settled:f.settled.value,items:selected,net};
    },'Deposit and fees recorded in the demo ledger.');
}
