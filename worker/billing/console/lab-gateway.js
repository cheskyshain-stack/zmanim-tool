// Included only in the fictional office. No processor SDK or real payment input.
export async function mountGateway({screen,office,esc,day,usd,option,read,post,refresh,current}) {
    const [data,invoices]=await Promise.all([read('lab/gateway'),read('lab/invoices')]);
    if(!current())return;
    const {events,watches,merchants,cards,today}=data;
    const households=new Map(office.households.map(h=>[h.id,h.name]));
    const merchant=id=>merchants.find(m=>m.id===id);
    const label=id=>id?`${households.get(id)} (#${id})`:'Household unknown';
    const one=s=>screen.querySelector(s);
    const money=value=>{
        const m=/^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(value.trim());
        const cents=m && Number(m[1])*100+Number((m[2]||'').padEnd(2,'0'));
        if(!cents)throw new Error('Enter a positive amount with up to two decimal places.');
        return cents;
    };
    const state={waiting:'Awaiting sync',unknown:'Response lost',review:'Needs review',
        posted:'Recorded',declined:'Declined',expired:'Expired card'};
    const sources={direct:'Direct payment',vault:'Saved test card',recurring:'External schedule'};
    const isPending=e=>['waiting','unknown'].includes(e.status);
    const issuerOptions=merchants.map(m=>option(m.id,m.name)).join('');
    const status=e=>e.correction==='return'?'Chargeback':e.correction==='voidPayment'?'Voided':
        e.reversed?(e.reversed===e.amount?'Refunded':'Partially refunded'):state[e.status];
    const net=merchants.reduce((a,m)=>a+m.net,0);
    const pending=events.filter(isPending).length;
    const review=events.filter(e=>e.status==='review').length;
    let last,requestKey,busy=false;
    async function submit(body,button,notice){
        if(busy||!current())return;
        const payload=JSON.stringify(body);
        if(last!==payload){last=payload;requestKey=crypto.randomUUID();}
        const message=one('[role=alert]');
        message.textContent='';
        button.disabled=busy=true;
        try {
            const result=await post('lab/gateway',{...body,key:requestKey});
            if(current())await refresh(notice(result));
        }catch(error){
            if(current()){
                button.disabled=false;
                message.textContent=error.message;
                message.focus();
            }
        }finally{busy=false;}
    }
    function sync(button){
        return submit({type:'sync'},button,r=>`History checked. ${r.imported} imported, ${r.recovered} recovered and ${r.duplicates} already on file. Review approved payments before posting.`);
    }
    function item(e){
        const adjust=office.lab.owner && e.status==='posted' && e.reversed<e.amount && e.kind!=='existing';
        const action=e.status==='review'?'Review':isPending(e)?'Sync':adjust?'Adjust':'';
        return `<article class="gw-item">
          <div><strong>${esc(e.reference)}</strong><small>${day(e.day)} · ${sources[e.origin]}</small>
          <small>${esc(merchant(e.fund).name)} · ${esc(e.merchant)}</small></div>
          <div>${e.householdId?`<a class="link" href="#household/${e.householdId}">${esc(label(e.householdId))}</a>`:'Household unknown'}
          ${e.invoiceId?`<small><a class="link" href="#invoices/${e.invoiceId}">Invoice #${e.invoiceId}</a></small>`:''}
          ${e.paymentId?`<small>${e.kind==='existing'?'Linked':'Recorded'} #${e.paymentId} · ${day(e.postedDay)}</small>`:''}
          ${e.method?`<small>${esc(e.customer)} · ${esc(e.method)}</small>`:''}</div>
          <div><b>${usd(e.amount)}</b><small class="gw-${e.status}">${status(e)}</small>
          ${e.reversed?`<small>Net ${usd(e.amount-e.reversed)}</small>`:''}</div>
          ${action?`<button data-event="${e.id}" aria-label="${action} ${esc(e.reference)}">${action}</button>`:''}
        </article>`;
    }
    function home(){
        screen.innerHTML=`<section class="gw">
            <div class="line title"><div><h1>Gateway activity</h1><p>Simulated transactions only · ${day(today)}</p></div>
            <div class="actions"><button id="gw-sync">Sync history</button><button id="gw-add" class="primary">New test transaction</button></div></div>
            <p role="alert" tabindex="-1"></p>
            <div class="gw-metrics card"><div>Waiting for sync<strong>${pending}</strong></div>
              <div>Needs review<strong>${review}</strong></div><div>Net recorded<strong>${usd(net)}</strong></div></div>
            <div class="gw-guide"><p>Sync history imports direct payments and checks missing responses. It never retries a charge. Approvals wait for a household match.</p>
              <button id="gw-watch">External schedules (${watches.length})</button></div>
            <details class="card gw-funds"><summary>Compare gateway history with the ledger</summary>
              <p>These six test merchants are fictional. Sync first, then review the difference between confirmed approvals and gross receipts. Net receipts reflect reversals before processing fees.</p>
              ${merchants.map(m=>{
                const c=m.coverage;
                return `<div class="gw-compare"><span><b>${esc(m.name)}</b><small>${esc(m.merchant)} · ${c.reported} in history · ${c.missing} awaiting sync · ${c.review} to review</small>
                    <small>Approved ${usd(c.approved)} · In ledger ${usd(c.booked)} · Net ${usd(m.net)}</small></span>
                    <strong class="${c.missing||c.difference||c.review?'late':'paid'}">${c.missing?'Sync needed':c.difference?usd(c.difference)+' difference':c.reported?'Balanced':'No activity'}</strong></div>`;
              }).join('')}
            </details>
            <section class="card"><div class="gw-filter">
              <input aria-label="Find gateway transactions" type="search" placeholder="Find name or reference">
              <select aria-label="Filter by fund">${option('','All funds')}${issuerOptions}</select>
              <select aria-label="Filter by status">${option('','All results')}${Object.entries(state).map(([id,name])=>option(id,name)).join('')}${option('adjusted','Adjustments')}</select>
            </div><div id="gw-rows"></div></section>
        </section>`;
        one('#gw-sync').onclick=e=>sync(e.currentTarget);
        one('#gw-add').onclick=newTransaction;
        one('#gw-watch').onclick=schedules;
        const [term,fund,result]=screen.querySelectorAll('.gw-filter input,.gw-filter select');
        function render(){
            const filter=term.value.trim().toLowerCase();
            const shown=events.filter(e=>(!fund.value||e.fund===fund.value)
                &&(!result.value||(result.value==='adjusted'?e.reversed>0:e.status===result.value))
                &&[e.ledgerRef,label(e.householdId),e.invoiceId,e.paymentId,e.customer].join(' ').toLowerCase().includes(filter));
            one('#gw-rows').innerHTML=shown.map(item).join('')||`<p class="empty">${events.length?'No matching transactions.':'Choose New test transaction to simulate a payment or a missing response.'}</p>`;
        }
        one('#gw-rows').onclick=e=>{
            const b=e.target.closest('[data-event]');
            if(!b||busy)return;
            const row=events.find(x=>x.id===Number(b.dataset.event));
            if(isPending(row))sync(b);
            else if(row.status==='review')match(row);
            else adjust(row);
        };
        term.oninput=fund.onchange=result.onchange=render;
        render();
    }
    function edit(title,note,contents,caption,extra=''){
        screen.innerHTML=`<div class="gw gw-edit"><button class="back" id="gw-back">‹ Gateway activity</button>
            <div class="title"><h1 tabindex="-1">${title}</h1><p>${note}</p></div>
            <form class="card"><fieldset>${contents}</fieldset>
              <p role="alert" tabindex="-1"></p><button class="primary" type="submit">${caption}</button>
            </form>${extra}</div>`;
        one('#gw-back').onclick=()=>{if(!busy){home();one('#gw-add').focus();}};
        one('h1').focus();
        return one('form');
    }
    function people(unknown=false){
        return `<div class="gw-person"><label>Find a family<input type="search" placeholder="Name or household #" autocomplete="off"></label>
            <label>Household<select name="household" ${unknown?'':'required'}></select></label></div>`;
    }
    function chooser(form,unknown,onChange){
        const search=form.querySelector('input[type=search]'),select=form.elements.household;
        function show(){
            const q=search.value.toLowerCase().trim();
            const choices=office.households.filter(h=>!q||label(h.id).toLowerCase().includes(q)||String(h.id)===q);
            select.innerHTML=option('',unknown?'Unknown · match later':'Choose a household')+choices.map(h=>option(h.id,label(h.id))).join('');
            onChange();
        }
        select.onchange=onChange;
        search.oninput=show;
        show();
    }
    function billOptions(id,target,amount=0){
        return invoices.filter(i=>i.householdId===id && i.fund===target && i.open>0 && !i.held && i.open>=amount)
            .map(i=>option(i.id,`#${i.id} · ${i.description} · ${usd(i.open)} due`)).join('');
    }
    function bind(form,readBody,notice){
        form.onsubmit=e=>{
            e.preventDefault();
            try{submit(readBody(),form.querySelector('[type=submit]'),notice);}
            catch(error){one('[role=alert]').textContent=error.message;one('[role=alert]').focus();}
        };
    }
    const target=`<label>Fund<select name="fund">${issuerOptions}</select></label>`;
    const confirm=text=>`<label class="gw-check"><input required type="checkbox" name="consent"><span>${text}</span></label>`;
    function newTransaction(){
        const ref='TEST-'+crypto.randomUUID().slice(0,8).toUpperCase();
        const form=edit('New test transaction','Use fictional information only. Choose the source, then check the merchant and amount.',
            `<label>Source<select name="origin">${option('direct','Direct gateway payment')}${option('vault','Saved test card')}${option('recurring','External schedule')}</select></label>
             <div id="gw-fields"></div>
             <div class="gw-pair"><label>Amount ($)<input name="amount" value="18.00" inputmode="decimal" required></label>
             <label>Test reference<input name="reference" value="${ref}" maxlength="15" pattern="TEST-[A-Z0-9]{4,10}" required></label></div>
             <small>Reuse a reference with the same details to test duplicate handling.</small>`,
             'Add to test history');
        const f=form.elements;
        function update(){
            const vault=f.origin.value==='vault',recurring=f.origin.value==='recurring';
            const other=`<label>Gateway date<input type="date" name="day" value="${today}" max="${today}" required></label>`;
            const scenarios=vault?option('normal','Use card result')+option('timeout','Lost response')+option('expired','Expired card'):
                option('approved','Approved')+option('declined','Declined')+option('expired','Expired card');
            const schedule=`<label>Tracked schedule<select name="schedule" required>${option('','Choose a schedule')}${watches.map(w=>option(w.id,`${label(w.householdId)} · ${merchant(w.fund).name}`)).join('')}</select></label>
                ${watches.length?'':'<p>First track a household under External schedules.</p>'}`;
            one('#gw-fields').innerHTML=`${recurring?schedule:target+people(!vault)}
                <div id="gw-profile"></div>${vault?'':other}
                <label>Simulated result<select name="scenario">${scenarios}</select></label>
                ${vault?confirm('I have permission to simulate this payment with the selected profile.'):''}`;
            form.querySelector('[type=submit]').textContent=vault?'Simulate payment':'Add to test history';
            if(recurring)return;
            function profile(){
                const hh=Number(f.household.value),m=merchant(f.fund.value);
                const list=cards.filter(c=>c.householdId===hh);
                const profileOptions=list.map(c=>option(c.id,`•••• ${c.last4} · ${c.profile} · ${c.aliases.find(a=>a.merchant===m.merchant).method}`)).join('');
                one('#gw-profile').innerHTML=`<small>Test merchant ${esc(m.merchant)}</small>`+
                    (vault?`<label>Saved profile<select name="card" required>${profileOptions||option('','No saved profile')}</select></label>
                    ${hh&&!list.length?`<a class="link" href="#member/${hh}">Save a test card in the member portal</a>`:''}
                    <label>Apply to<select name="invoice">${option('','New donation')}${billOptions(hh,m.id)}</select></label>`:'');
            }
            f.fund.onchange=profile;
            chooser(form,!vault,profile);
        }
        f.origin.onchange=update;
        update();
        form.addEventListener('input',e=>{if(f.consent && e.target!==f.consent)f.consent.checked=false;});
        bind(form,()=>{
            const body={type:'simulate',origin:f.origin.value,scenario:f.scenario.value,
                amount:money(f.amount.value),reference:f.reference.value};
            if(body.origin==='recurring'){
                const w=watches.find(w=>w.id===Number(f.schedule.value));
                return {...body,fund:w.fund,watchId:w.id,day:f.day.value};
            }
            body.fund=f.fund.value;
            if(f.household.value)body.householdId=Number(f.household.value);
            if(body.origin==='direct')return {...body,day:f.day.value};
            const card=cards.find(c=>c.id===Number(f.card.value));
            const a=card.aliases.find(a=>a.merchant===merchant(body.fund).merchant);
            if(f.invoice.value)body.invoiceId=Number(f.invoice.value);
            return {...body,cardId:card.id,customer:a.customer,method:a.method,consent:f.consent.checked};
        },r=>r.duplicate?'Reference already received. No new transaction was created.':
            ({waiting:'Added to gateway history. Sync history to bring it into the office.',
              unknown:'Response lost. Sync history to check the outcome before trying again.',
              expired:'Test card expired. No payment recorded.',declined:'Test payment declined. No payment recorded.',
              review:'Review the existing transfer before posting.',posted:'Saved profile payment recorded.'})[r.status]);
    }
    function schedules(){
        const form=edit('External schedules','Track a plan that already runs at the gateway. This blocks competing local card payments for that household and fund. No local charges are scheduled.',
            people()+target,'Track external schedule',
            `<section class="card gw-plans"><h2>Tracked schedules</h2>
             ${watches.map(w=>`<div><div>${esc(label(w.householdId))}<small>${esc(merchant(w.fund).name)} · Since ${day(w.started)}</small></div>
                <button data-end="${w.id}">Stop tracking</button></div>`).join('')||'<p>No external schedules tracked.</p>'}</section>`);
        chooser(form,false,()=>{});
        bind(form,()=>({type:'watch',householdId:Number(form.elements.household.value),fund:form.elements.fund.value}),
            ()=>'External schedule tracked. Use New test transaction to simulate its next payment.');
        for(const button of screen.querySelectorAll('[data-end]'))button.onclick=()=>{
            if(window.confirm('Has this schedule already ended at the gateway? Stopping tracking only removes the local block.'))
                submit({type:'release',id:Number(button.dataset.end),confirmed:true},button,()=>'External tracking ended.');
        };
    }
    function summary(e){
        return `${esc(e.reference)} · ${usd(e.amount)} · ${esc(merchant(e.fund).name)} · ${day(e.day)}`;
    }
    function match(e){
        const form=edit('Review approved payment',summary(e),
            `${e.householdId?`<strong>${esc(label(e.householdId))}</strong>`:people()}
             <div id="gw-destination"></div>
             ${confirm('I checked the household, fund and payment against the gateway record.')}`,
            'Record payment');
        const f=form.elements;
        const household=()=>e.householdId||Number(f.household.value);
        function choices(){
            const id=household(),candidates=e.candidates.filter(c=>c.householdId===id);
            const invoicesHere=e.invoiceId?option(e.invoiceId,'Original invoice #'+e.invoiceId):billOptions(id,e.fund,e.amount);
            const lockedGift=e.origin==='vault'&&!e.invoiceId;
            one('#gw-destination').innerHTML=`
                ${candidates.length?'<p>A transfer for this amount matches the date or reference. Check the receipt before creating another.</p>':''}
                <label>Record as<select name="kind" required>${option('','Choose a destination')}
                ${candidates.length?option('existing','Link a recorded transfer'):''}
                ${invoicesHere&&!lockedGift?option('invoice','Payment toward invoice'):''}
                ${!e.invoiceId?option('gift','Donation'):''}
                ${!lockedGift?option('unapplied','Unapplied household payment'):''}</select></label>
                <div id="gw-detail"></div>`;
            f.kind.onchange=()=>{
                const kind=f.kind.value;
                one('#gw-detail').innerHTML=kind==='existing'?
                    `<label>Transfer<select name="receipt" required>${candidates.map(p=>option(p.id,'Receipt #'+p.id+' · '+day(p.date))).join('')}</select></label><p>Linking leaves the existing balance and allocation unchanged.</p>`:
                    (kind==='invoice'?`<label>Invoice<select name="invoice" required>${invoicesHere}</select></label>`:'')+
                    (candidates.length?'<label class="gw-check"><input type="checkbox" name="distinct" required> This is a separate transaction.</label>':'');
                form.querySelector('[type=submit]').textContent=kind==='existing'?'Link existing transfer':'Record payment';
            };
        }
        if(e.householdId)choices();else chooser(form,false,choices);
        form.addEventListener('input',ev=>{if(ev.target!==f.consent)f.consent.checked=false;});
        bind(form,()=>{
            const body={type:'match',id:e.id,kind:f.kind.value,householdId:household()};
            if(f.invoice)body.invoiceId=Number(f.invoice.value);
            if(f.receipt)body.paymentId=Number(f.receipt.value);
            if(f.distinct)body.distinct=f.distinct.checked;
            return body;
        },r=>r.kind==='existing'?'Existing transfer linked. No new payment posted.':`Recorded receipt #${r.paymentId}.`);
    }
    function adjust(e){
        const left=e.amount-e.reversed;
        const form=edit('Adjust gateway receipt',summary(e),
            `<strong>${esc(label(e.householdId))} · ${usd(left)} remaining</strong>
             <label>Action<select name="kind">${option('refund','Refund')}${e.reversed?'':option('return','Chargeback')+option('voidPayment','Void payment')}</select></label>
             <label>Amount ($)<input name="amount" required inputmode="decimal" value="${(left/100).toFixed(2)}"></label>
             <p>Chargebacks and voids reverse the entire receipt. A refund can be partial.</p>
             ${confirm('I have reviewed this simulated correction.')}`,'Record adjustment');
        const f=form.elements;
        f.kind.onchange=()=>{
            f.amount.readOnly=f.kind.value!=='refund';
            f.amount.value=(left/100).toFixed(2);
        };
        form.addEventListener('input',ev=>{if(ev.target!==f.consent)f.consent.checked=false;});
        bind(form,()=>({type:f.kind.value,id:e.id,expected:left,amount:money(f.amount.value)}),
            r=>`Adjustment recorded. ${usd(r.remaining)} remains on this receipt.`);
    }
    home();
}
