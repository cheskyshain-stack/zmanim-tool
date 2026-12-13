// Public print choices use the same paper layouts without changing announced schedules.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict'), { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../dist');
const output = process.env.PUBLIC_CHART_PRINT_OUTPUT || fs.mkdtempSync('/tmp/public-chart-print-');
fs.mkdirSync(output, { recursive: true });
const server = http.createServer((req, res) => {
  let file = path.resolve(root, '.' + decodeURIComponent(req.url.split('?')[0]));
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.setHeader('Content-Type', ({ '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.png':'image/png', '.jpg':'image/jpeg', '.woff2':'font/woff2' })[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});
const inspectPdf = String.raw`
import sys,json,re,fitz
doc=fitz.open(sys.argv[1]); expected=json.loads(sys.argv[2]); layout=sys.argv[3]; shared=sys.argv[4]=='shared'; title=sys.argv[5]
assert len(doc)==(1 if layout=='stacked' else 2),'Only the requested chart pair prints'
assert doc.metadata['title']==title,'The selected dates and Hebrew year name the PDF'
for i,page in enumerate(doc):
 assert tuple(page.rect)==((0,0,612,792) if layout=='stacked' else (0,0,792,612)),'Paper orientation and dimensions'
 for half in range(2) if layout=='stacked' else [i]:
  text=page.get_text(clip=fitz.Rect(0,half*396,612,(half+1)*396)) if layout=='stacked' else page.get_text()
  clocks=sorted(re.findall(r'\b\d{1,2}:\d{2}\b',text,re.ASCII))
  assert clocks==expected[half]['times'],('Every original time in its own chart',i,half,len(clocks),len(expected[half]['times']))
  assert ('Bais Medrash' in text)==(not shared or layout!='stacked' or half==1),'Footer placement'
 assert 'Print chart' not in page.get_text() and 'This week' not in page.get_text(),'Controls and screen decoration stay off paper'
 for word in page.get_text('words'):
  x0,y0,x1,y1=word[:4]
  assert min(x0,y0,page.rect.width-x1,page.rect.height-y1)>8,('No clipping',word)
print(json.dumps({'pages':len(doc),'allTimes':True,'correctTitle':True}))
`;
const settle = page => page.evaluate(async () => {
  await document.fonts.ready;
  await Promise.all([...document.images].map(image => image.decode().catch(() => {})));
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
});

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath:'/usr/bin/chromium' });
  const errors = [], checks = [];
  try {
    const adminContext=await browser.newContext({viewport:{width:1440,height:1100}});
    await adminContext.addInitScript(()=>{localStorage.setItem('zmanim-nocount','1');localStorage.setItem('zmanim-admin-unlock',JSON.stringify({at:Date.parse('2026-12-11T18:00:00Z')}));});
    await adminContext.route('**/*',r=>r.request().url().startsWith(origin+'/')||r.request().url().startsWith('data:')?r.continue():r.abort());
    const admin=await adminContext.newPage();await admin.clock.setFixedTime(new Date('2026-12-11T18:00:00Z'));await admin.goto(origin+'/admin/#saved');
    const adminId=await admin.evaluate(async()=>{
      const {buildAutomaticCharts}=await import('/js/publish.js'),{loadTables}=await import('/js/data-loader.js');
      const state=buildAutomaticCharts(await(await fetch('/data/published.json')).json(),await loadTables(),new Date('2026-12-11T18:00:00Z'));
      const shabbos=state.sheets.find(s=>s.id==='auto-choref-5787'),weekday=state.sheets.find(s=>s.linkedSheetId===shabbos.id);
      state.sheets=[shabbos,weekday];state.settings.showMolad=true;state.settings.moladFormat='compact';
      localStorage.setItem('zmanim-app-state-v1',JSON.stringify(state));return shabbos.id;
    });
    await admin.reload();await admin.locator('.saved-list tr[data-id="'+adminId+'"] .open-btn').click();await settle(admin);
    const adminFonts={};
    for(const layout of ['separate','stacked']){
      await admin.locator('label[for=chart-print-layout-'+layout+']').click();
      if(layout==='stacked')await admin.locator('label[for=chart-letterhead-shared]').click();
      await settle(admin);adminFonts[layout]=await admin.locator('#pages .page').evaluateAll(ps=>ps.map(p=>parseFloat(getComputedStyle(p).getPropertyValue('--sheet-font-size'))));
      assert(adminFonts[layout].every(font=>Math.abs(font-adminFonts[layout][0])<.01),'Admin uses one size for the season');
    }
    await adminContext.close();
    for (const width of [375, 1440]) {
      const context = await browser.newContext({ viewport:{width, height:950}, isMobile:width===375, hasTouch:width===375 });
      await context.addInitScript(() => localStorage.setItem('zmanim-nocount', '1'));
      await context.route('**/*', route => route.request().url().startsWith(origin + '/') || route.request().url().startsWith('data:') ? route.continue() : route.abort());
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      await page.clock.setFixedTime(new Date('2026-12-11T18:00:00Z'));
      await page.goto(origin + '/chart/'); await page.locator('[data-chart-previous] .page').first().waitFor(); await settle(page);
      const tabTitle = await page.title();
      await page.evaluate(() => { window.printRequests = []; window.print = () => {
        dispatchEvent(new Event('beforeprint'));
        printRequests.push({ title:document.title, copiedSheets:document.querySelectorAll('.combined-chart-print-frame').length });
      }; });
      const sources = () => page.locator('.chart-spread').evaluateAll(spreads => spreads.map(spread => [...spread.querySelectorAll('.pages .page')].map(p => ({
        times:(p.innerText.match(/\b\d{1,2}:\d{2}\b/g) || []).sort(), underlines:p.querySelectorAll('u').length,
        cells:[...p.querySelectorAll('td')].map(td => td.textContent), dates:[...p.querySelectorAll('tr[data-week-serial]')].map(tr => tr.dataset.weekSerial),
      }))));
      const initial = await sources();
      await page.locator('#print-btn').click();
      assert.equal(await page.locator('.chart-print-dialog[open]').count(), 1);
      assert.equal(await page.evaluate(() => printRequests.length), 0, 'Choosing a layout does not start native print');
      assert(await page.locator('#public-chart-layout-separate').isChecked());
      assert.equal(await page.locator('[data-print-letterhead], [name=public-chart-letterhead]').count(), 0, 'Only one layout choice');
      assert.equal(await page.locator('.chart-print-dialog .page-header').count(), 2);
      await page.locator('label[for=public-chart-layout-stacked]').click();
      assert.equal(await page.locator('.chart-print-dialog .page-header').count(), 1, 'Preview changes immediately to a shared header');
      assert.equal(await page.locator('.chart-print-dialog .page-footer').count(), 1);
      await page.locator('[data-print-cancel]').click();
      assert.deepEqual(await sources(), initial, 'Cancel leaves the chart alone');
      assert.equal(await page.evaluate(() => localStorage.getItem('zmanim-public-chart-print')), null);
      assert.equal(await page.evaluate(() => document.activeElement.id), 'print-btn');
      await page.locator('#print-btn').click(); await page.keyboard.press('Escape');
      await page.locator('.chart-print-dialog').waitFor({state:'detached'});
      await page.locator('#print-btn').click(); await page.mouse.click(2, 2);
      await page.locator('.chart-print-dialog').waitFor({state:'detached'});
      assert.equal(await page.evaluate(() => printRequests.length), 0);
      await page.getByRole('switch', {name:'Show short Molad'}).click(); await settle(page);
      const original = await sources();
      assert(await page.locator('.is-molad').count() > 0);
      for (const previous of [false, true]) for (const [layout, letterhead] of [['separate','each'], ['stacked','shared']]) {
        const id = previous ? 'chart-previous-print' : 'print-btn';
        const beforePrint = await page.evaluate(() => printRequests.length);
        await page.locator('#' + id).click();
        await page.locator('label[for=public-chart-layout-' + layout + ']').click();
        const preview=await page.locator('.chart-print-dialog .pages .page').evaluateAll(pages=>pages.map(p=>({times:(p.innerText.match(/\b\d{1,2}:\d{2}\b/g)||[]).sort(),underlines:p.querySelectorAll('u').length,cells:[...p.querySelectorAll('td')].map(td=>td.textContent),dates:[...p.querySelectorAll('tr[data-week-serial]')].map(tr=>tr.dataset.weekSerial)})));
        assert.deepEqual(preview,original[previous?1:0],'Live preview uses the exact selected announced cells and Molad');
        const previewFonts=await page.locator('.chart-print-dialog .pages .page').evaluateAll(ps=>ps.map(p=>parseFloat(getComputedStyle(p).getPropertyValue('--sheet-font-size'))));
        assert(previewFonts.every(font=>Math.abs(font-adminFonts[layout][0])<.01),'Preview matches admin season typography: '+JSON.stringify({previewFonts,admin:adminFonts[layout]}));
        assert.equal(await page.locator('.chart-print-dialog .page-header').count(),layout==='stacked'?1:2);
        assert.equal(await page.locator('.chart-print-dialog .page-footer').count(),layout==='stacked'?1:2);
        if(layout==='stacked')assert(await page.locator('.chart-print-dialog .chart-stacked-sheet').evaluate(frame=>frame.scrollHeight<=frame.clientHeight+1),'The preview keeps both halves inside the same physical sheet');
        assert(await page.locator('[data-print-confirm]').evaluate(n=>{const r=n.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;}),'Print action stays visible beside the scrolling preview');
        if (!previous && layout === 'stacked' && letterhead === 'shared') await page.locator('.chart-print-dialog').screenshot({path:path.join(output, width + '-options.png')});
        await page.locator('[data-print-confirm]').click(); await settle(page);
        assert.equal(await page.locator('.chart-print-dialog').count(), 0);
        assert.deepEqual(await sources(), original, 'Announced cells, room marks, dates and Molad stay unchanged');
        const publicFonts=await page.locator('.chart-spread .pages .page').evaluateAll(ps=>ps.map(p=>parseFloat(getComputedStyle(p).getPropertyValue('--sheet-font-size'))));
        assert(publicFonts.every(font=>Math.abs(font-adminFonts[layout][0])<.01),'Current and previous charts keep admin spacing');
        assert.equal(await page.locator('.chart-fit-reference').count(),2,'Only the two active measuring jobs remain after closing preview');
        const requests = await page.evaluate(() => printRequests);
        assert.equal(requests.length, beforePrint + 1);
        assert.equal(requests.at(-1).copiedSheets, layout === 'stacked' ? 1 : 0, 'Android print copy contains only the chosen pair');
        assert(await page.evaluate(expected=>document.documentElement.scrollWidth<=expected+1&&innerWidth===expected,width),'Prepared print copy does not enlarge the screen');
        if(layout==='stacked')assert.equal(await page.locator('#combined-chart-print-run').isVisible(),false,'The native print copy is hidden on screen');
        assert.match(requests.at(-1).title, /^Zmanim .*2026.*תשפ״ז$/);
        const scope = page.locator(previous ? '[data-chart-previous]' : '[data-chart-current]');
        assert.equal(await scope.locator('.page-header').count(), layout === 'stacked' && letterhead === 'shared' ? 1 : 2);
        assert.equal(await scope.locator('.page-footer').count(), layout === 'stacked' && letterhead === 'shared' ? 1 : 2);
        const file = path.join(output, [width, previous ? 'previous' : 'current', layout, letterhead].join('-') + '.pdf');
        await page.pdf({path:file, preferCSSPageSize:true, printBackground:true});
        const pdf = JSON.parse(execFileSync('python', ['-c', inspectPdf, file, JSON.stringify(original[previous ? 1 : 0]), layout, letterhead, requests.at(-1).title], {encoding:'utf8'}));
        const margins = JSON.parse(execFileSync('python', [path.join(__dirname, 'chart-print-margins.py'), file], {encoding:'utf8'}));
        await settle(page);
        assert.equal(await page.title(), tabTitle);
        if(layout==='stacked')assert.equal(await page.locator('#combined-chart-print-run').isVisible(),false,'The print copy stays hidden after returning');
        assert(await scope.locator('.pages-fit').evaluate(fit => {
          const box=fit.getBoundingClientRect(),pages=[...fit.querySelector('.pages').children];
          const first=pages[0].getBoundingClientRect(),last=pages.at(-1).getBoundingClientRect();
          return first.left>=box.left-1&&first.right<=box.right+1&&last.bottom<=box.bottom+1&&box.bottom-last.bottom<40;
        }), 'Screen preview returns to its fitted size after native print');
        if (!previous && layout === 'stacked' && letterhead === 'shared') await scope.locator('.pages-fit').screenshot({path:path.join(output, width + '-paired.png')});
        checks.push({width, previous, layout, letterhead, pdf, margins});
      }
      await page.reload(); await settle(page);
      assert.equal(await page.locator('.pages > .chart-stacked-sheet').count(), 2, 'The accepted layout survives reload');
      await page.locator('#print-btn').click();
      assert(await page.locator('#public-chart-layout-stacked').isChecked());
      assert.equal(await page.locator('[name=public-chart-letterhead]').count(),0);
      for (const small of [320,393,768]) {
        await page.setViewportSize({width:small, height:950}); await settle(page);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        assert(await page.locator('.chart-print-dialog').evaluate(d => d.scrollWidth <= d.clientWidth + 1), 'Dialog controls fit at ' + small);
      }
      await page.locator('[data-print-cancel]').click();
      await page.evaluate(async () => {
        const {renderChartBrowser}=await import('/js/ui/chart-view.js'),{buildAutomaticCharts}=await import('/js/publish.js'),{loadTables}=await import('/js/data-loader.js');
        const state=buildAutomaticCharts(await(await fetch('/data/published.json')).json(),await loadTables(),new Date('2026-12-11T18:00:00Z')), before=JSON.stringify(state.settings), host=document.createElement('section');
        document.querySelector('main').append(host); const cleanup=renderChartBrowser(host,state,{swipe:false});
        if (host.querySelector('.chart-stacked-sheet,.chart-print-dialog')) throw Error('Admin chart browser inherited the congregation preference');
        if (JSON.stringify(state.settings)!==before) throw Error('Shared print mutated the published settings');
        cleanup();host.remove();
        const {publicChartPrintChoice,rememberPublicChartPrint}=await import('/js/ui/chart-print-options.js');
        const get=Storage.prototype.getItem,set=Storage.prototype.setItem;
        try {
          Storage.prototype.getItem=function(key){if(key==='zmanim-public-chart-print')throw Error('blocked');return get.call(this,key);};
          Storage.prototype.setItem=function(key,value){if(key==='zmanim-public-chart-print')throw Error('blocked');return set.call(this,key,value);};
          rememberPublicChartPrint({layout:'stacked'});
          if(JSON.stringify(publicChartPrintChoice())!==JSON.stringify({layout:'stacked'}))throw Error('Blocked storage lost the in-memory preference');
        } finally {Storage.prototype.getItem=get;Storage.prototype.setItem=set;}
      });
      await page.locator('.luach-back').click();
      await page.waitForURL('**/week/');
      assert.equal(await page.locator('.chart-fit-reference').count(),0,'Leaving charts removes the measuring jobs');
      await context.close();
    }
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(output, 'checks.json'), JSON.stringify({checks,errors,adminFonts}, null, 2));
    console.log('PASS public One page / Two pages toggle, live previews, one header/footer per sheet, exact current/previous contents and names, Molad, dismissal, persistence and responsive controls. ' + output);
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
