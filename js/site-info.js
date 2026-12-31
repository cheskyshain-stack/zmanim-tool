import { escAttr } from './util.js';
import { SHUL_USEFUL_CONTACTS } from './site-contacts.js';

const footHtml = (s) => `<div class="luach-footer">
      <p class="luach-foot">${footAddressHtml(s.footerAddress)}</p>
    </div>`;

function hallRentalsHtml() {
  const phone = '(732) 674-2425';
  const number = '+1' + phone.replace(/\D/g, '');
  return `<section class="luach-info-hall" aria-labelledby="luach-hall-title">
    <img src="/assets/simcha-place-setting.svg" width="244" height="54" loading="lazy" alt="">
    <h3 id="luach-hall-title">Planning a Simcha?</h3>
    <p>Hall rentals</p>
    <dl>
      <div><dt>44 Coles Way</dt><dd>Up to 150 guests</dd></div>
      <div><dt>347 Coles Way</dt><dd>Up to 100 guests</dd></div>
    </dl>
    <details>
      <summary aria-label="Text ${phone} or call">Text <span>${phone}</span></summary>
      <div>
        <a href="tel:${number}">Call</a>
        <a href="sms:${number}">Text</a>
      </div>
    </details>
  </section>`;
}

function usefulContactsHtml() {
  const sections = [
    { id: 'community', name: 'Community services', icon: '<path d="M3 11 12 4l9 7M5 10v10h14V10m-10 10v-7h6v7"/>' },
    { id: 'gabboim', name: 'Gabboim', icon: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m2 3a6 6 0 0 1 3 4v2"/>' },
    { id: 'mikva', name: 'Mikva & eruv', icon: '<path d="M12 3s-6 7-6 11a6 6 0 0 0 12 0c0-4-6-11-6-11Z"/>' },
    { id: 'leadership', name: 'Rav', icon: '<path d="M4 19.5h16M7 19.5v-14l5-2 5 2v14M10 8h4m-4 4h4m-4 4h4"/>' },
  ];
  const count = SHUL_USEFUL_CONTACTS.reduce((total, group) => total + group.people.length, 0);
  const icon = contents => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${contents}</svg>`;
  const callIcon = icon('<path d="m7 3 3 5-2 2a15 15 0 0 0 6 6l2-2 5 3-1 4C10 22 2 14 3 4Z"/>');
  return `<section class="luach-info-directory" aria-labelledby="luach-info-directory-title">
    <div class="luach-info-directory-heading"><h3 id="luach-info-directory-title">Useful contacts</h3><span>${count} contacts</span></div>
    <p class="luach-info-search-status" role="status" aria-live="polite" hidden></p>
    ${sections.map(section => {
      const groups = SHUL_USEFUL_CONTACTS.filter(group => group.section === section.id);
      const total = groups.reduce((sum, group) => sum + group.people.length, 0);
      return `<details class="luach-info-section" data-info-section="${escAttr(section.name)}">
        <summary><span class="luach-info-section-icon">${icon(section.icon)}</span><span class="luach-info-section-label"><span>${escAttr(section.name)}</span><small data-info-count>${total} contact${total === 1 ? '' : 's'}</small></span>${icon('<path d="m7 10 5 5 5-5"/>')}</summary>
        <div class="luach-info-section-body">${groups.map(group => `<section class="luach-info-group">
          <h4${group.description ? ' class="luach-sr"' : ''}>${escAttr(group.category)}</h4>
          ${group.description ? `<p class="luach-info-group-note">${escAttr(group.description)}</p>` : ''}
          <ul>${group.people.map(person => `<li class="luach-info-person">
            <a class="luach-info-phone" href="tel:+1${person.phone.replace(/\D/g, '')}" aria-label="${escAttr('Call ' + (person.name ? person.name + ', ' : '') + group.category + ' at ' + person.phone)}"><span class="luach-info-person-copy">${person.name ? `<span class="luach-info-person-name">${escAttr(person.name)}</span>` : ''}<span class="luach-info-number">${escAttr(person.phone)}</span></span><span class="luach-info-call">${callIcon}</span></a>
          </li>`).join('')}</ul>
        </section>`).join('')}</div>
      </details>`;
    }).join('')}
  </section>`;
}

export const siteInfoDialogHtml = (s, legal = '') => `<dialog id="luach-info-dialog" class="luach-info-dialog no-print" aria-labelledby="luach-info-title">
    <div class="luach-info-header">
      <div class="luach-info-heading"><h2 id="luach-info-title">Info</h2><button type="button" class="luach-info-close" data-site-info-close aria-label="Close Info">&times;</button></div>
      <label class="luach-info-search"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg><input type="search" data-info-search aria-label="Search contacts" placeholder="Search contacts" autocomplete="off"></label>
    </div>
    <div class="luach-info-content" tabindex="0" role="region" aria-label="Shul information and useful contacts">
    <div data-site-info-home>
    <div class="luach-info-contact">
      ${footHtml(s)}
      <p class="luach-home-email"><a href="mailto:info@baismedrashoflakewoodcommons.org" class="luach-contact-email" aria-label="Email info@baismedrashoflakewoodcommons.org">Email the shul</a></p>
      <div class="luach-info-account"><button type="button" data-site-account>Sign in</button><p data-site-account-status role="status" hidden></p></div>
    </div>
    <div class="site-feedback-entry"><button type="button" data-site-feedback>Comments &amp; suggestions <span aria-hidden="true">›</span></button><p data-site-feedback-error role="status" hidden></p></div>
    ${hallRentalsHtml()}
    <div class="site-phone-book-entry" hidden><button type="button" data-site-phone-book>Phone book <span aria-hidden="true">›</span></button><p data-phone-book-error role="status" hidden></p></div>
    ${usefulContactsHtml()}
    <details class="luach-info-about"><summary>About &amp; privacy</summary>
      ${legal}
      <p class="luach-calculation-credit">Zmanim calculations by <a href="mailto:rambamkh@gmail.com">Shai Hershfeld</a></p>
    </details>
    </div>
    <section data-site-feedback-panel hidden></section>
    <section data-site-phone-book-panel hidden></section>
    </div>
  </dialog>`;

export const siteFooterHtml = (s, legal = '') => `<footer class="luach-site-footer no-print">
  <button type="button" class="luach-info-button" data-site-info aria-haspopup="dialog" aria-controls="luach-info-dialog"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 10v7m0-10v1"/></svg>Info</button>
  ${siteInfoDialogHtml(s, legal)}
</footer>`;

/** Delegate once from main for the homepage header and the Donate footer. */
export function wireSiteInfo(main, afterOpen = () => {}) {
  main._siteInfoAfterOpen = afterOpen;
  if (main._siteInfoWired) return;
  main._siteInfoWired = true;
  let trigger = null;
  let feedbackRevision = 0, disposeFeedback = null;
  let phoneBookRevision = 0, disposePhoneBook = null;
  let accountTimer = null;
  // This function is also serialized into the early homepage. Keep its hint passive.
  const accountHint = () => {
    for (const storage of ['sessionStorage', 'localStorage']) {
      try {
        const saved = JSON.parse(window[storage].getItem('lakewood-commons-calendar-session-v1') || 'null');
        if (saved?.expires > Date.now() && /^[a-f0-9]{64}$/.test(saved.token || '')) return saved;
      } catch { /* Info still works when browser storage is unavailable. */ }
    }
    return null;
  };
  const updateAccount = () => {
    clearTimeout(accountTimer);
    const button = main.querySelector('.luach-info-dialog[open] [data-site-account]');
    if (!button) return;
    const session = accountHint();
    button.hidden = location.protocol === 'file:';
    button.textContent = session ? 'Sign out' : 'Sign in';
    const entry = button.closest('.luach-info-dialog').querySelector('.site-phone-book-entry');
    entry.hidden = !session || !(session.user?.role === 'owner' || session.user?.permissions?.phoneBook === true);
    if (session && location.protocol !== 'file:') {
      const moduleURL = new URL('/js/site-phone-book.js',location.href);
      import(moduleURL.href).then(({ refreshPhoneBookEntry }) => refreshPhoneBookEntry(entry,session)).catch(() => {});
    }
    if (session) accountTimer = setTimeout(updateAccount, Math.min(session.expires - Date.now() + 50, 2147483647));
  };
  for (const name of ['storage', 'focus', 'pageshow']) window.addEventListener(name, updateAccount);
  const fitInfoViewport = () => {
    const dialog = main.querySelector('.luach-info-dialog[open]');
    if (!dialog) return;
    const view = window.visualViewport;
    const width = view?.width || innerWidth, height = view?.height || innerHeight;
    dialog.style.setProperty('--info-view-width', `${width}px`);
    dialog.style.setProperty('--info-view-height', `${height}px`);
    dialog.style.setProperty('--info-view-x', `${(view?.offsetLeft || 0) + width / 2}px`);
    dialog.style.setProperty('--info-view-y', `${(view?.offsetTop || 0) + height / 2}px`);
  };
  window.visualViewport?.addEventListener('resize', fitInfoViewport);
  window.visualViewport?.addEventListener('scroll', fitInfoViewport);
  window.addEventListener('resize', fitInfoViewport);
  const searchStates = new WeakMap();
  const filterContacts = input => {
    const dialog = input.closest('.luach-info-dialog');
    const content = dialog.querySelector('.luach-info-content');
    const sections = [...dialog.querySelectorAll('.luach-info-section')];
    const query = input.value.trim().toLocaleLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ');
    if (query && !searchStates.has(dialog)) searchStates.set(dialog, { openStates: new Map(sections.map(section => [section, section.open])), scrollTop: content.scrollTop });
    dialog.classList.toggle('is-searching', Boolean(query));
    const numeric = query && /^[\d\s()+.\-]+$/.test(query) ? query.replace(/\D/g, '') : '';
    const hall = dialog.querySelector('.luach-info-hall');
    const hallText = hall.textContent.toLocaleLowerCase().replace(/\s+/g, ' ');
    const hallNumber = hall.querySelector('a[href^="tel:"]').getAttribute('href').replace(/\D/g, '');
    hall.hidden = !hallText.includes(query) && !(numeric && hallNumber.includes(numeric));
    let total = hall.hidden ? 0 : 1;
    sections.forEach(section => {
      let visible = 0;
      section.querySelectorAll('.luach-info-group').forEach(group => {
        let matches = 0;
        group.querySelectorAll('.luach-info-person').forEach(person => {
          const text = `${section.dataset.infoSection} ${group.querySelector('h4').textContent} ${group.querySelector('.luach-info-group-note')?.textContent || ''} ${person.textContent}`.toLocaleLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ');
          const show = numeric ? person.querySelector('a').getAttribute('href').replace(/\D/g, '').includes(numeric) : text.includes(query);
          person.hidden = !show;
          if (show) matches++;
        });
        group.hidden = matches === 0;
        visible += matches;
      });
      section.hidden = visible === 0;
      section.querySelector('[data-info-count]').textContent = `${visible} contact${visible === 1 ? '' : 's'}`;
      if (query) section.open = visible > 0;
      else if (searchStates.has(dialog)) section.open = searchStates.get(dialog).openStates.get(section);
      total += visible;
    });
    if (query) content.scrollTop = 0;
    else if (searchStates.has(dialog)) {
      content.scrollTop = searchStates.get(dialog).scrollTop;
      searchStates.delete(dialog);
    }
    const status = dialog.querySelector('.luach-info-search-status');
    status.hidden = !query;
    status.textContent = total ? `${total} matching contact${total === 1 ? '' : 's'}` : 'No contacts found. Try another name or service.';
  };
  main.addEventListener('input', event => {
    if (event.target.matches('[data-info-search]')) filterContacts(event.target);
  });
  main.addEventListener('toggle', event => {
    const details = event.target;
    if (details.open && details.matches('.luach-info-hall details')) details.scrollIntoView({ block: 'nearest' });
  }, true);
  main.addEventListener('click', event => {
    const opener = event.target.closest('[data-site-info]');
    if (opener) {
      const dialog = main.querySelector('.luach-info-dialog');
      if (dialog.open) return;
      trigger = opener;
      const search = dialog.querySelector('[data-info-search]');
      if (search.value) { search.value = ''; filterContacts(search); }
      dialog.showModal();
      updateAccount();
      fitInfoViewport();
      dialog.querySelector('.luach-info-content').scrollTop = 0;
      main._siteInfoAfterOpen();
      return;
    }
    const dialog = event.target.closest('.luach-info-dialog');
    if (!dialog) return;
    const accountButton = event.target.closest('[data-site-account]');
    if (accountButton) {
      const session = accountHint();
      if (!session) {
        const returnPath = location.pathname === '/donate/' ? '/donate/' : '/';
        location.assign('/messages/?return=' + encodeURIComponent(returnPath));
        return;
      }
      const status = dialog.querySelector('[data-site-account-status]');
      accountButton.disabled = true; status.hidden = true;
      const moduleURL = new URL(location.protocol === 'file:' ? 'js/site-account.js' : '/js/site-account.js', location.href);
      import(moduleURL.href).then(({ signOutSiteAccount }) => signOutSiteAccount(session.token)).catch(() => {
        status.textContent = 'Could not sign out. Please try again.'; status.hidden = false;
      }).finally(() => { accountButton.disabled = false; updateAccount(); });
      return;
    }
    const feedbackButton = event.target.closest('[data-site-feedback]');
    const phoneBookButton = event.target.closest('[data-site-phone-book]');
    if (phoneBookButton) {
      const version = ++phoneBookRevision, home = dialog.querySelector('[data-site-info-home]'), panel = dialog.querySelector('[data-site-phone-book-panel]');
      const search = dialog.querySelector('.luach-info-search'), content = dialog.querySelector('.luach-info-content'), top = content.scrollTop;
      const error = dialog.querySelector('[data-phone-book-error]');
      phoneBookButton.disabled = true; error.hidden = true;
      const moduleURL = new URL('/js/site-phone-book.js',location.href);
      import(moduleURL.href).then(({ mountPhoneBook }) => {
        if (!dialog.open || phoneBookRevision !== version) return;
        home.hidden = true; search.hidden = true; panel.hidden = false; content.scrollTop = 0;
        const back = () => {
          disposePhoneBook?.(); disposePhoneBook = null;
          panel.hidden = true; home.hidden = false; search.hidden = false; content.scrollTop = top;
          updateAccount(); phoneBookButton.focus({preventScroll:true});
        };
        disposePhoneBook = mountPhoneBook(panel,{onBack:back});
      }).catch(() => {
        if (!dialog.open || phoneBookRevision !== version) return;
        error.hidden = false; error.textContent = 'Phone book could not be opened. Please try again.';
      }).finally(() => { phoneBookButton.disabled = false; });
      return;
    }
    if (feedbackButton) {
      const version = ++feedbackRevision, home = dialog.querySelector('[data-site-info-home]'), panel = dialog.querySelector('[data-site-feedback-panel]');
      const search = dialog.querySelector('.luach-info-search'), content = dialog.querySelector('.luach-info-content'), top = content.scrollTop;
      const error = dialog.querySelector('[data-site-feedback-error]');
      feedbackButton.disabled = true; error.hidden = true;
      // The first module can be the analytics beacon on another origin. Always
      // load our form from this site, including before the full app has loaded.
      const moduleURL = new URL(location.protocol === 'file:' ? 'js/site-feedback.js' : '/js/site-feedback.js', location.href);
      import(moduleURL.href).then(({ mountSiteFeedback }) => {
        if (!dialog.open || feedbackRevision !== version) return;
        home.hidden = true; search.hidden = true; panel.hidden = false; content.scrollTop = 0;
        const back = () => {
          disposeFeedback?.(); disposeFeedback = null;
          panel.hidden = true; home.hidden = false; search.hidden = false; content.scrollTop = top;
          feedbackButton.focus({ preventScroll: true });
        };
        disposeFeedback = mountSiteFeedback(panel, { onBack: back });
        panel.querySelector('h3').tabIndex = -1; panel.querySelector('h3').focus({ preventScroll: true });
      }).catch(() => {
        if (!dialog.open || feedbackRevision !== version) return;
        error.hidden = false; error.textContent = 'Comments could not be opened. Please try again.';
      }).finally(() => { feedbackButton.disabled = false; });
      return;
    }
    const summary = event.target.closest('.luach-info-section > summary, .luach-info-about > summary');
    if (summary) {
      event.preventDefault();
      const section = summary.parentElement, opening = !section.open;
      const content = dialog.querySelector('.luach-info-content');
      const top = summary.getBoundingClientRect().top;
      dialog.querySelectorAll('.luach-info-section, .luach-info-about').forEach(other => {
        other.open = other === section && opening;
      });
      content.scrollTop += summary.getBoundingClientRect().top - top;
      return;
    }
    if (event.target.closest('[data-site-info-close]')) dialog.close();
    else if (event.target === dialog) {
      const bounds = dialog.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
    }
  });
  main.addEventListener('close', event => {
    if (!event.target.matches('.luach-info-dialog')) return;
    feedbackRevision++; disposeFeedback?.(); disposeFeedback = null;
    phoneBookRevision++; disposePhoneBook?.(); disposePhoneBook = null;
    clearTimeout(accountTimer);
    const dialog = event.target;
    dialog.querySelector('.luach-info-hall details').open = false;
    dialog.querySelector('[data-site-feedback-panel]').hidden = true;
    dialog.querySelector('[data-site-phone-book-panel]').hidden = true;
    dialog.querySelector('[data-site-info-home]').hidden = false;
    dialog.querySelector('.luach-info-search').hidden = false;
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  }, true);
  window.addEventListener('beforeprint', () => main.querySelector('.luach-info-dialog[open]')?.close());
}

/** The address, cut so that where it takes two lines the break falls between the shul's name
 *  and its street address.
 *
 *  It is one line at 600px and up and two below that, which is every phone. Left to the
 *  browser the break went wherever the last word fitted, which on a 375px phone was
 *  "Bais Medrash of Lakewood Commons 44 / Coles Way Lakewood, NJ 08701": the street number
 *  stranded at the end of the name, reading as though the shul were on 44. The shul asked for
 *  the name on one line and the address on the other, which is how anybody would write it out.
 *
 *  **Cut in front of the first word that begins with a digit**, which for a street address is
 *  its house number. Read off the string rather than stored as two fields, because this is one
 *  line somebody types in Settings and it is not worth two boxes; and a value with no such
 *  word (a shul with no number in its address, a line typed some other way) is handed back
 *  whole and wraps as it always did, rather than being cut somewhere that makes no sense.
 *
 *  The two halves are inline-block, not flex items. Inline-block gives the same thing a flex
 *  row would, the second half moving to a line of its own rather than breaking mid-address,
 *  and keeps two things flex would take away: the space between them is still a real space in
 *  the markup, so copying the address off the page still gets one, and a half too wide for the
 *  screen wraps inside itself instead of running off the side. */

function footAddressHtml(value) {
  const text = String(value ?? '');
  const at = text.search(/\s\d/);
  const part = (s) => `<span class="luach-foot-part">${escAttr(s)}</span>`;
  if (at < 0) return part(text);
  return `${part(text.slice(0, at))} <span class="luach-foot-part" style="position:relative"><span class="luach-foot-dot" aria-hidden="true" style="position:absolute;right:100%;top:0;text-align:center;visibility:hidden">·</span>${escAttr(text.slice(at + 1))}</span>`;
}


