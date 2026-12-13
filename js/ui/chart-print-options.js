import { switchHtml, wireSwitch } from './switch.js';

const CHOICE_KEY = 'zmanim-public-chart-print';
let fallback = { layout: 'separate' };
const normalize = value => ({ layout: value?.layout === 'stacked' ? 'stacked' : 'separate' });

export function publicChartPrintChoice() {
  try { return normalize(JSON.parse(localStorage.getItem(CHOICE_KEY)) || fallback); }
  catch { return { ...fallback }; }
}

export function rememberPublicChartPrint(choice) {
  fallback = normalize(choice);
  try { localStorage.setItem(CHOICE_KEY, JSON.stringify(fallback)); } catch { /* Keep the choice for this visit. */ }
}

/** Choose before opening native print. Cancel never changes the chart or preference. */
export function openChartPrintOptions(root, { layout, canStack, buttonId, onPrint, preview }) {
  let choice = normalize({ layout: canStack ? layout : 'separate' }), disposed = false, clearPreview;
  const dialog = document.createElement('dialog');
  dialog.className = 'chart-print-dialog no-print';
  dialog.setAttribute('aria-labelledby', 'public-chart-print-title');
  dialog.innerHTML = `<h2 id="public-chart-print-title">Print chart</h2>
    ${canStack ? `<div class="poster-bar-switch">${switchHtml('public-chart-layout', 'Print layout', [
      { value: 'separate', label: 'Two pages', on: choice.layout === 'separate' },
      { value: 'stacked', label: 'One page', on: choice.layout === 'stacked' },
    ])}</div>` : ''}
    <p class="chart-print-paper"></p>
    <div class="chart-print-preview" tabindex="0" role="region" aria-label="Print preview"><div class="pages-fit"><div class="pages"></div></div></div>
    <div class="chart-print-actions"><button type="button" data-print-cancel>Cancel</button>
      <button type="button" class="btn-primary" data-print-confirm>Print</button></div>`;
  const update = () => {
    dialog.querySelector('.chart-print-paper').textContent = choice.layout === 'stacked'
      ? 'One portrait Letter page, Shabbos above Weekday. Use 1 page per sheet in your printer settings.'
      : canStack ? 'Two landscape Letter pages, one for each chart.' : 'One landscape Letter page.';
    clearPreview?.();
    clearPreview = preview(dialog.querySelector('.chart-print-preview .pages'), choice.layout);
    dialog.querySelector('.chart-print-preview').scrollTop = 0;
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearPreview?.();
    if (dialog.open) dialog.close();
    dialog.remove();
    root.querySelector(`#${buttonId}`)?.focus({ preventScroll: true });
  };
  dialog.addEventListener('close', dispose);
  dialog.querySelector('[data-print-cancel]').addEventListener('click', dispose);
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dispose();
  });
  wireSwitch(dialog, 'public-chart-layout', value => { choice.layout = value; update(); });
  dialog.querySelector('[data-print-confirm]').addEventListener('click', () => {
    dispose();
    onPrint(choice);
  });
  root.append(dialog);
  dialog.showModal();
  update();
  dialog.querySelector('input:checked, [data-print-confirm]')?.focus({ preventScroll: true });
  return dispose;
}
