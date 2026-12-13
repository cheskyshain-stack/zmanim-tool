// Admin paired charts fill portrait Letter without changing their saved schedules.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'../dist'),out=process.env.STACKED_CHART_OUTPUT||fs.mkdtempSync('/tmp/stacked-chart-');fs.mkdirSync(out,{recursive:true});
const server=http.createServer((req,res)=>{let file=path.resolve(root,'.'+decodeURIComponent(req.url.split('?')[0]));if(file!==root&&!file.startsWith(root+path.sep))return res.writeHead(403).end();if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return res.writeHead(404).end();res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));});
const inspectPdf=String.raw`
import sys,json,re,fitz
expected=json.loads(sys.argv[2]);doc=fitz.open(sys.argv[1]);assert len(doc)*2==len(expected),'One physical sheet per pair'
for i,page in enumerate(doc):
 assert tuple(page.rect)==(0,0,612,792),'Portrait Letter'
 for half in [0,1]:
  text=page.get_text(clip=fitz.Rect(0,half*396,612,(half+1)*396))
  clocks=sorted(re.findall(r'\b\d{1,2}:\d{2}\b',text,re.ASCII))
  assert clocks==expected[i*2+half]['times'],('A time missing from its original half',i,half,len(clocks),len(expected[i*2+half]['times']))
  assert 'Bais Medrash' in text,'Keep each chart footer'
 for word in page.get_text('words'):
  x0,y0,x1,y1=word[:4]
  assert min(x0,y0,612-x1,792-y1)>8,('Keep text inside paper margins',word)
print(json.dumps({'pages':len(doc),'everyPrintedTime':True,'bothFooters':True}))
`;
const settle=page=>page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium'}),checks=[],errors=[];try{
for(const width of [375,1440])for(const fixture of [
 {year:5787,season:'choref',count:3,molad:'off'},
 {year:5785,season:'choref',count:2,molad:'yiddish',dst:true},
 {year:5787,season:'kayitz',count:2,molad:'compact'},
 {year:5787,season:'choref',count:1,molad:'compact'},
]){
 const context=await browser.newContext({viewport:{width,height:1100}});await context.addInitScript(()=>{localStorage.setItem('zmanim-nocount','1');localStorage.setItem('zmanim-admin-unlock',JSON.stringify({at:Date.parse('2026-12-13T18:00:00Z')}));});await context.route('**/*',r=>r.request().url().startsWith(origin+'/')||r.request().url().startsWith('data:')?r.continue():r.abort());const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.clock.setFixedTime(new Date('2026-12-13T18:00:00Z'));await page.goto(origin+'/admin/#saved');
 const id=await page.evaluate(async f=>{const {buildAutomaticCharts}=await import('/js/publish.js'),{loadTables}=await import('/js/data-loader.js'),{defaultPageSizes,alignPageSizesTo}=await import('/js/pagination.js');const s=buildAutomaticCharts(await(await fetch('/data/published.json')).json(),await loadTables(),new Date('2026-12-13T18:00:00Z')),a=s.sheets.find(p=>p.id==='auto-'+f.season+'-'+f.year),b=s.sheets.find(p=>p.linkedSheetId===a.id);s.sheets=[a,b];s.settings.showMolad=f.molad!=='off';s.settings.moladFormat=f.molad==='yiddish'?'yiddish':'compact';a.pageSizes=defaultPageSizes(a.weeks.length,f.count,f.season);b.pageSizes=alignPageSizesTo(a.weeks,a.pageSizes,b.weeks);a.style={...a.style,paddingY:.25,paddingX:.4,splitSpringDst:!!f.dst};b.style={...b.style,paddingY:.25,paddingX:.4};a.columnWidths={};b.columnWidths={};a.overrides[a.weeks[0].serial]={C:'<u>1:27</u>'};localStorage.setItem('zmanim-app-state-v1',JSON.stringify(s));return a.id;},fixture);
 await page.reload();const open=()=>page.locator('.saved-list tr[data-id="'+id+'"] .open-btn').click();await open();await settle(page);
 const content=()=>page.locator('#pages .page').evaluateAll(ps=>ps.map(p=>({times:(p.innerText.match(/\b\d{1,2}:\d{2}\b/g)||[]).sort(),underlines:p.querySelectorAll('u').length,dates:[...p.querySelectorAll('tr[data-week-serial]')].map(r=>r.dataset.weekSerial)})));
 const before=await content(),raw=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('zmanim-app-state-v1'))),saved=await raw();assert.equal(await page.locator('#chart-print-layout').inputValue(),'separate');
 await page.locator('#chart-print-layout').focus();const top=(await page.locator('#chart-print-layout').boundingBox()).y;await page.locator('#chart-print-layout').selectOption('stacked');await settle(page);assert.equal(await page.locator('#pages > .chart-stacked-sheet').count(),fixture.count);assert.equal(await page.evaluate(()=>document.activeElement.id),'chart-print-layout');assert(Math.abs((await page.locator('#chart-print-layout').boundingBox()).y-top)<1);assert.deepEqual(await content(),before,'Same dates, times and underlines');assert.equal(await page.locator('#chart-pad-x').inputValue(),'0.15');assert.equal(await page.locator('#chart-pad-y').inputValue(),'0.15');assert(await page.locator('#page-overflow-warning').isHidden(),'The paired job fits');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Phone controls and preview fit');
 const label=[width,fixture.year,fixture.season,fixture.count,fixture.molad].join('-');await page.emulateMedia({media:'print'});await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
 const geometry=await page.locator('.combined-chart-print-run .page').evaluateAll(ps=>ps.map(p=>{const r=p.getBoundingClientRect(),scale=r.width/p.offsetWidth,footer=p.querySelector('.page-footer').getBoundingClientRect(),t=[...p.querySelectorAll('table')].map(t=>t.getBoundingClientRect());const panels=[...p.querySelectorAll('.shacharis-panel')].every(n=>{const c=n.getBoundingClientRect(),s=n.firstElementChild.getBoundingClientRect();return s.top>=c.top-.5&&s.bottom<=c.bottom+.5&&s.left>=c.left-.5&&s.right<=c.right+.5;});return {width:p.offsetWidth,height:p.offsetHeight,font:getComputedStyle(p).getPropertyValue('--sheet-font-size'),tableWidth:p.querySelector('table').offsetWidth,contained:t.at(-1).bottom<=footer.top+.5&&footer.bottom<=r.bottom-13*scale,panels};}));assert(geometry.every(g=>Math.abs(g.width-816)<.1&&Math.abs(g.height-528)<.1&&g.tableWidth>780&&g.contained&&g.panels),JSON.stringify(geometry));
 const file=path.join(out,label+'.pdf');await page.pdf({path:file,preferCSSPageSize:true,printBackground:true});const printed=JSON.parse(execFileSync('python',['-c',inspectPdf,file,JSON.stringify(before)],{encoding:'utf8'}));await page.emulateMedia({media:null});await settle(page);if(width===375&&fixture.count===3)await page.locator('#pages > .chart-stacked-sheet').nth(1).screenshot({path:path.join(out,'phone-paired-page.png')});
 let current=await raw();assert(current.sheets.every(s=>s.style.chartPrintLayout==='stacked'));assert.equal(current.settings.sheetStyle.chartPrintLayout,undefined,'Layout does not become a default for other charts');
 const schedules=s=>s.sheets.map(({style,...sheet})=>sheet);assert.deepEqual(schedules(current),schedules(saved),'All saved dates, rules and overrides remain');
 await page.locator('#back-btn').click();await page.reload();await open();await settle(page);assert.equal(await page.locator('#chart-print-layout').inputValue(),'stacked','Layout persists after reopening');
 if(fixture.count===3){
  await page.locator('#chart-pad-x').selectOption('0.3');await settle(page);assert((await raw()).sheets.every(s=>s.style.stackedPaddingX===.3));assert((await raw()).sheets.every(s=>s.style.paddingX===.4));await page.locator('#chart-pad-x-original').click();await settle(page);assert.equal(await page.locator('#chart-pad-x').inputValue(),'0.15');assert.deepEqual((await raw()).settings.sheetStyle,saved.settings.sheetStyle,'Paired margins do not change the normal defaults');
 }
 await page.locator('#chart-print-layout').selectOption('separate');await settle(page);assert.equal(await page.locator('#pages .chart-stacked-sheet').count(),0);assert.equal(await page.locator('#chart-pad-x').inputValue(),'0.4');assert.equal(await page.locator('#chart-pad-y').inputValue(),'0.25');assert.deepEqual(await content(),before);const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true});assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g)||[]).length,before.length,'Separate layout restored');assert((pdf.toString('latin1').match(/\/MediaBox \[[^\]]+\]/g)||[]).every(s=>s==='/MediaBox [0 0 792 612]'));
 checks.push({width,fixture,printed,geometry});await context.close();
}
assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'checks.json'),JSON.stringify({checks,errors},null,2));console.log('PASS portrait pairs fill Letter, every printed time and footer remains, separate margins/layout restore, preferences persist and phone/desktop layouts fit. '+out);
}finally{await browser.close();await new Promise(r=>server.close(r));}})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
