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
test('Legal shared table keeps individual weeks and the weekday Shacharis panel',
  {skip: !process.env.CHROME_BIN}, async t => {
    const { chromium } = await import('playwright');
    const browser = await chromium.launch({executablePath: process.env.CHROME_BIN});
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: {width: 1600, height: 1100}, deviceScaleFactor: 1.5 });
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
        sh.style.chartPrintLayout = wd.style.chartPrintLayout = fixture === 'legacy' ? 'combined-letter' : 'combined-legal';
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
          if (chart.querySelector('tbody [rowspan]')) throw Error('Weeks must stay separate');
          for (const key of ['B', 'C', 'E']) {
            const cells = chart.querySelectorAll('td[data-combined-col="' + key + '"]');
            if (cells.length !== counts[chart.dataset.pageIndex]) throw Error('Weekday column covers the wrong weeks');
            if (key !== 'E') for (const td of cells) {
              if (td.querySelector('.cell')?.dataset.serial !== td.closest('tr').dataset.weekSerial) {
                throw Error('Weekday time on the wrong row');
              }
            }
          }
          const panels = chart.querySelectorAll('.combined-morning-panel .shacharis-panel-in[data-time-explain]');
          if (panels.length !== Number(counts[chart.dataset.pageIndex] > 0)) throw Error('Missing or duplicate Shacharis panel');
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
    const checkLegal = (pdf, count) => {
      const source = pdf.toString('latin1');
      assert.equal((source.match(/\/Type\s*\/Page\b/g) || []).length, count);
      const boxes = [...source.matchAll(/\/MediaBox\s*\[([^\]]+)\]/g)];
      assert.equal(boxes.length, count);
      for (const [, box] of boxes) assert.deepEqual(box.trim().split(/\s+/).map(Number), [0, 0, 1008, 612]);
    };
    const emit = (name,bytes) => {
      const code = bytes.toString('base64');
      for (let at = 0; at < code.length; at += 4800) console.log('LEGALOUTPUT ' + name + ' ' + at + ' ' + code.slice(at, at+4800));
      console.log('LEGALSIZE',name,bytes.length,code.length);
    };
    const capture = async (name, index) => {
      const target = chart.nth(index);
      if (name==='spring') {
        const weeks = await target.locator('td .cell[data-col="L"]').evaluateAll(cells=>cells.map(el=>[el.innerText, el.querySelectorAll('.combined-time-line').length]));
        console.log('LEGALFRIDAY',JSON.stringify(weeks));
      }
      const points = await target.evaluate(el => parseFloat(el.style.getPropertyValue('--sheet-font-size')));
      console.log('LEGALMEASURE', name, points, await chart.evaluateAll(pages=>JSON.stringify(pages.map(el=>[el.dataset.pageIndex,el.style.getPropertyValue('--sheet-font-size'),el.querySelectorAll('tbody tr').length]))));
      await target.evaluate(el=>{(window.samplePages ||= []).push(el.cloneNode(true))});
      emit(name+'.jpg',await target.screenshot({type:'jpeg',quality:87}));
      if (name==='summer') {
        await page.evaluate(()=>{window.previousPages = [...document.querySelector('#pages').children];document.querySelector('#pages').replaceChildren(...window.samplePages);});
        const proof = await page.pdf({printBackground:true,preferCSSPageSize:true});
        console.log('LEGALPDF',proof.length,proof.toString('latin1').match(/\/MediaBox\s*\[([^\]]+)\]/g));
        if(proof.length<550000)emit('Shared-Legal.pdf',proof);
        await page.evaluate(()=>{document.querySelector('#pages').replaceChildren(...window.previousPages)});
      }
      const size = await target.boundingBox();
      console.log('LEGALLIMITS',name,await target.evaluate(el=>{
        const stats = [];
        for (const td of el.querySelectorAll('tbody td:not(.no-schedule),thead th,.combined-morning-panel')) {
          const box=td.getBoundingClientRect();
          const tr=document.createTreeWalker(td,NodeFilter.SHOW_TEXT);
          let margin=Infinity;
          while(tr.nextNode()) {
            if (!tr.currentNode.data.trim()) continue;
            const r=document.createRange();r.selectNodeContents(tr.currentNode);
            for(const {left,right,width} of r.getClientRects()) if(width) margin=Math.min(margin,left-box.left,box.right-right);
          }
          if (margin < 6) stats.push([+margin.toFixed(1),td.textContent.trim().slice(0,35)]);
        }
        return JSON.stringify(stats.sort(([a],[b])=>a-b).slice(0,6))
      }));
      console.log('LEGALBOX',name,JSON.stringify(size));
      console.log('LEGALOVER',name,await page.locator('#page-overflow-warning').textContent());
      if (output) {
        await mkdir(join(output, 'shared-table'), {recursive:true});
        await target.screenshot({path: join(output, 'shared-table', name + '.png')});
        const pdf = await page.pdf({printBackground:true, preferCSSPageSize:true});
        console.log('LEGALPAGES',name,await chart.count(),pdf.toString('latin1').match(/\/MediaBox\s*\[([^\]]+)\]/g));
        await writeFile(join(output, 'shared-table', name + '.pdf'), pdf);
      }
    };

    await draw('choref', 5787);
    await capture('winter', 1);
    await capture('spring',2);
    assert.equal(await chart.nth(1).locator('td[data-combined-col="B"]').count(), 9);
    assert.equal(await chart.nth(1).locator('td[data-combined-col="C"]').count(), 9);
    console.log('LEGALBIG',await chart.nth(1).locator('.combined-morning-panel .sh-row.is-big').count());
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
    console.log('LEGALSPECIAL',await chart.evaluateAll(pages=>JSON.stringify(pages.map(el=>[el.dataset.pageIndex,el.style.getPropertyValue('--sheet-font-size'),el.querySelectorAll('tbody tr').length]))));
    assert.ok((await chart.locator('.combined-parsha').allTextContents()).some(s => s.includes('חנוכה בימות החול')));
    assert.ok(await chart.locator('.is-molad').count() > 0);
    assert.ok(await chart.locator('.combined-morning-panel .chanukah-highlight').count() > 0);
    await draw('choref', 5787, {split:true});
    console.log('LEGALSPLIT',await chart.evaluateAll(pages=>JSON.stringify(pages.map(el=>[el.dataset.pageIndex,el.style.getPropertyValue('--sheet-font-size'),el.querySelectorAll('tbody tr').length]))));
    const splitPage = chart.filter({has:page.locator('.combined-chart-table + .combined-chart-table')}).first();
    assert.equal(await splitPage.locator('.combined-morning-panel').count(), 1);
    assert.equal(await splitPage.locator('.morning-continuation').count(), 1);
    await draw('choref', 5787, {fixture:'overrides'});
    const times = key => chart.locator('td[data-combined-col="' + key + '"] .cell');
    assert.deepEqual(await times('B').evaluateAll(cells => cells.map(c => c.innerHTML)),
      ['<u>8:10</u>', '<u>8:10</u>', '<u>8:10</u>', '8:10', '8:10']);
    assert.deepEqual(await times('C').allTextContents(), ['1:00*','1:00*','1:00**','1:00*','1:00*']);
    await page.click('#explain-times-toggle');
    await chart.locator('.combined-morning-panel .sh-time').first().click();
    const dialog = page.locator('dialog.time-explain-dialog');
    assert.ok(await dialog.isVisible());
    await dialog.locator('.calc-close').click();
    await chart.locator('td[data-combined-col="B"] .cell').first().press('Enter');
    const before = await dialog.locator('.calc-open-where').textContent();
    assert.equal(await dialog.locator('select').count(), 0);
    await dialog.locator('.calc-close').click();
    await times('B').nth(2).press('Enter');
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
    checkLegal(mobile, 1);
    await page.locator('label[for="chart-print-layout-separate"]').click();
    assert.equal(await chart.count(), 2);
    assert.equal(await chart.locator('.combined-weekday-cell').count(), 0);
    assert.match(await page.locator('#print-page-size').textContent(), /letter landscape/);
    await page.locator('label[for="chart-print-layout-combined-legal"]').click();
    assert.equal(await chart.count(), 1);
    assert.match(await page.locator('#print-page-size').textContent(), /14in 8.5in/);
    assert.deepEqual(errors, []);
  });
