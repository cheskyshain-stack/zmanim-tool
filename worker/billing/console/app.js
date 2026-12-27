import { request, isSite, canManage, demo } from './transport.js';
import { mountGroups } from './groups.js';
import { mountBulk } from "./bulk.js";
import { addDays, previewSchedule } from "./calendar.mjs";

const byId = id => document.getElementById(id);
const main = document.querySelector('main');
const modal = document.querySelector('dialog');
const form = modal.querySelector('form');
const esc = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const day = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US',
    { month:'short', day:'numeric', year:'numeric', timeZone:'UTC' });
const usd = cents => (cents / 100).toLocaleString('en-US',
    { style:'currency', currency:'USD', minimumFractionDigits: cents % 100 ? 2 : 0 });
const sum = numbers => numbers.reduce((a, b) => a + b, 0);
const option = (value, name) => `<option value="${esc(value)}">${esc(name)}</option>`;
const button = (action, label, id = '', style = '') =>
    `<button class="${style}" data-action="${action}" data-id="${id}">${label}</button>`;
const empty = message => `<p class="empty">${message}</p>`;
const methods = {check:'Check', cash:'Cash', zelle:'Zelle', daf:'DAF', transfer:'Transfer'};
const frequencies = {monthly:'Monthly', quarterly:'Quarterly', yearly:'Yearly'};
const ages = {current:'Not yet overdue', d1_30:'1–30 days', d31_60:'31–60 days',
    d61_90:'61–90 days', d91plus:'91+ days'};
let office, household, pending = false, requestId = 0;
let query = '', filter = 'all', scheduleSearch = '', scheduleFilter = 'all';
let imported = [];
const fundName = id => esc(office.funds.find(f => f.id === id)?.name ?? id);
const methodName = id => esc(id === 'credit' ? 'Credit memo' : methods[id] ?? id);
const back = '<a class="back" href="#accounts">‹ All households</a>';
const liveSchedules = rows => rows.filter(s => !s.stopped && s.nextIndex < s.occurrences);

function navigate(hash) {
    // Keep My tools back navigation independent of the embedded console.
    if (window.top === window) location.hash = hash;
    else location.replace('#' + hash);
}

async function read(path) {
    const result = await request(path, { cache:'no-store' });
    if (!result.ok) throw new Error((await result.json().catch(()=>null))?.error || 'Could not load this screen.');
    return result.json();
}

async function load(message = '', month = '') {
    if (!main.isConnected) return;
    const id = ++requestId;
    const route = location.hash;
    const accountId = route.match(/^#household\/([1-9]\d*)$/)?.[1];
    const schedules = route === '#schedules';
    const funds = route === '#funds';
    const saved = route.match(/^#groups(?:\/([1-9]\d*|new))?$/);
    const named = saved?.[1] === 'new';
    const bulk = named || route === '#group' || route === '#import';
    modal.close();
    byId('status').textContent = message;
    byId('screen').inert = true;
    main.setAttribute('aria-busy', 'true');
    try {
        const [data, detail] = await Promise.all([read('office'),
            accountId ? read('households/' + accountId) : funds ? read('report') : null]);
        if (!main.isConnected || id !== requestId) return;
        office = data;
        household = accountId ? detail : null;
        if (!demo) {
            byId('nav-funds').setAttribute('aria-current', funds ? 'page' : 'false');
            byId('nav-groups').setAttribute('aria-current', saved ? 'page' : 'false');
            byId('nav-accounts').setAttribute('aria-current', schedules || funds || saved ? 'false' : 'page');
            byId('nav-schedules').setAttribute('aria-current', schedules ? 'page' : 'false');
        } else {
            const post = async (path,body) => {
                const res=await request(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
                const data=await res.json();
                if (!res.ok) throw new Error(data.error || 'Could not complete the request.');
                return data;
            };
            const ctx={screen:byId('screen'),route,office,esc,day,usd,option,navigate,read,post,refresh:load,
                current:()=>id===requestId && main.isConnected,
                openForm:(type,invoice)=>type==='household'?newHousehold():bill(type,invoice)};
            if (await demo.mount(ctx) || !ctx.current()) return;
        }
        if (saved && !named) {
            mountGroups({
                screen:byId('screen'), office, groupId:Number(saved[1]), esc, day, usd, option,
                month, refresh:value => load('',value),
            });
            return;
        }
        if (bulk) {
            mountBulk({
                screen:byId('screen'), office, named, importing:route === '#import',
                selected:imported, esc, day, usd, cents, option, isSite,
                billImported(ids) {
                    imported = ids;
                    navigate('group');
                },
            });
            imported = [];
            return;
        }
        byId('screen').innerHTML = funds ? fundReport(detail) : schedules ? schedulesPage() :
            household ? accountPage() : overview();
        if (schedules && office.schedules.length) {
            byId('schedule-search').value = scheduleSearch;
            byId('schedule-filter').value = scheduleFilter;
            byId('schedule-search').oninput = e => { scheduleSearch = e.target.value; listSchedules(); };
            byId('schedule-filter').onchange = e => { scheduleFilter = e.target.value; listSchedules(); };
            listSchedules();
        }
        if (byId('search')) {
            byId('search').value = query;
            byId('filter').value = filter;
            byId('search').oninput = e => { query = e.target.value; listHouseholds(); };
            byId('filter').onchange = e => { filter = e.target.value; listHouseholds(); };
            listHouseholds();
        }
    } catch (error) {
        if (!main.isConnected || id !== requestId) return;
        if (demo) demo.error(error);
        byId('screen').innerHTML = `<div class="card pad">${back}
            <h2>Couldn’t load the accounts.</h2>
            <p>Refresh to see the latest balances before recording anything else.</p>
            ${button('refresh', 'Refresh balances')}</div>`;
    } finally {
        if (main.isConnected && id === requestId) {
            main.removeAttribute('aria-busy');
            byId('screen').inert = false;
            main.focus({preventScroll:true});
            window.scrollTo(0, 0);
        }
    }
}

function heading(title, actions, caption) {
    return `<div class="line title">
        <div><h1>${esc(title)}</h1><p>${caption} · ${day(office.today)}</p></div>
        <div class="actions">${actions}</div></div>`;
}

function billActions() {
    return button('invoice', '+ New invoice') + button('payment', 'Record payment', '', 'primary');
}

function totals({open, overdue, available}) {
    return `<div class="card totals">
        <div>Outstanding<strong>${usd(open)}</strong></div>
        <div>Past due<strong class="late">${usd(overdue)}</strong></div>
        <div>Unapplied<strong class="paid">${usd(available)}</strong></div>
    </div>`;
}

const groupLink = `<div class="group-links">
    <a class="action group-link" href="#groups">Billing groups</a>
    <a class="action group-link" href="#group">Batch schedules</a>
</div>`;

function overview() {
    const rows = office.households;
    const total = key => sum(rows.map(h => h[key]));
    const open = total('open');
    const ready = liveSchedules(office.schedules).filter(s => !s.paused);
    return `${heading('Billing & balances', rows.length ? groupLink + billActions() : '', 'All funds')}
        ${totals({open, overdue:total('overdue'), available:total('available')})}
        <div class="columns">
        <section>
            <div class="line household-title">
                <h2>Households</h2>
                <div class="actions">
                    <a class="link" href="#import">Add many</a>
                    ${button('household','+ Add household','','link')}
                </div>
            </div>
            <div class="filters">
                <label class="search">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m16 16 5 5"/></svg>
                    <input type="search" id="search" aria-label="Find a household" placeholder="Name or account #" autocomplete="off">
                </label>
                <select id="filter" aria-label="Filter balances">
                    <option value="all">All balances</option>
                    <option value="overdue">Past due</option>
                    <option value="open">Outstanding</option>
                    <option value="available">Unapplied</option>
                    <option value="clear">Settled</option>
                    <optgroup label="Unpaid invoices">
                    ${Object.entries(ages).map(([key,label]) => option(key,label)).join('')}
                    </optgroup>
                </select>
            </div>
            <div class="card" id="results"></div>
            <small id="household-count" role="status"></small>
        </section>
        <aside>
            <section class="card pad">
                <div class="line"><h2>Invoice aging</h2>${button('filter','Show all','all','link')}</div>
                ${Object.entries(ages).map(([key,label]) => {
                    const amount = sum(rows.map(h => h.aging[key]));
                    return button('filter', `<span class="line">${label}<b>${usd(amount)}</b></span>
                        <progress max="${open || 1}" value="${amount}" aria-label="${label}"></progress>`,key,'age');
                }).join('')}
            </section>
            <section class="card pad">
                <h2>Scheduled bills</h2>
                <p>${ready.length} active · ${ready.filter(s=>s.upcoming[0]?.date <= office.today).length} ready to bill</p>
                <a href="#schedules" class="link">Manage schedules →</a>
            </section>
        </aside>
        </div>`;
}

function listHouseholds() {
    const term = query.trim().toLowerCase();
    const rows = office.households.filter(h =>
        (h.name.toLowerCase().includes(term) || String(h.id).includes(term.replace(/^#/, ''))) &&
        (filter === 'all' || (filter === 'clear' ? !h.open && !h.available : (h.aging[filter] ?? h[filter]) > 0)));
    byId('household-count').textContent = rows.length + ' of ' + office.households.length + ' households';
    byId('results').scrollTop = 0;
    byId('results').innerHTML = rows.map(h =>
        `<a class="row" href="#household/${h.id}">
            <div><strong>${esc(h.name)}</strong><small>Account #${h.id}</small></div>
            <div class="right"><b>${usd(h.open)}</b>
              ${h.overdue ? `<small class="late">${usd(h.overdue)} past due</small>` : ''}
              ${h.available ? `<small class="paid">${usd(h.available)} unapplied</small>` : ''}
              ${!h.overdue && !h.available ? h.open ? '<small>Current</small>' : '<small class="paid">Settled</small>' : ''}
            </div>
            <span class="arrow" aria-hidden="true">›</span>
        </a>`).join('') || empty(office.households.length ? 'No matches. Try another name or filter.' : 'Add a household to start billing.');
    for (const b of document.querySelectorAll('.age')) {
        b.setAttribute('aria-pressed', String(filter === b.dataset.id));
    }
}

function fundReport(report) {
    const columns = {open:'Outstanding', overdue:'Past due', available:'Unapplied',
        received:'Payments', returned:'Refunds & returns'};
    return `${back}
        ${heading('Fund report',button('print','Print report'), 'All funds')}
        ${totals(report)}
        <p>Split payments appear under each fund for its share. Unapplied amounts can only cover invoices in the same fund.</p>
        <section class="card funds" aria-label="Balances and receipts by fund">
            <div class="fund-head"><b>Fund</b>${Object.values(columns).map(title => `<b>${title}</b>`).join('')}</div>
            ${report.funds.map(f => `<div class="fund-row">
                <b>${esc(f.name)}</b>
                ${Object.entries(columns).map(([key,title]) =>
                    `<span><small>${title}</small>${usd(f[key])}</span>`).join('')}
            </div>`).join('')}
        </section>
        <small>Payments show gross receipts before refunds and returns. They exclude credit memos.</small>`;
}

function invoiceRow(i) {
    const badge = i.status === 'overdue' ? 'Past due' : esc(i.status);
    return `<div class="entry">
        <div class="line">
            <div><b>${esc(i.description)}</b><small>Invoice #${i.id} · ${fundName(i.fund)}</small></div>
            <span class="badge ${esc(i.status)}">${badge}</span>
        </div>
        <div class="line">
            <small>${usd(i.amount)} billed · Due ${day(i.due)}</small>
            <b>${usd(i.open)} left</b>
        </div>
        ${i.open ? `<div class="actions">
            ${button('payInvoice','Record payment',i.id,'link')}
            ${button('hold',i.held ? 'Resume reminders' : 'Hold reminders',i.id,'link')}
            ${canManage() && i.open === i.amount ? button('void','Void',i.id,'link late') : ''}
        </div>` : ''}
    </div>`;
}

function receiptRow(r) {
    const summary = `<div class="line"><b>${methodName(r.method)} #${r.id}</b><b>${usd(r.amount)}</b></div>
        <small>${day(r.date)} · ${fundName(r.fund)}${r.reference ? '<span class="internal"> · ' + esc(r.reference) + '</span>' : ''}</small>`;
    return `<div class="entry">
        ${summary}
        ${r.allocations.map(a => `<div class="line">
            <span>Invoice #${a.invoiceId} · ${usd(a.amount)}</span>
            ${canManage() ? button('unapply','Unapply',r.id + '-' + a.invoiceId,'link') : ''}
        </div>`).join('')}
        ${r.voided ? '<small class="late">Voided entry</small>' : r.refunded ? `<small class="late">${usd(r.refunded)} reversed</small>` : ''}
        ${r.available ? `<div class="line"><b class="paid">${usd(r.available)} unapplied</b>
            <div class="actions">
                ${button('apply','Apply',r.id,'link')}
                ${canManage() && r.method !== 'credit' ? button('refund','Refund',r.id,'link late') : ''}
            </div></div>` : ''}
        ${canManage() && !r.refunded ? r.method === 'credit' ? button('cancelCredit','Cancel credit',r.id,'link late') :
            `<div class="actions">${button('return','Returned payment',r.id,'link late')}
                ${button('voidPayment','Void entry',r.id,'link late')}</div>` : ''}
    </div>`;
}

function accountPage() {
    const h = household;
    return `<div class="line toolbar">${back}${button('print','Print statement','','link')}</div>
        ${heading(h.name, billActions(), 'Account #' + h.id)}
        ${demo ? demo.familyLinks(h.id) : ''}
        ${totals(h)}
        ${h.available?'<p>Unapplied money stays in its own fund until the office applies it to a bill.</p>':''}
        <div class="columns">
            <div>
                <section>
                    <div class="line"><h2>Invoices</h2>${canManage() ? button('credit','+ Credit memo','','link') : ''}</div>
                    <div class="card">${h.invoices.map(invoiceRow).join('') || empty('No invoices yet.')}</div>
                </section>
                <section>
                    <h2>Payments &amp; credits</h2>
                    <div class="card">${h.receipts.map(receiptRow).join('') || empty('No payments or credits yet.')}</div>
                </section>
            </div>
            <aside>
                <section class="card pad">
                    <h2>Scheduled bills</h2>
                    ${h.schedules.map(s => scheduleRow(s)).join('') || '<p>No scheduled bills yet.</p>'}
                    ${button('schedule','+ Schedule bills','','link')}
                </section>
            </aside>
        </div>
        <section><div class="line"><h2 class="internal">Account activity</h2><strong class="internal">Net balance ${usd(h.open - h.available)}</strong></div>
        <div class="card internal">
        ${h.activity.map(a => `<div class="row">
            <div><b>${esc(a.description)}</b><small>${day(a.date)} · ${esc(a.kind)} #${a.id} · ${fundName(a.fund)}</small></div>
            <div class="right"><b>${a.delta === 0 ? usd(a.amount) + (a.kind === 'apply' ? ' applied' : ' unapplied') : usd(a.delta)}</b><small>Balance ${usd(a.balance)}</small></div>
        </div>`).join('') || empty('No activity yet.')}
        </div></section>`;
}

function scheduleRow(s, family) {
    const finished = s.stopped || s.nextIndex >= s.occurrences;
    const offset = s.firstSlot ?? 0;
    const group = s.groupId && office.groups?.find(g => g.id === s.groupId);
    return `<div class="schedule">
        ${household || !family ? '' : `<a class="link" href="#household/${family.id}">${esc(family.name)} ›</a>`}
        <div class="line"><b>${esc(s.description)}</b><b>${usd(s.amount)}</b></div>
        <small>${fundName(s.fund)} · ${esc(frequencies[s.frequency])}</small>
        <small>${s.nextIndex - offset} of ${s.occurrences - offset} issued · ${s.stopped ? 'Stopped' : finished ? 'Complete' : s.paused ? 'Paused' : 'Active'}</small>
        ${s.groupId ? `<div class="line">
            <a class="link" href="#groups/${s.groupId}">${esc(group?.name || 'Billing group')} ›</a>
            ${finished ? '' : `<span>Next bill · ${day(s.upcoming[0].date)}</span>`}
        </div>` : finished ? '' : `<div class="line">
            <span>Next bill · ${day(s.upcoming[0].date)}</span>
            <div class="actions">
                ${button('pause',s.paused ? 'Resume' : 'Pause',s.id,'link')}
                ${canManage() ? button('stop','Stop',s.id,'link late') : ''}
            </div>
        </div>`}
    </div>`;
}

function schedulesPage() {
    const schedules = office.schedules;
    const ready = schedules.some(s => !s.paused && s.upcoming[0]?.date <= office.today);
    return `${back}
        ${heading('Scheduled bills', office.households.length ?
            groupLink + button('schedule','+ Schedule bills') + (ready ? button('run','Issue due bills','','primary') : '') : '', 'All households')}
        <p>Issue scheduled invoices through today. This never charges a card.</p>
        ${schedules.length ? `<div class="filters schedule-filters">
            <input id="schedule-search" type="search" aria-label="Find schedules" placeholder="Name, account # or bill" autocomplete="off">
            <select id="schedule-filter" aria-label="Schedule status">
                <option value="all">All schedules</option>
                <option value="active">Active</option>
                <option value="ready">Ready to bill</option>
                <option value="paused">Paused</option>
                <option value="finished">Ended</option>
            </select></div>` : ''}
        <section class="card pad" id="schedule-list">${empty('No scheduled bills yet.')}</section>
        <small id="schedule-count" role="status"></small>`;
}

function listSchedules() {
    const term = scheduleSearch.trim().toLowerCase();
    const households = new Map(office.households.map(h => [h.id,h]));
    const rows = office.schedules.filter(s => {
        const ended = s.stopped || s.nextIndex >= s.occurrences;
        const key = ended ? 'finished' : s.paused ? 'paused' : 'active';
        const ready = key === 'active' && s.upcoming[0]?.date <= office.today;
        return (scheduleFilter === 'all' || scheduleFilter === key || (scheduleFilter === 'ready' && ready))
            && [households.get(s.householdId)?.name, '#' + s.householdId, s.description]
                .some(text => text?.toLowerCase().includes(term));
    });
    byId('schedule-list').scrollTop = 0;
    byId('schedule-count').textContent = rows.length + ' of ' + office.schedules.length + ' schedules';
    byId('schedule-list').innerHTML = rows.map(s => scheduleRow(s, households.get(s.householdId))).join('') ||
        empty('No matching schedules.');
}

const titles = {household:'Add household', invoice:'New invoice', payment:demo?'Receive payment':'Record payment',
    credit:'New credit memo', schedule:'Schedule bills', apply:'Apply to invoices',
    void:'Void invoice', refund:'Record refund', unapply:'Unapply amount'};
const labels = {household:'Add household', invoice:'Issue invoice', payment:'Record payment',
    credit:'Issue credit', schedule:'Create schedule', apply:'Apply amounts',
    void:'Void invoice', refund:'Record refund', unapply:'Unapply amount'};
const field = (caption, control) => `<label>${esc(caption)}${control}</label>`;
const nameField = (label, name, max = 160) =>
    field(label, `<input name="${name}" autocomplete="off" maxlength="${max}" required>`);
const select = (label, name, entries) =>
    field(label, `<select name="${name}" required>${entries.map(([id,text]) => option(id,text)).join('')}</select>`);
const dateField = (label, name = 'date', date = office.today) =>
    field(label, `<input type="date" name="${name}" min="1900-01-01"
        max="${name === 'date' ? office.today : '2999-12-31'}" value="${date}" required>`);
const amountField = (amount = 0) => field('Amount ($)',
    `<input name="amount" type="text" inputmode="decimal" autocomplete="off"
        placeholder="0.00" maxlength="10" value="${amount ? (amount / 100).toFixed(2) : ''}" required>`);
const value = name => form.elements.namedItem(name).value.trim();

// Convert decimal digits directly, without rounding fractional cents.
function cents(raw) {
    const match = /^(\d{1,7})(?:\.(\d{0,2}))?$/.exec(raw.trim());
    if (!match) throw new Error('Use dollars and up to two decimal places, for example 75.50.');
    const amount = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
    if (amount <= 0) throw new Error('Enter an amount above zero.');
    return amount;
}

function billingFields(type, invoice) {
    const payment = type === 'payment';
    const scheduling = type === 'schedule';
    const finder = demo && !invoice ? field('Find a household', '<input type="search" id="bill-find" placeholder="Name or account #" autocomplete="off">') : '';
    const family = household ? `<p>${esc(household.name)} · #${household.id}</p>` :
        finder + select('Household', 'householdId', [['','Choose a household'],
            ...office.households.map(h => [h.id, h.name + ' · #' + h.id])]);
    const funds = office.funds.map(f => [f.id, f.name]);
    if (payment) funds.push(['split','Split across funds']);
    const fund = select('Fund', 'fund', funds);
    const description = payment ?
        select('Received by','method',Object.entries(methods)) +
        field('Payment reference', '<input name="reference" maxlength="64" required autocomplete="off" placeholder="Check or confirmation number">') +
        '<small>Use confirmed payments only. Never enter card or bank account numbers.</small>' :
        nameField(type === 'credit' ? 'Reason for credit' : 'Description', 'description');
    let dates;
    if (scheduling) {
        dates = `<div class="pair">
            ${dateField('First invoice','start')}
            ${select('Repeat','frequency',Object.entries(frequencies))}
            ${field('Number of bills','<input name="occurrences" type="number" min="1" max="600" value="12" required>')}
            ${field('Days until due','<input name="terms" type="number" min="0" max="365" value="30" required>')}
        </div><div id="preview"></div>
        <small>Use Issue due bills on Schedules to generate invoices. No automatic payments.</small>`;
    } else if (type === 'invoice') {
        dates = `<div class="pair">${dateField('Issue date')}${dateField('Due date','due',addDays(office.today,30))}</div>`;
    } else {
        dates = dateField(payment ? 'Received on' : 'Credit date') + '<div id="allocations"></div>';
    }
    return family + fund + description + amountField(invoice?.open) + dates;
}

function scheduleValues() {
    return {start:value('start'), frequency:value('frequency'),
        terms:Number(value('terms')), occurrences:Number(value('occurrences'))};
}

function showPreview() {
    try {
        const s = scheduleValues();
        const preview = previewSchedule(s);
        const total = value('amount') ? ' · ' + usd(s.occurrences * cents(value('amount'))) + ' total' : '';
        byId('preview').innerHTML = `<b>${s.occurrences} bill${s.occurrences === 1 ? '' : 's'}${total}</b>` +
            (s.occurrences>preview.length ? `<small>First ${preview.length} invoices</small>` : '') +
            preview.map(o => `<small>${day(o.date)} · due ${day(o.due)}</small>`).join('');
    } catch {
        byId('preview').textContent = 'Check the schedule dates, payment terms and amount.';
    }
}

function selectedId() {
    return household?.id ?? Number(value('householdId'));
}

let allocationRequest = 0;
async function showInvoices(receipt, invoice) {
    const area = byId('allocations');
    const accountId = selectedId();
    const id = ++allocationRequest;
    byId('save').disabled = true;
    area.textContent = '';
    if (!accountId) return;
    area.textContent = 'Loading open invoices…';
    const fund = receipt?.fund ?? value('fund');
    let h;
    try {
        h = household ?? await read('households/' + accountId);
    } catch {
        if (id === allocationRequest && area.isConnected) area.textContent = 'Couldn’t load invoices. Reopen the form to try again.';
        return;
    }
    if (id !== allocationRequest || !area.isConnected) return;
    const invoices = h.invoices.filter(i => (i.fund === fund || fund === 'split') && i.open);
    area.innerHTML = `<b>Apply to invoices</b>` +
        (fund === 'split' ? '<small>Divide the full payment between invoices in at least two funds.</small>' : '') +
        (invoices.length ? invoices.map(i =>
            `<label class="part"><span>#${i.id} · ${esc(i.description)}
                ${fund === 'split' ? `<small>${fundName(i.fund)}</small>` : ''}
                <small>${usd(i.open)} left · due ${day(i.due)}</small></span>
                <input type="text" inputmode="decimal" maxlength="10" autocomplete="off"
                    placeholder="0.00" data-invoice="${i.id}" data-fund="${esc(i.fund)}" value="${invoice?.id === i.id ? (i.open / 100).toFixed(2) : ''}">
            </label>`).join('') : '<p>No open invoices for this fund.</p>') +
        '<div id="remaining" role="status"></div>' +
        '<label class="confirm" hidden><input type="checkbox" name="confirm"><span id="keep"></span></label>';
    updateRemaining(receipt);
    byId('save').disabled = !!receipt && !invoices.length;
}

function allocations() {
    return [...form.querySelectorAll('[data-invoice]')].filter(el => el.value.trim())
        .map(el => ({invoiceId:Number(el.dataset.invoice),amount:cents(el.value)}));
}

function splitPayment(payment) {
    const {householdId,method,reference,date,amount,allocations:lines} = payment;
    const groups = new Map();
    for (const line of lines) {
        const id = form.querySelector(`[data-invoice="${line.invoiceId}"]`).dataset.fund;
        if (!groups.has(id)) groups.set(id, {fund:id,amount:0,allocations:[]});
        const part = groups.get(id);
        part.amount += line.amount;
        part.allocations.push(line);
    }
    if (groups.size < 2 || sum(lines.map(a => a.amount)) !== amount) {
        throw new Error('Apply the full payment to invoices from at least two funds.');
    }
    return {type:'split',householdId,method,reference,date,amount,parts:[...groups.values()]};
}

function updateRemaining(receipt) {
    if (!byId('remaining')) return;
    const consent = form.elements.namedItem('confirm');
    consent.required = false;
    consent.parentElement.hidden = true;
    try {
        const amount = receipt ? receipt.available : value('amount') ? cents(value('amount')) : 0;
        const applied = sum(allocations().map(a => a.amount));
        if (!receipt && value('fund') !== 'split' && amount > applied) {
            consent.parentElement.hidden = false;
            consent.required = true;
            byId('keep').textContent = 'Keep ' + usd(amount - applied) + ' unapplied in ' +
                office.funds.find(f => f.id === value('fund')).name + '.';
        }
        byId('remaining').textContent = amount < applied ? 'Applied amounts exceed the total.' :
            usd(applied) + ' applied · ' + usd(amount - applied) + ' will remain unapplied';
    } catch {
        byId('remaining').textContent = 'Enter dollars and cents.';
    }
}

function startForm(title, fields, caption, build) {
    byId('form-title').textContent = title;
    byId('fields').innerHTML = fields;
    byId('fields').disabled = false;
    byId('error').textContent = '';
    byId('save').disabled = false;
    byId('save').textContent = caption;
    form.oninput = form.onchange = null;
    let command;
    form.onsubmit = async e => {
        e.preventDefault();
        if (pending || byId('save').disabled) return;
        try {
            command ??= {...build(),key:crypto.randomUUID()};
        } catch (error) {
            byId('error').textContent = error.message;
            return;
        }
        pending = true;
        byId('fields').disabled = byId('save').disabled = byId('cancel').disabled = true;
        byId('error').textContent = '';
        byId('save').textContent = 'Saving…';
        let data;
        try {
            const result = await request('commands', {method:'POST',headers:{'Content-Type':'application/json'},
                body:JSON.stringify(command),signal:AbortSignal.timeout(15000)});
            data = await result.json();
            if (!modal.isConnected) return;
            if (result.status >= 500 || !data) throw new Error();
            if (!result.ok) {
                byId('error').textContent = data.error || 'Please check your entries.';
                command = null;
                byId('fields').disabled = false;
                byId('save').textContent = caption;
                return;
            }
        } catch {
            if (!modal.isConnected) return;
            // A lost response might mean the original command already committed.
            byId('error').textContent = 'Save unconfirmed. Retry this same request, or check the ledger before entering it again.';
            byId('save').textContent = 'Retry same request';
            return;
        } finally {
            pending = false;
            if (modal.isConnected) byId('save').disabled = byId('cancel').disabled = false;
        }
        modal.close();
        if (command.type === 'household') {
            navigate('household/' + data.id);
        } else {
            const messages = {invoice:'Invoice issued.', payment:'Payment recorded.', split:'Split payment recorded.', credit:'Credit issued.',
                schedule:'Schedule created.', pause:command.paused ? 'Schedule paused.' : 'Schedule resumed.',
                unapply:'Amount returned to unapplied funds.', apply:'Amounts applied.', refund:'Refund recorded.',
                stop:'Schedule stopped.', hold:'Reminder preference changed.',
                void:'Invoice voided.', voidPayment:'Incorrect payment entry voided.', return:'Payment returned.', cancelCredit:'Credit cancelled.', run:`Issued ${data.generated} invoice${data.generated === 1 ? '' : 's'}.`};
            await load(messages[command.type]);
        }
    };
    modal.showModal();
    form.querySelector('fieldset input, fieldset select, #save')?.focus({preventScroll:true});
}

function bill(type, invoice) {
    startForm(titles[type], billingFields(type, invoice), labels[type], () => {
        const base = {type,householdId:selectedId(),fund:value('fund'),amount:cents(value('amount'))};
        if (type === 'schedule') return {...base,description:value('description'),...scheduleValues()};
        base.date = value('date');
        if (type === 'invoice') return {...base,description:value('description'),due:value('due')};
        const parts = allocations();
        if (sum(parts.map(a => a.amount)) > base.amount) throw new Error('Applied amounts exceed the total.');
        if (type === 'credit') return {...base,description:value('description'),allocations:parts};
        const payment = {...base,method:value('method'),reference:value('reference'),allocations:parts};
        return base.fund === 'split' ? splitPayment(payment) : payment;
    });
    if (demo && !household) demo.bindHousehold(form,invoice);
    if (type === 'schedule') {
        form.oninput = showPreview;
        showPreview();
    }
    if (type === 'payment' || type === 'credit') {
        const fund = invoice?.fund ?? household?.invoices.find(i => i.open)?.fund;
        if (fund) form.elements.namedItem('fund').value = fund;
        showInvoices(null,invoice);
        form.onchange = e => {
            if (['fund','householdId'].includes(e.target.name)) showInvoices();
            if (e.target.name === 'method') {
                const reference = form.elements.namedItem('reference');
                reference.required = value('method') !== 'cash';
                reference.placeholder = reference.required ? 'Check or confirmation number' : 'Optional for cash';
            }
        };
        let sync = !!invoice;
        form.oninput = e => {
            if (e.target.dataset.invoice || e.target.name === 'fund') sync = false;
            if (sync && e.target.name === 'amount') {
                const part = form.querySelector(`[data-invoice="${invoice.id}"]`);
                if (part) part.value = e.target.value;
            }
            if (e.target.name !== 'confirm' && form.elements.namedItem('confirm')) {
                form.elements.namedItem('confirm').checked = false;
            }
            updateRemaining();
        };
    }
}

function adjust(type,id) {
    const [first,second] = id.split('-').map(Number);
    const invoice = household.invoices.find(i => i.id === first);
    const receipt = household.receipts.find(r => r.id === first);
    if (type === 'void') {
        startForm(titles[type], `<p>Cancel invoice #${first} · ${esc(invoice.description)} · ${usd(invoice.amount)}.</p>` +
            nameField('Reason','reason') + dateField('Void date'), labels[type],
            () => ({type,invoiceId:first,date:value('date'),reason:value('reason')}));
        return;
    }
    const summary = `<p>${methodName(receipt.method)} #${first} · ${fundName(receipt.fund)}</p>`;
    if (type === 'apply') {
        startForm(titles[type],summary + `<p>${usd(receipt.available)} available</p>` +
            dateField('Apply on') + '<div id="allocations"></div>',labels[type],
            () => ({type,receiptId:first,date:value('date'),allocations:allocations()}));
        form.oninput = () => updateRemaining(receipt);
        showInvoices(receipt);
        return;
    }
    if (type === 'voidPayment') {
        startForm('Void incorrect payment entry',summary +
            '<p>Use only for an entry made in error. This voids all parts of the payment, reopens affected bills and allows the reference to be entered again. For a bounced check, use Returned payment.</p>' +
            nameField('Reason','reason') + dateField('Correction date'), 'Void payment entry',
            () => ({type,receiptId:first,date:value('date'),reason:value('reason')}));
        return;
    }
    if (type === 'return' || type === 'cancelCredit') {
        const credit = type === 'cancelCredit';
        const caption = credit ? 'Cancel credit' : 'Record returned payment';
        const explanation = credit ? 'Reverse this entire credit and reopen the associated invoice balances.' :
            'Reverse this entire payment across all funds, including any split portions. This reopens the associated invoice balances.';
        startForm(caption, summary + `<p>${explanation}</p>` + nameField('Reason','reason') + dateField('Date'),
            caption, () => ({type,receiptId:first,date:value('date'),reason:value('reason')}));
        return;
    }
    const refund = type === 'refund';
    const amount = refund ? receipt.available : receipt.allocations.find(a => a.invoiceId === second).amount;
    const explanation = refund ? 'Record a refund already made. This does not send money.' :
        `Reopen the amount on invoice #${second} and return it to unapplied funds.`;
    startForm(titles[type], summary + `<p>${explanation}</p>` + amountField(amount) +
        nameField('Reason','reason') + dateField('Date'),labels[type],
        () => ({type,receiptId:first,...(refund ? {} : {invoiceId:second}),
            date:value('date'),amount:cents(value('amount')),reason:value('reason')}));
}

function newHousehold() {
    startForm(titles.household, nameField('Household name','householdName',100), labels.household,
        () => ({type:'household',name:value('householdName')}));
}

main.onclick = e => {
    const control = e.target.closest('[data-action]');
    if (!control || pending) return;
    const {action,id} = control.dataset;
    switch (action) {
    case 'filter':
        filter = id;
        byId('filter').value = filter;
        listHouseholds();
        byId('results').scrollIntoView({block:'nearest'});
        break;
    case 'print': window.print(); break;
    case 'refresh': load(); break;
    case 'household':
        newHousehold();
        break;
    case 'payInvoice':
        bill('payment',household.invoices.find(i => i.id === Number(id)));
        break;
    case 'invoice': case 'payment': case 'credit': case 'schedule':
        bill(action);
        break;
    case 'pause': {
        const schedule = office.schedules.find(s => s.id === Number(id));
        const paused = !schedule.paused;
        const caption = paused ? 'Pause schedule' : 'Resume schedule';
        startForm(caption, `<p>${esc(schedule.description)} · ${usd(schedule.amount)}</p>
            <p>When billing resumes, the next run will include any missed invoices.</p>`,
            caption, () => ({type:'pause',scheduleId:schedule.id,paused}));
        break;
    }
    case 'stop': {
        const schedule = office.schedules.find(s => s.id === Number(id));
        startForm('Stop schedule', `<p>${esc(schedule.description)} · ${usd(schedule.amount)}</p>
            <p>This permanently stops future and missed bills. Already issued invoices stay on the account. Choose Pause instead if you plan to resume.</p>` + nameField('Reason','reason'),
            'Stop permanently', () => ({type:'stop',scheduleId:Number(id),reason:value('reason')}));
        break;
    }
    case 'hold': {
        const invoice = household.invoices.find(i => i.id === Number(id));
        const active = !invoice.held;
        const caption = active ? 'Hold reminders' : 'Resume reminders';
        startForm(caption, `<p>Invoice #${id} · ${esc(invoice.description)}</p>
            <p>This changes the reminder list only. No messages are sent.</p>` + nameField('Reason','reason'),
            caption, () => ({type:'hold',invoiceId:Number(id),active,reason:value('reason')}));
        break;
    }
    case 'run':
        startForm('Issue due bills',`<p>Issue every due invoice for all active schedules through ${day(office.today)}, including missed dates. No money moves.</p>`,
            'Issue due bills', () => ({type:'run'}));
        break;
    case 'return': case 'voidPayment': case 'cancelCredit': case 'refund': case 'unapply': case 'void': case 'apply':
        adjust(action,id);
        break;
    }
};
byId('cancel').onclick = () => modal.close();
modal.oncancel = e => { if (pending) e.preventDefault(); };
window.addEventListener('hashchange', () => { if (!pending) load(); });
load();
