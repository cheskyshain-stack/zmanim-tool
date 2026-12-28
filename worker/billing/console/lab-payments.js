import { previewSchedule } from './calendar.mjs';

const cadence = {once:'One time',monthly:'Monthly',quarterly:'Quarterly',yearly:'Yearly'};
const amountSum = rows => rows.reduce((total,r) => total + r.amount,0);
const active = s => !s.canceled && s.nextDate;
const cardLabel = card => (card.profile === 'approved' ? 'Approval' : 'Decline') + ' card •••• ' + card.last4;
const icon = d => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${d}"/></svg>`;
const cardIcon = icon('M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM2 10h20M6 15h3');
const giftIcon = icon('M5 21V10m-3 0h20V6H2zM19 10v11H5M12 6v15M12 6Q4 6 6 2Q9 0 12 6Q15 0 18 2Q20 6 12 6');
const row = (name,value) => `<div><dt>${name}</dt><dd>${value}</dd></div>`;
const empty = text => `<p class="empty">${text}</p>`;
const heading = (label,sub,actions='') => `<div class="line title"><div><h1>${label}</h1><p>${sub}</p></div>
    ${actions ? `<div class="actions">${actions}</div>` : ''}</div>`;
const back = (url,label) => `<a class="back" href="${url}">‹ ${label}</a>`;
const cents = text => {
    const match = /^(\d{1,7})(?:\.(\d{0,2}))?$/.exec(text.trim());
    const n = match && Number(match[1]) * 100 + Number((match[2] || '').padEnd(2,'0'));
    if (!n) throw new Error('Enter $0.01 through $9,999,999.99 in whole cents.');
    return n;
};

// This module is only served by the simulator. Cards are fixed test profiles.
// Each confirmation retains a single command key through a lost response.
export async function mountPayments({screen,route,office,esc,day,usd,option,navigate,read,post,refresh,profile,current}) {
    const path = route.slice(1).split('/');
    const member = path[0] === 'member';
    const gifts = path[0] === 'donations';
    const households = new Map(office.households.map(h=>[h.id,h]));
    const id = member ? Number(path[1] || (households.has(1) ? 1 : office.households[0]?.id)) : null;
    const home = member ? '#member/'+id : gifts ? '#donations' : '#payments';
    const homeLink = back(home,member ? 'My account' : gifts ? 'Donations' : 'Payments');
    const [data,account] = await Promise.all([read('lab/payments'),
        member && households.has(id) ? read('households/'+id) : null]);
    if (location.hash !== route || (current && !current())) return;
    const {today} = data;
    const byHouse = r => !member || r.householdId === id;
    const filter = r => byHouse(r) && (!gifts || r.kind === 'donation');
    const receipts = data.receipts.filter(filter).sort((a,b)=>b.date.localeCompare(a.date)||String(b.id).localeCompare(String(a.id),'en',{numeric:true}));
    const schedules = data.schedules.filter(filter);
    const cards = data.cards.filter(byHouse);
    const postings = new Map(account?.receipts.map(r=>[r.id,r]));
    const fund = key => esc(office.funds.find(f=>f.id===key)?.name || key);
    const household = key => esc(households.get(key)?.name || 'Household #'+key);
    const send = payload => post('lab/payments',payload);
    const go = hash => navigate(hash.slice(1));
    const root = document.createElement('div');
    root.className = 'plab';
    screen.replaceChildren(root);
    const el = selector => root.querySelector(selector);
    const banner = member ? `<div class="plab-preview">
        <span>Staff simulation · Member view</span><a href="#household/${id}">Office view →</a></div>` : '';
    const show = html => { root.innerHTML = banner + html; };
    const donateLink = `<a class="action primary" href="${member ? home+'/donate' : '#donations/new'}">${giftIcon}Make a donation</a>`;
    const plansCount = schedules.filter(active).length;
    const planLabel = p => p.occurrences === 1 ? 'One time' : cadence[p.frequency];
    const scope = member ? path[2] : path[1];

    if (member && !account) {
        root.innerHTML = `<h1>Member view</h1><p>Choose a household on file to preview its account.</p>${back('#accounts','Households')}`;
        return;
    }
    if (scope === 'receipt') return receiptPage(receipts.find(r => String(r.id)===path.at(-1)));
    if (member && scope === 'pay') return checkout(account.invoices.find(i=>i.id===Number(path[3])));
    if ((member && scope === 'donate') || (gifts && scope === 'new')) return checkout(null);
    if (member) memberPage();
    else if (gifts) donationsPage();
    else paymentsPage();

    function householdChooser(caption) {
        return `<details class="plab-chooser">
            <summary>${caption}</summary>
            <input type="search" aria-label="Search households" placeholder="Name or account #" autocomplete="off">
            <div class="plab-options"></div>
        </details>`;
    }
    function bindChooser(choose) {
        const input = el('.plab-chooser input');
        const options = el('.plab-options');
        function list() {
            const term = input.value.trim().toLowerCase();
            options.innerHTML = office.households.filter(h=>(h.name.toLowerCase()+' #'+h.id).includes(term)).map(h=>
                `<button type="button" data-pick="${h.id}">${esc(h.name)} <small>#${h.id}</small></button>`
            ).join('') || empty('No matching households.');
            options.scrollTop = 0;
        }
        const panel = input.closest('details');
        panel.ontoggle = () => {
            if (!panel.open) return;
            list();
            input.focus({preventScroll:true});
        };
        input.oninput = list;
        input.onkeydown = e => { if(e.key==='Enter') e.preventDefault(); };
        options.onclick = e => {
            const pick = e.target.closest('[data-pick]');
            if (!pick) return;
            panel.open = false;
            panel.querySelector('summary').focus();
            choose(Number(pick.dataset.pick));
        };
    }

    function memberPage() {
        const invoices = account.invoices.filter(i=>i.open).sort((a,b)=>a.due.localeCompare(b.due));
        const listed = profile?.[id];
        show(`${heading(household(id),'My account · '+day(today),donateLink)}
            ${householdChooser('Switch preview household')}
            <div class="totals card">
                <div>Outstanding<strong>${usd(account.open)}</strong></div>
                <div>Past due<strong class="${account.overdue ? 'late' : ''}">${usd(account.overdue)}</strong></div>
                <div>Unapplied<strong>${usd(account.available)}</strong></div>
            </div>
            <div class="columns">
                <div>
                    <section><h2>Open invoices</h2><div class="card">
                        ${invoices.map(i=>{
                            const plan = schedules.find(s=>s.invoiceId===i.id && s.kind==='invoice' && active(s));
                            return `<article class="entry">
                                <div class="line"><b>${esc(i.description)}</b><b>${usd(i.open)}</b></div>
                                <small>${fund(i.fund)} · Invoice #${i.id}</small>
                                <div class="line">
                                    <div><small class="${i.due<today ? 'late' : ''}">Due ${day(i.due)}</small>
                                        ${i.amount!==i.open?`<small>Original amount ${usd(i.amount)}</small>`:''}
                                        ${plan ? `<small>${plan.held?'On hold for gateway review':'Scheduled · '+day(plan.nextDate)}</small>`:''}</div>
                                    ${i.held?'<small>Contact the office</small>':
                                        `<a class="action primary" href="${home}/pay/${i.id}">Pay invoice</a>`}
                                </div>
                            </article>`;
                        }).join('') || empty('All caught up. No open invoices.')}
                    </div></section>
                    ${account.available?'<p class="plab-note">Unapplied funds are separate. Ask the office to apply them before paying.</p>':''}
                    ${plans()}
                    <section><h2>Payment history</h2>${activity()}</section>
                    ${oldRecords()}
                </div>
                <aside>
                    <section class="card pad">
                        <h2>Saved test cards</h2>
                        <p>Choose a simulated outcome. No card numbers are needed.</p>
                        <div id="lab-cards"></div>
                    </section>
                    ${listed ? `<section class="card pad"><h2>Household details</h2>
                        ${[listed.address,listed.phone,listed.email].filter(Boolean).map(t=>`<p>${esc(t)}</p>`).join('') || '<p>No details on file.</p>'}
                    </section>` : ''}
                </aside>
            </div>`);
        bindChooser(h=>go('#member/'+h));
        bindCards(id);
        bindPlans();
    }

    function oldRecords() {
        const processed = new Set(receipts.map(r=>r.paymentId));
        const payments = account.receipts.filter(r=>!processed.has(r.id) && !r.voided).reverse();
        const closed = account.invoices.filter(i=>!i.open && i.status==='paid').reverse();
        const line = (r,label) => `<div class="row"><div><b>${label}</b>
            <small>${day(r.date)} · ${fund(r.fund)}</small></div>
            <b class="right">${usd(r.amount)}</b></div>`;
        return payments.length || closed.length ? `<section><details class="card pad">
            <summary>Other payments, credits and paid invoices</summary>
            <div class="plab-history">
                ${payments.map(r=>line(r,(r.method==='credit'?'Credit':'Payment')+
                    (r.refunded ? ' · '+usd(r.refunded)+' reversed':''))).join('')}
                ${closed.map(i=>line(i,esc(i.description)+' · Paid')).join('')}
            </div></details></section>` : '';
    }

    function donationsPage() {
        const approved = receipts.filter(r=>r.status==='approved');
        show(`${heading('Donations','Simulated gifts · '+day(today),donateLink)}
            <div class="totals card">
                <div>Gross gifts<strong>${usd(amountSum(approved))}</strong></div>
                <div>Donors<strong>${new Set(approved.map(r=>r.householdId)).size}</strong></div>
                <div>Active plans<strong>${plansCount}</strong></div>
            </div>
            <section><h2>Gifts by fund</h2>
                <div class="plab-funds">
                    ${office.funds.map(f=>{
                        const rows = approved.filter(r=>r.fund===f.id);
                        return `<a class="card pad" data-fund="${esc(f.id)}" href="#donations/new/${esc(f.id)}">
                            <b>${esc(f.name)}</b><strong>${usd(amountSum(rows))}</strong>
                            <div class="line"><small>${rows.length} gift${rows.length===1?'':'s'}</small><span>Give →</span></div>
                        </a>`;
                    }).join('')}
                </div>
            </section>
            <section><h2>Gift history</h2>${activity(true)}</section>
            ${plans()}`);
        bindActivity();
        bindPlans();
    }

    function paymentsPage() {
        const approved = receipts.filter(r=>r.status==='approved');
        show(`${heading('Payments','Simulated card activity · '+day(today),
            '<button data-action="payment">Receive payment</button><a class="action group-link" href="#member">Pay an invoice</a>'+donateLink)}
            <div class="totals card">
                <div>Gross approvals<strong>${usd(amountSum(approved))}</strong></div>
                <div>Declined<strong>${receipts.length-approved.length}</strong></div>
                <div>Active plans<strong>${plansCount}</strong></div>
            </div>
            <section><div class="line"><h2>Card activity</h2><a href="#reports/receipts" class="link">All payment methods →</a></div>${activity(true)}</section>
            ${plans()}`);
        bindActivity();
        bindPlans();
    }

    function activity(search = false) {
        return `${search ? `<div class="filters plab-filters">
            <input type="search" id="payment-search" aria-label="Find a payment" autocomplete="off" placeholder="Name, invoice or reference">
            <select id="payment-status" aria-label="Payment status">${option('','All results')}${option('approved','Approved')}${option('declined','Declined')}</select>
            <select id="payment-fund" aria-label="Filter by fund">${option('','All funds')}${office.funds.map(f=>option(f.id,f.name)).join('')}</select>
            <select id="payment-sort" aria-label="Sort transactions">
                ${option('date','Newest first')}${option('amount','Largest first')}${option('household','Household A–Z')}
            </select>
        </div>` : ''}
        <div class="card plab-history" id="payment-history">${search ? '' : historyRows(receipts)}</div>
        ${search ? `<div class="line plab-net">
            <small id="pay-count" role="status"></small>
            <a href="#reports/receipts" class="link">Net receipts report →</a>
        </div>` : ''}`;
    }
    function purpose(r) {
        return r.kind==='donation'?'Donation':r.kind==='invoice'?'Invoice #'+r.invoiceId:r.kind==='existing'?'Linked receipt':'Unapplied payment';
    }
    function memberStatus(r) {
        const posted = postings.get(r.paymentId);
        if (posted?.voided) return 'Voided';
        if (r.reversed) return usd(r.reversed)+' reversed';
        if (posted?.refunded) return usd(posted.refunded)+' reversed';
        return r.status==='approved' ? 'Approved' : 'Declined';
    }
    function historyRows(rows) {
        if (!member && rows.length) return `<table class="plab-register">
            <thead><tr><th>Date</th><th>Household</th><th>Type</th><th>Fund</th><th>Status</th><th class="plab-amt">Amount</th><th>Details</th></tr></thead>
            <tbody>${rows.map(r=>`<tr class="row">
                <td>${day(r.date)}</td>
                <td>${household(r.householdId)}</td>
                <td>${purpose(r)}</td>
                <td>${fund(r.fund)}</td>
                <td><span class="plab-status ${r.status==='approved'?'paid':'late'}">${memberStatus(r)}</span></td>
                <td class="plab-amt">${usd(r.amount)}</td>
                <td><a class="link" href="${home}/receipt/${r.id}">${r.status==='approved'?'Receipt':'Attempt'} #${r.id}</a></td>
            </tr>`).join('')}</tbody>
        </table>`;
        return rows.map(r=>`<a href="${home}/receipt/${r.id}" class="row">
            <div><b>${esc(r.description)}</b>
                <small>${day(r.date)} · ${fund(r.fund)}</small>
                <small>${purpose(r)} · ${r.status==='approved'?'Receipt':'Attempt'} #${r.id}</small></div>
            <div class="right"><b>${usd(r.amount)}</b>
                <small class="${r.status==='approved' && !postings.get(r.paymentId)?.refunded?'paid':'late'}">${memberStatus(r)}</small>
            </div><span class="arrow">›</span>
        </a>`).join('') || empty(rows.length===receipts.length ? 'No test transactions yet.' : 'No matching transactions.');
    }
    function bindActivity() {
        const list = el('#payment-history');
        const update = () => {
            const term = el('#payment-search').value.trim().toLowerCase();
            const status = el('#payment-status').value;
            const key = el('#payment-fund').value;
            const rows = receipts.filter(r=>
                (!status || r.status===status) && (!key || key===r.fund) &&
                [households.get(r.householdId)?.name,office.funds.find(f=>f.id===r.fund)?.name,
                    r.reference,r.description,'#'+r.id,purpose(r)]
                    .some(s=>s?.toLowerCase().includes(term)));
            const sort = el('#payment-sort').value;
            if (sort==='amount') rows.sort((a,b)=>b.amount-a.amount);
            if (sort==='household') rows.sort((a,b)=>households.get(a.householdId).name.localeCompare(households.get(b.householdId).name));
            list.innerHTML = historyRows(rows);
            el('#pay-count').textContent = rows.length+' of '+receipts.length+' transactions · '+
                usd(amountSum(rows.filter(r=>r.status==='approved')))+' approved before reversals';
            list.scrollTop = 0;
        };
        el('.plab-filters').oninput = update;
        update();
    }

    function plans() {
        const sorted = [...schedules].sort((a,b)=>(a.nextDate||'z').localeCompare(b.nextDate||'z'));
        const cancel = s => active(s)?`${s.held && office.lab.accounting && !member?
            `<a class="link" href="#gateway">Review gateway</a> <button type="button" class="link" data-resume-plan="${s.id}">Resume</button> `:''}<button type="button" class="link late" data-cancel-plan="${s.id}">Cancel plan</button>`:'';
        const next = s => active(s)?(s.held?'On hold since '+day(s.held):day(s.nextDate)):s.canceled?'Canceled':'Ended';
        const progress = s => (s.processed-s.skipped)+' of '+s.occurrences+(s.skipped?' ('+s.skipped+' skipped)':'');
        if (!member && sorted.length) return `<section><h2>Scheduled payments</h2>
            <div class="card plab-history"><table class="plab-register">
            <thead><tr><th>Next date</th><th>Household</th><th>Frequency</th><th>Purpose</th><th>Processed</th><th class="plab-amt">Amount</th><th>Action</th></tr></thead>
            <tbody>${sorted.map(s=>`<tr class="row">
                <td>${next(s)}</td>
                <td><a class="link" href="#member/${s.householdId}">${household(s.householdId)}</a></td>
                <td>${planLabel(s)}</td>
                <td>${esc(s.description)}<small>${fund(s.fund)}</small></td>
                <td>${progress(s)}</td>
                <td class="plab-amt">${usd(s.amount)}</td>
                <td>${cancel(s)}</td>
            </tr>`).join('')}</tbody></table></div></section>`;
        return `<section><h2>Scheduled payments</h2><div class="card plab-history">
            ${sorted.map(s=>`<article class="entry">
                <div class="line"><b>${esc(s.description)}</b><b>${usd(s.amount)}</b></div>
                <small>${fund(s.fund)} · ${planLabel(s)} · ${progress(s)} processed</small>
                <small>Plan #${s.id} · ${s.kind==='invoice'?'Invoice #'+s.invoiceId:'Donation'}</small>
                <div class="line">
                    <small>${active(s)&&!s.held?'Next · ':''}${next(s)}</small>${cancel(s)}
                </div>
            </article>`).join('') || empty('No scheduled payments.')}
        </div></section>`;
    }

    function bindPlans() {
        for (const b of root.querySelectorAll('[data-resume-plan]')) {
            b.onclick = () => {
                const plan = schedules.find(s=>s.id===Number(b.dataset.resumePlan));
                confirmAction('Resume future installments',`${household(plan.householdId)} · ${esc(plan.description)}
                    · ${usd(plan.amount)} · ${planLabel(plan)}. Skip all dates through ${day(today)}.
                    Only future dates on the original plan will run. If none remain, the plan ends.
                    No catch-up payment will be taken.`,
                    {type:'resume',scheduleId:plan.id,householdId:plan.householdId,expectedHeld:plan.held,asOf:today},
                    ()=>refresh('Plan reviewed. No past payments were collected.'),'Confirm');
            };
        }
        for (const b of root.querySelectorAll('[data-cancel-plan]')) {
            b.onclick = () => {
                const plan = schedules.find(s=>s.id===Number(b.dataset.cancelPlan));
                confirmAction('Cancel plan',`${household(plan.householdId)} · ${esc(plan.description)}
                    · ${usd(plan.amount)} · ${planLabel(plan)}. Future payments stop.
                    Previous payments and unpaid invoices stay unchanged.`,
                    {type:'cancel',scheduleId:plan.id,householdId:plan.householdId},()=>refresh());
            };
        }
    }

    // Native modal traps focus without replacing the editable checkout.
    function confirmAction(title,details,payload,done,label=title) {
        const dialog = document.createElement('dialog');
        dialog.setAttribute('aria-labelledby','plab-confirm-title');
        dialog.className = 'card pad';
        dialog.innerHTML = `<h2 id="plab-confirm-title">${title}</h2><div>${details}</div>
            <p role="alert" class="late"></p>
            <div class="actions">
                <button type="button" id="pay-revise" autofocus>Go back</button>
                <button type="button" class="primary" id="pay-confirm">${label}</button>
            </div>`;
        root.append(dialog);
        const confirm = dialog.querySelector('#pay-confirm');
        const revise = dialog.querySelector('#pay-revise');
        revise.onclick = () => dialog.close();
        dialog.onclose = () => dialog.remove();
        dialog.oncancel = e => { if(confirm.disabled) e.preventDefault(); };
        const command = {...payload,key:crypto.randomUUID()};
        confirm.onclick = async () => {
            if (confirm.disabled) return;
            confirm.disabled = revise.disabled = true;
            confirm.textContent = 'Processing…';
            let result;
            try {
                result = await send(command);
            } catch (error) {
                const uncertain = error instanceof TypeError || error instanceof SyntaxError;
                dialog.querySelector('[role=alert]').textContent = uncertain ?
                    'The result is unknown. Retry this request or check the payment history before starting again.' :
                    error.message || 'Couldn’t confirm. Retry this same request.';
                confirm.disabled = revise.disabled = false;
                confirm.textContent = 'Try again';
                return;
            }
            dialog.close();
            if (root.isConnected) done(result);
        };
        dialog.showModal();
    }

    function bindCards(owner,checkout = false,selected = null) {
        const box = el('#lab-cards');
        const saved = cards.filter(c=>c.householdId===owner);
        const toAdd = ['approved','declined'].filter(p=>!saved.some(c=>c.profile===p));
        box.innerHTML = `${checkout ? (saved.length ? `<label>Test card
                <select name="cardId" required>${saved.map(c=>option(c.id,cardLabel(c))).join('')}</select>
            </label>` : '<p>Add a test card below to continue.</p>') :
            saved.map(c=>{
                const inUse = schedules.some(s=>s.cardId===c.id && active(s));
                return `<div class="plab-card">
                    <div>${cardIcon}<b>${cardLabel(c)}</b></div>
                    ${inUse ? '<small>Used by a payment plan</small>' :
                        `<button type="button" class="link" data-card-remove="${c.id}">Remove</button>`}
                </div>`;
            }).join('')}
            ${toAdd.map(p=>`<button type="button" class="link" data-card-add="${p}">
                + Save ${p==='approved'?'approval':'decline'} card
            </button>`).join('')}
            <p role="alert" class="late"></p>`;
        if (checkout) {
            el('#pay-review').disabled = !saved.length;
            if (selected && saved.length) box.querySelector('select').value = selected;
        }
        box.onclick = async e => {
            const button = e.target.closest('button');
            if (!button || button.disabled) return;
            const type = button.dataset.cardAdd;
            if (type) {
                const command = {type:'saveCard',householdId:owner,profile:type,key:crypto.randomUUID()};
                box.querySelectorAll('button').forEach(b=>{ b.disabled = true; });
                try {
                    const {cardId} = await send(command);
                    if (!box.isConnected) return;
                    if (!checkout) return refresh();
                    cards.push({id:cardId,householdId:owner,profile:type,last4:type==='approved'?'4242':'0002'});
                    const picked = Number(el('[name=householdId]').value);
                    if (picked === owner) bindCards(owner,true,cardId);
                } catch (error) {
                    box.querySelector('[role=alert]').textContent = error.message || 'Unable to save the test card.';
                    box.querySelectorAll('button').forEach(b=>{ b.disabled=false; });
                }
            } else {
                const cardId = Number(button.dataset.cardRemove);
                confirmAction('Remove card',esc(cardLabel(saved.find(c=>c.id===cardId))) + ' will be removed. Previous transactions stay on file.',
                    {type:'removeCard',householdId:owner,cardId},()=>refresh());
            }
        };
    }

    function checkout(invoice) {
        const gift = invoice === null;
        if (!gift && (!invoice?.open || invoice.held)) {
            show(homeLink+'<h1>This invoice is unavailable</h1><p>Check your account for open invoices.</p>');
            return;
        }
        let owner = id || (households.has(1)?1:office.households[0]?.id);
        if (!owner) {
            show(homeLink+'<h1>Add a household first</h1>'+back('#accounts','Households'));
            return;
        }
        const existing = !gift && schedules.find(s=>s.kind==='invoice' && s.invoiceId===invoice.id && active(s));
        const caption = gift?'Make a donation':'Pay invoice #'+invoice.id;
        show(`<div class="plab-narrow">${homeLink}${heading(caption,'Test cards only · No real payment will be made')}
            <form id="pay-form" class="card pad">
                <input type="hidden" name="householdId" value="${owner}">
                <div class="plab-owner"><b id="pay-name">${household(owner)}</b>
                    ${member?'':householdChooser('Change household')}</div>
                <fieldset>
                    ${gift?`<label>Fund<select name="fund">${office.funds.map(f=>option(f.id,f.name)).join('')}</select></label>
                        <label>Purpose<input name="description" value="Donation" maxlength="160" required autocomplete="off"></label>` :
                        `<div><b>${esc(invoice.description)}</b><small>${fund(invoice.fund)} · Due ${day(invoice.due)}</small>
                            <strong>Outstanding · ${usd(invoice.open)}</strong></div>`}
                    <label><span id="pay-amount-label">Amount ($)</span>
                        <input name="amount" inputmode="decimal" value="${gift?'':(invoice.open/100).toFixed(2)}" required maxlength="10" placeholder="0.00" autocomplete="off">
                    </label>
                    ${gift ? `<div class="plab-picks">${[18,36,72,180].map(n=>
                        `<button type="button" data-give="${n}">$${n}</button>`).join('')}</div>`:''}
                    <label>Payment frequency<select name="frequency">
                        ${Object.entries(cadence).filter(([k])=>!existing||k==='once').map(([k,v])=>option(k,v)).join('')}
                    </select></label>
                    ${existing ? `<p>A payment plan is active. Future installments are capped at the remaining balance.</p>`:''}
                    <div class="pair">
                        <label>Payment date<input type="date" name="start" min="${today}" max="2999-12-31" value="${today}" required ${existing?'readonly':''}></label>
                        <label id="pay-occurrences" hidden>Payments<input type="number" name="occurrences" min="2" max="600" value="12" inputmode="numeric" disabled required></label>
                    </div>
                    <div id="pay-summary" role="status"></div>
                    <div id="lab-cards"></div>
                </fieldset>
                <p role="alert" class="late" id="pay-error"></p>
                <button type="submit" class="primary" id="pay-review">Review ${gift?'donation':'payment'} →</button>
            </form>
        </div>`);
        const form=el('#pay-form');
        const fields=form.elements;
        const msg=el('#pay-error');
        const summary=el('#pay-summary');
        if (gift) {
            if (office.funds.some(f=>f.id===path[2])) fields.fund.value=path[2];
            for (const b of root.querySelectorAll('[data-give]')) b.onclick = () => {
                fields.amount.value = b.dataset.give;
                update();
            };
        }
        if (!member) bindChooser(h=>{
            owner = h;
            fields.householdId.value = h;
            el('#pay-name').textContent = households.get(h).name;
            bindCards(h,true);
            update();
        });
        bindCards(owner,true);
        function terms() {
            const amount = cents(fields.amount.value);
            const start = fields.start.value;
            const mode = fields.frequency.value;
            const repeating = mode!=='once';
            const occurrences = repeating ? Number(fields.occurrences.value) : 1;
            const frequency = repeating ? mode : 'monthly';
            if (!gift && amount>invoice.open) throw new Error('Enter an amount up to '+usd(invoice.open)+'.');
            if (!start || start<today) throw new Error('Choose today or a later date.');
            if (!Number.isInteger(occurrences) || (repeating && occurrences<2) || occurrences>600) {
                throw new Error('Choose 2 to 600 payments.');
            }
            const plan = {start,frequency,occurrences};
            const total = gift ? amount*occurrences : Math.min(amount*occurrences,invoice.open);
            const last = previewSchedule({...plan,terms:0},occurrences).at(-1);
            const scheduled = repeating || start>today;
            const type = scheduled ? 'schedule' : gift?'donate':'pay';
            const item = gift ? {description:fields.description.value.trim(),fund:fields.fund.value} :
                {invoiceId:invoice.id,...(scheduled ? {expectedOpen:invoice.open} : {})};
            if (gift && !item.description) throw new Error('Enter a donation purpose.');
            if (gift && item.description.replace(/\P{Nd}/gu,'').length>=13) throw new Error('Keep payment details out of the purpose.');
            const body = {householdId:owner,type,amount,...item,...(scheduled?plan:{})};
            const info = `<dl class="bill-totals">
                ${row(repeating ? 'Each payment' : 'Amount',usd(amount))}
                ${row(repeating ? 'First payment' : 'Payment date',day(start))}
                ${repeating?row(cadence[frequency]+' attempts',occurrences)+row('Last scheduled date',day(last.date))+
                    row(gift?'Total scheduled':'Maximum total',usd(total)):''}
                ${row('Today',usd(start===today?amount:0))}
            </dl>` + (scheduled && !gift ? '<p>Payments stop at payoff. Each installment is limited to the remaining balance.</p>':'') +
                (repeating && !gift && amount===invoice.open ? '<p>One approved payment will pay off this invoice. Enter a smaller amount to pay in installments.</p>':'');
            return {body,info,scheduled};
        }
        function update() {
            const repeating=fields.frequency.value!=='once';
            fields.occurrences.disabled = !repeating;
            el('#pay-occurrences').hidden = !repeating;
            el('#pay-amount-label').textContent = repeating?'Each payment ($)':'Amount ($)';
            msg.textContent='';
            try { summary.innerHTML=terms().info; }
            catch (error) { summary.textContent=fields.amount.value ? error.message : ''; }
        }
        form.oninput=update;
        update();
        form.onsubmit = e => {
            e.preventDefault();
            try {
                const {body,info,scheduled}=terms();
                const card=cards.find(c=>c.id===Number(fields.cardId?.value) && c.householdId===owner);
                if (!card) throw new Error('Choose a test card.');
                const note = card.profile==='declined' ? `<p class="late">This card simulates a decline.${scheduled?' Each decline uses one scheduled attempt.':''}</p>`:'';
                const details = `<b>${household(owner)}</b>
                    <p>${gift?esc(body.description):'Invoice #'+invoice.id+' · '+esc(invoice.description)} · ${fund(gift?body.fund:invoice.fund)}</p>
                    <small>${esc(cardLabel(card))}</small>${info}${note}
                    <p>Simulation only. No real money moves.</p>`;
                confirmAction(scheduled?'Review plan':gift?'Review donation':'Review payment',details,
                    {...body,cardId:card.id},result=>{
                        if (result.receipt) return go(home+'/receipt/'+result.receipt.id);
                        show(`<section class="card pad plab-narrow">
                            <h1>Payment scheduled</h1>
                            <p>${household(owner)} · Plan #${result.scheduleId}</p>${info}
                            <a class="action primary" href="${home}">View ${member?'account':'plans'}</a>
                        </section>`);
                        window.scrollTo(0,0);
                    },scheduled?'Schedule payments':'Confirm '+usd(body.amount));
            } catch(error) { msg.textContent = error.message; }
        };
    }

    async function receiptPage(r) {
        if (!r) return show(homeLink+'<h1>Transaction not found</h1>');
        const approved = r.status==='approved';
        const detail = account || (approved ? await read('households/'+r.householdId) : null);
        if (!root.isConnected || (current && !current())) return;
        const posting = detail?.receipts.find(p=>p.id===r.paymentId);
        const adjustment = posting?.refunded || 0;
        const title = !approved ? 'Payment declined' : posting?.voided ? 'Payment voided' :
            adjustment ? (adjustment===r.amount?'Payment reversed':'Partially reversed') : 'Payment approved';
        const schedule = r.scheduleId && schedules.find(s=>s.id===r.scheduleId);
        show(`<div class="plab-narrow">${homeLink}
            <section class="card pad plab-receipt">
                <p>${esc(office.lab?.title || 'Shul office')} · Simulation</p>
                <h1 class="${approved && !adjustment?'paid':'late'}">${title}</h1>
                <h2>${usd(r.amount-adjustment)}</h2>
                <p>${approved?'Test receipt #'+r.id:'Nothing was paid. No payment was posted.'}</p>
                <dl class="bill-totals">
                    ${row('Household',household(r.householdId))}
                    ${row('Date',day(r.date))}
                    ${adjustment ? row('Originally approved',usd(r.amount))+row('Reversed',usd(adjustment)) : ''}
                    ${row('Fund',fund(r.fund))}
                    ${row('Purpose',esc(r.description))}
                    ${row('Type',purpose(r))}
                    ${r.external?row('Gateway date',day(r.gatewayDate)):row('Card','Test •••• '+esc(r.last4))}
                    ${row('Reference',esc(r.reference))}
                    ${schedule ? row('Plan','#'+schedule.id+' · '+planLabel(schedule)) : ''}
                    ${active(schedule||{})?row('Next attempt',day(schedule.nextDate)):''}
                </dl>
                <p>Demo only. No money transferred. This is not a tax receipt.</p>
                <div class="actions">
                    ${approved ? '<button class="primary" data-print-receipt>Print receipt</button>' : ''}
                    ${member?'':`<a class="link" href="#household/${r.householdId}">View household</a>`}
                    <a href="${home}" class="link">${member?'View account':gifts?'Donations':'Payments'} →</a>
                </div>
            </section>
        </div>`);
        if (approved) el('[data-print-receipt]').onclick = () => window.print();
    }
}
