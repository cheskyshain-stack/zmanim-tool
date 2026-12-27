export const demo=null;
// Website only. This tab keeps the account that opened the tool, even if
// someone subsequently signs into another tab on the same device.
import { calendarConfig, calendarSession, restoreCalendarSession, calendarSessionWasCleared } from '/js/calendar/api.js';

import { confirmBillingIdentity } from '/js/billing-verification.js';

export const isSite = true;
export const canManage = () => role === 'manager';
let endpoint, token, role, checking, timer;
let closed = false;

function lock(message) {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    token = role = null;
    const gate = document.createElement('main');
    gate.className = 'wrap account-gate';
    gate.innerHTML = '<h1>Billing &amp; balances</h1><p></p><a class="back" href="/tools/" target="_top">‹ My tools</a>';
    gate.querySelector('p').textContent = message;
    document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
    document.body.classList.remove('checking-access');
    document.body.replaceChildren(gate);
    document.body.hidden = false;
    document.body.dataset.billingReady = '';
}

function checkAccount() {
    if (closed || !token || calendarSession()?.token !== token) {
        lock('Sign in through My tools to open billing.');
        throw new Error('Sign-in changed.');
    }
}

async function send(path, options = {}) {
    checkAccount();
    const response = await fetch(endpoint + '/api/billing/' + path, {
        signal:AbortSignal.timeout(30000), ...options, cache:'no-store', credentials:'omit',
        redirect:'error', referrerPolicy:'no-referrer',
        headers:{...options.headers, Authorization:'Bearer ' + token},
    });
    checkAccount();
    if (response.status === 401 || response.status === 403) {
        lock(response.status === 401 ? 'Please sign in again.' : 'This account needs billing access.');
        throw new Error('Billing access required.');
    }
    return response;
}

export async function request(path, options = {}) {
    const response = await send(path, options);
    if (response.status !== 428) return response;
    if (path === 'access') {
        // The surrounding tool must be visible for the unlock dialog. Keep
        // the ledger itself out of sight until authorization succeeds.
        document.body.classList.add('checking-access');
        document.body.hidden = false;
        document.body.dataset.billingReady = '';
    }
    if (!await confirmBillingIdentity()) {
        return Response.json({error:'Verification cancelled. Nothing was saved.'},{status:400});
    }
    // Reuse the reviewed body and idempotency key, even after a long pause.
    return send(path,{...options,signal:AbortSignal.timeout(45000)});
}

function refreshAccess() {
    if (checking || closed) return checking;
    checking = (async () => {
        const response = await request('access');
        if (!response.ok) throw new Error();
        const value = await response.json();
        checkAccount();
        if (!['manager','clerk'].includes(value.role) || (role && value.role !== role)) {
            lock('Your permissions changed. Reopen billing through My tools.');
            return;
        }
        role = value.role;
        document.body.classList.remove('checking-access');
    })().catch(() => lock('Unable to verify access. Reopen billing through My tools.'))
        .finally(() => { checking = null; });
    return checking;
}

async function start() {
    token = restoreCalendarSession()?.token;
    checkAccount();
    endpoint = await calendarConfig();
    if (!endpoint) throw new Error();
    await refreshAccess();
    checkAccount();
    const download = document.querySelector('a[download]');
    download.hidden = !canManage();
    download.onclick = async event => {
        event.preventDefault();
        try {
            const res = await request('journal.csv');
            if (!res.ok) throw new Error();
            const file = await res.blob();
            checkAccount();
            const link = document.createElement('a');
            link.href = URL.createObjectURL(file);
            link.download = download.download;
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 30000);
        } catch {
            const status = document.getElementById('status');
            if (status) status.textContent = 'Journal was not downloaded.';
        }
    };
    window.addEventListener('storage', event => {
        if (calendarSessionWasCleared(event)) lock('Please sign in again.');
    });
    window.addEventListener('home-tool-leave', () => lock('Billing closed.'));
    window.addEventListener('pagehide', () => { document.body.hidden = true; });
    window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshAccess(); });
    timer = setInterval(() => { if (!document.hidden) refreshAccess(); }, 30000);
    await import('./app.js');
    checkAccount();
    document.body.hidden = false;
    document.body.dataset.billingReady = '';
}

start().catch(() => lock('Billing could not be opened. Try again through My tools.'));
