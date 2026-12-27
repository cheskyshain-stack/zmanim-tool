import { previewSchedule } from './calendar.mjs';
import { count, frequency, chooseHouseholds, picker, reviewList, bindReview, bindApproval } from './bulk.js';

const back = '<a class="back" href="#groups">‹ Billing groups</a>';
const changes = {add:'Add households', remove:'Remove households', skip:'Skip one bill'};

// A skipped cycle may split a household's membership into separate ranges.
// Only the selected invoice date determines who belongs on this roster.
function roster(group, date) {
    return new Set(group.members.filter(m => m.lastDate && m.firstDate <= date && m.lastDate >= date)
        .map(m => m.householdId));
}

// Today's run may have already issued all of its invoices. Open the
// next cycle for edits, keeping today available for late additions.
function issuedToday(group, today) {
    return group.nextDate === today && !group.members.some(m => m.nextDate === today)
        && roster(group, today).size > 0;
}

function defaultDate(group, today) {
    if (today < group.lastDate && issuedToday(group,today)) {
        return previewSchedule(group,group.occurrences).find(d => d.date > today).date;
    }
    return group.nextDate;
}

export function mountGroups({screen, office, groupId, esc, day, usd, option, month, refresh}) {
    const groups = office.groups || [];
    const fund = g => esc(office.funds.find(f => f.id === g.fund)?.name ?? g.fund);
    const get = id => screen.querySelector('#' + id);
    const matches = (h, term) => (h.name.toLowerCase() + ' #' + h.id).includes(term);

    function directory() {
        const next = new Map(groups.map(g => [g.id,defaultDate(g,office.today)]));
        screen.innerHTML = `<div class="line title">
            <div><h1>Billing groups</h1><p>Manage who gets billed each month, quarter or year.</p></div>
            <div class="actions"><a class="action primary" id="new-group" href="#groups/new">+ New group</a></div>
        </div>
        ${groups.length ? `<label class="group-filter">
            <input id="group-filter" type="search" placeholder="Find a group" aria-label="Find a billing group" autocomplete="off">
        </label>` : ''}
        <div id="group-list" class="card"></div>
        <p class="groups-help">To create separate schedules without saving a group, use <a class="inline-link" href="#group">Batch schedules</a>.</p>`;
        if (!groups.length) {
            get('group-list').innerHTML = `<div class="pad">
                <h2>Create your first group</h2>
                <p>For membership dues, choose the households, amount and first invoice date. Later you can add or remove a family, or skip just one bill.</p>
                <a class="link" href="#groups/new">Set up recurring bills →</a>
            </div>`;
            return;
        }
        function list() {
            const term = get('group-filter').value.trim().toLowerCase();
            get('group-list').innerHTML = groups.filter(g =>
                [g.name,g.description].some(s=>s.toLowerCase().includes(term))
            ).map(g =>
                `<a class="row" href="#groups/${g.id}">
                    <div><strong>${esc(g.name)}</strong>
                        <small>${fund(g)} · ${frequency[g.frequency]} · ${usd(g.amount)} each</small></div>
                    <div class="right">${next.get(g.id) ?
                        `<b>${count(roster(g,next.get(g.id)).size,'household')}</b><small>${day(next.get(g.id))}</small>` :
                        `<b>Ended</b><small>${day(g.lastDate)}</small>`}
                    </div>
                    <span class="arrow" aria-hidden="true">›</span>
                </a>`
            ).join('') || '<p class="empty">No matching groups.</p>';
        }
        get('group-filter').oninput = list;
        list();
    }

    if (!groupId) return directory();
    const group = groups.find(g => g.id === groupId);
    if (!group) {
        screen.innerHTML = back + '<h1>Group not found</h1>';
        return;
    }
    const dates = previewSchedule(group,group.occurrences);
    const next = defaultDate(group,office.today);
    const label = esc(group.name);
    const terms = `${fund(group)} · ${frequency[group.frequency]} · ${usd(group.amount)} per household`;
    let cycle = dates.find(d => d.date.slice(0,7) === month) ??
        dates.find(d => d.date === next) ?? dates.at(-1);

    function details() {
        screen.innerHTML = `<div class="bulk">
            ${back}
            <div class="title">
                <h1>${label}</h1>
                <p>${terms}</p>
            </div>
            <section class="card pad cycle-board">
                <div class="cycle-selector">
                    <label for="cycle">Invoice date</label>
                    <div class="line">
                        <button id="cycle-prev" aria-label="Previous invoice date">‹</button>
                        <select id="cycle">${dates.map(d => option(d.date.slice(0,7),day(d.date))).join('')}</select>
                        <button id="cycle-next" aria-label="Next invoice date">›</button>
                    </div>
                </div>
                <div class="cycle-numbers" role="status"></div>
            </section>
            <section class="card pad members">
                <div class="line">
                    <h2>Households on this bill</h2>
                    <div class="actions" id="membership-actions">
                        <button class="primary" data-change="add">+ Add</button>
                        <button data-change="remove">Remove</button>
                        <button data-change="skip">Skip one bill</button>
                    </div>
                </div>
                <p id="cycle-note"></p>
                <div id="roster-diff"></div>
                <input type="search" id="member-search" placeholder="Name or account #" aria-label="Find a household on this bill" autocomplete="off">
                <div id="member-list" class="roster"></div>
            </section>
        </div>`;
        const select = get('cycle');
        const search = get('member-search');
        const actions = get('membership-actions');
        let members;
        function display() {
            const term = search.value.trim().toLowerCase();
            get('member-list').innerHTML = members.filter(h => matches(h,term)).map(h =>
                `<a data-member="${h.id}" href="#household/${h.id}" class="row">
                    <strong>${esc(h.name)}</strong><span class="right">#${h.id}</span>
                    <span class="arrow" aria-hidden="true">›</span>
                </a>`
            ).join('') || `<p class="empty">${members.length ? 'No matching households.' : 'No households on this bill.'}</p>`;
            get('member-list').scrollTop = 0;
        }
        function setCycle(index) {
            cycle = dates[index];
            select.selectedIndex = index;
            get('cycle-prev').disabled = index === 0;
            get('cycle-next').disabled = index === dates.length - 1;
            const current = roster(group,cycle.date);
            members = office.households.filter(h => current.has(h.id));
            screen.querySelector('.cycle-numbers').innerHTML = `
                <div><strong id="member-count">${count(current.size,'household')}</strong>
                    <small>${esc(group.description)} · Bill ${index + 1} of ${dates.length}</small></div>
                <div><strong>${usd(group.amount * current.size)}</strong>
                    <small>Due ${day(cycle.due)}</small></div>`;
            const past = cycle.date < office.today;
            const issued = cycle.date === office.today && issuedToday(group,office.today);
            actions.hidden = past;
            get('cycle-note').textContent = past ? 'Past billing dates are read-only.' :
                issued ? 'These households were already billed today. Issued invoices stay unchanged.' :
                'Changes begin with this date. Invoices already issued stay unchanged.';
            get('roster-diff').innerHTML = '';
            if (index > 0) {
                const previous = roster(group,dates[index - 1].date);
                const joined = members.filter(h => !previous.has(h.id));
                const left = office.households.filter(h => previous.has(h.id) && !current.has(h.id));
                if (joined.length || left.length) {
                    get('roster-diff').innerHTML = `<details>
                        <summary>Since ${day(dates[index - 1].date)} · +${joined.length} / −${left.length}</summary>
                        ${reviewList(joined,'On this bill again or new',false,esc)}
                        ${reviewList(left,'Off this bill',false,esc)}
                    </details>`;
                }
            }
            for (const b of actions.querySelectorAll('button')) {
                const adding = b.dataset.change === 'add';
                b.disabled = adding ? members.length === office.households.length : issued || !members.length;
                b.onclick = () => change(b.dataset.change, adding ? office.households.filter(h => !current.has(h.id)) : members);
            }
            display();
        }
        get('cycle-prev').onclick = () => setCycle(cycle.index - 1);
        get('cycle-next').onclick = () => setCycle(cycle.index + 1);
        select.onchange = () => setCycle(select.selectedIndex);
        search.oninput = display;
        setCycle(cycle.index);
    }

    function change(action, choices) {
        const adding = action === 'add';
        const once = action === 'skip';
        const first = day(cycle.date);
        const after = dates[cycle.index+1];
        const effect = adding ? `Start billing these households on ${first}.` :
            once ? `Omit only the ${first} bill for these households.` :
            `End billing for these households starting with the ${first} bill.`;
        const later = adding ? `The group’s last bill is ${day(group.lastDate)}.` :
            !once ? 'Earlier bills are unchanged. Any scheduled returns to this group will be canceled.' :
            after ? 'Later scheduled changes stay in place. Check the next bill in review.' : 'This is the final bill in this schedule.';
        const nextBill = date => date ? `Billing resumes on ${day(date)}.` : 'No further bills are scheduled here.';
        const mixedDates = data => once && new Set(data.eligible.map(h=>h.resumeDate)).size > 1;
        function effectNote(data, saved = false) {
            if (once) return mixedDates(data) ?
                'Next bill dates vary by household. Other scheduled changes stay in place.' :
                nextBill(data.eligible[0].resumeDate);
            if (action !== 'remove') return later;
            const n = data.canceledRejoins;
            if (!n) return 'Earlier bills stay unchanged. These households won’t receive further bills from this group.';
            return `<strong class="late">This ${saved ? 'canceled' : 'will cancel'} ${count(n,'planned return')} to this group.</strong> Earlier bills stay unchanged.`;
        }
        screen.innerHTML = `<div class="bulk">
            <form id="group-change">
                <button type="button" class="link" id="cancel-change">‹ Back to group</button>
                <div class="title"><h1>${changes[action]}</h1><p>${label} · ${first}</p></div>
                <div class="group-grid">
                    ${picker()}
                    <section class="card pad">
                        <h2>${esc(group.description)}</h2>
                        <p>${terms}</p>
                        <div class="change-impact"><b>${effect}</b><p>${later}</p></div>
                        <p>Issued invoices stay unchanged. You’ll review the list and totals before saving.</p>
                        <div id="estimate" role="status"></div>
                        <button type="submit" id="review" class="primary">Review changes →</button>
                        <div id="setup-error" role="alert"></div>
                    </section>
                </div>
            </form>
            <section id="bulk-review" tabindex="-1" hidden></section>
        </div>`;
        const root = screen.querySelector('.bulk');
        const setup = get('group-change');
        const review = get('bulk-review');
        const ids = new Set();
        get('cancel-change').onclick = () => {
            details();
            get('cycle').focus({preventScroll:true});
            window.scrollTo(0,0);
        };
        chooseHouseholds(setup,choices,ids,esc,n => {
            get('setup-error').textContent = n > 1000 ? 'Select up to 1,000 households at a time.' : '';
            get('review').disabled = !n || n > 1000;
            get('estimate').textContent = n ?
                `${count(n,'household')} · ${usd(n * group.amount)} for this bill before checks` :
                'Select households to continue.';
        });
        get('group-search').focus({preventScroll:true});
        window.scrollTo(0,0);
        const body = () => ({type:'groupChange', groupId, action, month:cycle.date.slice(0,7),
            householdIds:[...ids].sort((a,b)=>a-b)});
        bindReview({root,setup,review,body,showReview});

        function showReview(draft,data) {
            if (data.effectiveDate !== cycle.date) {
                throw new Error('The billing date has changed. Refresh the group and choose a date again.');
            }
            const n = data.eligible.length;
            const confirm = (adding ? 'Add ' : once ? 'Skip one bill for ' : 'Remove ') + count(n,'household');
            const impact = adding ? 'added' : 'removed';
            const individualDates = mixedDates(data);
            const included = individualDates ? data.eligible.map(h=>({...h,reason:nextBill(h.resumeDate)})) : data.eligible;
            review.innerHTML = `<button class="back link" id="revise">‹ Edit selection</button>
                <div class="title"><h1>Review changes</h1><p>${label} · ${changes[action]} · ${first}</p></div>
                <div class="group-grid">
                    <section class="card pad">
                        <h2>${count(n,'household')} included</h2>
                        ${reviewList(data.skipped,'Excluded',true,esc)}
                        ${reviewList(included,'Included',individualDates || !data.skipped.length,esc)}
                    </section>
                    <section class="card pad">
                        ${n ? `<h2>${changes[action]}</h2><p>${terms}</p>
                            <div class="change-impact"><b>${effect}</b><p>${effectNote(data)}</p></div>
                            <dl class="bill-totals">
                                <div><dt>This bill · ${impact}</dt><dd>${usd(data.perCycle)}</dd></div>
                                ${once ? '' : `<div><dt>All affected bills · ${impact}</dt><dd>${usd(data.total)}</dd></div>`}
                                <div><dt>Today · ${impact}</dt><dd>${usd(data.now)}</dd></div>
                            </dl>
                            <p>Existing invoices won’t change. No money moves.</p>
                            <form id="approve">
                                <label class="confirm"><input type="checkbox" required> I reviewed the households, dates and totals.</label>
                                <div role="alert" id="commit-error"></div>
                                <button class="primary" id="commit" disabled>${confirm}</button>
                            </form>` :
                            '<h2>No eligible households</h2><p>Review the excluded entries or change the billing date. Nothing was saved.</p>'}
                    </section>
                </div>`;
            bindApproval({root,setup,review,draft,data,completed,focus:get('group-search')});
        }

        function completed(result,data) {
            const n = count(result.changed,'household');
            const title = adding ? n + ' added' : once ? 'One bill skipped for ' + n : n + ' removed';
            root.innerHTML = `<section class="card pad complete" tabindex="-1">
                <h1>${title}</h1><p>${label} · Effective ${first}</p>
                <p>${result.generated ? count(result.generated,'invoice') + ' issued today for ' + usd(data.now) + ' in total.' : effectNote(data,true)}</p>
                <div class="actions"><button class="primary" id="view-group">View group</button>
                    <a href="#groups" class="link">Billing groups →</a></div>
            </section>`;
            get('view-group').onclick = () => refresh(cycle.date.slice(0,7));
            root.querySelector('section').focus({preventScroll:true});
            window.scrollTo(0,0);
        }
    }

    details();
}
