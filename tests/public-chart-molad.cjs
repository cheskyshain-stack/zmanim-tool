// The congregation's compact Molad preference is independent of published/admin settings.
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'../dist'),output=process.env.PUBLIC_MOLAD_OUTPUT||fs.mkdtempSync('/tmp/public-chart-molad-');fs.mkdirSync(output,{recursive:true});
const config=JSON.parse(fs.readFileSync(path.join(root,'data/published.json')));config.settings.showMolad=true;config.settings.moladFormat='yiddish';
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');if(url.pathname==='/data/published.json'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(config));}
 let file=path.resolve(root,'.'+decodeURIComponent(url.pathname));if(file!==root&&!file.startsWith(root+path.sep))return res.writeHead(403).end();if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return res.writeHead(404).end();res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
const settle=page=>page.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true});const errors=[],checks=[];
 try{
  for(const width of [375,1440]){
   const context=await browser.newContext({viewport:{width,height:950}});await context.addInitScript(()=>localStorage.setItem('zmanim-nocount','1'));
   await context.route('**/*',route=>route.request().url().startsWith(origin+'/')||route.request().url().startsWith('data:')?route.continue():route.abort());
   const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));await page.clock.setFixedTime(new Date('2026-12-11T18:00:00Z'));
   await page.goto(origin+'/chart/');await page.locator('.pages .page').first().waitFor();await settle(page);
   const toggle=page.getByRole('switch',{name:'Show short Molad'}),notes=page.locator('.pages .is-molad');
   const times=()=>page.locator('.pages .page td:not(.parsha-cell)').evaluateAll(cells=>cells.map(cell=>cell.textContent.replace(/\s+/g,' ').trim()));
   const originalTimes=await times();assert.equal(await toggle.getAttribute('aria-checked'),'false');assert.equal(await notes.count(),0,'Published Molad-on/Yiddish must not enable a visitor preference');
   assert.equal(await page.locator('[data-chart-previous]').count(),1,'Exercise the new and previous charts together');
   const print=async(label,expected)=>{
    await settle(page);await page.emulateMedia({media:'print'});assert.equal(await toggle.isVisible(),false,'The switch is never printed');
    const pdf=await page.pdf({path:path.join(output,width+'-'+label+'.pdf'),preferCSSPageSize:true,printBackground:true});assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g)||[]).length,2,'The selected Shabbos/Weekday pair stays on two sheets');
    const text=execFileSync('pdftotext',['-layout','-','-'],{input:pdf,encoding:'utf8'});assert.equal(/מולד|דלומ/.test(text),expected,label+' printed Molad follows the switch');assert(!text.includes('Show short Molad'));await page.emulateMedia({media:null});await settle(page);
   };
   await print('off',false);await toggle.focus();const before=(await toggle.boundingBox()).y;await toggle.press('Space');await settle(page);
   assert.equal(await toggle.getAttribute('aria-checked'),'true');assert.ok(Math.abs((await toggle.boundingBox()).y-before)<1,'Toggle stays in the same position');assert.equal(await page.evaluate(()=>document.activeElement.id),'chart-molad-toggle','Focus survives redraw');
   assert(await notes.count()>0);assert.equal(await notes.locator('br').count(),0,'Public notes always use the one-line compact format');assert(await page.locator('.pages').evaluateAll(groups=>groups.every(group=>group.children.length===2&&!group.children[1].querySelector('.is-molad'))),'Weekday companion stays unchanged');
   for(const selector of ['[data-chart-current]','[data-chart-previous]'])assert(await page.locator(selector+' .is-molad').count()>0,'The choice applies to both visible charts');
   const expected=await notes.evaluateAll(async nodes=>{
    const {resolveSettings}=await import('/js/settings.js'),{shabbosMevarchimMonth,moladFor,moladLabel}=await import('/js/hebrew-calendar.js');const config=await(await fetch('/data/published.json')).json(),settings=resolveSettings({...config.settings,moladFormat:'compact'});
    return nodes.every(node=>{const serial=Number(node.closest('tr').dataset.weekSerial),month=shabbosMevarchimMonth(serial,settings),text=moladLabel(moladFor(month.year,month.month),settings);const holder=document.createElement('span');holder.innerHTML=text;return node.textContent===holder.textContent;});
   });assert(expected,'Every displayed Molad is the existing compact calendar calculation');assert.deepEqual(await times(),originalTimes,'No minyan time, room mark or row content is lost');
   const small=await toggle.boundingBox();assert(small.height>=44&&small.width<110,'Compact control retains a phone-sized touch target');
   await page.screenshot({path:path.join(output,width+'-on.png')});await print('on',true);
   await page.locator('#chart-previous-print').evaluate(button=>{window.print=()=>{};button.click();});await page.locator('[data-print-confirm]').click();await print('previous-on',true);
   await page.reload();await settle(page);assert.equal(await toggle.getAttribute('aria-checked'),'true','Preference survives reload');assert(await notes.count()>0);
   await page.goto(origin+'/');await page.goto(origin+'/chart/');await settle(page);assert.equal(await toggle.getAttribute('aria-checked'),'true','Preference survives returning to the page');
   for(const viewport of [320,393,768,1440]){await page.setViewportSize({width:viewport,height:950});await settle(page);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No horizontal overflow at '+viewport);}
   await page.setViewportSize({width,height:950});await toggle.click();await settle(page);assert.equal(await notes.count(),0);assert.equal(await toggle.getAttribute('aria-checked'),'false');assert.deepEqual(await times(),originalTimes);await print('off-again',false);
   await page.reload();await settle(page);assert.equal(await toggle.getAttribute('aria-checked'),'false','Off survives reload');
   await page.evaluate(async()=>{
    const {buildAutomaticCharts}=await import('/js/publish.js'),{loadTables}=await import('/js/data-loader.js'),{renderChartBrowser}=await import('/js/ui/chart-view.js');const config=await(await fetch('/data/published.json')).json(),state=buildAutomaticCharts(config,await loadTables(),new Date('2026-12-11T18:00:00Z')),before=JSON.stringify(state.settings),host=document.createElement('section');document.querySelector('main').append(host);const cleanup=renderChartBrowser(host,state,{swipe:false});
    if(host.querySelector('#chart-molad-toggle,.is-molad'))throw Error('Admin chart browser inherited a public control or preference');if(JSON.stringify(state.settings)!==before)throw Error('Public display changed admin settings');cleanup();host.remove();
   });
   checks.push({width,compactNotes:true,independentSettings:true,persistence:true,keyboardFocus:true,printOnOff:true,previousChart:true});await context.close();
  }
  assert.deepEqual(errors,[]);console.log(JSON.stringify({checks,errors,output}));
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
