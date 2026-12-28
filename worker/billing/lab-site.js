// Hosted demo only. The site session grants access to a separate demo ledger.
// Scope is checked on every operation by the account service.
import {calendarConfig,calendarSession,restoreCalendarSession,calendarSessionWasCleared} from '/js/calendar/api.js';
import {demo} from './lab.js';
import {diagnostics} from './lab-diagnostics.js';
export {demo};
export const isSite=false; // Always show the warnings about fictional data in the shared import form.
export const canManage=()=>role==='manager';
export const request=diagnostics.request;

const space=new URLSearchParams(location.search).get('space')==='maple'?'maple':'commons';
let endpoint,token,role,accounting,checking,timer,closed=false;
function lock(message) {
    if(closed)return;
    closed=true;
    clearInterval(timer);
    token=role=null;
    document.querySelectorAll('dialog[open]').forEach(d=>d.close());
    const gate=document.createElement('main');
    gate.className='wrap account-gate';
    gate.innerHTML='<h1>Shul office demo</h1><p></p><a class="back" href="/tools/" target="_top">‹ My tools</a>';
    gate.querySelector('p').textContent=message;
    document.body.replaceChildren(gate);
    document.body.hidden=false;
    document.body.dataset.billingReady='';
}
function checkAccount() {
    if(closed||!token||calendarSession()?.token!==token) {
        lock('Sign in through My tools to open the demo.');
        throw new Error('Sign-in changed.');
    }
}
async function send(path,options={}) {
    checkAccount();
    const response=await fetch(endpoint+'/api/office-demo/'+space+'/'+path,{
        signal:AbortSignal.timeout(45000),...options,cache:'no-store',credentials:'omit',
        redirect:'error',referrerPolicy:'no-referrer',headers:{...options.headers,Authorization:'Bearer '+token},
    });
    checkAccount();
    if([401,403].includes(response.status)){
        lock(response.status===401?'Please sign in again.':'This account needs access to the demo workspace.');
        throw new Error('Demo permission required.');
    }
    return response;
}
function refreshAccess(){
    if(checking||closed)return checking;
    checking=(async()=>{
        const res=await send('access');
        if(!res.ok)throw new Error();
        const {role:next,accounting:enabled}=await res.json();
        if(accounting && !enabled)return lock('Accounting access changed. Reopen the demo to see your current tools.');
        accounting=enabled;
        checkAccount();
        if(!['manager','clerk'].includes(next)||(role && role!==next))throw new Error();
        role=next;
    })().catch(()=>lock('Unable to verify access. Reopen the demo through My tools.'))
        .finally(()=>{checking=null;});
    return checking;
}
async function start() {
    token=restoreCalendarSession()?.token;
    checkAccount();
    endpoint=await calendarConfig();
    if(!endpoint)throw new Error();
    await refreshAccess();
    checkAccount();
    diagnostics.install(send);
    const download=document.getElementById('journal');
    download.hidden=!canManage();
    download.onclick=async event=>{
        event.preventDefault();
        try{
            const res=await request('journal.csv');
            if(!res.ok)throw new Error();
            const file=await res.blob();
            checkAccount();
            const link=document.createElement('a');
            link.href=URL.createObjectURL(file);
            link.download=download.download;
            link.click();
            setTimeout(()=>URL.revokeObjectURL(link.href),30000);
        }catch{
            const status=document.getElementById('status');
            if(status)status.textContent='The demo journal could not be downloaded.';
        }
    };
    window.addEventListener('storage',event=>{if(calendarSessionWasCleared(event))lock('Please sign in again.');});
    window.addEventListener('home-tool-leave',()=>lock('Demo closed.'));
    window.addEventListener('pagehide',()=>{document.body.hidden=true;});
    window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
    const checkVisible=()=>{if(!document.hidden)refreshAccess();};
    document.addEventListener('visibilitychange',checkVisible);
    timer=setInterval(checkVisible,30000);
    await import('./app.js');
    checkAccount();
    document.body.hidden=false;
    document.body.dataset.billingReady='';
}
start().catch(()=>lock('The demo could not open. Try again through My tools.'));
