import { combineAbortSignals } from '../abort-signals.js';
import { donationAddressUrl, donationAddressMatches, donationAddressFields } from '../donations/address-model.js';
import { escText } from '../util.js';

/** Search only on deliberate address typing. Contact and payment fields never leave this form. */
export function wireDonationAddress(form, afterSelect = () => {}) {
  const input = form.elements.street, country = form.elements.country;
  const wrapper = input.closest('[data-dp-address]'), popup = wrapper.querySelector('[data-dp-address-popup]');
  const list = wrapper.querySelector('[role=listbox]'), status = wrapper.querySelector('[data-dp-address-status]');
  const credit = wrapper.querySelector('[data-dp-address-credit]');
  let disposed = false, revision = 0, timer = null, abort = null, lastRequest = 0, matches = [], active = -1, selectedValue = '';
  const cache = new Map();
  const place = () => {
    if (popup.hidden) return;
    const view = window.visualViewport, rect = input.getBoundingClientRect();
    const top = view?.offsetTop || 0, bottom = top + (view?.height || innerHeight);
    const below = bottom-rect.bottom-12, above = rect.top-top-12;
    const flip = below < Math.min(160,popup.scrollHeight) && above > below;
    popup.classList.toggle('is-above',flip);
    popup.style.maxHeight = Math.max(80,Math.min(280,flip ? above : below))+'px';
  };
  const close = () => {
    popup.hidden = true; input.setAttribute('aria-expanded','false'); input.removeAttribute('aria-activedescendant'); active = -1;
  };
  const cancel = () => {
    revision++; clearTimeout(timer); timer = null; abort?.abort(); abort = null;
    input.removeAttribute('aria-busy');
  };
  const clear = () => { cancel(); close(); matches = []; selectedValue = ''; list.replaceChildren(); status.textContent = ''; };
  const show = results => {
    matches = results; active = -1;
    if (!matches.length) { close(); status.textContent = 'No matches found. You can enter the address yourself.'; return; }
    list.innerHTML = matches.map((result,index) => `<div role="option" id="dp-address-option-${index}" data-dp-address-option="${index}" aria-selected="false"><strong>${escText(result.title)}</strong><span>${escText(result.subtitle)}</span>${result.streetOnly ? '<small>Street match. House number stays as typed.</small>' : ''}</div>`).join('');
    popup.hidden = false; input.setAttribute('aria-expanded','true');
    place();
    status.textContent = `${matches.length} match${matches.length === 1 ? '' : 'es'}. Choose one or keep typing.`;
  };
  const lookup = async () => {
    cancel(); close();
    const query = input.value.trim(), code = country.value, version = revision;
    if (query.length < 4 || query === selectedValue || document.activeElement !== input) { status.textContent = ''; return; }
    if (location.protocol === 'file:') { status.textContent = 'Address suggestions need an internet connection. You can enter the address yourself.'; return; }
    const key = code + '|' + query.toLocaleLowerCase().replace(/\s+/g,' '), saved = cache.get(key);
    if (saved && Date.now()-saved.at < 300000) { credit.hidden = false; show(saved.results); return; }
    timer = setTimeout(async () => {
      timer = null;
      if (disposed || !form.isConnected || version !== revision || document.activeElement !== input) return;
      lastRequest = Date.now(); abort = new AbortController();
      const controller = abort;
      input.setAttribute('aria-busy','true'); status.textContent = 'Looking up addresses…'; credit.hidden = false;
      try {
        const response = await fetch(donationAddressUrl(query,code), { signal:combineAbortSignals([controller.signal,AbortSignal.timeout(6500)]), credentials:'omit', cache:'no-store', referrerPolicy:'no-referrer' });
        if (!response.ok) throw new Error('Address search unavailable');
        const results = donationAddressMatches(await response.json(),code,query);
        if (disposed || !form.isConnected || version !== revision || country.value !== code || input.value.trim() !== query || document.activeElement !== input) return;
        cache.set(key,{at:Date.now(),results});
        if (cache.size > 20) cache.delete(cache.keys().next().value);
        show(results);
      } catch {
        if (!disposed && form.isConnected && version === revision) { close(); status.textContent = 'Address suggestions are unavailable. You can enter the address yourself.'; }
      } finally { if (version === revision) { input.removeAttribute('aria-busy'); abort = null; } }
    }, Math.max(450,1200-(Date.now()-lastRequest)));
  };
  const choose = index => {
    const match = matches[index]; if (!match) return;
    const fields = donationAddressFields(match,input.value);
    cancel(); close();
    Object.entries(fields).forEach(([name,value]) => { form.elements[name].value = value; form.elements[name].setCustomValidity(''); });
    matches = []; selectedValue = input.value;
    status.textContent = match.streetOnly ? 'Street selected. Check your house number and any missing details below.' : 'Address filled in. Check the details below.';
    input.focus({preventScroll:true}); input.setSelectionRange(input.value.length,input.value.length);
    afterSelect();
  };
  const keydown = event => {
    if (event.key === 'Escape' && !popup.hidden) { event.preventDefault(); event.stopPropagation(); cancel(); close(); return; }
    if (event.key === 'Tab') { cancel(); close(); return; }
    if (popup.hidden || !matches.length) return;
    if (['ArrowDown','ArrowUp'].includes(event.key)) {
      event.preventDefault();
      active = active < 0 ? (event.key === 'ArrowDown' ? 0 : matches.length-1) : (active + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
      list.querySelectorAll('[role=option]').forEach((option,index) => option.setAttribute('aria-selected',String(index===active)));
      const option = list.children[active]; input.setAttribute('aria-activedescendant',option.id); option.scrollIntoView({block:'nearest'});
    } else if (event.key === 'Enter' && active >= 0) { event.preventDefault(); choose(active); }
  };
  const blur = () => { cancel(); close(); status.textContent = ''; };
  const pointer = event => { if (event.target.closest('[data-dp-address-option]')) event.preventDefault(); };
  const click = event => { const option = event.target.closest('[data-dp-address-option]'); if (option) choose(Number(option.dataset.dpAddressOption)); };
  // Pointer selection happens before the input loses focus, including on phones.
  const touch = event => {
    const option = event.target.closest('[data-dp-address-option]');
    if (option) { event.preventDefault(); choose(Number(option.dataset.dpAddressOption)); }
  };
  input.addEventListener('input',lookup); input.addEventListener('focus',lookup); input.addEventListener('keydown',keydown); input.addEventListener('blur',blur);
  window.addEventListener('resize',place); window.addEventListener('scroll',place,{passive:true}); window.visualViewport?.addEventListener('resize',place);
  country.addEventListener('change',clear); list.addEventListener('pointerdown',pointer); list.addEventListener('pointerup',touch); list.addEventListener('click',click);
  return { clear, dispose() {
    if (disposed) return; disposed = true; clear(); cache.clear();
    input.removeEventListener('input',lookup); input.removeEventListener('focus',lookup); input.removeEventListener('keydown',keydown); input.removeEventListener('blur',blur);
    window.removeEventListener('resize',place); window.removeEventListener('scroll',place); window.visualViewport?.removeEventListener('resize',place);
    country.removeEventListener('change',clear); list.removeEventListener('pointerdown',pointer); list.removeEventListener('pointerup',touch); list.removeEventListener('click',click);
  } };
}
