import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = process.env.TEST_ARTIFACT_ROOT;
const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="/css/calendar.css"><link rel="stylesheet" href="/css/app.css">
  <link rel="stylesheet" href="/css/print.css" media="print">
  <aside class="no-print"></aside><main id="main" class="is-sheet-view"></main>`;

// Render the actual chart modules against the repository tables and default settings.
// The isolated origin has no account, saved sheets, or access to external services.
test('Shared table prints each week once and groups only consecutive matching weekday services',
  {skip: !process.env.CHROME_BIN}, async t => {
    const { chromium } = await import('playwright');
    const browser = await chromium.launch({executablePath: process.env.CHROME_BIN});
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: {width: 1440, height: 1100}, deviceScaleFactor: 1.5 });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'http://localhost') return route.abort();
      if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: html});
      if (!/^\/(js|css|data|assets|fonts)\//.test(url.pathname)) return route.abort();
      return route.fulfill({path: join(root, url.pathname)});
    });
    await page.goto('http://localhost/');
    await page.evaluate(async () => {
      const { loadTables } = await import('/js/data-loader.js');
      const { buildAutomaticCharts } = await import('/js/publish.js');
      const { renderSheet } = await import('/js/ui/sheet-view.js');
      const { installTimeExplanations } = await import('/js/ui/time-explanations.js');
      const { alignPageSizesTo } = await import('/js/pagination.js');
      const main = document.querySelector('main');
      installTimeExplanations(main, document.querySelector('aside'));
      const state = buildAutomaticCharts({rules: []}, await loadTables(), new Date('2026-12-26T18:00:00Z'));
      window.drawChart = (season, year, {fixture, partIndex = null, molad = false, split = false} = {}) => {
        const data = structuredClone(state);
        const sh = data.sheets.find(s => s.season === season && s.hebrewYear === year);
        const wd = data.sheets.find(s => s.linkedSheetId === sh.id);
        data.settings.showMolad = molad;
        sh.style.chartPrintLayout = wd.style.chartPrintLayout = 'combined-letter';
        sh.style.splitSpringDst = split;
        if (fixture === 'legacy') {
          sh.pageSizes = [4, 0, sh.weeks.length - 4, 0];
          wd.pageSizes = [2, wd.weeks.length - 2];
        }
        if (fixture === 'overrides') {
          const start = sh.weeks.findIndex((w,i) => sh.weeks[i+4]?.serial === w.serial+28
            && sh.weeks.slice(i,i+5).every(sw => wd.weeks.some(ww => ww.serial === sw.serial)));
          sh.weeks = sh.weeks.slice(start,start+5);
          wd.weeks = wd.weeks.filter(w => sh.weeks.some(sw => sw.serial === w.serial));
          sh.pageSizes = wd.pageSizes = [5];
          wd.weeks.forEach((w,i) => wd.overrides[w.serial] = {
            B: i < 3 ? '<u>8:10</u>' : '8:10', C: i < 2 ? '1:00*' : i === 2 ? '1:00**' : '1:00*',
          });
        }
        const original = JSON.stringify([sh.pageSizes, wd.pageSizes, sh.overrides, wd.overrides]);
        const draw = () => renderSheet(main, data, sh, draw, {partIndex});
        draw();
        if (original !== JSON.stringify([sh.pageSizes, wd.pageSizes, sh.overrides, wd.overrides])) throw Error('Source edited');
        const serials = weeks => weeks.map(w => w.serial);
        const dates = [...new Set([...serials(sh.weeks), ...serials(wd.weeks)])].sort((a,b) => a-b);
        const rendered = [...main.querySelectorAll('tbody tr')].map(row => +row.dataset.weekSerial);
        if (JSON.stringify(rendered) !== JSON.stringify(dates)) throw Error('Weekly dates differ');
        const counts = alignPageSizesTo(sh.weeks, sh.pageSizes, wd.weeks);
        for (const chart of main.querySelectorAll('.page')) {
          for (const section of chart.querySelectorAll('tbody')) {
            const rows = [...section.rows];
            for (const cell of section.querySelectorAll('td[data-combined-col][rowspan]')) {
              const start = cell.parentElement.sectionRowIndex;
              const span = rows.slice(start, start + cell.rowSpan);
              if (span.length !== cell.rowSpan || span.some((row, i) =>
                row.querySelector('.no-schedule') || +row.dataset.weekSerial !== +span[0].dataset.weekSerial + 7*i)) {
                throw Error('A weekday cell crossed a missing date, holiday, page or header');
              }
            }
          }
          for (const key of ['B', 'C']) {
            const cells = chart.querySelectorAll('td[data-combined-col="' + key + '"]');
            const count = [...cells].reduce((total, cell) => total + cell.rowSpan, 0);
            if (count !== counts[chart.dataset.pageIndex]) throw Error('Weekday column covers the wrong weeks');
          }
        }
      };
    });
    const draw = async (season, year, options) => {
      await page.evaluate(args => window.drawChart(...args), [season,year,options]);
      await page.evaluate(async () => {
        await Promise.all([...document.images].map(img => img.decode()));
        await document.fonts.ready;
      });
    };
    const chart = page.locator('#pages .page:not(.is-hidden-chart-part)');
    const capture = async (name, index) => {
      const target = chart.nth(index);
      const sizing = await target.evaluate(el => {
        const size = parseFloat(el.style.getPropertyValue('--sheet-font-size'));
        const copy = el.cloneNode(true);
        copy.style.cssText = el.style.cssText + ';position:absolute;left:0;top:0;visibility:hidden';
        document.body.append(copy);
        const issues = [];
        for (const pt of [7, 8, 9, 10]) {
          copy.style.setProperty('--sheet-font-size', pt+'pt');
          for (const e of copy.querySelectorAll('tr, table, .page-header,.page-footer,.combined-chart-body')) e.style.height = '';
          const ink = [];
          for (const cell of copy.querySelectorAll('td, th, .chart-mornings')) {
            const box = cell.getBoundingClientRect();
            const walk = document.createTreeWalker(cell,NodeFilter.SHOW_TEXT);
            while(walk.nextNode()) {
              if(!walk.currentNode.textContent.trim())continue;
              const r = new Range();
              r.selectNodeContents(walk.currentNode);
              for (const rect of r.getClientRects()) {
                const dx = Math.max(box.left-rect.left, rect.right-box.right);
                const dy = Math.max(box.top-rect.top, rect.bottom-box.bottom);
                if(dx>1 || dy>1) ink.push([walk.currentNode.data,dx.toFixed(2),dy.toFixed(2)]);
              }
            }
          }
          issues.push([pt,copy.offsetHeight,ink.length,ink.slice(0,4)]);
        }
        copy.remove();
        return {size,issues};
      });
      console.log('Chart measurements',name,JSON.stringify(sizing));
      const size = await target.boundingBox();
      assert.ok(Math.abs(size.width - 1056) < 1 && Math.abs(size.height - 816) < 1, JSON.stringify(size));
      assert.ok(await page.locator('#page-overflow-warning').isHidden(), name + ' overflow');
      if (output) {
        await mkdir(join(output, 'shared-table'), {recursive:true});
        await target.screenshot({path: join(output, 'shared-table', name + '.png')});
        const pdf = await page.pdf({printBackground:true, preferCSSPageSize:true});
        assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length, await chart.count());
        await writeFile(join(output, 'shared-table', name + '.pdf'), pdf);
        // Temporary review export of the default fixture only.
        const jpeg = await target.screenshot({type:'jpeg', quality:86});
        const encoded = jpeg.toString('base64');
        for (let i=0;i<encoded.length;i+=3000) console.log('CHARTJPG',name,i,encoded.slice(i,i+3000));
      }
      assert.ok(sizing.size >= 7.5, name + ' sample too small at ' + sizing.size);
    };

    await draw('choref', 5787);
    await capture('winter', 1);
    assert.ok(await chart.locator('td[data-combined-col][rowspan]').count() > 0);
    assert.equal(await page.inputValue('#chart-pad-x'), '0.3');
    await page.click('#chart-pad-x-more');
    assert.equal(await page.inputValue('#chart-pad-x'), '0.35');
    await page.click('#chart-pad-x-original');
    assert.equal(await page.inputValue('#chart-pad-x'), '0.3');
    await draw('kayitz', 5787);
    await capture('summer', 0);
    assert.ok(await chart.locator('.no-schedule').count() > 0);
    await draw('choref', 5787, {fixture: 'legacy'});
    assert.deepEqual(await chart.evaluateAll(pages => pages.map(p => +p.dataset.pageIndex)), [0,2]);
    await draw('choref', 5785, {molad:true});
    assert.ok((await chart.locator('.combined-parsha').allTextContents()).some(s => s.includes('חנוכה בימות החול')));
    assert.ok(await chart.locator('.is-molad').count() > 0);
    await draw('choref', 5787, {split:true});
    assert.ok(await page.locator('#pages .page .combined-chart-table + .combined-chart-table').count() > 0);
    await draw('choref', 5787, {fixture:'overrides'});
    const spans = key => chart.locator('td[data-combined-col="' + key + '"]').evaluateAll(cells => cells.map(c => c.rowSpan));
    assert.deepEqual(await spans('B'), [3,2]);
    assert.deepEqual(await spans('C'), [2,1,2]);
    await page.click('#explain-times-toggle');
    await chart.locator('.chart-mornings bdi').first().click();
    const dialog = page.locator('dialog.time-explain-dialog');
    assert.ok(await dialog.isVisible());
    await dialog.locator('.calc-close').click();
    await chart.locator('td[data-combined-col="B"] .cell').first().press('Enter');
    const before = await dialog.locator('.calc-open-where').textContent();
    assert.equal(await dialog.locator('option').count(), 3);
    await dialog.locator('select').selectOption({index:2});
    assert.notEqual(await dialog.locator('.calc-open-where').textContent(), before);
    await dialog.locator('.calc-close').click();
    await page.click('#explain-times-toggle');
    await page.setViewportSize({width:360, height:800});
    await draw('choref',5787,{partIndex:1});
    assert.equal(await chart.count(),1);
    assert.ok(await page.locator('.chart-print-layout label').evaluateAll(labels =>
      labels.length >= 3 && labels.every(label => label.getBoundingClientRect().height >= 44
        && label.getBoundingClientRect().right <= innerWidth + 1)));
    const mobile = await page.pdf({printBackground:true, preferCSSPageSize:true});
    assert.equal((mobile.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length,1);
    await page.locator('label[for="chart-print-layout-separate"]').click();
    assert.equal(await chart.count(), 2);
    assert.equal(await chart.locator('.combined-weekday-cell').count(), 0);
    await page.locator('label[for="chart-print-layout-combined-letter"]').click();
    assert.equal(await chart.count(), 1);
    assert.deepEqual(errors, []);
  });
