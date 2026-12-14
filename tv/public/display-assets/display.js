import {DisplayView} from './renderer.js';
import {offlineSnapshot,validSeed} from './offline-engine.js';
import {clearOfflineCache} from './offline-cache.js';
import {shulSession,shulSessionCleared} from './shul-session.js';
const host=document.querySelector('#screen');
const OFFLINE_GRACE=5*60*1000;
let view=null,seed=null,data=null,offset=0,lastSyncAt=0,inflight=false,recomputeAt=0,seedKey='',activeToken='',authorizedUntil=0,gateState='';
const now=()=>Date.now()+offset;
const contentKey=seed=>JSON.stringify([seed.engine,seed.publishedSchedule,seed.appearance,seed.items]);
function gate(state,message){
  view?.destroy();view=null;seed=data=null;authorizedUntil=0;seedKey='';
  if(gateState===state)return;
  gateState=state;
  host.innerHTML='<section class="tv-access"><h1>Shul Screen View</h1><p role="status"></p><div><a href="/messages/?return=%2Ftv%2F">Sign in</a><a href="/messages/">Shul Updates</a><button type="button">Try again</button></div></section>';
  host.querySelector('[role=status]').textContent=message;
  host.querySelector('a').hidden=state!=='signin';
  host.querySelector('button').hidden=state==='checking';
  host.querySelector('button').onclick=()=>refresh();
}
function draw(){
  const session=shulSession();
  if(!session){activeToken='';gate('signin','Sign in with an account that has Shul Screen View access.');return;}
  if(session.token!==activeToken){gate('checking','Checking your access…');if(!inflight)void refresh();return;}
  if(!view)return;
  if(authorizedUntil<=Date.now()){gate('signin','Your session has ended. Sign in again.');return;}
  if(seed){
    const instant=now();
    if(!data||instant>=recomputeAt||instant<Date.parse(data.at)){
      data=offlineSnapshot(seed,instant);
      recomputeAt=Math.min(instant+60000,Date.parse(data.nextChangeAt)||Infinity);
    }
    view.update(data,{now:instant,stale:false,connection:Date.now()-lastSyncAt>=OFFLINE_GRACE?'cached':'live',lastSyncAt});
  }else if(data)view.update(data,{now:now(),stale:Date.now()-lastSyncAt>=OFFLINE_GRACE,connection:'live',lastSyncAt});
}
async function refresh(){
  if(inflight)return;
  const session=shulSession();
  if(!session){activeToken='';gate('signin','Sign in with an account that has Shul Screen View access.');return;}
  if(activeToken!==session.token){activeToken=session.token;gate('checking','Checking your access…');}
  const token=session.token;inflight=true;
  const request=async kind=>{
    const response=await fetch('/tv/api/'+kind,{headers:{Authorization:'Bearer '+token},cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw Object.assign(Error('Unavailable'),{status:response.status});
    return response.json();
  };
  try{
    const incoming=await request('offline');
    const next=validSeed(incoming)?incoming:await request('public');
    if(shulSession()?.token!==token)return;
    authorizedUntil=Math.min(session.expires,Number(next.sessionExpires)||0);
    if(authorizedUntil<=Date.now())throw Object.assign(Error('Session ended'),{status:401});
    lastSyncAt=Date.now();
    if(validSeed(next)){
      offset=Date.parse(next.generatedAt)-lastSyncAt;
      next.publishedSchedule??=seed?.publishedSchedule;
      const key=contentKey(next);seed=next;
      if(key!==seedKey){seedKey=key;recomputeAt=0;}
    }else{data=next;seed=null;offset=Date.parse(data.at)-lastSyncAt;}
    if(!view){host.innerHTML='';view=new DisplayView(host);gateState='';}
  }catch(error){
    if(shulSession()?.token!==token)return;
    if(error.status===401)gate('signin','Your session has ended. Sign in again.');
    else if(error.status===403)gate('blocked','Please ask the shul administrator for Shul Screen View access.');
    else if(!view)gate('connection','Could not check your access. Check your connection and try again.');
  }finally{inflight=false;draw();}
}
async function start(){
  gate('checking','Checking your access…');
  void clearOfflineCache();
  // Retire the former public cache, including already open public screens.
  if('serviceWorker' in navigator)void navigator.serviceWorker.getRegistration('/tv/').then(registration=>registration?.update()).catch(()=>{});
  void refresh();setInterval(refresh,15000);setInterval(draw,1000);
  addEventListener('online',refresh);
  addEventListener('focus',()=>{draw();void refresh();});
  addEventListener('storage',event=>{
    if(shulSessionCleared(event,activeToken)){activeToken='';gate('signin','Sign in with an account that has Shul Screen View access.');}
    draw();void refresh();
  });
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){draw();void refresh();}});
}
void start();
