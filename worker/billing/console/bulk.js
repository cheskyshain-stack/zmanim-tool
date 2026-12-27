import { previewSchedule } from './calendar.mjs';
import { request } from './transport.js';

export const count = (n, noun) => n.toLocaleString('en-US') + ' ' + noun + (n === 1 ? '' : noun === 'match' ? 'es' : 's');
export const frequency = {monthly:'Monthly', quarterly:'Quarterly', yearly:'Yearly'};
const presets = {
    monthly:{description:'Membership dues', frequency:'monthly', occurrences:12},
    annual:{description:'', frequency:'yearly', occurrences:3},
    custom:{description:'', frequency:'yearly', occurrences:1},
};

export function chooseHouseholds(form, households, ids, esc, update) {
    const search = form.querySelector('#group-search');
    const list = form.querySelector('#choices');
    const select = form.querySelector('#group-select');
    const clear = form.querySelector('#group-clear');
    const scope = form.querySelector('#group-scope');
    const rows = households.map(h => ({
        id:h.id, name:h.name,
        text:h.name.toLowerCase() + ' #' + h.id,
    }));
    let visible = rows;
    if (ids.size) scope.value = 'selected';
    form.querySelector('#skip-list').onclick = () => form.querySelector('#plan input, #review').focus();

    function summarize() {
        const selectedVisible = visible.filter(h => ids.has(h.id)).length;
        const allSelected = visible.length && selectedVisible === visible.length;
        select.disabled = !visible.length;
        select.textContent = (allSelected ? 'Deselect ' : 'Select ') +
            (visible.length === rows.length ? 'all ' + rows.length : count(visible.length, 'match'));
        clear.disabled = !ids.size;
        form.querySelector('#group-count').textContent = ids.size + ' of ' + rows.length + ' selected';
        update(ids.size);
    }

    function render(reset = false) {
        const term = search.value.trim().toLowerCase();
        visible = rows.filter(h => h.text.includes(term) &&
            (scope.value === 'all' || ids.has(h.id) === (scope.value === 'selected')));
        list.innerHTML = visible.map(h =>
            `<label><input type="checkbox" value="${h.id}" ${ids.has(h.id) ? 'checked' : ''}>
                <span>${esc(h.name)}</span><small>#${h.id}</small></label>`
        ).join('') || '<p class="empty">No matches in this selection.</p>';
        if (reset) list.scrollTop = 0;
        summarize();
    }

    select.onclick = () => {
        const remove = visible.every(h => ids.has(h.id));
        for (const h of visible) {
            if (remove) ids.delete(h.id);
            else ids.add(h.id);
        }
        render();
    };
    clear.onclick = () => {
        ids.clear();
        scope.value = 'all';
        render();
    };
    list.onchange = e => {
        const id = Number(e.target.value);
        if (e.target.checked) ids.add(id);
        else ids.delete(id);
        if (scope.value === 'all') summarize();
        else {
            const next = e.target.closest('label').nextElementSibling?.querySelector('input')?.value;
            render();
            (list.querySelector(`input[value="${next}"]`) || list.querySelector('input') || scope).focus();
        }
    };
    search.oninput = scope.onchange = () => render(true);
    search.onkeydown = e => { if (e.key === 'Enter') e.preventDefault(); };
    render();
}

export function picker() {
    return `<section class="card pad">
            <h2>Choose households</h2>
            <div class="filters">
                <input id="group-search" type="search" placeholder="Name or account #" aria-label="Find households" autocomplete="off">
                <select id="group-scope" aria-label="Show households">
                    <option value="all">Everyone</option>
                    <option value="selected">Selected</option>
                    <option value="excluded">Unselected</option>
                </select>
            </div>
            <div class="line">
                <button type="button" class="link" id="group-select"></button>
                <button type="button" class="link" id="group-clear">Clear all</button>
            </div>
            <button type="button" class="link" id="skip-list">Skip household list</button>
            <div id="choices" class="roster" role="group" aria-label="Select households"></div>
            <strong id="group-count" role="status"></strong>
        </section>`;
}

function groupFields(office, option, named) {
    return `<div class="group-grid">
        ${picker()}
        <section class="card pad">
            <h2>Set the bill</h2>
            <fieldset id="plan">
                <label>Group name${named ? '' : ' (optional)'}
                    <input name="groupName" placeholder="e.g. Monthly members" maxlength="80" autocomplete="off" ${named ? 'required' : ''}>
                </label>
                ${named ? '' : '<small>Name the group to manage future members together. Leave blank for separate schedules.</small>'}
                <label>Start with
                    <select name="preset">
                        <option value="monthly">Monthly membership</option>
                        <option value="annual">Annual charge</option>
                        <option value="custom">Custom bill</option>
                    </select>
                </label>
                <label>Fund
                    <select name="fund" required>${office.funds.map(f => option(f.id,f.name)).join('')}</select>
                </label>
                <label>Invoice description
                    <input name="description" value="Membership dues" placeholder="e.g. High Holiday seats" maxlength="160" required autocomplete="off">
                </label>
                <div class="pair">
                    <label>Amount per bill ($)
                        <input name="amount" inputmode="decimal" maxlength="10" placeholder="0.00" required autocomplete="off">
                    </label>
                    <label>First invoice
                        <input type="date" name="start" value="${office.today}" min="${office.today}" max="2999-12-31" required>
                    </label>
                    <label>Repeat
                        <select name="frequency">${Object.entries(frequency).map(([k,v])=>option(k,v)).join('')}</select>
                    </label>
                    <label>Bills per household
                        <input type="number" inputmode="numeric" name="occurrences" value="12" min="1" max="600" required>
                    </label>
                    <label>Days until due
                        <input type="number" inputmode="numeric" name="terms" value="30" min="0" max="365" required>
                    </label>
                    <div class="hint" id="first-due"></div>
                </div>
            </fieldset>
        </section>
    </div>`;
}

function importFields(isSite) {
    return `<section class="card pad paste">
        <h2>Paste household names</h2>
        <p>Use one name per line. Paste a single column without a heading. Leave out contact, bank and payment details.</p>
        ${isSite ? '' : '<p class="late">Use fictional names in this demo.</p>'}
        <textarea name="names" rows="9" aria-label="Household names" placeholder="Green, Moshe &amp; Lea&#10;Weiss, David" required autocomplete="off" spellcheck="false"></textarea>
        <small>Up to 1,000 lines. Check the review for repeated and existing names before adding anyone.</small>
    </section>`;
}

export function mountBulk({screen, office, named, importing, selected, esc, day, usd, cents, option, isSite, billImported}) {
    const requested = new Set(selected);
    const ids = new Set(office.households.filter(h => requested.has(h.id)).map(h => h.id));
    if (!importing && !office.households.length) {
        screen.innerHTML = `<h1>${named ? 'New billing group' : 'Batch schedules'}</h1><p>Add households before scheduling bills.</p>
            <a class="link" href="#import">Add households →</a>`;
        return;
    }
    screen.innerHTML = `<div class="bulk">
        <form id="bulk-setup">
            <div class="line toolbar">${named ? '<a href="#groups" class="back">‹ Billing groups</a>' :
                '<a href="#accounts" class="back">‹ All households</a>'}
                ${importing ? '' : '<a href="#import" class="link">Add many households →</a>'}</div>
            <div class="title">
                <h1>${importing ? 'Add households' : named ? 'New billing group' : 'Batch schedules'}</h1>
                <p>${importing ? 'Review the list before creating accounts.' :
                    named ? 'Set the dates and price once. Add, remove or skip households for future bills.' :
                    'Create separate schedules for several households. To change who gets billed in an existing group, open <a class="inline-link" href="#groups">Billing groups</a>.'}</p>
            </div>
            ${importing ? importFields(isSite) : groupFields(office,option,named)}
            <div class="summary-bar">
                <div id="estimate"></div>
                <button type="submit" class="primary" id="review">${importing ? 'Review names' : 'Review billing'} →</button>
            </div>
            <div id="setup-error" role="alert"></div>
        </form>
        <section id="bulk-review" tabindex="-1" hidden></section>
    </div>`;
    const root = screen.querySelector('.bulk');
    const get = id => root.querySelector('#'+id);
    const setup = get('bulk-setup');
    const review = get('bulk-review');
    const val = key => setup.elements.namedItem(key).value.trim();
    const names = () => val('names').split(/\r\n?|\n/).map(t=>t.trim()).filter(Boolean);
    const plan = () => ({
        frequency:val('frequency'), start:val('start'),
        terms:Number(val('terms')), occurrences:Number(val('occurrences')),
    });

    function estimate() {
        get('setup-error').textContent = '';
        if (importing) {
            const n = names().length;
            get('estimate').textContent = count(n,'name') + ' entered';
            get('review').disabled = !n || n > 1000;
            if (n > 1000) get('setup-error').textContent = 'Review up to 1,000 names at a time.';
            return;
        }
        get('review').disabled = !ids.size || ids.size > 1000;
        if (ids.size > 1000) get('setup-error').textContent = 'Select up to 1,000 households at a time.';
        get('estimate').textContent = ids.size ? count(ids.size,'household') + ' selected' : 'Select households to continue.';
        get('first-due').textContent = '';
        try {
            const s = plan();
            const dates = previewSchedule(s,1);
            get('first-due').innerHTML = `First due date<b>${day(dates[0].due)}</b>`;
            if (val('amount') && ids.size) {
                const perCycle = cents(val('amount')) * ids.size;
                get('estimate').innerHTML = `<b>${count(ids.size,'household')} · ${usd(perCycle)} per cycle</b>
                    <small>${usd(perCycle * s.occurrences)} before duplicate checks</small>`;
            }
        } catch {
            // Partial input. The form and server both validate before review.
        }
    }

    if (importing) {
        setup.oninput = estimate;
        estimate();
    } else {
        const fields = setup.elements;
        fields.preset.onchange = () => {
            const preset = presets[val('preset')];
            for (const [field,value] of Object.entries(preset)) fields.namedItem(field).value = value;
            estimate();
        };
        get('plan').oninput = e => {
            if (['frequency','occurrences'].includes(e.target.name)) fields.preset.value = 'custom';
            estimate();
        };
        chooseHouseholds(setup,office.households,ids,esc,estimate);
    }

    function body() {
        if (importing) {
            const list = names();
            const wide = list.findIndex(name => name.includes('\t') || name.length > 100);
            if (wide !== -1) {
                throw new Error('Check name ' + (wide + 1) + '. Use only one column and up to 100 characters per name.');
            }
            return {type:'importHouseholds',names:list};
        }
        const name = val('groupName');
        if (named && !name) throw new Error('Enter a group name.');
        const action = name ? {type:'createGroup', name} : {type:'bulkSchedule'};
        return {...action,householdIds:[...ids].sort((a,b)=>a-b),
            description:val('description'),fund:val('fund'),amount:cents(val('amount')),...plan()};
    }

    bindReview({root,setup,review,body,showReview});

    function reviewAmounts(draft, data) {
        const fund = office.funds.find(f=>f.id === draft.fund);
        const first = data.upcoming[0];
        const last = previewSchedule(draft, draft.occurrences).at(-1);
        const n = data.eligible.length;
        return `<h2>${esc(draft.description)}</h2>
            <p>${esc(fund.name)} · ${frequency[draft.frequency]}</p>
            <dl class="bill-totals">
                <div><dt>Each household</dt><dd>${usd(draft.amount)} × ${draft.occurrences}</dd></div>
                <div><dt>Each cycle</dt><dd>${usd(data.perCycle)}</dd></div>
                <div><dt>All cycles</dt><dd>${usd(data.total)}</dd></div>
                <div><dt>To issue today</dt><dd>${usd(data.now)}</dd></div>
            </dl>
            <p>${data.now ? `${count(n,'invoice')} will be issued immediately, due ${day(first.due)}.` :
                `First invoice date is ${day(first.date)}, due ${day(first.due)}.`} No automatic payments.</p>
            <details class="dates">
                <summary>Invoice dates</summary>
                ${data.upcoming.map(o => `<small>${day(o.date)} · due ${day(o.due)}</small>`).join('')}
                ${draft.occurrences > data.upcoming.length ? `<small>Last bill · ${day(last.date)} · due ${day(last.due)}</small>` : ''}
            </details>`;
    }

    function showReview(draft, data) {
        const n = data.eligible.length;
        const confirm = importing ? 'Add ' + count(n,'household') :
            draft.name ? 'Create group for ' + count(n,'household') : 'Create ' + count(n,'schedule');
        const approve = importing ? 'I reviewed the new household names.' :
            'I reviewed the households, amounts and dates.';
        const heading = importing ? 'Review households' : 'Review billing';
        review.innerHTML = `<button class="back link" id="revise">‹ Edit ${importing ? 'names' : 'selection and bill'}</button>
            <div class="title"><h1>${heading}</h1><p>${draft.name ? 'New group · ' + esc(draft.name) + ' · ' : ''}No changes have been made.</p></div>
            <div class="group-grid">
                <section class="card pad">
                    <h2>${count(n,'household')} included</h2>
                    <p>${data.skipped.length ? `${data.skipped.length} skipped to prevent duplicates.` : 'No duplicates found.'}</p>
                    ${reviewList(data.skipped,'Skipped',true,esc)}
                    ${reviewList(data.eligible,'Included',!data.skipped.length,esc)}
                </section>
                <section class="card pad">
                    ${n ? importing ? '<h2>New accounts</h2><p>Each new household starts with a zero balance. No invoices will be issued.</p>' :
                        reviewAmounts(draft,data) : '<h2>Nothing to add</h2><p>Check the skipped entries or edit your list.</p>'}
                    ${n ? `<form id="approve">
                        <label class="confirm"><input type="checkbox" required> ${approve}</label>
                        <div role="alert" id="commit-error"></div>
                        <button class="primary" id="commit" disabled>${confirm}</button>
                    </form>` : ''}
                </section>
            </div>`;
        bindApproval({root,setup,review,draft,data,completed,focus:importing ? setup.elements.names : get('group-search')});
    }

    function completed(result, preview) {
        const title = importing ? count(result.created,'household') + ' added' :
            result.groupId ? 'Group created for ' + count(result.created,'household') : count(result.created,'schedule') + ' created';
        const summary = importing ? 'You can start a bill with just these new households selected.' :
            result.generated ? count(result.generated,'invoice') + ' issued for ' + usd(preview.now) +
                ' in total, due ' + day(preview.upcoming[0].due) + '.' :
                'First invoice date is ' + day(preview.upcoming[0].date) + '. No bills were issued today.';
        root.innerHTML = `<section class="card pad complete" tabindex="-1">
            <h1>${title}</h1>
            <p>${summary}</p>
            ${preview.skipped.length ? `<small>${preview.skipped.length} skipped. Existing records are unchanged.</small>` : ''}
            <div class="actions">
                ${importing ? '<button class="primary" id="bill-imported">Bill these households</button>' :
                    result.groupId ? `<a class="action primary" id="view-group" href="#groups/${result.groupId}">View group</a>` :
                    '<a class="action primary" href="#schedules">View schedules</a>'}
                <a href="#accounts" class="link">All households →</a>
            </div>
        </section>`;
        if (importing) get('bill-imported').onclick = () => billImported(result.ids);
        root.querySelector('section').focus({preventScroll:true});
        window.scrollTo(0,0);
    }
}

export function reviewList(entries, title, open, esc) {
    if (!entries.length) return '';
    return `<details class="review-list" ${open ? 'open' : ''}>
        <summary>${title} (${entries.length})</summary>
        <ul class="roster" aria-label="${title}" tabindex="0">${entries.map(h =>
            `<li>${esc(h.name)}${h.id ? ' · #' + h.id : ''}${h.reason ? `<small>${esc(h.reason)}</small>` : ''}</li>`
        ).join('')}</ul></details>`;
}

export function bindReview({root,setup,review,body,showReview}) {
    const get = id => root.querySelector('#'+id);
    const caption = get('review').textContent;
    setup.onsubmit = async e => {
        e.preventDefault();
        if (get('review').disabled) return;
        get('setup-error').textContent = '';
        setup.inert = true;
        get('review').disabled = true;
        get('review').textContent = 'Checking…';
        try {
            const draft = body();
            const result = await send('preview',draft);
            if (!root.isConnected) return;
            if (!result.ok) throw new Error(result.error);
            showReview(draft,result.data);
            setup.hidden = true;
            review.hidden = false;
            review.focus({preventScroll:true});
            window.scrollTo(0,0);
        } catch (error) {
            get('setup-error').textContent = error.message || 'Couldn’t prepare the review. Try again.';
        } finally {
            setup.inert = false;
            get('review').disabled = false;
            get('review').textContent = caption;
        }
    };
}

export function bindApproval({root,setup,review,draft,data,completed,focus}) {
    const get = id => root.querySelector('#'+id);
    get('revise').onclick = () => {
        review.hidden = true;
        setup.hidden = false;
        focus.focus({preventScroll:true});
        window.scrollTo(0,0);
    };
    if (!data.eligible.length) return;
    const submit = get('commit');
    const revise = get('revise');
    const checkbox = review.querySelector('input');
    checkbox.onchange = () => { submit.disabled = !checkbox.checked; };
    const command = {...draft,key:crypto.randomUUID(),review:data.review};
    get('approve').onsubmit = async e => {
        e.preventDefault();
        if (submit.disabled || !checkbox.checked) return;
        submit.disabled = revise.disabled = checkbox.disabled = true;
        submit.textContent = 'Saving…';
        get('commit-error').textContent = '';
        try {
            const result = await send('commands',command);
            if (!root.isConnected) return;
            if (!result.ok) {
                get('commit-error').textContent = result.error;
                revise.disabled = false;
                submit.disabled = false;
                submit.textContent = 'Return to edit';
                submit.type = 'button';
                submit.onclick = revise.onclick;
                return;
            }
            completed(result.data,data);
        } catch {
            // A reply can be lost after the server posts. Preserve both the
            // original preview and idempotency key when offering a retry.
            get('commit-error').textContent = 'Save unconfirmed. Retry this same request or check the accounts before starting again.';
            submit.textContent = 'Retry same request';
            submit.disabled = false;
        }
    };
}

async function send(path, payload) {
    const response = await request(path,{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),
        signal:AbortSignal.timeout(45000),
    });
    const data = await response.json();
    if (response.status >= 500 || !data) throw new Error('Couldn’t confirm a response. Try again.');
    return {ok:response.ok,data,error:data.error || 'Review your entries and try again.'};
}
