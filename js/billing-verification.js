import { calendarRequest, calendarSession } from './calendar/api.js';

let confirming;
export function confirmBillingIdentity() {
    const token = calendarSession()?.token;
    if (!token) return Promise.resolve(false);
    if (confirming) return confirming;
    const dialog = document.createElement('dialog');
    dialog.className = 'cal-dialog billing-verification';
    dialog.setAttribute('aria-labelledby', 'verify-title');
    dialog.innerHTML = '<form class="cal-form"><h2 id="verify-title">Confirm billing access</h2>' +
        '<label>Account password<input type="password" required autocomplete="current-password" autofocus></label>' +
        '<p role="alert"></p><div class="actions cal-admin-actions"><button type="button">Cancel</button>' +
        '<button class="primary cal-primary" type="submit">Continue</button></div></form>';
    document.body.append(dialog);
    const input = dialog.querySelector('input');
    const submit = dialog.querySelector('[type=submit]');
    const error = dialog.querySelector('[role=alert]');
    dialog.querySelector('[type=button]').onclick = () => dialog.close();
    dialog.querySelector('form').onsubmit = async event => {
        event.preventDefault();
        if (submit.disabled) return;
        submit.disabled = true;
        const body = {password:input.value};
        input.value = '';
        try {
            if (calendarSession()?.token !== token) { dialog.close(); return; }
            await calendarRequest('/api/billing/verify',{method:'POST',body});
            if (dialog.open) dialog.close('ok');
            return;
        } catch (err) { error.textContent = err.status ? err.message : 'Unable to verify. Check the connection and try again.'; }
        submit.disabled = false;
        input.focus();
    };
    confirming = new Promise(resolve => {
        dialog.onclose = () => {
            dialog.remove();
            confirming = null;
            resolve(dialog.returnValue === 'ok' && calendarSession()?.token === token);
        };
        dialog.showModal();
    });
    return confirming;
}
