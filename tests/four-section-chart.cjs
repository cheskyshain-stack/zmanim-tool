// Native paper and real admin controls, using public fixtures and isolated browser storage.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'../dist'),out=process.env.FOUR_SECTION_OUTPUT||'/workspace/artifacts/four-section-chart-preview';
fs.mkdirSync(out,{recursive:true});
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
doc=fitz.open(sys.argv[1]);expected=json.loads(sys.argv[2]);assert len(doc)==len(expected),(len(doc),len(expected))
for page,clocks in zip(doc,expected):
 assert tuple(page.rect)==(0,0,792,612),'Landscape Letter'
 assert sorted(re.findall(r'\b\d{1,2}:\d{2}\b',page.get_text(),re.ASCII))==clocks,'Every selected clock prints'
 assert page.get_text().count('Bais Medrash')==1,'One footer per physical page'
 for word in page.get_text('words'):
  assert min(word[0],word[1],792-word[2],612-word[3])>8,('Clipped text',word)
print(json.dumps({'pages':len(doc),'everyPrintedTime':True}))
`;
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium'}),errors=[],checks=[];
 try{
  for(const width of process.env.FOUR_SECTION_WIDTH ? [Number(process.env.FOUR_SECTION_WIDTH)] : [320,375,1440])for(const fixture of [{year:5787,part:1},{year:5787,all:true},{year:5788,future:true}]){
   const context=await browser.newContext({viewport:{width,height:1000}});
   await context.addInitScript(()=>{localStorage.setItem('zmanim-nocount','1');localStorage.setItem('zmanim-admin-unlock',JSON.stringify({at:Date.parse('2026-12-16T18:00:00Z')}));});
   await context.route('**/*',route=>route.request().url().startsWith(origin+'/')||route.request().url().startsWith('data:')?route.continue():route.abort());
   const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));await page.clock.setFixedTime(new Date('2026-12-16T18:00:00Z'));
   await page.goto(origin+'/admin/#saved');
   const saved=await page.evaluate(async fixture=>{
    const {buildAutomaticCharts}=await import('/js/publish.js'),{loadTables}=await import('/js/data-loader.js'),{splitWeeksIntoPages}=await import('/js/pagination.js');
    const {buildSheetPages}=await import('/js/ui/sheet-view.js'),{canUseFourSections}=await import('/js/ui/four-section-chart.js');
    const state=buildAutomaticCharts(await(await fetch('/data/published.json')).json(),await loadTables(),new Date('2026-12-16T18:00:00Z'));
    const a=state.sheets.find(sheet=>sheet.id==='auto-choref-'+fixture.year),b=state.sheets.find(sheet=>sheet.linkedSheetId===a.id);
    state.settings.showMolad=true;state.settings.moladFormat='compact';state.settings.footerNote+='\nSAVED FOUR SECTION NOTE';
    if(!fixture.all){
     const parts=buildSheetPages(a,state),weekdays=buildSheetPages(b,state);
     const index=fixture.future?parts.findIndex((page,index)=>canUseFourSections(page,weekdays[index])):fixture.part;
     if(index<0){
      let found=false;
      for(let start=0;start<a.weeks.length-3&&!found;start++){
       const weeks=a.weeks.slice(start,start+4),dates=new Set(weeks.map(week=>week.serial)),weekdayWeeks=b.weeks.filter(week=>dates.has(week.serial));
       const candidate={...a,weeks,pageSizes:[weeks.length]},weekday={...b,weeks:weekdayWeeks,pageSizes:[weekdayWeeks.length]};
       if(canUseFourSections(buildSheetPages(candidate,state,{compactFullSeason:false})[0],buildSheetPages(weekday,state,{compactFullSeason:false})[0])){a.weeks=weeks;b.weeks=weekdayWeeks;found=true;}
      }
      if(!found)throw new Error('No matching future weeks');
     }else{a.weeks=splitWeeksIntoPages(a.weeks,a.pageSizes)[index];b.weeks=splitWeeksIntoPages(b.weeks,b.pageSizes)[index];}
     a.pageSizes=[a.weeks.length];b.pageSizes=[b.weeks.length];
    }
    a.columnWidths ||= {};b.columnWidths ||= {};
    state.sheets=[a,b];localStorage.setItem('zmanim-app-state-v1',JSON.stringify(state));return {id:a.id,weekday:b.id,state:JSON.parse(JSON.stringify(state))};
   },fixture);
   const open=async id=>{await page.reload();await page.locator('.saved-list tr[data-id="'+id+'"] .open-btn').click();await settle(page);};
   await open(saved.id);
   const source=await page.locator('#pages > .page').evaluateAll(pages=>pages.map(page=>({clocks:(page.innerText.match(/\b\d{1,2}:\d{2}\b/g)||[]).sort(),cells:[...page.querySelectorAll('td')].map(cell=>cell.textContent)})));
   const weekdays=await page.locator('#pages .weekday-table').evaluateAll(tables=>tables.map(table=>{const keys=[...table.querySelectorAll('colgroup col')].map(col=>col.dataset.colkey),row=table.tBodies[0].rows[0],value=cell=>({clocks:cell.innerText.match(/\d{1,2}:\d{2}\*{0,2}/g),underlined:[...cell.querySelectorAll('u')].map(time=>time.textContent)});return {mincha:value(row.cells[keys.indexOf('C')]),maariv:value(row.cells[keys.indexOf('B')]),mornings:[...table.querySelectorAll('.sh-time')].map(time=>time.textContent).sort()};}));
   const control=page.locator('label[for=chart-print-layout-four-sections]');await control.scrollIntoViewIfNeeded();const top=(await control.boundingBox()).y;
   await control.click();await settle(page);
   assert(Math.abs((await control.boundingBox()).y-top)<1,'The selected control stays in place: '+JSON.stringify({width,fixture,before:top,after:(await control.boundingBox()).y}));
   assert.equal(await page.evaluate(()=>document.activeElement.id),'chart-print-layout-four-sections');
   assert.equal(await page.locator('select#chart-print-layout').count(),0);
   const count=await page.locator('#pages > .is-four-section-chart').count();assert(count>0);
   if(!fixture.all)assert.equal(await page.locator('#pages > .page').count(),1,'One compact part is one physical page');
   assert(await page.locator('#page-overflow-warning').isHidden());
   const weights=await page.locator('#pages .four-section-weekday .four-section-special').evaluateAll(elements=>elements.map(element=>[getComputedStyle(element).fontWeight,...[...element.querySelectorAll('.sh-time,u')].map(time=>getComputedStyle(time).fontWeight)]));
   assert(weights.flat().every(weight=>weight==='400'),'Rosh Chodesh and fast-day heading and clocks are regular weight');
   const sizes=await page.locator('#pages .four-section-weekday').evaluateAll(tables=>tables.map(table=>['th','td'].map(tag=>parseFloat(getComputedStyle(table.querySelector(tag+'.four-section-special')).fontSize)/parseFloat(getComputedStyle(table.querySelector(tag+'.four-section-regular')).fontSize))));
   assert(sizes.flat().every(ratio=>Math.abs(ratio-.94)<.001),'Special morning heading and clocks are slightly smaller');
   const expected=await page.locator('#pages > .page').evaluateAll(pages=>pages.map(page=>(page.innerText.match(/\b\d{1,2}:\d{2}\b/g)||[]).sort()));
   const compact=await page.locator('#pages > .is-four-section-chart').evaluateAll(pages=>pages.map(page=>{const value=cell=>({clocks:cell.innerText.match(/\d{1,2}:\d{2}\*{0,2}/g),underlined:[...cell.querySelectorAll('u')].map(time=>time.textContent)});return {
    header:page.querySelectorAll('.page-header').length,footer:page.querySelectorAll('.page-footer').length,sections:page.querySelectorAll('.four-section-weekday tbody td').length,
    note:page.textContent.includes('SAVED FOUR SECTION NOTE'),stars:page.querySelector('.chart-location-legend').textContent,
    shabbos:(page.querySelector('.four-section-shabbos').innerText.match(/\b\d{1,2}:\d{2}\b/g)||[]).sort(),
    mincha:value(page.querySelector('.four-section-weekday td.four-section-mincha')),maariv:value(page.querySelector('.four-section-weekday td.four-section-maariv')),
    mornings:[...page.querySelectorAll('.four-section-weekday .sh-time')].map(time=>time.textContent).sort(),
   };}));
   assert(compact.every(page=>page.header===1&&page.footer===1&&page.sections===4&&page.note&&page.stars.includes('באולם השמחות')));
   for(const compactPage of compact)assert(source.some(page=>JSON.stringify(page.clocks)===JSON.stringify(compactPage.shabbos)),'All original Shabbos values remain together');
   for(const compactPage of compact)assert(weekdays.some(weekday=>JSON.stringify(weekday.mincha)===JSON.stringify(compactPage.mincha)&&JSON.stringify(weekday.maariv)===JSON.stringify(compactPage.maariv)&&JSON.stringify(weekday.mornings)===JSON.stringify(compactPage.mornings)),'Each weekday section keeps its original service, clocks and room underlines');
   const raw=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('zmanim-app-state-v1')));
   let current=await raw();assert(current.sheets.every(sheet=>sheet.style.chartPrintLayout==='four-sections'));
   assert.equal(current.settings.sheetStyle.chartPrintLayout,undefined,'The option does not become a default for new charts');
   const schedules=state=>state.sheets.map(({style,...sheet})=>sheet);assert.deepEqual(schedules(current),schedules(saved.state),'Schedules are unchanged');
   await page.emulateMedia({media:'print'});await page.evaluate(()=>dispatchEvent(new Event('beforeprint')));
   const label=width+'-'+fixture.year+'-'+(fixture.all?'all':'compact');
   const pdf=path.join(out,label+'.pdf');await page.pdf({path:pdf,preferCSSPageSize:true,printBackground:true});
   const printed=JSON.parse(execFileSync('python',['-c',inspect,pdf,JSON.stringify(expected)],{encoding:'utf8'}));
   const margins=JSON.parse(execFileSync('python',[path.join(__dirname,'chart-print-margins.py'),pdf],{encoding:'utf8'}));
   if(width===1440&&!fixture.all&&fixture.year===5787){
    const footer=page.locator('#pages > .is-four-section-chart .footer-text'),original=await footer.innerHTML();
    await footer.evaluate(node=>{for(const text of [...node.childNodes])if(text.nodeType===3)text.textContent=text.textContent.replace('SAVED FOUR SECTION NOTE','');});
    await page.pdf({path:path.join(out,'Lakewood-Commons-Four-Sections-Preview.pdf'),preferCSSPageSize:true,printBackground:true});
    await page.locator('.combined-chart-print-run .is-four-section-chart').screenshot({path:path.join(out,'printed-page.png')});await footer.evaluate((node,html)=>node.innerHTML=html,original);
   }
   await page.emulateMedia({media:'screen'});await settle(page);
   const screenGeometry=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,wide:[...document.querySelectorAll('.poster-bar,.week-switch,#pages,#sheet-stack')].map(node=>({class:node.className,w:node.getBoundingClientRect().width,x:node.getBoundingClientRect().x,zoom:getComputedStyle(node).zoom}))}));
   assert(screenGeometry.scroll<=screenGeometry.width+1,'Returning from print does not widen the page: '+JSON.stringify(screenGeometry));
   assert.equal(await page.locator('#combined-chart-print-run').isVisible(),false);
   await page.locator('#back-btn').click();await open(saved.id);
   assert(await page.locator('#chart-print-layout-four-sections').isChecked(),'Reload retains the saved choice');
   if(width===375&&!fixture.all&&fixture.year===5787)await page.screenshot({path:path.join(out,'admin-phone.png'),fullPage:true});
   await page.locator('label[for=chart-print-layout-separate]').click();await settle(page);
   assert.deepEqual(await page.locator('#pages > .page').evaluateAll(pages=>pages.map(page=>({clocks:(page.innerText.match(/\b\d{1,2}:\d{2}\b/g)||[]).sort(),cells:[...page.querySelectorAll('td')].map(cell=>cell.textContent)}))),source,'Separate pages restore every cell');
   if(!fixture.all&&fixture.year===5787){
    await page.locator('#back-btn').click();
    await page.evaluate(id=>{const state=JSON.parse(localStorage.getItem('zmanim-app-state-v1')),weekday=state.sheets.find(sheet=>sheet.id===id);weekday.overrides[weekday.weeks.at(-1).serial]={B:'<u>1:07</u>'};state.sheets.forEach(sheet=>sheet.style.chartPrintLayout='four-sections');localStorage.setItem('zmanim-app-state-v1',JSON.stringify(state));},saved.weekday);
    await open(saved.id);assert.equal(await page.locator('#pages .is-four-section-chart').count(),0,'A changed weekday time prevents condensation');assert.equal(await page.locator('#pages > .page').count(),2);assert((await page.locator('#pages').innerText()).includes('1:07'));
   }
   checks.push({width,fixture,count,printed,margins});await context.close();
  }
  const publicPage=await browser.newPage();await publicPage.clock.setFixedTime(new Date('2026-12-16T18:00:00Z'));await publicPage.addInitScript(()=>localStorage.setItem('zmanim-nocount','1'));await publicPage.goto(origin+'/chart/');await publicPage.locator('[data-chart-current] .page').first().waitFor();assert.equal(await publicPage.locator('.is-four-section-chart,#chart-print-layout-four-sections').count(),0,'The congregation view stays unchanged');await publicPage.close();
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'admin-checks.json'),JSON.stringify({checks,errors},null,2));console.log('PASS four-section admin layouts, regular-weight special mornings, mixed jobs and future parts, exact native PDF clocks and safe margins, saved choices, unchanged data and congregation view. '+out);
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
