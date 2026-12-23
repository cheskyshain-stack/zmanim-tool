// An installed iPhone can lose user activation at Allow and report stale permission.
// Simulate the phone APIs only. The real dialog and request code run in the browser.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const engine = process.env.BROWSER_ENGINE || 'chromium';
const origin = 'https://alerts.example.test', root = path.resolve(__dirname, '../dist');
const harness = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<script type="module">
import { openCalendarPhoneReminders } from '/js/ui/calendar-phone-reminders.js';
import { calendarSession } from '/js/calendar/api.js';
calendarSession({token:'a'.repeat(64),expires:Date.now()+60000});
window.openAlerts = () => openCalendarPhoneReminders(html => {
  const el = document.createElement('dialog');
  el.innerHTML = '<h2></h2><button id="close">Close</button>' + html;
  document.body.append(el); el.showModal();
  el.querySelector('#close').onclick = () => { el.close(); el.remove(); };
  return { el, title: text => el.querySelector('h2').textContent = text };
}, 'AQID', false, 'messages');
openAlerts();
</script>`;

(async () => {
  const browser = await require('playwright')[engine].launch(engine === 'chromium'
    ? { executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' } : {});
  const errors = [];
  try {
    async function run(mode, check) {
      const page = await browser.newPage({viewport:{width:375,height:812},hasTouch:true,
        userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'});
      page.setDefaultTimeout(5000);
      page.on('pageerror', error => errors.push(error.message));
      const saves = [];
      await page.addInitScript(mode => {
        const state = window.probe = { requests:0, subscriptions:0, taps:[], removals:0 };
        const item = {endpoint:'https://web.push.apple.com/synthetic',keys:{}};
        const saved = { ...item, options:{applicationServerKey:new Uint8Array([1,2,3])},
          toJSON:()=>item, unsubscribe:async()=>{ state.removals++; return true; } };
        let active = false;
        document.addEventListener('click', () => { active = true; }, true);
        Object.defineProperty(navigator,'standalone',{value:mode!=='safari'});
        Object.defineProperty(navigator,'userActivation',{value:{get isActive(){return active;}}});
        Object.defineProperty(window,'Notification',{value:{
          get permission(){return ['existing','expired'].includes(mode) ? 'granted' : 'default';},
          async requestPermission(){ state.requests++; active=false; return mode==='denied'?'denied':'granted'; }
        }});
        Object.defineProperty(window,'PushManager',{value:class PushManager {}});
        const pushManager = {
          getSubscription:async()=>mode==='existing'?saved:mode==='expired'?{...saved,endpoint:item.endpoint+'-old'}:null,
          subscribe:async()=>{
            state.subscriptions++; state.taps.push(active);
            if(mode==='gesture'&&!active)throw new DOMException('A user gesture is required','NotAllowedError');
            if(mode==='blocked')throw new DOMException('Not allowed','NotAllowedError');
            if(['stall','close','switch'].includes(mode)&&state.subscriptions===1)
              return new Promise(resolve=>{state.release=()=>resolve(saved);});
            return saved;
          }
        };
        Object.defineProperty(navigator,'serviceWorker',{value:{register:async()=>({active:{},pushManager})}});
        if(mode==='stall'){
          const timeout=AbortSignal.timeout.bind(AbortSignal);
          AbortSignal.timeout=ms=>timeout(ms===15000?150:ms);
        }
      },mode);
      await page.route('**/*', async route => {
        const request=route.request(), url=new URL(request.url());
        if(url.origin!==origin)return route.abort();
        if(url.pathname==='/messages/')return route.fulfill({contentType:'text/html',body:harness});
        if(url.pathname==='/data/calendar.json')return route.fulfill({json:{endpoint:origin}});
        if(url.pathname==='/api/phone-reminders/status')return route.fulfill({json:mode==='expired'
          ? {registered:false,messageAlerts:false,expired:true} : {registered:true,messageAlerts:true}});
        if(url.pathname==='/api/phone-reminders/test')return route.fulfill({json:{accepted:true}});
        if(url.pathname==='/api/phone-reminders'&&request.method()==='PUT'){
          saves.push(request.postDataJSON());
          if(mode==='save'&&saves.length===1)return route.fulfill({status:503,json:{error:'Temporary service failure'}});
          return route.fulfill({json:{registered:true,messageAlerts:true,enabled:false}});
        }
        const file=path.resolve(root,'.'+url.pathname);
        if(!file.startsWith(root+path.sep)||!file.endsWith('.js')||!fs.existsSync(file))return route.abort();
        return route.fulfill({path:file,contentType:'text/javascript'});
      });
      try {
        await page.goto(origin+'/messages/');
        const primary=page.locator('dialog .cal-primary:not([disabled])');
        const status=page.locator('dialog .cal-form > [role=status]');
        if(mode==='safari')await status.filter({hasText:'Home Screen'}).waitFor();
        else await primary.waitFor();
        assert.equal(saves.length,0);
        const inspect=()=>page.evaluate(()=>{const {requests,subscriptions,taps,removals}=window.probe;return {requests,subscriptions,taps,removals};});
        const tap=async()=>{await primary.tap(); await primary.waitFor();};
        await check({page,primary,status,inspect,saves,tap});
        for(const data of saves)assert.equal(data.mode,'messages');
        assert.equal((await inspect()).removals,mode==='expired'?1:0);
        console.log('PASS',engine,mode);
      } finally {await page.close();}
    }
    await run('gesture',async({tap,status,primary,inspect,saves})=>{
      await tap(); const first=await status.innerText();
      assert.equal(await primary.innerText(),'Finish setup');assert.equal(saves.length,0);
      await tap();
      const result={first,second:await status.innerText(),...await inspect(),saves:saves.length};
      assert.equal(await primary.innerText(),'Turn off message alerts',JSON.stringify(result));
      assert.equal(result.requests,1);assert.deepEqual(result.taps,[false,true]);assert.equal(saves.length,1);
    });
    await run('allow',async({tap,primary,inspect,saves,page,status})=>{
      await tap();assert.equal(await primary.innerText(),'Turn off message alerts');
      assert.equal((await inspect()).requests,1);assert.equal(saves.length,1);
      await page.locator('[data-reminder-test]').tap();
      await status.filter({hasText:'Test alert accepted'}).waitFor();
    });
    await run('denied',async({tap,status,inspect,saves})=>{
      await tap();assert.match(await status.innerText(),/Settings/);
      assert.equal((await inspect()).subscriptions,0);assert.equal(saves.length,0);
    });
    await run('blocked',async({tap,status,inspect,saves})=>{
      await tap();await tap();assert.match(await status.innerText(),/Settings/);
      assert.equal((await inspect()).requests,1);assert.equal(saves.length,0);
    });
    await run('stall',async({tap,page,primary,status,saves,inspect})=>{
      await tap();assert.match(await status.innerText(),/timed out|too long/i);assert.equal(saves.length,0);
      await page.evaluate(()=>window.probe.release());
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(saves.length,0);await tap();
      assert.equal(await primary.innerText(),'Turn off message alerts');assert.equal(saves.length,1);assert.equal((await inspect()).subscriptions,1);
    });
    await run('save',async({tap,primary,inspect,saves,status})=>{
      await tap();assert.match(await status.innerText(),/Temporary service failure/);await tap();
      assert.equal(await primary.innerText(),'Turn off message alerts');assert.equal(saves.length,2);
      assert.equal((await inspect()).subscriptions,1);assert.equal((await inspect()).requests,1);
    });
    await run('existing',async({primary,inspect,saves})=>{
      assert.equal(await primary.innerText(),'Turn off message alerts');assert.equal(saves.length,0);
      assert.equal((await inspect()).subscriptions,0);assert.equal((await inspect()).requests,0);
    });
    await run('expired',async({tap,primary,saves})=>{
      assert.equal(await primary.innerText(),'Reconnect message alerts');await tap();
      assert.equal(await primary.innerText(),'Turn off message alerts');assert.equal(saves.length,1);
      assert.equal(saves[0].previousEndpoint,saves[0].subscription.endpoint+'-old');
    });
    await run('safari',async({page,primary,inspect})=>{
      assert.equal(await primary.count(),0);await page.locator('summary').tap();
      assert.equal((await inspect()).subscriptions,0);assert.equal((await inspect()).requests,0);
    });
    for(const mode of ['close','switch'])await run(mode,async({page,primary,saves})=>{
      await primary.tap();await page.waitForFunction(()=>!!window.probe.release);
      if(mode==='close')await page.locator('#close').tap();
      else await page.evaluate(async()=>{(await import('/js/calendar/api.js')).calendarSession({token:'b'.repeat(64),expires:Date.now()+60000});});
      await page.evaluate(()=>window.probe.release());
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(saves.length,0);
    });
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
