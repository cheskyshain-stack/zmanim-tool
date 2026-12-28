import { switchHtml } from './switch.js';

const CHART_PRINT_LAYOUT_KEY = 'zmanim-chart-print-layout';
let chartPrintLayoutFallback = null;

export function isCombinedChartLayout(value) {
  return value === 'combined' || value === 'combined-legal';
}

export function chartPrintSize(value) {
  return value === 'stacked' ? { width: 8.5, height: 11, css: 'letter portrait' }
    : value === 'combined-legal' ? { width: 14, height: 8.5, css: '14in 8.5in' }
    : value === 'combined' ? { width: 17, height: 11, css: '17in 11in' }
    : { width: 11, height: 8.5, css: 'letter landscape' };
}

export function chartPrintLayout(canCombine = true) {
  return 'separate';
}

export function rememberChartPrintLayout(value) {
  const choice = 'separate';
  try { localStorage.setItem(CHART_PRINT_LAYOUT_KEY, choice); chartPrintLayoutFallback = null; }
  catch { chartPrintLayoutFallback = choice; }
}

export function chartPrintLayoutHtml(value, canCombine = true, { allowStacked = false, allowFourSections = false } = {}) {
  if (canCombine && allowStacked) return `<div class="poster-bar-switch chart-print-layout">${switchHtml('chart-print-layout', 'Print layout', [
    { value: 'separate', label: 'Separate pages', on: !['stacked','four-sections','combined-legal'].includes(value) },
    { value: 'stacked', label: 'One page', on: value === 'stacked' },
    { value: 'combined-legal', label: 'Shared table (Legal)', on: value === 'combined-legal' },
    ...(allowFourSections ? [{ value: 'four-sections', label: 'Four sections', on: value === 'four-sections' }] : []),
  ])}</div>`;
  return '<input id="chart-print-layout" class="chart-print-layout no-print" type="hidden" value="separate">';
}

/** A physical portrait sheet per matching pair, retaining each chart's original cells. */
export function stackChartPages(shabbosPages, weekdayPages, { sharedLetterhead = false } = {}) {
  return Array.from({ length: Math.max(shabbosPages.length, weekdayPages.length) }, (_, index) => {
    const frame = document.createElement('div');
    frame.className = 'chart-stacked-sheet'; frame.dataset.chartPrintLayout = 'stacked';
    frame.dataset.pageIndex = index;
    for (const page of [shabbosPages[index], weekdayPages[index]]) if (page) frame.append(page);
    if (sharedLetterhead && frame.children.length > 1) {
      frame.classList.add('has-shared-letterhead');
      const first = frame.firstElementChild, last = frame.lastElementChild;
      // The Shabbos footer includes the saved general notes. Its room key is
      // rebuilt from both charts after they are joined.
      const footer = first.querySelector('.page-footer');
      footer.querySelector('.chart-location-legend')?.remove();
      last.querySelector('.page-header').remove();
      last.querySelector('.page-footer').replaceWith(footer);
    }
    return frame;
  });
}
