// Isolated public pages plus current shared accounts and scoped Seats/Yahrzeit service.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {createAccountFixture}=require('./account-permissions-service.cjs');
async function createSiteUXFixture(){
 const root=path.resolve(__dirname,'../dist');let fixture;
 const server=http.createServer((req,res)=>{
  const pathname=new URL(req.url,'http://localhost').pathname;
  if(pathname==='/data/calendar.json'||pathname==='/data/seats-sync.json'){
   res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
   return res.end(JSON.stringify(pathname==='/data/calendar.json'?{endpoint:fixture.endpoint}:{endpoint:fixture.seatsEndpoint,accounts:true,pinAccess:true}));
  }
  let file=path.resolve(root,'.'+decodeURIComponent(pathname));
  if(file!==root&&!file.startsWith(root+path.sep))return res.writeHead(403).end();
  if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');
  if(!fs.existsSync(file))return res.writeHead(404).end();
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg','.wasm':'application/wasm'})[path.extname(file)]||'application/octet-stream');
  res.end(fs.readFileSync(file));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 try{fixture=await createAccountFixture(origin);fixture.endpoint=(await fixture.backend.ready).origin;fixture.seatsEndpoint=(await fixture.seats.ready).origin;}
 catch(error){await new Promise(resolve=>server.close(resolve));throw error;}
 async function context(browser,{width=375,height=900,motion='reduce',session=fixture.owner}={}){
  const context=await browser.newContext({viewport:{width,height},reducedMotion:motion,serviceWorkers:'block'});
  await context.addInitScript(session=>{
   try{localStorage.setItem('zmanim-nocount','1');localStorage.setItem('zmanim-admin-unlock',JSON.stringify({at:Date.now()}));if(session)localStorage.setItem('lakewood-commons-calendar-session-v1',JSON.stringify(session));}catch{}
   if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{value:true,configurable:true});
   const focus=HTMLElement.prototype.focus;
   window.uxPageFocus=[];
   HTMLElement.prototype.focus=function(options){if(this.matches('#main,h1'))window.uxPageFocus.push({tag:this.tagName,text:this.textContent.slice(0,80),preventScroll:options?.preventScroll===true});return focus.call(this,options);};
  },session);
  const origins=[origin,fixture.endpoint,fixture.seatsEndpoint];
  await context.route('**/*',route=>origins.some(prefix=>route.request().url().startsWith(prefix+'/'))||route.request().url().startsWith('data:')?route.continue():route.abort());
  return context;
 }
 return{origin,fixture,context,async dispose(){await fixture.dispose();await new Promise(resolve=>server.close(resolve));}};
}
module.exports={createSiteUXFixture};
