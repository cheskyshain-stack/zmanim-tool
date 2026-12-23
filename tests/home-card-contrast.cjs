// Real shared card renderer and stylesheet, including paired/urgent and system-area CSS.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium,firefox}=require('playwright');
const {createSiteUXFixture}=require('./site-ux-fixture.cjs');
(async()=>{
 const site=await createSiteUXFixture();let browser;const checks=[];
 const output=path.join(process.env.TEST_ARTIFACT_ROOT||'/workspace/artifacts','site-audit-ux',process.env.UX_BROWSER||'chromium');fs.mkdirSync(output,{recursive:true});
 try{
  browser=await(process.env.UX_BROWSER==='firefox'?firefox.launch():chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',args:['--no-sandbox']}));
  const context=await site.context(browser,{session:null}),page=await context.newPage();await page.goto(site.origin+'/');await page.locator('#main[data-home-ready="1"]').waitFor();
  for(const width of[375,768,1440]){
   await page.setViewportSize({width,height:900});
   const rows=await page.evaluate(async()=>{
    const [{createHomeCard},upcoming,util]=await Promise.all([import('/js/home-card.js'),import('/js/upcoming.js'),import('/js/util.js')]);
    const {nextUpHtml}=createHomeCard({...upcoming,...util}),host=document.createElement('div');host.style.cssText='position:absolute;left:-10000px;width:480px';host.setAttribute('aria-hidden','true');document.querySelector('#main').append(host);
    const minyan={name:'מנחה',place:'למטה',mins:780,in:30,daysOff:0,serial:46000},candle={name:'הדלקת נרות',mins:960,in:60,daysOff:0,serial:46000};
    const original=document.documentElement.classList.contains('has-system-area'),rows=[];
    try{
     for(const system of[false,true])for(const[name,items]of[['single',[minyan,null]],['paired',[minyan,candle]],['urgent',[minyan,{...candle,in:5}]],['passed',[minyan,{...candle,in:-1}]]]){
      document.documentElement.classList.toggle('has-system-area',system);host.innerHTML=nextUpHtml(items);
      const text=[...host.querySelectorAll('.luach-next-where,.luach-next-countdown')].map(el=>{const style=getComputedStyle(el);let parent=el,background='';while(parent){background=getComputedStyle(parent).backgroundColor;if(background!=='rgba(0, 0, 0, 0)')break;parent=parent.parentElement;}return{class:el.className,text:el.textContent,color:style.color,background,weight:style.fontWeight};});
      rows.push({system,name,text});
     }
     const legacy=document.createElement('div');legacy.innerHTML=nextUpHtml([minyan,null]);legacy.style.cssText='position:absolute;left:-10000px;width:480px';legacy.setAttribute('aria-hidden','true');document.body.append(legacy);rows.push({legacyToken:getComputedStyle(legacy.querySelector('.luach-next-box')).getPropertyValue('--tone-ink').trim()});legacy.remove();
    }finally{host.remove();document.documentElement.classList.toggle('has-system-area',original);}
    return rows;
   });
   function luminance(color){const c=color.match(/[\d.]+/g).slice(0,3).map(v=>Number(v)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722;}
   for(const row of rows){if(row.legacyToken){assert.equal(row.legacyToken,'#97721f','Legacy translucent card colors stay unchanged');continue;}for(const text of row.text){assert.equal(text.background,'rgb(255, 255, 255)');const pair=[luminance(text.color),luminance(text.background)].sort((a,b)=>a-b);text.contrast=(pair[1]+.05)/(pair[0]+.05);assert(text.contrast>=4.5,JSON.stringify(text));assert.equal(text.weight,'400','Room/countdown text stays at its approved normal weight');}checks.push({width,...row});}
  }
  fs.writeFileSync(path.join(output,'contrast-checks.json'),JSON.stringify({checks},null,2));console.log('PASS24 native Home card contrast variants, normal weights, paired/urgent states, system-area CSS and untouched legacy gold token.');await context.close();
 }finally{await browser?.close();await site.dispose();}
})().catch(error=>{console.error(error);process.exitCode=1;});
