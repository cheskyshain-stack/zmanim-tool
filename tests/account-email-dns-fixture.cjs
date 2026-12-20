// Deterministic DNS only. These fixtures never contact a real resolver or mailbox.
const path=require('node:path');
const runtime=path.resolve(__dirname,'../worker/calendar');
const {Response:WorkerResponse}=require(require.resolve('miniflare',{paths:[runtime]}));
function accountEmailDnsResponse(request,lookup){
 const url=new URL(request.url);
 if(url.hostname!=='cloudflare-dns.com'||url.pathname!=='/dns-query')return null;
 const name=url.searchParams.get('name'),type=url.searchParams.get('type');
 const data=lookup?lookup(name,type,request):{Status:0,Answer:type==='MX'?[{name,type:15,TTL:300,data:'10 mail.synthetic.test.'}]:[]};
 if(data instanceof Error)throw data;
 return new WorkerResponse(JSON.stringify(data),{headers:{'Content-Type':'application/dns-json'}});
}
function accountEmailDnsOutbound(request){
 const response=accountEmailDnsResponse(request);
 if(!response)throw Error('Unexpected outbound request in an isolated account fixture.');
 return response;
}
module.exports={accountEmailDnsResponse,accountEmailDnsOutbound};
