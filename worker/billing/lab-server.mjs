// Local rehearsal only. Never mount this identity or handler on the public site.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {openDatabase,transaction} from './storage.mjs';
import {sandbox,workspaces} from './lab.mjs';
import {BillingError,check} from './policy.mjs';

const assets=['app.js','bulk.js','groups.js','style.css','lab.js','lab.css','lab-payments.js','lab-payments.css',
    'lab-contacts.js','lab-contacts.css','lab-reports.js','lab-reports.css','lab-diagnostics.js','lab-books.js','lab-books.css','lab-gateway.js','lab-gateway.css'];
export function labServer(){
    const labs=new Map();
    const server=createServer(async(req,res)=>{
        const host='127.0.0.1:'+server.address().port;
        const origin='http://'+host;
        res.setHeader('Cache-Control','no-store');
        res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
        res.setHeader('X-Content-Type-Options','nosniff');
        res.setHeader('Referrer-Policy','no-referrer');
        function send(data,status=200,mime='application/json'){
            res.writeHead(status,{'Content-Type':mime+'; charset=utf-8'});
            res.end(mime==='application/json'?JSON.stringify(data):data);
        }
        try{
            check(req.headers.host===host && (!req.headers.origin||req.headers.origin===origin),'Local demo only.',403);
            check(req.method==='GET'||(req.method==='POST'&&req.headers.origin===origin),'Unsupported request.',403);
            const path=new URL(req.url,origin).pathname;
            if(req.method==='GET'){
                if(path==='/favicon.ico')return send('',204,'image/x-icon');
                let file=path==='/'?'lab.html':path==='/transport.js'?'lab-local.js':path.slice(1);
                if(assets.includes(file)||['lab.html','lab-local.js','calendar.mjs'].includes(file)){
                    const mime=file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':'text/javascript';
                    return send(readFileSync(new URL(file==='calendar.mjs'?file:'console/'+file,import.meta.url)),200,mime);
                }
            }
            const match=path.match(/^\/api\/(commons|maple)\/(.+)$/);
            check(match && Object.hasOwn(workspaces,match[1]),'Unknown page.',404);
            const [,space,route]=match;
            let body;
            if(req.method==='POST'){
                check(req.headers['content-type']?.split(';')[0]==='application/json','JSON required.',415);
                let size=0;
                const chunks=[];
                for await(const chunk of req){
                    size+=chunk.length;
                    check(size<=524288,'Request too large.',413);
                    chunks.push(chunk);
                }
                try{body=JSON.parse(Buffer.concat(chunks).toString());}
                catch{throw new BillingError('Invalid JSON.');}
            }
            if(!labs.has(space))labs.set(space,sandbox(openDatabase(':memory:'),transaction,{space}));
            const actor={id:'demo_office',role:'manager'};
            const output=labs.get(space).dispatch(actor,req.method,route,body);
            if(route==='journal.csv')return send(output,200,'text/csv');
            send(output);
        }catch(e){
            if(e instanceof BillingError)return send({error:e.message},e.status);
            send({error:'Unable to finish the demo request.'},500);
        }
    });
    server.on('close',()=>{for(const lab of labs.values())lab.close()});
    return server;
}
if(import.meta.main){
    const server=labServer();
    server.listen(0,'127.0.0.1',()=>console.log('Shul office demo with fictional data at http://127.0.0.1:'+server.address().port+'/'));
}
