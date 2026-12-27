// These screens use only the simulator's local data and text-only outbox.
const head=(title,subtitle,actions='')=>`<div class="line title">
    <div><h1>${title}</h1><p>${subtitle}</p></div><div class="actions">${actions}</div></div>`;
const back=(path,label)=>`<a class="back" href="#${path}">‹ ${label}</a>`;
const check=(name,label,checked,hint='')=>`<label class="lc-check">
    <input name="${name}" type="checkbox" ${checked?'checked':''}>
    <span>${label}${hint?`<small>${hint}</small>`:''}</span></label>`;
const error='<p role="alert" class="late"></p>';
const count=(n,noun='household')=>n+' '+noun+(n===1?'':'s');
const checked=p=>p.hold ? 'On hold' : [p.emailOptIn && 'Email',p.smsOptIn && 'Text'].filter(Boolean).join(' + ') || 'Off';
const tag=p=>`<span class="badge ${p.hold?'overdue':p.emailOptIn||p.smsOptIn?'paid':'void'}">${checked(p)}</span>`;

export async function mountContacts({screen,route,office,esc,day,usd,option,read,post,profile,navigate,current:isActive}) {
    const [,page,target]=route.match(/^#(contacts|notices)(?:\/(.*))?$/);
    const id=Number(target);
    const household=office.households.find(h=>h.id===id);
    const root=document.createElement('div');
    root.className='lc-lab';
    screen.replaceChildren(root);
    const current=()=>root.isConnected && (isActive ? isActive() : location.hash===route);
    const get=selector=>root.querySelector(selector);
    const send=body=>post('lab/contacts',body);
    const field=(title,name,val='',type='text',max=100,required=false)=>`<label>${title}
        <input type="${type}" name="${name}" maxlength="${max}" value="${esc(val)}" ${required?'required':''}></label>`;
    const noticeLink=`<a class="action primary" href="#notices${household?'/'+id:''}">Preview notices</a>`;
    const contactsLink='<a class="link" href="#contacts">Contacts</a>';
    const outLink='<a class="action group-link" href="#notices/outbox">Demo outbox</a>';
    const index=office.households.map(h=>{
        const p=profile[h.id];
        const text=[h.name,'#'+h.id,p.address,p.email,p.phone,p.sms,...p.relatives.flatMap(r=>Object.values(r))].join(' ').toLowerCase();
        return {...h,p,text,digits:[p.phone,p.sms,...p.relatives.map(r=>r.phone)].map(n=>n.replace(/\D/g,''))};
    });
    function matching(query) {
        const term=query.trim().toLowerCase();
        const digits=/^[\d ()+.-]+$/.test(term) && term.replace(/\D/g,'');
        return index.filter(h=>h.text.includes(term) || digits && h.digits.some(n=>n.includes(digits)));
    }
    async function submit(container,fn) {
        if (container.inert) return;
        const message=container.querySelector('[role=alert]');
        message.textContent='';
        container.inert=true;
        try { await fn(); }
        catch (e) { message.textContent=e.message || 'Please review the details and try again.'; }
        finally { container.inert=false; }
    }
    if (target!==undefined && !household && !(page==='notices' && target==='outbox')) {
        root.innerHTML=contactsLink+'<h1>Household not found</h1>';
        return;
    }
    if (page==='contacts') return household ? editor() : directory();
    if (target==='outbox') return outbox();
    const state=await read('lab/contacts');
    if (current()) composer(state);

    function directory() {
        root.innerHTML=head('Contacts','Choose a household to edit its details and notice preferences.',noticeLink)+`
            <div class="filters"><input type="search" id="contact-search" aria-label="Find a contact"
                placeholder="Name, address, email or phone" autocomplete="off">
                <select id="contact-filter" aria-label="Notice preference">
                    <option value="">All households</option><option value="emailOptIn">Email enabled</option>
                    <option value="smsOptIn">Text enabled</option><option value="off">Not opted in</option>
                    <option value="hold">On hold</option>
                </select></div>
            <div class="card" id="contact-list">
                <table aria-label="Billing contacts"><thead><tr>
                    <th scope="col" aria-sort="ascending"><button data-sort="name">Household</button></th>
                    <th scope="col" class="lc-phone">Phone</th><th scope="col" class="lc-email">Email</th>
                    <th scope="col">Notices</th>
                    <th scope="col"><button data-sort="open">Outstanding</button></th>
                </tr></thead><tbody></tbody></table>
            </div><small id="contact-count" role="status"></small>`;
        let sort='name',dir=1;
        for (const button of root.querySelectorAll('[data-sort]')) {
            button.onclick=()=>{
                dir=sort===button.dataset.sort ? -dir : button.dataset.sort==='name' ? 1 : -1;
                sort=button.dataset.sort;
                get('[aria-sort]').removeAttribute('aria-sort');
                button.parentElement.setAttribute('aria-sort',dir===1 ? 'ascending':'descending');
                list();
                get('#contact-list').scrollTop=0;
            };
        }
        get('tbody').onclick=e=>{
            const row=e.target.closest('tr');
            if (!row || e.target.closest('a') || window.getSelection()?.toString()) return;
            row.querySelector('a')?.click();
        };
        function list() {
            const filter=get('#contact-filter').value;
            const rows=matching(get('#contact-search').value).filter(({p})=>{
                if (!filter) return true;
                if (filter==='hold') return p.hold;
                return !p.hold && (filter==='off' ? !p.smsOptIn && !p.emailOptIn : p[filter]);
            });
            rows.sort((a,b)=>dir*(sort==='name' ? a.name.localeCompare(b.name) : a.open-b.open));
            get('tbody').innerHTML=rows.map(({id,name,p,open})=>`
                <tr><th scope="row"><a href="#contacts/${id}">${esc(name)}</a>
                    <small>${esc(p.address || 'No address')}</small>
                    <small class="lc-mobile-phone">${esc(p.phone || p.sms)}</small></th>
                    <td class="lc-phone">${esc(p.phone || p.sms || '—')}</td>
                    <td class="lc-email">${esc(p.email || '—')}</td>
                    <td>${tag(p)}</td><td>${usd(open)}</td>
                </tr>`).join('') || '<tr><td colspan="5"><p class="empty">No households match this search.</p></td></tr>';
            get('#contact-count').textContent=count(rows.length);
        }
        get('#contact-search').oninput=get('#contact-filter').onchange=list;
        list();
    }

    function editor() {
        const p=profile[id];
        root.innerHTML=back('contacts','Contacts')+
            head(esc(household.name),'Contact details · Household #'+id,
                `<a class="link" href="#household/${id}">View account</a>${noticeLink}`)+`
            <form id="contact-form" autocomplete="off">
                <div class="group-grid">
                    <section class="card">
                        <h2>Household details</h2>
                        <p>All fields are optional. Use fictional details only, such as (732) 555-0101 and family@example.test.</p>
                        <fieldset>
                            ${field('Mailing address','address',p.address,'text',175)}
                            ${field('Phone','phone',p.phone,'tel',24)}
                            ${field('Email','email',p.email,'email')}
                            ${field('Text number','sms',p.sms,'tel',24)}
                        </fieldset>
                    </section>
                    <section class="card">
                        <h2>Billing notices</h2>
                        <p>Only the selected destinations appear in the demo outbox. Nothing is sent.</p>
                        ${check('emailOptIn','Email notices',p.emailOptIn,'Include balances and invoice details.')}
                        ${check('smsOptIn','Text notices',p.smsOptIn,'Short alerts without financial amounts.')}
                        ${check('hold','Pause all notices',p.hold,'Keep preferences saved while on hold.')}
                    </section>
                </div>
                <section class="card pad lc-family">
                    <div class="line"><h2>Family contacts</h2>
                    <button type="button" id="add-relative">+ Add relative</button></div>
                    <p>For office reference only. Relatives receive no notices or account access.</p>
                    <div id="relatives"></div>
                </section>
                ${error}<div class="summary-bar">
                    <span role="status">Changes apply to this demo household only.</span>
                    <button class="primary" id="save-contact">Save changes</button>
                </div>
            </form>`;
        const form=get('#contact-form'), family=get('#relatives'), add=get('#add-relative');
        function relative(r={}) {
            const el=document.createElement('fieldset');
            el.innerHTML=`<div class="pair">${field('Full name','name',r.name,'text',90,true)}
                ${field('Relationship','relationship',r.relationship,'text',50)}</div>
                <div class="pair">${field('Phone','phone',r.phone,'tel',24)}
                ${field('Email','email',r.email,'email')}</div>
                <button class="link late" type="button">Remove relative</button>`;
            el.querySelector('button').onclick=()=>{ el.remove(); add.disabled=false; add.focus(); };
            family.append(el);
            add.disabled=family.childElementCount>=12;
            return el;
        }
        p.relatives.forEach(relative);
        const status=form.querySelector('[role=status]');
        form.oninput=e=>{
            const name=e?.target.name;
            if (name==='email' || name==='sms') {
                // Consent for an old destination must not follow an edited address.
                form.elements[name+'OptIn'].checked=false;
                status.textContent='Recheck the notice preference if this new destination has opted in.';
            } else status.textContent='Unsaved changes';
        };
        add.onclick=()=>{ relative().querySelector('input').focus(); form.oninput(); };
        family.onclick=e=>{if(e.target.closest('button')) form.oninput();};
        form.onsubmit=e=>{
            e.preventDefault();
            const attrs=el=>Object.fromEntries([...el.querySelectorAll('input')].map(i=>[i.name,i.type==='checkbox'?i.checked:i.value.trim()]));
            const next={...p,...attrs(form.querySelector('.group-grid')),relatives:[...family.children].map(attrs)};
            submit(form,async()=>{
                const result=await send({type:'save',profile:next});
                if (!current()) return;
                Object.assign(p,result);
                status.textContent='Contact details saved.';
            });
        };
    }

    function copies(rows) {
        return rows.map((m,i)=>`<details class="lc-copy" ${!i?'open':''}>
            <summary><span><b>${esc(m.name)}</b><small>${esc(m.subject)}</small></span>
                <span>${esc(m.to)}<small>${m.channel==='sms'?'Text':'Email'} · ${esc(m.source)} · ${day(m.date)}</small></span>
            </summary><p>${esc(m.body)}</p></details>`).join('');
    }

    function composer(state) {
        const {settings,quarter:q}=state;
        const selected=new Set(household?[id]:[]);
        root.innerHTML=(household ? back('contacts/'+id,esc(household.name)) : '')+
            head('Billing notices','Demo only · No emails or texts leave this outbox.',contactsLink+outLink)+`
            <div class="group-grid">
                <section class="card">
                    <h2>Prepare notices</h2>
                    <form id="notice-form">
                        <fieldset><label>Notice
                            <select name="kind">
                                ${option('invoice','Open invoices')}${option('due','Due today or overdue')}
                                ${option('quarterly','Quarterly statements · '+q.label)}
                            </select></label>
                            <label>Method<select name="channel">
                                ${option('both','All opted-in methods')}${option('email','Email only')}${option('sms','Text only')}
                            </select></label>
                            <label>Households<select name="scope">
                                <option value="all">All eligible households</option>
                                <option value="pick" ${household?'selected':''}>Choose households</option>
                            </select></label>
                        </fieldset>
                        <div id="notice-picker" ${household?'':'hidden'}>
                            <input type="search" aria-label="Find a household" placeholder="Search contacts" autocomplete="off" id="notice-search">
                            <div id="notice-choices" class="roster"></div>
                            <div class="line"><b role="status" id="notice-count"></b>
                            <button type="button" class="link" id="clear-choices">Clear</button></div>
                        </div>
                        ${error}<button class="primary" id="preview-notice">Preview notices</button>
                    </form>
                    <small>Holds, unapplied funds and previous copies can exclude an invoice. Preview to see who qualifies.</small>
                </section>
                <section class="card">
                    <h2>Automatic copies</h2>
                    <p>When the demo date advances, each household gets one copy per event and opted-in method.</p>
                    <form id="notice-settings">
                        ${check('invoice','New invoices',settings.invoice,'On the issue date.')}
                        ${check('due','Due reminders',settings.due,'On the due date if still unpaid.')}
                        ${check('quarterly','Quarterly statements',settings.quarterly,'Jan 1, Apr 1, Jul 1 and Oct 1 for the prior quarter.')}
                        ${error}<div class="line"><button>Save schedule</button><small role="status"></small></div>
                    </form>
                </section>
            </div>
            <div id="notice-review" tabindex="-1"></div>
            <section class="card pad lc-latest">
                <div class="line"><h2>Demo outbox</h2><a class="link" href="#notices/outbox">View all (${state.count}) →</a></div>
                ${copies(state.outbox) || '<p>Your first simulated copies will appear here.</p>'}
            </section>`;
        const form=get('#notice-form'), schedule=get('#notice-settings');
        const picker=get('#notice-picker'), choices=get('#notice-choices'), review=get('#notice-review');
        const scope=get('[name=scope]');
        function showCount() {
            get('#notice-count').textContent=selected.size+' selected';
            get('#clear-choices').disabled=!selected.size;
        }
        function list() {
            const rows=matching(get('#notice-search').value);
            rows.sort((a,b)=>Number(selected.has(b.id))-Number(selected.has(a.id)));
            choices.innerHTML=rows.map(({id,name,p})=>`<label>
                <input type="checkbox" value="${id}" ${selected.has(id)?'checked':''}>
                <span>${esc(name)}<small>#${id} · ${checked(p)}</small></span></label>`).join('')
                || '<p class="empty">No households match.</p>';
            showCount();
        }
        if (household) list();
        scope.onchange=()=>{ picker.hidden=scope.value!=='pick'; if (!picker.hidden) list(); };
        get('#notice-search').oninput=list;
        choices.onchange=e=>{
            const id=Number(e.target.value);
            if (e.target.checked) selected.add(id);
            else selected.delete(id);
            showCount();
        };
        const reset=()=>{ review.replaceChildren(); };
        get('#clear-choices').onclick=()=>{ selected.clear(); list(); reset(); };
        form.oninput=form.onchange=reset;
        schedule.oninput=()=>{schedule.querySelector('[role=status]').textContent='Unsaved';};
        schedule.onsubmit=e=>{
            e.preventDefault();
            submit(schedule,async()=>{
                const settings=Object.fromEntries([...schedule.querySelectorAll('input')].map(i=>[i.name,i.checked]));
                await send({type:'settings',settings});
                schedule.querySelector('[role=status]').textContent='Saved';
            });
        };
        form.onsubmit=e=>{
            e.preventDefault();
            reset();
            submit(form,async()=>{
                const payload={kind:get('[name=kind]').value,channel:get('[name=channel]').value};
                if (scope.value==='pick') payload.householdIds=[...selected];
                const plan=await send({type:'preview',...payload});
                if (!current()) return;
                const {messages,skipped}=plan;
                const n=new Set(messages.map(m=>m.householdId)).size;
                review.innerHTML=`<section class="card pad">
                    <h2>Preview · ${count(messages.length,'notice')}</h2>
                    <p>${count(n)} · ${messages.filter(m=>m.channel==='email').length} emails · ${messages.filter(m=>m.channel==='sms').length} texts</p>
                    ${skipped.length?`<details class="lc-skips"><summary>Exclusions (${skipped.length})</summary>
                        <div>${skipped.map(s=>`<p><a href="#contacts/${s.householdId}">${esc(s.name)}</a> · ${esc(s.reason)}</p>`).join('')}</div></details>`:''}
                    ${messages.length?`<div class="lc-items">${copies(messages)}</div>
                        <div class="line"><p>Nothing will be sent.</p>
                        <button class="primary" id="queue-notices">Add to demo outbox</button></div>`:'<p>No new copies to add.</p>'}
                    ${error}</section>`;
                if (messages.length) get('#queue-notices').onclick=()=>submit(review,async()=>{
                    await send({type:'queue',...payload,review:plan.review});
                    if (current()) navigate('notices/outbox');
                });
                review.focus();
                review.scrollIntoView({block:'start'});
            });
        };
    }

    async function outbox() {
        root.innerHTML=back('notices','Billing notices')+head('Demo outbox','Each copy stays here. Nothing was sent.')+`
            <form id="outbox-form"><div class="filters"><input type="search" aria-label="Search copies" maxlength="120"
                placeholder="Household, destination or subject" id="outbox-search"><button>Search</button></div>
            ${error}<div class="card" id="outbox-list"></div>
            <div class="line lc-pages"><button type="button" id="outbox-prev">‹ Previous</button>
            <small role="status"></small><button type="button" id="outbox-next">Next ›</button></div></form>`;
        const form=get('#outbox-form');
        const search=get('#outbox-search');
        const load=(offset=0,term=search.value.trim())=>submit(form,async()=>{
            const {rows,total}=await send({type:'outbox',search:term,offset});
            if (!current()) return;
            const list=get('#outbox-list');
            list.innerHTML=copies(rows) || '<p class="empty">No copies found.</p>';
            get('[role=status]').textContent=total ? (offset+1)+'–'+(offset+rows.length)+' of '+total : '0 copies';
            get('#outbox-prev').disabled=offset===0;
            get('#outbox-next').disabled=offset+rows.length>=total;
            const move=n=>{ load(n,term); list.scrollIntoView({block:'start'}); };
            get('#outbox-prev').onclick=()=>move(Math.max(0,offset-40));
            get('#outbox-next').onclick=()=>move(offset+rows.length);
        });
        form.onsubmit=e=>{e.preventDefault(); load();};
        search.oninput=()=>{if (!search.value) load();};
        await load();
    }
}
