import { chartPrintSize } from './chart-print-layout.js';

const COMBINED_PRINT_ID = 'combined-chart-print-run';
const COMBINED_PRINT_CLASS = 'has-combined-chart-print';
const COMBINED_SVG_NS = 'http://www.w3.org/2000/svg';

export function clearCombinedChartPrint() {
  document.getElementById(COMBINED_PRINT_ID)?.remove();
  document.body.classList.remove(COMBINED_PRINT_CLASS);
}

function prepareCombinedChartPrint() {
  clearCombinedChartPrint();
  const selector = document.querySelector('.pages > .page.is-four-section-chart')
    ? '.pages > .page, .pages > .chart-stacked-sheet'
    : '.pages > .page.is-combined-chart, .pages > .chart-stacked-sheet';
  const pages = [...document.querySelectorAll(selector)]
    .filter(page => !page.classList.contains('page-excluded') && !page.closest('.chart-spread.is-chart-print-hidden') && page.getClientRects().length);
  if (!pages.length) return;
  const run = document.createElement('div');
  run.id = COMBINED_PRINT_ID;
  run.className = 'combined-chart-print-run';
  run.setAttribute('aria-hidden', 'true');
  for (const page of pages) {
    const frame = document.createElement('div');
    frame.className = 'combined-chart-print-frame';
    const size = chartPrintSize(page.dataset.chartPrintLayout);
    const width = size.width * 96, height = size.height * 96;
    frame.style.maxWidth = `${size.width}in`;
    frame.style.maxHeight = `${size.height}in`;
    const svg = document.createElementNS(COMBINED_SVG_NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('width', width);
    svg.setAttribute('height', height);
    svg.setAttribute('preserveAspectRatio', 'xMidYMin meet');
    const content = document.createElementNS(COMBINED_SVG_NS, 'foreignObject');
    content.setAttribute('width', width);
    content.setAttribute('height', height);
    const copy = page.cloneNode(true);
    copy.style.setProperty('zoom', '1', 'important');
    content.appendChild(copy);
    svg.appendChild(content);
    frame.appendChild(svg);
    run.appendChild(frame);
  }
  document.body.appendChild(run);
  document.body.classList.add(COMBINED_PRINT_CLASS);
  // Keep this hidden copy until the next draw or print. Android can return from
  // window.print() before it re-renders the job for a changed paper selection.
}

/** Register after the view's paper fitting, so the copied layout is final. The SVG
 *  viewport fits the real containing block without querying a phone viewport or
 *  adding a second scale when Android fits the requested page to its chosen paper.
 *  This is the original HTML layout, retaining its fonts, rules and PDF text. */
export function wireCombinedChartPrint() {
  clearCombinedChartPrint();
  window.removeEventListener('beforeprint', prepareCombinedChartPrint);
  window.addEventListener('beforeprint', prepareCombinedChartPrint);
}
