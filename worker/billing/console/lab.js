import {mountBooks} from './lab-books.js';
import {mountGateway} from './lab-gateway.js';
import {mountContacts} from './lab-contacts.js';
import {mountPayments} from './lab-payments.js';
import {mountReports} from './lab-reports.js';
import {diagnostics,issuesPage} from './lab-diagnostics.js';
import {addDays,occurrence} from './calendar.mjs';

const byId=id=>document.getElementById(id);
const links=[
    ['desk','Home','M3 11 12 3l9 8v10h-6v-7H9v7H3z'],
    ['manager','Manager','M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'],
    ['accounts','Households','M3 20v-2a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0m3-3a4 4 0 0 1 0 7m2 3q4 1 3 6'],
    ['invoices','Invoices','M5 2h14v20l-4-2-3 2-3-2-4 2zM9 7h6M9 11h6M9 15h3'],
    ['payments','Payments','M2 5h20v14H2zM2 10h20M6 15h3'],
    ['donations','Donations','M12 21 4 13Q-1 7 5 4q4-2 7 2 3-4 7-2 6 3 1 9Z'],
    ['groups','Billing groups','M3 7h16v14H3zM6 3h15v14M7 11h8M7 16h5'],
    ['schedules','Schedules','M3 6h18v15H3zM3 11h18M8 3v5M16 3v5M8 15h3M14 15h2'],
    ['contacts','Contacts','M6 3h14v18H6zM3 7h4M3 12h4M3 17h4M11 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0M10 16q3-4 6 0'],
    ['notices','Statements & notices','M2 5h20v14H2zM2 5l10 8L22 5'],
    ['gateway','Gateway activity','M3 6h17M16 2l4 4-4 4M21 18H4m4-4-4 4 4 4'],
    ['books','Accounting','M4 3h16v18H4zM8 3v18M12 8h5M12 12h5M12 16h5'],
    ['reports','Reports','M4 21V3M3 20h18M8 16v-5M13 16V5M18 16V8'],
    ['funds','Funds','M2 9 12 3l10 6ZM5 13v5M12 13v5M19 13v5M2 21h20'],
    ['member','Member portal','M3 20v-1a9 6 0 0 1 18 0v1M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0'],
    ['activity','Activity log','M3 12a9 9 0 1 0 2-6L3 8M3 3v5h5M12 7v6l4 2'],
    ['issues','Error reports','M12 3 2 21h20zM12 9v5M12 17v.2'],
    ['settings','Settings','M3 7h8m5 0h5M3 17h5m5 0h8M11 4h5v6h-5zM8 14h5v6H8z'],
];
const icon=path=>`<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>`;
const navAliases={household:'accounts',group:'groups',import:'accounts'};
let current, wired=false;
function menu(open) {
    document.body.classList.toggle('menu-open',open);
    byId('menu-cover').hidden=!open;
    byId('menu-open').setAttribute('aria-expanded',String(open));
    byId('work-area').inert=open;
    if(!open) createMenu(false);
}
function createMenu(open) {
    byId('create-list').hidden=!open;
    byId('create').setAttribute('aria-expanded',String(open));
}
function visibleLinks(lab) {
    return links.filter(([key])=>key==='issues'?lab.owner:['books','gateway'].includes(key)?lab.accounting:true);
}
function setup(ctx,section) {
    current=ctx;
    const {esc,office,day}=ctx;
    const allowed=visibleLinks(office.lab);
    byId('office-nav').innerHTML=allowed.map(([route,label,path])=>
        `<a href="#${route}" id="nav-${route}" aria-current="${(navAliases[section]||section)===route?'page':'false'}">
          ${icon(path)}<span>${label}</span>${route==='issues'&&office.lab.pending?`<b>${office.lab.pending}</b>`:''}</a>`
    ).join('');
    byId('org').textContent=office.lab.title;
    byId('demo-day').textContent=day(office.today)+' ›';
    document.title=(links.find(([route])=>route===section)?.[1]||'Shul office')+' · '+office.lab.title+' demo';
    if(wired)return;
    wired=true;
    byId('journal').hidden=!office.lab.owner;
    byId('create-list').innerHTML=`<button data-form="household">Household</button><button data-form="invoice">Invoice</button>
        <button data-form="payment">Receive payment</button><a href="#donations/new">Donation</a>
        <a href="#groups/new">Billing group</a><a href="#import">Import households</a>`;
    byId('create-list').onclick=e=>{
        const action=e.target.closest('[data-form]')?.dataset.form;
        if(action){menu(false); current.openForm(action);}
    };
    byId('create').onclick=()=>createMenu(byId('create-list').hidden);
    byId('mobile-create').onclick=()=>{menu(true);createMenu(true);byId('create').focus();};
    byId('menu-open').onclick=()=>{menu(true);byId('menu-close').focus();};
    byId('menu-close').onclick=byId('menu-cover').onclick=()=>menu(false);
    const search=byId('quick-find'),results=byId('quick-results');
    const compact=matchMedia('(max-width:760px)');
    const hint=()=>{search.placeholder=compact.matches?'Search':'Find a household, invoice # or tool';};
    hint();
    compact.addEventListener('change',hint);
    function closeSearch(){results.hidden=true;search.value='';}
    search.oninput=search.onfocus=()=>{
        const term=search.value.toLowerCase().trim();
        const items=[...visibleLinks(current.office.lab).map(([path,label])=>[path,label]),...current.office.households.map(h=>['household/'+h.id,h.name+' · #'+h.id])];
        const found=items.filter(([,label])=>label.toLowerCase().includes(term))
            .sort((a,b)=>Number(b[1].toLowerCase().startsWith(term))-Number(a[1].toLowerCase().startsWith(term))).slice(0,9);
        const number=/^(?:invoice *|inv *)?#?([1-9]\d{0,8})$/.exec(term)?.[1];
        if(number){
            const family=current.office.households.find(h=>h.id===Number(number));
            if(family)found.unshift(['household/'+number,family.name+' · #'+number]);
            found.unshift(['invoices/'+number,'Open invoice #'+number]);
        }
        results.innerHTML=[...new Map(found)].map(([path,label])=>`<a href="#${path}">${esc(label)}</a>`).join('')||'<p>No results</p>';
        results.hidden=false;
    };
    search.onkeydown=e=>{if(['Enter','ArrowDown'].includes(e.key)&&!results.hidden){e.preventDefault();results.querySelector('a')?.[e.key==='Enter'?'click':'focus']();}};
    document.addEventListener('click',e=>{
        const link=e.target.closest('a');
        if(link||!e.target.closest('.desk-search'))closeSearch();
        if(link)menu(false);
        if(!e.target.closest('#sidebar,#mobile-create'))createMenu(false);
    });
    document.addEventListener('keydown',e=>{
        if(e.key==='Escape'){menu(false);closeSearch();}
    });
    matchMedia('(min-width: 951px)').addEventListener('change',()=>menu(false));
}
export const demo={
    error:()=>diagnostics.log('loading'),
    bindHousehold(form,invoice) {
        const select=form.elements.namedItem('householdId');
        if(!select)return;
        if(invoice) {
            select.value=String(invoice.householdId);
            select.disabled=true;
            return;
        }
        const input=form.querySelector('#bill-find');
        const choices=[...select.options].slice(1);
        input.oninput=()=>{
            const term=input.value.trim().toLowerCase();
            const id=/^#?(\d+)$/.exec(term)?.[1];
            const matches=choices.filter(o=>id ? o.value===id : o.label.toLowerCase().includes(term));
            select.replaceChildren(new Option(matches.length?'Choose a household ('+matches.length+')':'No matches',''),...matches);
            select.value=matches.length===1?matches[0].value:'';
            select.dispatchEvent(new Event('change',{bubbles:true}));
        };
    },
    familyLinks:id=>`<div class="family-links"><a href="#contacts/${id}">Edit contact</a><a href="#notices/${id}">Statement & notices</a><a href="#member/${id}">View as member →</a>${current.office.lab.owner?'<a href="#gateway">Adjust a gateway gift →</a>':''}</div>`,
    async mount(ctx) {
        const {route,office,screen,read,current}=ctx;
        const section=(route.slice(1).split('/')[0] || 'desk');
        setup(ctx,section);
        if(['accounts','household','schedules','funds','group','groups','import'].includes(section))return false;
        if(['member','donations','payments','contacts','notices'].includes(section)) {
            if(!['donations','payments'].includes(section))ctx.profile=await read('lab/profiles');
            if(!current())return true;
            await (['contacts','notices'].includes(section)?mountContacts:mountPayments)(ctx);
        } else if(['reports','invoices'].includes(section))await mountReports(ctx);
        else if(section==='books'||section==='gateway') {
            if(!office.lab.accounting)screen.innerHTML='<h1>Accounting access required</h1><p>Ask the owner to enable Accounting in the demo settings. Your other tools are still available.</p>';
            else if(section==='books')await mountBooks(ctx);
            else await mountGateway(ctx);
        }
        else if(section==='issues' && office.lab.owner)await issuesPage(ctx);
        else if(section==='clock')clock(ctx);
        else if(section==='settings')await settings(ctx);
        else if(section==='activity')await activity(ctx);
        else await home(ctx,section==='manager');
        return true;
    },
};

function control(path,label) {
    const symbol=links.find(([key])=>key===path.split('/')[0])?.[2] || links[2][2];
    return `<a href="#${path}">${icon(symbol)}${label}</a>`;
}
function summaryLink(path,label,amount,note,shade='') {
    return `<a class="desk-stat ${shade}" href="#${path}"><span>${label}</span><strong>${amount}</strong><small>${note}</small></a>`;
}
function panel(title,body,url,label) {
    return `<section class="card lab-panel"><div class="lab-panel-head"><h2>${title}</h2>
        ${url?`<a href="#${url}">${label} ›</a>`:''}</div>${body}</section>`;
}
const plural=(n,word)=>n.toLocaleString('en-US')+' '+word+(n===1?'':'s');
async function home(ctx,manager) {
    const {screen,office,read,usd,day,esc,current}=ctx;
    const report=await read('lab/overview');
    if(!current())return;
    const names=new Map(office.households.map(h=>[h.id,h.name]));
    const {unpaid,late,oldest,plans,attempts,received,notices,donations,giftCount}=report;
    const queue=office.schedules.filter(s=>s.upcoming[0]&&!s.paused);
    const next=queue.map(s=>s.upcoming[0].date).sort()[0];
    const title=`<div class="desk-title"><h1>${manager?'Manager':'Overview'}</h1>
        <div class="actions"><button data-action="payment">Receive payment</button><button class="primary" data-action="invoice">Create invoice</button></div></div>`;
    const stats=`<section class="desk-stats card">
        ${summaryLink('invoices/unpaid','Open invoices',usd(report.open),plural(unpaid,'unpaid invoice'))}
        ${summaryLink('invoices/overdue','Overdue',usd(report.overdue),plural(late,'past due invoice'),'warn')}
        ${summaryLink('reports/receipts','Payments received',usd(received),'All time, net of returns','green')}
        ${summaryLink('donations','Donations',usd(donations),plural(giftCount,'gift')+' after returns','green')}</section>`;
    const quick=`<div class="desk-shortcuts">
        ${control('groups/new','Create billing group')}${control('donations/new','Record donation')}${control('notices','Prepare statements')}${control('member','View as member')}
    </div>`;
    const list=(items)=>items.map(([path,title,value])=>`<a class="desk-item" href="#${path}"><span>${title}</span><b>${value} <i>›</i></b></a>`).join('');
    if(manager) {
        screen.innerHTML=title+quick+`<div class="manager-grid">${panel('Customers',list([
            ['accounts','Households',office.households.length],['contacts','Contact directory','Edit'],['import','Add households','Import'],
            ['member','Member portal','Preview']]))}
          ${panel('Sales & receivables',list([['invoices','Invoices',plural(unpaid,'open bill')],['groups','Billing groups',office.groups.length],
            ['schedules','Active schedules',queue.length],['reports/aging','A/R aging',usd(report.overdue)+' overdue']]))}
          ${panel('Payments',list([['payments','Test payments',attempts],['payments','Payment plans',plans],
            ['donations','Donations',usd(donations)],['funds','Funds',office.funds.length]]))}
          ${office.lab.accounting?panel('Accounting',list([
              ['books','General ledger','Open'],['books/chart','Chart of accounts','View'],['books/journal','Journal entry','New'],
              ['gateway','Gateway activity','Review'],['books/bank','Bank reconciliation','Match'],['books/trial','Trial balance','View'],
              ['books/income','Income statement','View'],['books/balance','Balance sheet','View'],['books/close','Close period','Review']])):''}
          ${panel('Communications',list([['notices','Statements & reminders','Preview'],['notices/outbox','Demo outbox',notices],['clock','Advance demo date',day(office.today)]]))}
          ${panel('Office controls',list([['reports','Financial reports','Open'],['activity','Activity log','View'],
            ...(office.lab.owner?[['issues','Open error reports',office.lab.pending]]:[]),['settings','Connections & access','Manage']]))}
        </div>`;
        return;
    }
    const bands=[['current','Current'],['d1_30','1–30 days'],['d31_60','31–60 days'],['d61_90','61–90 days'],['d91plus','91+ days']];
    const aging=panel('Accounts receivable',`<div class="lab-aging">${bands.map(([key,label])=>`<div><span>${label}</span>
        <progress aria-label="${label}" value="${report.aging[key]}" max="${Math.max(1,report.open)}"></progress><b>${usd(report.aging[key])}</b></div>`).join('')}</div>`,'reports/aging','Aging report');
    const tasks=panel('Coming up',list([
        ['schedules','Next invoice run',next?day(next):'None'],
        ['groups',plural(office.groups.length,'billing group'),plural(queue.length,'schedule')],
        ['payments','Scheduled payments',plural(plans,'plan')],
        ['notices/outbox','Demo outbox',plural(notices,'preview')],
    ]),'clock','Advance date');
    const outstanding=panel('Oldest outstanding invoices',
        `<div class="lab-table-wrap"><table class="lab-table"><thead><tr><th>Invoice</th><th>Household</th><th class="desk-desc">Description</th><th>Due</th><th>Balance</th></tr></thead>
        <tbody>${oldest.map(i=>`<tr><td><a href="#invoices/${i.id}">#${i.id}</a></td>
        <td><a href="#household/${i.householdId}">${esc(names.get(i.householdId))}</a></td>
        <td class="desk-desc">${esc(i.description)}</td><td class="${i.due<office.today?'late':''}">${day(i.due)}</td>
        <td>${usd(i.open)}</td></tr>`).join('')}</tbody></table></div>${unpaid?'':'<p class="empty">All invoices paid.</p>'}`,
        'invoices','All invoices');
    screen.innerHTML=title+stats+quick+`<div class="desk-grid">${aging}${tasks}</div>`+outstanding;
}

function clock(ctx) {
    const {screen,office,day,post,refresh}=ctx;
    const now=office.today;
    const next=office.schedules.filter(s=>!s.paused&&s.upcoming.length).map(s=>s.upcoming[0].date).sort()[0];
    screen.innerHTML=`<div class="title"><h1>Demo date</h1><p>Today in ${ctx.esc(office.lab.title)} is ${day(now)}.</p></div>
      <section class="card pad lab-advance">
        <h2>Run scheduled activity</h2>
        <p>Move the shared demo forward to issue invoices, check for external gateway activity, simulate card payments and prepare email and text previews. The date stays put between tests. No real messages or payments leave the demo.</p>
        <p>${next?'Next invoice run · '+day(next):'No invoices scheduled.'}</p>
        <div class="actions">${[ [addDays(now,1),'Tomorrow'],[addDays(now,7),'One week'],[occurrence(now,'monthly',1),'One month'],[occurrence(now,'quarterly',1),'One quarter']].map(([iso,label])=>`<button data-day="${iso}">${label}</button>`).join('')}</div>
        <form id="advance-form"><label>Process through<input type="date" required min="${addDays(now,1)}" max="${addDays(now,93)}" value="${addDays(now,1)}"></label>
        <label class="lab-check"><input type="checkbox" required> I understand this moves the demo date forward for all testers in this workspace.</label>
        <button class="primary" id="advance">Advance demo date</button><p role="alert"></p></form>
      </section>`;
    const form=byId('advance-form');
    const [date,confirm]=form.querySelectorAll('input');
    const change=()=>{confirm.checked=false;};
    date.oninput=change;
    screen.querySelectorAll('[data-day]').forEach(b=>b.onclick=()=>{date.value=b.dataset.day;change();});
    form.onsubmit=async e=>{
        e.preventDefault();
        if(byId('advance').disabled)return;
        byId('advance').disabled=true;
        const alert=form.querySelector('[role=alert]');
        alert.textContent='Processing scheduled activity…';
        try {
            const r=await post('lab/clock',{from:now,to:date.value});
            if(ctx.current())refresh(`Through ${day(r.today)} · ${plural(r.invoices,'invoice')}, ${plural(r.approved,'approved payment')}, ${r.declined} declined, ${plural(r.notices,'message preview')}.${r.gateway?' Gateway activity updated.':''}${r.held?' '+r.held+' payment plan(s) on hold. Review Gateway activity.':''}`);
        }catch(err){alert.textContent=err.message;if(ctx.current())byId('advance').disabled=false;}
    };
}

async function settings({screen,office,esc,read,post,current}) {
    const {owner,title,space}=office.lab;
    const place=space==='commons'?'maple':'commons';
    screen.innerHTML=`<div class="title"><h1>Settings</h1><p>${esc(title)} · Demo environment</p></div>
      <div class="manager-grid lab-settings-grid">
        ${panel('Workspace',`<div class="pad"><strong>${esc(title)}</strong><p>Each demo shul has a separate ledger, directory, test cards, clock and activity log.</p>
           ${owner?`<button id="switch-office">Switch to ${place==='maple'?'Maple Hill Shul':'Lakewood Commons'}</button>`:''}</div>`)}
        ${panel('Access',`<div class="pad"><strong>${owner?'Office owner':office.lab.accounting?'Demo accountant':'Demo tester'}</strong>
          <p>The owner can grant Shul office demo in My tools → People &amp; access. This permission covers fictional records only.</p>
          <p>The member portal lets staff test a fictional household. No real members are signed in.</p>
          ${owner&&space==='commons'?'<button type="button" id="go-roles" class="link">Manage accounting access ↓</button>':''}</div>`)}
        ${panel('Cardknox',`<div class="pad"><strong>Simulator · No gateway connected</strong>
          <p>Use the approved or declined test card in the member portal. Saved test cards only work in this demo. A future gateway connection requires server-side sandbox credentials and a verified customer match.</p>
          <a class="link" href="#member">Try a test card →</a>${office.lab.accounting?'<p><a class="link" href="#gateway">Review gateway activity →</a></p>':''}</div>`)}
        ${panel('Email and text',`<div class="pad"><strong>Preview only</strong><p>Invoice notices, due reminders and quarterly statements go to the demo outbox. Test delivery preferences in Contacts.</p><a class="link" href="#notices">Manage notices →</a></div>`)}
        ${panel('Diagnostics',`<div class="pad"><p>The demo records errors with the date, page, browser and a masked screen layout. It leaves out text, field values, identifiers and credentials. It keeps the 100 latest reports.</p>
        ${owner?'<a class="link" href="#issues">Review errors →</a>':''}</div>`)}
      </div>`;
    if(owner)byId('switch-office').onclick=()=>{
        const url=new URL(location.href);
        url.searchParams.set('space',place);url.hash='desk';
        location.replace(url.href);
    };
    if(!owner||space!=='commons')return;
    const area=document.createElement('section');
    area.id='demo-roles';
    area.className='card pad';
    area.tabIndex=-1;
    area.innerHTML='<h2>Accounting access</h2><p>Choose which testers can post journal entries, match simulated payments and close demo periods. Live billing access is separate. Changes to a tester’s tools reset this extra permission.</p><p role="status">Checking eligible testers…</p>';
    screen.append(area);
    byId('go-roles').onclick=()=>{area.focus();area.scrollIntoView({block:'center'});};
    const status=area.querySelector('[role=status]');
    try {
        const team=(await read('lab/team')).filter(a=>typeof a.name==='string');
        if(!current())return;
        status.textContent=team.length?'':'Give a tester Shul office demo access in People & access first.';
        for(const person of team){
            const row=document.createElement('div');
            row.className='line pad';
            const name=person.name;
            row.innerHTML='<strong></strong><button type="button" role="switch"></button>';
            const button=row.querySelector('button');
            function render(){
                row.querySelector('strong').textContent=name+(person.operator?' · #'+person.operator:'');
                button.setAttribute('aria-checked',String(person.enabled));
                button.setAttribute('aria-label','Accounting access for '+name);
                button.textContent=person.enabled?'Accounting on':'Accounting off';
                button.classList.toggle('primary',person.enabled);
            }
            button.onclick=async()=>{
                if(button.disabled)return;
                const {id,accessRevision,revision,enabled}=person;
                if(!confirm((enabled?'Remove':'Grant')+' demo accounting access for '+name+'?'))return;
                button.disabled=true;
                try {
                    const updated=await post('lab/team',{id,accessRevision,revision,enabled:!enabled});
                    if(!current())return;
                    Object.assign(person,updated);
                    render();
                    status.textContent='Saved. The tester can refresh their demo to see the change.';
                    button.disabled=false;
                } catch(error) {
                    status.textContent=error.message+' Reopen Settings to check this permission.';
                }
            };
            render();area.append(row);
        }
    }catch{status.textContent='The tester list could not load. Reopen Settings to retry.';}
}
async function activity({screen,office,esc,day,read,current}){
    const events=await read('lab/log');
    if(!current())return;
    screen.innerHTML=`<div class="title"><h1>Activity log</h1><p>${esc(office.lab.title)} · Most recent 150 actions</p></div>
        <div class="card lab-table-wrap"><table class="lab-table"><thead><tr><th>Recorded</th><th>Demo date</th><th>Role</th><th>Action</th><th>Details</th></tr></thead><tbody>
        ${events.map(e=>`<tr><td>${esc(new Date(e.recorded).toLocaleString())}</td><td>${day(e.day)}</td><td>${esc(e.actor)}${e.operator?' #'+e.operator:''}</td><td>${esc(e.action.replace(/([a-z])([A-Z])/g,'$1 $2'))}</td><td>${esc(e.summary)}</td></tr>`).join('')}
        </tbody></table></div>`;
}
