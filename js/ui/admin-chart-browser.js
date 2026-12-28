import { buildAutomaticCharts } from '../publish.js';
import { resolveSettings } from '../settings.js';
import { escText } from '../util.js';
import { chartSpreads, spreadIndexForNow, spreadLabel } from './chart-view.js';
import { renderSheet } from './sheet-view.js';
import { printDocumentName } from './print-page.js';
import { keepPosition } from './keep-position.js';
import { wireSwipe } from './nav-helpers.js';

const PRINT_STYLE_KEYS = ['chartPrintLayout','stackedLetterhead','paddingX','paddingY',
  'stackedPaddingX','stackedPaddingY','fourSectionPaddingX','fourSectionPaddingY','gridPaddingX','gridPaddingY','splitSpringDst'];
const printStyle = style => Object.fromEntries(PRINT_STYLE_KEYS.filter(key => style?.[key] !== undefined).map(key => [key, style[key]]));

/** Browse automatic parts with the same print controls and whole-season fitting as Saved copies. */
export function renderAdminChartBrowser(container, source, tables, onSave) {
  const state = buildAutomaticCharts(source, tables);
  const preferences = source.settings.adminChartPrintStyles || {};
  for (const sheet of state.sheets) sheet.style = { ...sheet.style, ...printStyle(preferences[sheet.id]) };
  const spreads = chartSpreads(state), settings = resolveSettings(state.settings);
  const today = () => spreadIndexForNow(spreads, state, settings);
  let at = today();
  const save = spread => {
    source.settings.adminChartPrintStyles = { ...source.settings.adminChartPrintStyles,
      ...Object.fromEntries([spread.sheet,spread.weekday].filter(Boolean).map(sheet => [sheet.id,printStyle(sheet.style)])) };
    for (const key of ['chartInk','showMolad','moladFormat']) source.settings[key] = state.settings[key];
    onSave();
  };
  const draw = () => keepPosition(container, () => {
    container.querySelector('#sheet-stack')?._weekSwipeOff?.();
    const spread = spreads[at];
    if (!spread) { container.innerHTML = '<p class="hint">No charts available.</p>'; return; }
    const label = spreadLabel(spread);
    container.innerHTML = `<div class="week-nav no-print">
      <div class="week-nav-when">${escText(label.english)}<bdi class="week-nav-hebrew" lang="he">${escText(label.hebrew)}</bdi></div>
      <div class="week-nav-row">
        <button type="button" class="chart-prev" ${at <= 0 ? 'disabled' : ''}>← Previous</button>
        <button type="button" class="chart-today">Today</button>
        <button type="button" class="chart-next" ${at >= spreads.length - 1 ? 'disabled' : ''}>Next →</button>
      </div>
    </div><div data-admin-chart-print></div>`;
    const go = index => { if (index >= 0 && index < spreads.length) { at = index; draw(); } };
    renderSheet(container.querySelector('[data-admin-chart-print]'),state,spread.sheet,event => {
      if (event.save) { save(spread); draw(); }
    }, { partIndex:spread.index, hideBack:true, readOnly:true,
      printName:() => printDocumentName('Zmanim ' + label.english.replace(/,/g,''),spread.sheet.hebrewYear) });
    container.querySelector('.chart-prev').addEventListener('click',() => go(at - 1));
    container.querySelector('.chart-today').addEventListener('click',() => go(today()));
    container.querySelector('.chart-next').addEventListener('click',() => go(at + 1));
    wireSwipe(container.querySelector('#sheet-stack'),() => go(at - 1),() => go(at + 1));
  });
  draw();
}
