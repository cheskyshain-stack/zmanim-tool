import { DONATION_PREVIEW_FUNDS, donationPreviewCents, donationPreviewDesignation, donationPreviewMoney } from '../donations/preview-model.js';
import { escAttr, escText } from '../util.js';
import { wireDonationPhone } from './donation-phone.js';
import { wireDonationAddress } from './donation-address.js';

/** Payment stays a local design prototype. Only an explicitly typed address uses search. */
export function renderDonationPreview(container) {
  const icon = path => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
  const cardIcon = icon('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M7 15h4"/>');
  const bankIcon = icon('<path d="m3 8 9-5 9 5M3 9h18M5 12v6m7-6v6m7-6v6M3 21h18"/>');
  const lockIcon = icon('<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>');
  const field = (name, label, options = '') => `<label for="dp-${name}">${label}<input id="dp-${name}" name="${name}" ${options}></label>`;
  const photo = document.querySelector('.sidebar-brand img')?.getAttribute('src') || '../assets/shul-240.jpg';
  container.innerHTML = `<div class="donation-preview no-print" data-donation-preview>
    <header class="donation-preview-heading"><div><p class="dp-eyebrow">Admin preview</p><h2>Donation checkout preview</h2><p>Try the proposed donation experience. The public donation page is still using its existing forms.</p></div>
      <div class="dp-admin-actions"><button type="button" data-dp-sample>Use sample details</button><button type="button" data-dp-reset>Start over</button></div>
    </header>
    <section class="dp-site" aria-label="Donation design preview">
      <header class="dp-brand"><img src="${escAttr(photo)}" width="58" height="44" alt=""><div><strong>Lakewood Commons</strong><span>Bais Medrash of Lakewood Commons</span></div><span class="dp-preview-tag">Preview</span></header>
      <div class="dp-preview-notice" role="note">Preview only. No payment will be processed.</div>
      <div class="dp-content">
        <div class="dp-stage" data-dp-edit>
          <header class="dp-intro"><p class="dp-eyebrow">Support our shul &amp; community</p><h3>Make a donation</h3><p>Choose where to give, then enter your details below.</p></header>
          <form data-dp-form novalidate>
            <div class="dp-layout"><div class="dp-fields">
              <section class="dp-section" aria-labelledby="dp-donation-title"><div class="dp-section-title"><span>1</span><h4 id="dp-donation-title">Your donation</h4></div>
                <label for="dp-fund">Give to<select id="dp-fund" name="fund">${DONATION_PREVIEW_FUNDS.map(fund => `<option value="${fund.id}">${escText(fund.name)}</option>`).join('')}</select></label>
                <label for="dp-purpose" data-dp-purpose>For<select id="dp-purpose" name="purpose"></select></label>
                <fieldset class="dp-frequency"><legend>How often?</legend><div class="dp-choice-row"><label><input type="radio" name="frequency" value="once" checked><span>One time</span></label><label><input type="radio" name="frequency" value="monthly"><span>Monthly</span></label></div></fieldset>
                <label for="dp-amount">Donation amount</label><div class="dp-amount-presets" role="group" aria-label="Suggested amounts">${[18,36,72,180,360].map(amount => `<button type="button" data-dp-amount="${amount}" aria-pressed="false">$${amount}</button>`).join('')}</div>
                <div class="dp-amount-input"><span aria-hidden="true">$</span><input id="dp-amount" name="amount" inputmode="decimal" maxlength="9" value="180" required aria-label="Donation amount in US dollars"><span>USD</span></div>
              </section>
              <section class="dp-section" aria-labelledby="dp-details-title"><div class="dp-section-title"><span>2</span><h4 id="dp-details-title">Your details</h4></div>
                <div class="dp-row">${field('firstName', 'First name', 'required maxlength="80" autocomplete="given-name"')}${field('lastName', 'Last name', 'required maxlength="80" autocomplete="family-name"')}</div>
                ${field('email', 'Email address', 'type="email" required maxlength="254" autocomplete="email"')}<p class="dp-field-help">Your donation receipt will be sent here.</p>
                ${field('phone', 'Phone <span>(optional)</span>', 'type="tel" maxlength="40" autocomplete="tel" placeholder="(732) 555-0100"')}
                <div class="dp-address" data-dp-address>
                  <label for="dp-street">Billing address</label><div class="dp-address-control"><input id="dp-street" name="street" required maxlength="160" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="dp-address-list" aria-describedby="dp-address-help dp-address-status">
                  <div class="dp-address-popup" data-dp-address-popup hidden><div role="listbox" id="dp-address-list" aria-label="Matching addresses"></div></div></div>
                  <p class="dp-address-help" id="dp-address-help">Start typing to choose an address, or enter it yourself.</p>
                  <p class="dp-address-status" id="dp-address-status" data-dp-address-status role="status" aria-live="polite"></p>
                  <p class="dp-address-credit" data-dp-address-credit hidden>Suggestions by <a href="https://photon.komoot.io/" target="_blank" rel="noopener noreferrer">Photon</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a></p>
                </div>
                ${field('street2', 'Apartment or suite <span>(optional)</span>', 'maxlength="80" autocomplete="address-line2"')}
                <div class="dp-row">${field('city', 'City', 'required maxlength="80" autocomplete="address-level2"')}${field('region', 'State / province', 'required maxlength="80" autocomplete="address-level1"')}</div>
                <div class="dp-row">${field('postal', 'ZIP / postal code', 'required maxlength="20" autocomplete="postal-code"')}<label for="dp-country">Country<select id="dp-country" name="country" autocomplete="country"><option value="US">United States</option><option value="CA">Canada</option><option value="IL">Israel</option><option value="GB">United Kingdom</option></select></label></div>
                <details class="dp-dedication"><summary>Add a dedication or note</summary><label for="dp-note">Dedication or note <span>(optional)</span><textarea id="dp-note" name="note" rows="3" maxlength="600" dir="auto" placeholder="In honor of, in memory of, or a note about your donation"></textarea></label></details>
              </section>
              <section class="dp-section" aria-labelledby="dp-payment-title"><div class="dp-section-title"><span>3</span><h4 id="dp-payment-title">Payment</h4></div>
                <fieldset class="dp-method"><legend class="dp-sr">Payment method</legend><div class="dp-choice-row"><label><input type="radio" name="method" value="card" checked><span>${cardIcon}Credit / debit</span></label><label><input type="radio" name="method" value="ach"><span>${bankIcon}Bank account</span></label></div></fieldset>
                <p class="dp-sample-payment">Sample payment details are fixed for this preview.</p>
                <div data-dp-card class="dp-demo-fields">
                  <label>Name on card<input readonly value="Sample Donor" data-dp-holder aria-label="Sample name on card" autocomplete="off"></label>
                  <label>Card number<input readonly value="•••• •••• •••• 1111" aria-label="Sample card number" autocomplete="off"></label>
                  <div class="dp-row"><label>Expiration<input readonly value="12 / 30" aria-label="Sample expiration date" autocomplete="off"></label><label>Security code<input readonly value="•••" aria-label="Sample security code" autocomplete="off"></label></div>
                </div>
                <div data-dp-ach class="dp-demo-fields" hidden>
                  <label>Account holder<input readonly value="Sample Donor" data-dp-holder aria-label="Sample bank account holder" autocomplete="off"></label>
                  <label for="dp-accountType">Account type<select id="dp-accountType" name="accountType"><option value="checking">Checking</option><option value="savings">Savings</option></select></label>
                  <label>Routing number<input readonly value="••••• 0021" aria-label="Sample routing number" autocomplete="off"></label>
                  <label>Account number<input readonly value="•••• 6789" aria-label="Sample bank account number" autocomplete="off"></label>
                </div>
              </section>
            </div>
            <aside class="dp-summary" aria-labelledby="dp-summary-title"><p class="dp-eyebrow">Your donation</p><h4 id="dp-summary-title" data-dp-summary-fund>Bais Medrash</h4><p data-dp-summary-purpose>General donation</p><strong class="dp-total" data-dp-summary-amount>$180</strong><span data-dp-summary-frequency>One-time donation</span><div class="dp-summary-rule"></div><p data-dp-summary-method>${cardIcon} Credit / debit card</p><button type="submit" class="dp-primary">Review donation ${icon('<path d="M5 12h14m-5-5 5 5-5 5"/>')}</button><p class="dp-safe">${lockIcon} Preview only. No charge.</p></aside></div>
          </form>
        </div>
        <section class="dp-stage dp-review" data-dp-review hidden tabindex="-1"></section>
        <section class="dp-stage dp-complete" data-dp-complete hidden tabindex="-1"></section>
      </div>
      <footer class="dp-footer"><strong>Bais Medrash of Lakewood Commons</strong><span>44 Coles Way · Lakewood, NJ 08701</span></footer>
    </section>
    <details class="dp-connection-plan"><summary>Before this can accept real donations</summary><p>This design is not connected to Cardknox. Each fund’s account, card and ACH access, receipts and monthly giving must be confirmed before adding secure payment fields and server-side credentials. The existing public donation page stays in place until the connection is tested and approved.</p></details>
  </div>`;
  const root = container.querySelector('[data-donation-preview]'), form = root.querySelector('form'), f = form.elements;
  const edit = root.querySelector('[data-dp-edit]'), review = root.querySelector('[data-dp-review]'), complete = root.querySelector('[data-dp-complete]');
  let snapshot = null;
  const selected = () => donationPreviewDesignation(f.fund.value, f.purpose.value);
  const samplePayment = () => f.method.value === 'ach' ? `${f.accountType.value === 'savings' ? 'Savings' : 'Checking'} account ending 6789` : 'Visa ending 1111';
  const sync = () => {
    const designation = selected(), cents = donationPreviewCents(f.amount.value);
    root.querySelector('[data-dp-summary-fund]').textContent = designation?.fund || 'Choose a fund';
    root.querySelector('[data-dp-summary-purpose]').textContent = designation?.purpose || '';
    root.querySelector('[data-dp-summary-amount]').textContent = cents === null ? 'Choose an amount' : donationPreviewMoney(cents);
    root.querySelector('[data-dp-summary-frequency]').textContent = f.frequency.value === 'monthly' ? 'Monthly donation' : 'One-time donation';
    root.querySelector('[data-dp-summary-method]').innerHTML = f.method.value === 'ach' ? bankIcon + ' Bank account (ACH)' : cardIcon + ' Credit / debit card';
    root.querySelector('[data-dp-card]').hidden = f.method.value !== 'card'; root.querySelector('[data-dp-ach]').hidden = f.method.value !== 'ach';
    root.querySelectorAll('[data-dp-holder]').forEach(input => { input.value = [f.firstName.value.trim(), f.lastName.value.trim()].filter(Boolean).join(' ') || 'Sample Donor'; });
    root.querySelectorAll('[data-dp-amount]').forEach(button => button.setAttribute('aria-pressed', String(cents === Number(button.dataset.dpAmount) * 100)));
  };
  const setPurpose = () => {
    const fund = DONATION_PREVIEW_FUNDS.find(item => item.id === f.fund.value);
    const saved = f.purpose.value;
    f.purpose.innerHTML = (fund?.purposes || []).map(([id, label]) => `<option value="${id}">${escText(label)}</option>`).join('');
    if (fund?.purposes?.some(([id]) => id === saved)) f.purpose.value = saved;
    root.querySelector('[data-dp-purpose]').hidden = !fund?.purposes;
  };
  const stage = target => {
    if (target !== edit) addressSearch.clear();
    [edit, review, complete].forEach(panel => { panel.hidden = panel !== target; });
    const heading = target.querySelector('h3'); heading.tabIndex = -1; heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start', behavior: 'instant' });
  };
  const phoneEntry = wireDonationPhone(f.phone,f.country);
  const addressSearch = wireDonationAddress(form,() => {phoneEntry.format();sync();});
  const reset = () => { addressSearch.clear(); form.reset(); f.amount.setCustomValidity(''); snapshot = null; review.replaceChildren(); complete.replaceChildren(); setPurpose(); phoneEntry.format(); sync(); stage(edit); };
  root.addEventListener('input', event => { event.target.setCustomValidity?.(''); sync(); });
  root.addEventListener('change', event => {
    if (event.target.matches('[data-dp-consent]')) { root.querySelector('[data-dp-confirm]').disabled = !event.target.checked; return; }
    if (event.target === f.fund) setPurpose(); sync();
  });
  root.addEventListener('click', event => {
    const amount = event.target.closest('[data-dp-amount]');
    if (amount) { f.amount.value = amount.dataset.dpAmount; f.amount.setCustomValidity(''); sync(); return; }
    if (event.target.closest('[data-dp-reset]')) { reset(); return; }
    if (event.target.closest('[data-dp-sample]')) {
      addressSearch.clear();
      Object.entries({ firstName: 'Sample', lastName: 'Donor', email: 'donor@example.test', phone: '(732) 555-0100', street: '123 Example Lane', street2: '', city: 'Lakewood', region: 'NJ', postal: '08701', country: 'US' }).forEach(([name, value]) => { f[name].value = value; });
      phoneEntry.format(); sync(); stage(edit); return;
    }
    if (event.target.closest('[data-dp-edit-details]')) { stage(edit); return; }
    if (event.target.closest('[data-dp-again]')) { snapshot = null; stage(edit); return; }
    if (event.target.closest('[data-dp-confirm]') && snapshot) {
      if (review.querySelector('[data-dp-consent]') && !review.querySelector('[data-dp-consent]').checked) return;
      complete.innerHTML = `<div class="dp-success-mark">${icon('<path d="m6 12 4 4 8-8"/>')}</div><p class="dp-eyebrow">Preview complete</p><h3>This is how a confirmation will look.</h3><p class="dp-confirm-amount">${donationPreviewMoney(snapshot.amountCents)}</p><p>${escText(snapshot.designation.fund)}${snapshot.designation.purpose ? ' · ' + escText(snapshot.designation.purpose) : ''}</p><p>${snapshot.frequency === 'monthly' ? 'Monthly donation' : 'One-time donation'} · ${escText(snapshot.payment)}</p><div class="dp-complete-note"><strong>No payment was processed.</strong><p>For a real donation, the receipt would be sent to ${escText(snapshot.donor.email)}.</p></div><button type="button" class="dp-primary" data-dp-again>Try another donation</button>`;
      stage(complete);
    }
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const cents = donationPreviewCents(f.amount.value);
    f.amount.setCustomValidity(cents === null ? 'Enter an amount from $1 to $999,999.99, with up to two decimal places.' : '');
    ['firstName','lastName','street','city','region','postal'].forEach(name => f[name].setCustomValidity(f[name].value.trim() ? '' : 'Please enter this information.'));
    if (!form.reportValidity()) return;
    const designation = selected(); if (!designation || cents === null) return;
    snapshot = { designation, amountCents: cents, frequency: f.frequency.value, method: f.method.value, accountType: f.accountType.value, payment: samplePayment(), note: f.note.value.trim(),
      donor: Object.fromEntries(['firstName','lastName','email','phone','street','street2','city','region','postal','country'].map(name => [name, f[name].value.trim()])) };
    const donor = snapshot.donor, country = f.country.selectedOptions[0].textContent;
    const row = (label, value) => `<div><dt>${label}</dt><dd>${escText(value)}</dd></div>`;
    const needsConsent = snapshot.method === 'ach' || snapshot.frequency === 'monthly';
    const authorization = snapshot.frequency === 'monthly' ? `I authorize a donation of ${donationPreviewMoney(cents)} every month to ${designation.fund}.` : `I authorize a one-time bank account payment of ${donationPreviewMoney(cents)} to ${designation.fund}.`;
    review.innerHTML = `<p class="dp-eyebrow">One last look</p><h3>Review your donation</h3><p class="dp-review-intro">Check the details below before continuing.</p><div class="dp-review-amount">${donationPreviewMoney(cents)}<span>${snapshot.frequency === 'monthly' ? 'per month' : 'one time'}</span></div><dl class="dp-review-details">${row('Give to', designation.fund)}${designation.purpose ? row('For', designation.purpose) : ''}${row('From', donor.firstName + ' ' + donor.lastName)}${row('Email', donor.email)}${donor.phone ? row('Phone', donor.phone) : ''}${row('Billing address', [donor.street, donor.street2, donor.city + ', ' + donor.region + ' ' + donor.postal, country].filter(Boolean).join('\n'))}${row('Payment', snapshot.payment)}${snapshot.note ? row('Dedication or note', snapshot.note) : ''}</dl>${needsConsent ? `<label class="dp-authorization"><input type="checkbox" data-dp-consent><span>${escText(authorization)}</span></label>` : ''}<p class="dp-sample-payment">This is a preview. Continuing shows a sample confirmation and does not charge any account.</p><div class="dp-review-actions"><button type="button" data-dp-edit-details>Edit details</button><button type="button" class="dp-primary" data-dp-confirm ${needsConsent ? 'disabled' : ''}>Donate ${donationPreviewMoney(cents)} <span class="dp-button-preview">Preview</span></button></div>`;
    stage(review);
  });
  setPurpose(); sync();
  return () => { addressSearch.dispose(); phoneEntry.dispose(); };
}
