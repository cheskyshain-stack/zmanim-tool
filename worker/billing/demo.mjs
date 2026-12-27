// Private loopback sandbox. It cannot select a file-backed ledger, proxy
// other services, authenticate site users or charge a payment method.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { openLedger, BillingError } from './engine.mjs';
import { seedSamples } from './samples.mjs';

const assets=new Map([
    ['/', ['console/index.html','text/html']],
    ['/bulk.js', ['console/bulk.js','text/javascript']],
    ['/groups.js', ['console/groups.js','text/javascript']],
    ['/transport.js', ['console/transport.js','text/javascript']],
    ['/app.js', ['console/app.js','text/javascript']],
    ['/style.css', ['console/style.css','text/css']],
    ['/calendar.mjs', ['calendar.mjs','text/javascript']],
]);
const demoCommands = new Set(['importHouseholds','bulkSchedule','groupChange','createGroup','household','invoice','payment','split','credit','apply','unapply',
    'refund','void','voidPayment','return','cancelCredit','schedule','pause','stop','run','hold','writeOff','reconcile']);

async function input(req) {
    if (req.headers['content-type']?.split(';')[0]!=='application/json') throw new BillingError('Use JSON.',415);
    const chunks=[];
    let length=0;
    for await (const chunk of req) {
        length+=chunk.length;
        if (length>524288) throw new BillingError('Request is too large.',413);
        chunks.push(chunk);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString()); }
    catch { throw new BillingError('Invalid JSON.',400); }
}

export function demoServer() {
    const ledger=openLedger();
    // The simulator is always a fictional manager. Never reuse this identity
    // in a host that serves real data.
    const principal=()=>({id:'sample_manager',role:'manager',verifiedAt:Date.now()});
    seedSamples(ledger,principal());
    const sampleList={type:'importHouseholds',names:Array.from({length:400},(_,i)=>'Sample family '+String(i+1).padStart(3,'0'))};
    const {review}=ledger.preview(principal(),sampleList);
    ledger.command(principal(),{...sampleList,review,key:'sample_households'});
    const server=createServer(async(req,res)=>{
        const host='127.0.0.1:'+server.address().port;
        res.setHeader('Cache-Control','no-store');
        res.setHeader('Referrer-Policy','no-referrer');
        res.setHeader('X-Content-Type-Options','nosniff');
        res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
        function send(payload,status=200,mime='application/json') {
            res.writeHead(status,{'Content-Type':mime+'; charset=utf-8'});
            res.end(mime==='application/json'?JSON.stringify(payload):payload);
        }
        try {
            if (req.headers.host!==host || (req.headers.origin && req.headers.origin!=='http://'+host))
                throw new BillingError('Local demo only.',403);
            const path=req.url;
            if (req.method==='GET') {
                if(path==='/favicon.ico') return send('',204,'image/x-icon');
                if(assets.has(path)) {
                    const [file,mime]=assets.get(path);
                    return send(readFileSync(new URL(file,import.meta.url)),200,mime);
                }
                if(path==='/api/office') return send(ledger.office(principal()));
                if(path==='/api/report') return send(ledger.report(principal()));
                if(path==='/api/reconciliation') return send(ledger.reconciliation(principal()));
                if(path==='/api/reminders') return send(ledger.reminders(principal()));
                const m=path.match(/^\/api\/households\/([1-9]\d*)$/);
                if(m) return send(ledger.statement(principal(),Number(m[1])));
                if(path==='/api/journal.csv') {
                    res.setHeader('Content-Disposition','attachment; filename="sample-journal.csv"');
                    return send(ledger.exportJournal(principal()),200,'text/csv');
                }
            }
            if(req.method==='POST' && ['/api/commands','/api/preview'].includes(path)) {
                if (req.headers.origin!=='http://'+host) throw new BillingError('Origin required.',403);
                const cmd=await input(req);
                if (path==='/api/preview') return send(ledger.preview(principal(),cmd));
                if (!demoCommands.has(cmd?.type)) throw new BillingError('Unavailable in the demo.',403);
                return send(ledger.command(principal(),cmd));
            }
            send({error:'Page not found.'},404);
        } catch(e) {
            if(e instanceof BillingError) return send({error:e.message},e.status);
            send({error:'Request failed. Review the ledger before retrying.'},500);
        }
    });
    server.on('close',()=>ledger.close());
    return server;
}
if(import.meta.main) {
    const server=demoServer();
    server.listen(0,'127.0.0.1',()=>{
        console.log('Sample accounts only. Open http://127.0.0.1:'+server.address().port+'/');
    });
}
