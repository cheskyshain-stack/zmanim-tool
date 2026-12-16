// Compact only an unchanged weekday schedule. Unmatched parts retain both original pages.
function renderedValue(cell) {
  const copy = cell.cloneNode(true);
  for (const element of [copy, ...copy.querySelectorAll('*')]) {
    for (const attribute of [...element.attributes]) if (attribute.name.startsWith('data-')) element.removeAttribute(attribute.name);
  }
  return copy.innerHTML;
}

function weekdaySections(primary, weekday) {
  if (!primary || !weekday) return null;
  const table = weekday.querySelector('.weekday-table');
  const keys = [...(table?.querySelectorAll('colgroup col') || [])].map(col => col.dataset.colkey);
  if (!['B','C','E'].every(key => keys.includes(key))) return null;
  const rows = [...(table?.querySelectorAll('tbody tr') || [])];
  const primaryDates = [...primary.querySelectorAll('tbody tr')].map(row => row.dataset.weekSerial);
  if (!rows.length || rows.length !== primaryDates.length || rows.some((row, index) => row.dataset.weekSerial !== primaryDates[index])) return null;
  const cells = key => rows.map(row => row.children[keys.indexOf(key)]);
  const mincha = cells('C'), maariv = cells('B');
  if (![mincha, maariv].every(group => group.every(cell => cell?.textContent.trim()) && new Set(group.map(renderedValue)).size === 1)) return null;
  const schedule = table.querySelector('.shacharis-panel .sh-sched');
  if (!schedule || table.querySelector('.chanukah-highlight')) return null;
  const children = [...schedule.children], title = children.find(child => child.classList.contains('sh-wide'));
  const split = children.indexOf(title);
  const regular = children.slice(0, split).filter(child => !child.classList.contains('sh-gap'));
  const special = children.slice(split + 1).filter(child => !child.classList.contains('sh-gap'));
  if (!title || !regular.length || !special.length || ![...regular, ...special].every(child => child.matches('.sh-row.is-times'))) return null;
  const heading = key => table.tHead.rows[0].cells[keys.indexOf(key)];
  return { regular, special, title, panel:schedule.parentElement, mincha:mincha[0], maariv:maariv[0], heading };
}

export const canUseFourSections = (primary, weekday) => Boolean(weekdaySections(primary, weekday));

/** Reuse the actual rendered cells, room marks, header, notes and date metadata. */
export function fourSectionChartPages(primaryPages, weekdayPages, { english = false } = {}) {
  return Array.from({ length:Math.max(primaryPages.length, weekdayPages.length) }, (_, index) => {
    const primary = primaryPages[index], weekday = weekdayPages[index];
    const parts = weekdaySections(primary, weekday);
    if (!parts) return [primary, weekday].filter(Boolean);
    primary.classList.add('is-four-section-chart');
    primary.dataset.chartPrintLayout = 'four-sections';
    const body = document.createElement('div'); body.className = 'four-section-body';
    const top = document.createElement('div'); top.className = 'four-section-shabbos';
    top.append(primary.querySelector('.chart-sections') || primary.querySelector('table'));
    const table = document.createElement('table'); table.className = 'four-section-weekday'; table.dir = 'rtl';
    const caption = table.createCaption(); caption.textContent = english ? 'Weekday minyanim' : 'זמני תפילה לימי החול';
    if (!english) caption.lang = 'he';
    const cols = document.createElement('colgroup');
    for (const width of [22, 27, 20, 31]) { const col = document.createElement('col'); col.style.width = width + '%'; cols.append(col); }
    table.append(cols);
    const heads = table.createTHead().insertRow(), times = table.createTBody().insertRow();
    ['regular', 'special', 'mincha', 'maariv'].forEach(kind => {
      const head = document.createElement('th'), cell = times.insertCell();
      head.className = cell.className = 'four-section-' + kind;
      const original = parts.heading(kind === 'mincha' ? 'C' : kind === 'maariv' ? 'B' : 'E');
      if (kind === 'special') head.textContent = original.textContent.trim() + ' ' + parts.title.textContent.trim();
      else head.append(...[...original.childNodes].map(node => node.cloneNode(true)));
      if (!english) head.lang = 'he'; heads.append(head);
      if (kind === 'regular' || kind === 'special') {
        const schedule = parts.panel.cloneNode(false); schedule.className = 'sh-sched';
        schedule.append(...parts[kind].map(row => row.cloneNode(true))); cell.append(schedule);
      } else {
        for (const attribute of [...parts[kind].attributes]) cell.setAttribute(attribute.name,attribute.value);
        cell.classList.add('four-section-' + kind);
        cell.append(...[...parts[kind].childNodes].map(node => node.cloneNode(true)));
      }
    });
    body.append(top, table);
    const footer = primary.querySelector('.page-footer');
    primary.insertBefore(body, footer);
    const notes = primary.querySelector('.footer-text');
    const extra = weekday.querySelector('.footer-text').cloneNode(true);
    extra.querySelectorAll('.chart-location-legend,.footer-address').forEach(node => node.remove());
    if (extra.textContent.trim() && !notes.textContent.includes(extra.textContent.trim())) {
      notes.insertBefore(extra, notes.querySelector('.footer-address'));
    }
    notes.querySelectorAll('.chart-location-legend').forEach(node => node.remove());
    return [primary];
  }).flat();
}

/** Share the remaining paper height among the Shabbos rows, above the compact block. */
export function sizeFourSectionPages(pages) {
  for (const page of pages.filter(page => page.classList.contains('is-four-section-chart'))) {
    const header = page.querySelector('.page-header'), footer = page.querySelector('.page-footer');
    const body = page.querySelector('.four-section-body'), top = page.querySelector('.four-section-shabbos');
    const tables = [...top.querySelectorAll('table')], weekday = page.querySelector('.four-section-weekday');
    for (const element of [header, footer, body, top, ...tables]) { element.style.height = ''; element.style.flex = 'none'; }
    const rows = tables.flatMap(table => [...table.rows]);
    rows.forEach(row => { row.style.height = ''; });
    page.querySelectorAll('.parsha-cell-name,.parsha-cell-sub').forEach(element => { element.style.marginTop = ''; });
    const style = getComputedStyle(page), box = page.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(body).rowGap) || 0;
    const section = top.querySelector('.chart-sections'), sectionGap = section ? parseFloat(getComputedStyle(section).rowGap) || 0 : 0;
    const headerGap = body.getBoundingClientRect().top - header.getBoundingClientRect().bottom;
    const footerGap = footer.getBoundingClientRect().top - body.getBoundingClientRect().bottom;
    const available = 816 - parseFloat(style.paddingBottom) - (header.getBoundingClientRect().bottom - box.top)
      - headerGap - footer.getBoundingClientRect().height - footerGap - gap - weekday.getBoundingClientRect().height;
    const borders = tables.map(table => table.getBoundingClientRect().height - [...table.rows].reduce((sum,row) => sum + row.getBoundingClientRect().height,0));
    const rowHeight = Math.max(...rows.map(row => row.getBoundingClientRect().height),
      (available - borders.reduce((sum, border) => sum + border,0) - sectionGap * (tables.length - 1)) / rows.length);
    rows.forEach(row => { row.style.height = rowHeight + 'px'; });
    tables.forEach((table,index) => { table.style.height = rowHeight * table.rows.length + borders[index] + 'px'; });
  }
}
