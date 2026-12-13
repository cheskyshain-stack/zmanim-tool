// Reproduce Android's retained print copy and afterprint before screen media returns.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),root=path.resolve(__dirname,'../dist');
const out=process.env.CHART_PRINT_RETURN_OUTPUT||fs.mkdtempSync('/tmp/chart-print-return-');fs.mkdirSync(out,{recursive:true});
const server=http.createServer((req,res)=>{
 let file=path.resolve(root,'.'+decodeURIComponent(req.url.split('?')[0]));if(!file.startsWith(root+'/'))return res.writeHead(403).end();
 if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return res.writeHead(404).end();
 res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
const settle=page=>page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
const screen=page=>page.evaluate(()=>({
 width:innerWidth,documentWidth:document.documentElement.scrollWidth,
 printCopyVisible:!!document.querySelector('.combined-chart-print-run')&&getComputedStyle(document.querySelector('.combined-chart-print-run')).display!=='none',
 charts:[...document.querySelectorAll('.chart-spread .pages-fit')].map(fit=>{
  const box=fit.getBoundingClientRect(),children=[...fit.querySelector('.pages').children],first=children[0].getBoundingClientRect(),last=children.at(-1).getBoundingClientRect();
  return {fits:first.left>=box.left-1&&first.right<=box.right+1&&last.bottom<=box.bottom+1&&box.bottom-last.bottom<40};
 }),
}));
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium'}),errors=[],checks=[];
 try{
  for(const [width,mobile] of [[393,true],[1440,false]]){
   const context=await browser.newContext({viewport:{width,height:950},isMobile:mobile,hasTouch:mobile});
   await context.addInitScript(()=>{localStorage.setItem('zmanim-nocount','1');localStorage.setItem('zmanim-public-chart-molad','on');});
   await context.route('**/*',r=>r.request().url().startsWith(origin+'/')||r.request().url().startsWith('data:')?r.continue():r.abort());
   const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.clock.setFixedTime(new Date('2026-12-11T18:00:00Z'));
   await page.goto(origin+'/chart/');await page.locator('[data-chart-previous] .page').first().waitFor();await settle(page);
   const contents=()=>page.locator('.chart-spread .pages .page td').evaluateAll(cells=>cells.map(n=>n.textContent));
   const original=await contents();await page.evaluate(()=>{window.print=()=>dispatchEvent(new Event('beforeprint'));});
   for(const layout of ['stacked','separate','stacked']){
    await page.locator(layout==='separate'?'#chart-previous-print':'#print-btn').click();
    await page.locator('label[for=public-chart-layout-'+layout+']').click();await page.locator('[data-print-confirm]').click();await settle(page);
    let value=await screen(page);assert.equal(value.width,width,'Preparing print never expands the phone layout viewport');assert(value.documentWidth<=width+1&&!value.printCopyVisible,JSON.stringify(value));
    const copies=page.locator('#combined-chart-print-run');assert.equal(await copies.count(),layout==='stacked'?1:0);
    const file=path.join(out,width+'-'+layout+'-'+checks.length+'.pdf');
    const pdf=await page.pdf({path:file,preferCSSPageSize:true,printBackground:true});
    assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g)||[]).length,layout==='stacked'?1:2,'Only the chosen pair prints');
    await settle(page);value=await screen(page);assert(value.width===width&&value.documentWidth<=width+1&&!value.printCopyVisible&&value.charts.every(c=>c.fits),JSON.stringify(value));
    assert.deepEqual(await contents(),original,'Printing preserves all displayed cells and Molad');
    const retained=layout==='stacked'?await copies.innerHTML():null;
    await page.emulateMedia({media:'print'});
    if(layout==='stacked')assert(await copies.isVisible(),'The retained print copy remains usable for native paper changes');
    await page.evaluate(()=>dispatchEvent(new Event('afterprint')));
    await page.setViewportSize({width:width+20,height:700});
    if(retained)assert.equal(await copies.innerHTML(),retained,'Early afterprint and resize leave the native print content intact');
    await page.emulateMedia({media:null});await settle(page);
    value=await screen(page);assert(value.width===width+20&&value.documentWidth<=width+21&&!value.printCopyVisible&&value.charts.every(c=>c.fits),JSON.stringify(value));
    await page.setViewportSize({width,height:950});await page.evaluate(()=>{dispatchEvent(new Event('focus'));dispatchEvent(new Event('pageshow'));document.dispatchEvent(new Event('visibilitychange'));});await settle(page);
    value=await screen(page);assert(value.width===width&&value.documentWidth<=width+1&&!value.printCopyVisible&&value.charts.every(c=>c.fits),JSON.stringify(value));
    if(mobile&&layout==='stacked')await page.screenshot({path:path.join(out,'phone-return.png'),fullPage:true});
    checks.push({width,mobile,layout,returnToScreen:true,earlyAfterprint:true,reprintContentRetained:true});
   }
   await context.close();
  }
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'checks.json'),JSON.stringify({checks,errors},null,2));console.log('PASS phone/desktop print return, hidden retained copy, stable viewport, early afterprint, resize, native PDF and repeated printing. '+out);
 }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
