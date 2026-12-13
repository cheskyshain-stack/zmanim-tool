// Both public print layouts warm before use and survive repeated choices without rebuilding.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../dist');
const output = process.env.CHART_PRELOAD_OUTPUT || fs.mkdtempSync('/tmp/chart-preload-');
fs.mkdirSync(output, { recursive:true });
const server = http.createServer((req, res) => {
  let file = path.resolve(root, '.' + decodeURIComponent(req.url.split('?')[0]));
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.setHeader('Content-Type', ({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'})[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});
const settle = page => page.evaluate(async () => {
  await document.fonts.ready;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
});
const warmed = async page => {
  try { await page.waitForFunction(() => ['11in','8.5in'].every(width =>
    chartPreparations.some(job => job.width === width && (!requireChartWebfont || job.fontReady)))); }
  catch (error) { throw new Error(error.message+' '+JSON.stringify(await page.evaluate(()=>chartPreparations))); }
};
const cells = pages => pages.map(page => [...page.querySelectorAll('td')].map(cell => cell.textContent));

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({executablePath:'/usr/bin/chromium'}), checks = [], errors = [];
  try {
    for (const width of [393,1440]) {
      let releaseFonts;
      const fonts = new Promise(resolve => { releaseFonts = resolve; });
      if (width === 1440) releaseFonts();
      const context = await browser.newContext({viewport:{width,height:950},isMobile:width===393,hasTouch:width===393,serviceWorkers:'block'});
      await context.addInitScript(fallback => {
        localStorage.setItem('zmanim-nocount','1');
        if (fallback) { window.requestIdleCallback = undefined; window.cancelIdleCallback = undefined; }
        window.chartPreparations = [];
        window.requireChartWebfont = !fallback;
        window.chartFontLoads = [];
        document.fonts.addEventListener('loading',()=>chartFontLoads.push([...document.fonts].filter(font=>font.status==='loading').map(font=>font.family)));
        document.addEventListener('DOMContentLoaded', () => {
          new MutationObserver(records => {
            for (const record of records) for (const node of record.addedNodes) {
              if (node.nodeType === 1 && node.matches('.chart-fit-reference')) {
                chartPreparations.push({width:node.style.width,fonts:document.fonts.status,fontReady:document.fonts.check('10px "Frank Ruhl Libre"'),private:node.inert&&node.classList.contains('no-print')&&!node.closest('.pages')});
              }
            }
          }).observe(document.body,{childList:true});
        });
      },width===1440);
      await context.route('**/*', async route => {
        const url = route.request().url();
        if (!url.startsWith(origin+'/') && !url.startsWith('data:')) return route.abort();
        if (width === 393 && new URL(url).pathname === '/data/published.json') {
          const fixture = JSON.parse(fs.readFileSync(path.join(root,'data/published.json'),'utf8'));
          // Require the real webfont even on a test machine with Times New Roman installed.
          fixture.settings.sheetStyle.fontFamily = 'Frank Ruhl Libre';
          return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(fixture)});
        }
        if (url.includes('.woff2')) await fonts;
        return route.continue();
      });
      const page = await context.newPage(), requests = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('request', request => requests.push(request.url()));
      try {
        await page.clock.setFixedTime(new Date('2026-12-11T18:00:00Z'));
        await page.goto(origin+'/chart/',{waitUntil:'domcontentloaded'});
        await page.locator('[data-chart-current] .page').first().waitFor();
        if (width === 393) {
          assert.equal(await page.evaluate(() => document.fonts.status),'loading');
          assert.equal(await page.evaluate(() => document.fonts.check('10px "Frank Ruhl Libre"')),false);
          await page.locator('#print-btn').click();
          await page.locator('label[for=public-chart-layout-stacked]').click();
          assert.equal(await page.locator('.chart-print-dialog .page-header').count(),1,'Early use works before fonts finish');
          releaseFonts(); await settle(page); await warmed(page);
          assert(await page.evaluate(() => document.fonts.check('10px "Frank Ruhl Libre"')),'The delayed real font is available');
          await page.locator('[data-print-cancel]').click();
        } else { await settle(page); await warmed(page); }
        await settle(page);
        assert.equal(await page.locator('.chart-fit-reference').count(),0,'Measuring jobs are removed after preparation');
        assert(await page.evaluate(() => chartPreparations.every(job=>job.private)),'Preparation stays outside printable content');
        const original = await page.locator('[data-chart-current] .pages .page').evaluateAll(cells);
        const originalTimes = await page.locator('[data-chart-current] .pages .page').evaluateAll(pages =>
          pages.flatMap(page => page.innerText.match(/\b\d{1,2}:\d{2}\b/g) || []).sort());
        const stored = await page.evaluate(() => localStorage.getItem('zmanim-public-chart-print'));
        const readyCount = await page.evaluate(() => chartPreparations.length), readyRequests = requests.length;
        await page.locator('#print-btn').click();
        const timings = [];
        for (const layout of ['stacked','separate','stacked','separate','stacked','separate']) {
          timings.push(await page.evaluate(layout => {
            const start = performance.now();
            document.querySelector('label[for=public-chart-layout-'+layout+']').click();
            return {layout,milliseconds:performance.now()-start};
          },layout));
          await settle(page);
          assert.deepEqual(await page.locator('.chart-print-dialog .pages .page').evaluateAll(cells),original);
          assert.equal(await page.locator('.chart-print-dialog .page-header').count(),layout==='stacked'?1:2);
          assert.equal(await page.locator('.chart-print-dialog .page-footer').count(),layout==='stacked'?1:2);
        }
        assert.equal(await page.evaluate(()=>chartPreparations.length),readyCount,'Switches never rebuild or refit the season');
        assert.equal(requests.length,readyRequests,'Switches require no downloads');
        await page.setViewportSize({width:width===393?375:768,height:800}); await settle(page);
        assert.equal(await page.evaluate(()=>chartPreparations.length),readyCount,'Resizing reuses paper fitting: '+JSON.stringify(await page.evaluate(()=>({jobs:chartPreparations,fonts:chartFontLoads}))));
        await page.locator('[data-print-cancel]').click();
        assert.equal(await page.evaluate(()=>localStorage.getItem('zmanim-public-chart-print')),stored);
        assert.deepEqual(await page.locator('[data-chart-current] .pages .page').evaluateAll(cells),original);
        await page.locator('#print-btn').click();
        await page.locator('label[for=public-chart-layout-stacked]').click();
        await page.evaluate(()=>{window.print=()=>dispatchEvent(new Event('beforeprint'));});
        await page.locator('[data-print-confirm]').click(); await settle(page);
        assert.equal(await page.evaluate(()=>chartPreparations.length),readyCount,'Applying a warmed layout reuses it on the main page');
        assert.equal(await page.locator('[data-chart-current] .chart-stacked-sheet').count(),1);
        assert.equal(await page.locator('.combined-chart-print-frame').count(),1);
        assert(await page.locator('#combined-chart-print-run').isHidden());
        const file = path.join(output,width+'-prepared.pdf');
        await page.pdf({path:file,preferCSSPageSize:true,printBackground:true});
        execFileSync('python',[path.join(__dirname,'chart-print-margins.py'),file],{encoding:'utf8'});
        execFileSync('python',['-c',String.raw`
import sys,json,re,fitz
doc=fitz.open(sys.argv[1]);assert len(doc)==1 and tuple(doc[0].rect)==(0,0,612,792)
expected=json.loads(sys.argv[2])
actual=sorted(re.findall(r'\b\d{1,2}:\d{2}\b',doc[0].get_text(),re.ASCII))
assert actual==expected,'Every time survives font loading and prepared native print'
`,file,JSON.stringify(originalTimes)],{encoding:'utf8'});
        await settle(page);
        await page.locator('#chart-previous-print').click();
        await page.locator('label[for=public-chart-layout-separate]').click(); await settle(page);
        assert.equal(await page.evaluate(()=>chartPreparations.length),readyCount,'The earlier pair reuses the same fitted season');
        await page.locator('[data-print-cancel]').click();
        await page.evaluate(()=>{chartPreparations.length=0;});
        await page.getByRole('switch',{name:'Show short Molad'}).click(); await settle(page); await warmed(page);
        assert(await page.locator('[data-chart-current] .is-molad').count()>0,'A changed Molad choice prepares fresh contents');
        await page.locator('#print-btn').click();
        await page.locator('label[for=public-chart-layout-separate]').click();
        assert(await page.locator('.chart-print-dialog .is-molad').count()>0,'Prepared previews use the current Molad choice');
        await page.locator('[data-print-cancel]').click();
        const moladBuilds = await page.evaluate(()=>chartPreparations.length);
        await page.getByRole('switch',{name:'Show short Molad'}).click(); await settle(page);
        assert.equal(await page.locator('[data-chart-current] .is-molad').count(),0);
        assert.equal(await page.evaluate(()=>chartPreparations.length),moladBuilds,'Returning to an earlier Molad choice reuses its layouts');
        await page.locator('.luach-back').click(); await page.waitForURL('**/week/');
        await page.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>setTimeout(resolve,100));});
        assert.equal(await page.locator('.chart-fit-reference').count(),0);
        assert.equal(await page.evaluate(()=>chartPreparations.length),moladBuilds,'Leaving the page cancels warm-up work');
        checks.push({width,slowFonts:width===393,idleFallback:width===1440,readyBuilds:readyCount,cachedSwitches:timings,extraBuilds:0,extraDownloads:0});
      } finally { releaseFonts(); await context.close(); }
    }
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(output,'checks.json'),JSON.stringify({checks,errors},null,2));
    console.log('PASS both public layouts preload, switches and print reuse fitted pages, slow fonts refresh correctly, Molad choices stay distinct, no downloads or leaked jobs. '+output);
  } finally { await browser.close(); await new Promise(resolve=>server.close(resolve)); }
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
