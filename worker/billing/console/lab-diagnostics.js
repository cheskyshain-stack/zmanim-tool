// Record a diagram of visible controls, never a screen capture or a serialized DOM.
const sections=new Set(['desk','manager','accounts','contacts','household','invoices','reports','notices','donations',
    'payments','member','groups','group','schedules','funds','import','settings','activity','issues','clock','books','gateway']);
function snapshot(code,status) {
    const name=location.hash.slice(1).split('/')[0]||'desk';
    const ua=navigator.userAgent;
    const browser=/Firefox|FxiOS/.test(ua)?'Firefox':/Chrom|CriOS|Edg/.test(ua)?'Chromium':/Safari/.test(ua)?'Safari':'Other';
    const clamp=n=>Math.max(1,Math.min(10000,n));
    const width=clamp(innerWidth),height=clamp(innerHeight),blocks=[];
    const pct=(n,limit)=>Math.max(0,Math.min(100,Math.round(n/limit*100)));
    const selectors=['.card,dialog[open]','h1,h2','button,input,select,textarea','#sidebar,.lab-top','table'];
    for (const [kind,selector] of selectors.entries()) {
        for (const element of document.querySelectorAll(selector)) {
            if (blocks.length>=60) break;
            const r=element.getBoundingClientRect();
            const x=pct(r.left,width),y=pct(r.top,height),w=pct(r.right,width)-x,h=pct(r.bottom,height)-y;
            if(w>0&&h>0)blocks.push([x,y,w,h,kind]);
        }
    }
    return {section:sections.has(name)?name:'other',code,status,browser,online:navigator.onLine,width,height,blocks};
}
let send, last=0, remaining=10;
async function log(code,status=0) {
    if(!send) return false;
    if(code!=='test') {
        if(remaining<=0 || Date.now()-last<10000)return false;
        remaining--;
        last=Date.now();
    }
    try{
        const res=await send('lab/issues',{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify(snapshot(code,status))});
        return res.ok;
    }catch{return false;}
}
export const diagnostics={
    log,
    install(transport) {
        if(send)return;
        send=transport;
        window.addEventListener('error',()=>log('browser'));
        window.addEventListener('unhandledrejection',()=>log('promise'));
    },
    async request(path,options) {
        try {
            const result=await send(path,options);
            if(result.status>=500)void log('request',result.status);
            return result;
        }catch(error){void log('request');throw error;}
    },
};
const labels={browser:'Page error',request:'Request failed',loading:'View failed to load',promise:'Unhandled operation',server:'Demo service error',test:'Test report'};
function layout(item) {
    if(!item.blocks?.length)return '<p>No visible controls recorded.</p>';
    const color=['#d7e1e6','#579dc0','#179164','#2c4253','#90a4b1'];
    const ratio=Math.max(.5,Math.min(2.3,item.width/item.height));
    return `<svg class="masked-layout" role="img" aria-label="Masked screen layout" viewBox="0 0 ${100*ratio} 100">
        ${item.blocks.map(([x,y,w,h,type])=>`<rect x="${x*ratio}" y="${y}" width="${w*ratio}" height="${h}" rx=".6" fill="${color[type]}"/>`).join('')}
        </svg>`;
}
export async function issuesPage({screen,read,post,refresh,esc,current}){
    const items=await read('lab/issues');
    if(!current())return;
    screen.innerHTML=`<div class="desk-title"><h1>Error reports</h1><button id="test-report">Create test report</button></div>
        <p>Owner only · ${items.filter(i=>!i.resolved).length} open · Last 100 reports</p>
        <p class="masked-caption">The sketch shows where controls appeared. It omits names, text, field values, URLs and credentials.</p>
        <p role="alert" id="issue-error"></p>
        ${items.map(i=>`<section class="card pad issue-card">
            <div>${layout(i)}</div>
            <div><h2>#${i.id} · ${esc(labels[i.code])}</h2><p>${esc(i.section)} · ${esc(new Date(i.created).toLocaleString())}</p>
            <p>${i.browser?`${esc(i.browser)} · ${i.width} × ${i.height} · ${i.online?'Online':'Offline'}`:'Service'}${i.status?' · HTTP '+i.status:''}</p></div>
            <div><p class="${i.resolved?'paid':'late'}">${i.resolved?'Resolved':'Open'}</p><button data-report="${i.id}">${i.resolved?'Reopen':'Resolve'}</button></div>
        </section>`).join('')||'<div class="card pad">No errors reported in this demo.</div>'}`;
    for(const button of screen.querySelectorAll('[data-report],#test-report'))button.onclick=async()=>{
        button.disabled=true;
        try {
            const item=items.find(i=>i.id===Number(button.dataset.report));
            if(item)await post('lab/resolve',{id:item.id,resolved:!item.resolved});
            else if(!await log('test'))throw new Error();
            if(current())refresh(item?'Report updated.':'Test report recorded.');
        } catch{
            if(!current())return;
            button.disabled=false;
            screen.querySelector('#issue-error').textContent='Update unconfirmed. Refresh the report list before trying again.';
        }
    };
}
