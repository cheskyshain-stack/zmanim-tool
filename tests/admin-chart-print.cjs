// Automatic View charts uses the real Saved copies controls without saving or printing extra parts.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'../dist'),out=process.env.ADMIN_CHART_PRINT_OUTPUT||'/workspace/artifacts/view-charts-print-controls';fs.mkdirSync(out,{recursive:true});
const server=http.createServer((req,res)=>{
 let file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 if(file!==root&&!file.startsWith(root+path.sep))return res.writeHead(403).end();
 if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');
 if(!fs.existsSync(file))return res.writeHead(404).end();
 res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
const settle=page=>page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(image=>image.decode().catch(()=>{})));await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
const inspect=String.raw`
import fitz,json,re,sys
doc=fitz.open(sys.argv[1]);expected=json.loads(sys.argv[2]);layout=sys.argv[3];title=sys.argv[4]
assert len(doc)==len(expected),(len(doc),len(expected))
assert doc.metadata['title']==title,(doc.metadata['title'],title)
for page,clocks in zip(doc,expected):
 assert tuple(page.rect)==((0,0,612,792) if layout=='stacked' else (0,0,792,612)),'Letter orientation'
 assert sorted(re.findall(r'\b\d{1,2}:\d{2}\b',page.get_text(),re.ASCII))==clocks,'Every selected clock prints'
 assert 'Print layout' not in page.get_text(),'Controls stay off paper'
print(json.dumps({'pages':len(doc),'allClocks':True,'correctName':True}))
`;
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium'}),errors=[],checks=[];
 try{
  for(const width of process.env.ADMIN_CHART_PRINT_WIDTH?[Number(process.env.ADMIN_CHART_PRINT_WIDTH)]:[320,375,1440]){
   const context=await browser.newContext({viewport:{width,height:1100},serviceWorkers:'block'});
   await context.addInitScript(()=>{localStorage.setItem('zmanim-nocount','1');localStorage.setItem('zmanim-admin-unlock',JSON.stringify({at:Date.parse('2026-12-16T18:00:00Z')}));});
   await context.route('**/*',route=>route.request().url().startsWith(origin+'/')||route.request().url().startsWith('data:')?route.continue():route.abort());
   const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));await page.clock.setFixedTime(new Date('2026-12-16T18:00:00Z'));
   await page.goto(origin+'/admin/#charts');await page.locator('#chart-layout-panel').waitFor();await settle(page);
   const original=await page.evaluate(async()=>{
    const {loadState}=await import('/js/storage.js'),{buildAutomaticCharts}=await import('/js/publish.js'),{loadTables}=await import('/js/data-loader.js');
    const state=loadState(),automatic=buildAutomaticCharts(state,await loadTables(),new Date('2026-12-16T18:00:00Z'));
    const primary=automatic.sheets.find(sheet=>sheet.id==='auto-choref-5787'),weekday=automatic.sheets.find(sheet=>sheet.linkedSheetId===primary.id);
    primary.id='saved-print-primary';weekday.id='saved-print-weekday';weekday.linkedSheetId=primary.id;
    primary.style={...primary.style,chartPrintLayout:'separate',paddingX:.4};weekday.style={...weekday.style,chartPrintLayout:'separate',paddingX:.4};
    state.sheets=[primary,weekday];localStorage.setItem('zmanim-app-state-v1',JSON.stringify(state));return JSON.parse(JSON.stringify(state));
   });
   await page.reload();await page.locator('#chart-layout-panel').waitFor();await settle(page);
   const label=await page.locator('#season-chart-view .week-nav-when').innerText();assert(label.includes('December 19, 2026')&&label.includes('February 13, 2027'));
   assert.equal(await page.locator('#back-btn').count(),0,'View charts stays in its own browser');
   assert.equal(await page.locator('#print-btn').count(),1);
   for(const id of ['chart-print-layout-separate','chart-print-layout-stacked','chart-print-layout-four-sections','chart-pad-x','chart-pad-y','chart-dst-headers-one','chart-dst-headers-separate','chart-ink-colour','chart-ink-mono','chart-molad-off','chart-molad-on'])assert.equal(await page.locator('#'+id).count(),1,id+' is available');
   const choose=async id=>{const control=page.locator('label[for="'+id+'"]');await control.scrollIntoViewIfNeeded();const before=(await control.boundingBox()).y;await control.click();await settle(page);assert(await page.locator('#'+id).isChecked());assert.equal(await page.evaluate(()=>document.activeElement.id),id);assert(Math.abs((await control.boundingBox()).y-before)<1,'Controls stay in place: '+JSON.stringify({id,width,before,after:(await control.boundingBox()).y,scroll:await page.evaluate(()=>scrollY)}));};
   await choose('chart-molad-on');await choose('chart-molad-format-yiddish');await choose('chart-molad-format-compact');
   const visible=()=>page.locator('#pages > :not(.is-hidden-chart-part)');
   const contents=()=>visible().evaluateAll(pages=>pages.map(page=>({clocks:(page.innerText.match(/\b\d{1,2}:\d{2}\b/g)||[]).sort(),cells:[...page.querySelectorAll('td')].map(cell=>cell.textContent)})));
   const source=await contents();assert.equal(source.length,2);
   const hidden=await page.locator('#pages > .is-hidden-chart-part').evaluateAll(pages=>pages.map(page=>page.inert&&page.getAttribute('aria-hidden')==='true'));assert(hidden.length&&hidden.every(Boolean),'Other parts are inaccessible');
   await page.evaluate(()=>{window.print=()=>{dispatchEvent(new Event('beforeprint'));window.adminPrintedTitle=document.title;};});
   const print=async(layout,suffix='',range=label)=>{
    const expected=(await contents()).map(page=>page.clocks);
    await page.locator('#print-btn').click();await settle(page);const title=await page.evaluate(()=>window.adminPrintedTitle);
    assert.equal(title,'Zmanim '+range.split('\n')[0].replace(/,/g,'')+' תשפ״ז');
    const file=path.join(out,width+'-'+layout+suffix+'.pdf');await page.pdf({path:file,preferCSSPageSize:true,printBackground:true});
    const printed=JSON.parse(execFileSync('python',['-c',inspect,file,JSON.stringify(expected),layout,title],{encoding:'utf8'}));
    execFileSync('python',[path.join(__dirname,'chart-print-margins.py'),file],{encoding:'utf8'});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Print return keeps the screen width');
    if(await page.locator('#combined-chart-print-run').count())assert.equal(await page.locator('#combined-chart-print-run').isVisible(),false);
    assert.equal(await page.locator('#season-chart-view .week-nav-when').innerText(),range,'Printing keeps the browsed dates');
    return printed;
   };
   checks.push({width,layout:'separate',printed:await print('separate')});
   await choose('chart-print-layout-stacked');assert.equal(await visible().count(),1);assert.equal(await visible().locator('.page-header').count(),2);
   await choose('chart-letterhead-shared');assert.equal(await visible().locator('.page-header').count(),1);assert.equal(await visible().locator('.page-footer').count(),1);
   assert.deepEqual((await contents())[0].clocks,[...source[0].clocks,...source[1].clocks].sort());
   await page.locator('#chart-pad-x').selectOption('0.3');await settle(page);await page.locator('#chart-pad-y').selectOption('0.2');await settle(page);
   await choose('chart-ink-mono');checks.push({width,layout:'stacked',printed:await print('stacked')});
   await choose('chart-print-layout-four-sections');assert.equal(await visible().count(),1);assert(await visible().evaluate(page=>page.classList.contains('is-four-section-chart')));
   const special=await visible().locator('.four-section-weekday .four-section-special').evaluateAll(cells=>cells.map(cell=>getComputedStyle(cell).fontWeight));assert(special.every(weight=>weight==='400'));
   checks.push({width,layout:'four-sections',printed:await print('four-sections')});
   const beforeNext=await contents();await choose('chart-dst-headers-separate');await page.locator('.chart-next').click();await settle(page);
   assert.notEqual(await page.locator('#season-chart-view .week-nav-when').innerText(),label);
   assert.equal(await visible().count(),2,'Changing weekday schedules keep both pages');assert.equal(await visible().locator('.is-four-section-chart').count(),0);assert(await visible().locator('.chart-sections').count()>0,'Spring headers apply to the actual next part');
   checks.push({width,layout:'four-sections next part',printed:await print('four-sections','-next',await page.locator('#season-chart-view .week-nav-when').innerText())});
   await page.locator('.chart-today').click();await settle(page);assert.equal(await page.locator('#season-chart-view .week-nav-when').innerText(),label);assert.deepEqual(await contents(),beforeNext);
   await page.reload();await page.locator('#chart-layout-panel').waitFor();await settle(page);assert(await page.locator('#chart-print-layout-four-sections').isChecked());assert(await page.locator('#chart-ink-mono').isChecked());assert(await page.locator('#chart-molad-on').isChecked());assert(await page.locator('#chart-dst-headers-separate').isChecked());
   await choose('chart-print-layout-stacked');assert(await page.locator('#chart-letterhead-shared').isChecked());assert.equal(await page.locator('#chart-pad-x').inputValue(),'0.3');assert.equal(await page.locator('#chart-pad-y').inputValue(),'0.2');
   const paddingBounds=await page.locator('#chart-layout-panel .poster-year-step').evaluateAll(rows=>rows.every(row=>{const box=row.getBoundingClientRect();return [...row.children].every(child=>{const rect=child.getBoundingClientRect();return rect.left>=box.left-.5&&rect.right<=box.right+.5;});}));assert(paddingBounds,'Every padding button is fully visible');
   const current=await page.evaluate(()=>JSON.parse(localStorage.getItem('zmanim-app-state-v1')));assert.deepEqual(current.sheets,original.sheets,'Saved copies are not edited or created');assert.deepEqual(current.settings.sheetStyle,original.settings.sheetStyle,'Automatic print choices do not replace new-chart defaults');assert.deepEqual(Object.keys(current.settings.adminChartPrintStyles).sort(),['auto-choref-5787','auto-choref-5787-weekday'],'Unedited seasons retain their defaults');
   if(width===375)await page.screenshot({path:path.join(out,'view-charts-phone.png'),fullPage:true});
   await page.locator('[data-section=saved]').click();await page.locator('.saved-list tr[data-id=saved-print-primary] .open-btn').click();await settle(page);assert(await page.locator('#chart-print-layout-separate').isChecked(),'Saved copies keep their own choice');
   await page.goto(origin+'/chart/');await page.locator('[data-chart-current] .page').first().waitFor();await settle(page);assert.equal(await page.locator('#chart-layout-panel,.is-four-section-chart').count(),0);assert.equal(await page.evaluate(()=>localStorage.getItem('zmanim-public-chart-print')),null,'Admin does not change congregation choices');
   await context.close();
  }
  const context=await browser.newContext({viewport:{width:375,height:1000},serviceWorkers:'block'});
  await context.addInitScript(()=>{localStorage.setItem('zmanim-nocount','1');localStorage.setItem('zmanim-admin-unlock',JSON.stringify({at:Date.parse('2026-09-09T18:00:00Z')}));});
  await context.route('**/*',route=>route.request().url().startsWith(origin+'/')||route.request().url().startsWith('data:')?route.continue():route.abort());
  const announcement=await context.newPage();await announcement.clock.setFixedTime(new Date('2026-09-09T18:00:00Z'));await announcement.goto(origin+'/admin/#charts');await announcement.locator('#chart-layout-panel').waitFor();
  const quoted=await announcement.evaluate(async()=>{
   const {loadState}=await import('/js/storage.js'),{buildAutomaticCharts}=await import('/js/publish.js'),{loadTables}=await import('/js/data-loader.js'),{buildSheetPages}=await import('/js/ui/sheet-view.js');
   const {excelSerial}=await import('/js/zmanim/solar.js'),{excelWeekday}=await import('/js/hebrew-calendar.js');
   const state=buildAutomaticCharts(loadState(),await loadTables(),new Date('2026-09-09T18:00:00Z'));
   const weekday=state.sheets.find(sheet=>sheet.id==='auto-kayitz-5786-weekday'),serial=excelSerial(new Date('2026-09-09T00:00:00Z')),anchor=serial+7-excelWeekday(serial);
   const cell=table=>table.querySelector('tr[data-week-serial="'+anchor+'"]')?.cells[[...table.querySelectorAll('colgroup col')].findIndex(col=>col.dataset.colkey==='B')];
   const source=buildSheetPages(weekday,state,{readOnly:true}).find(page=>cell(page.querySelector('table')));
   const displayed=[...document.querySelectorAll('#pages > :not(.is-hidden-chart-part) .weekday-table,#pages > .weekday-table:not(.is-hidden-chart-part)')].find(table=>cell(table));
   return {source:cell(source.querySelector('table')).textContent,displayed:cell(displayed).textContent};
  });assert(quoted.source.includes('8:10'));assert.equal(quoted.displayed,quoted.source,'View charts retains announced values from the original reader');await context.close();
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'checks.json'),JSON.stringify({checks,errors},null,2));console.log('PASS View charts shares every print control, preserves navigation and saved choices, prints only selected parts with original clocks and safe Letter margins, and keeps Saved copies and public choices independent. '+out);
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
