import { DurableObject } from 'cloudflare:workers';
import { database } from './service.mjs';
import { sandbox, workspaces } from './lab.mjs';
import { BillingError, check } from './policy.mjs';

const response=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});

// Own Durable Object namespace. The production scheduler cannot address it,
// even if a caller sends the live ledger's name or an arbitrary organization.
export class ShulOfficeDemo extends DurableObject {
    dispatch(space,actor,method,path,body) {
        try {
            check(Object.hasOwn(workspaces,space) && (space==='commons' || actor.role==='manager'),'Workspace unavailable.',403);
            check(this.ctx.id.equals(this.env.OFFICE_DEMO.idFromName(space)),'Wrong workspace.',403);
            this.lab ??= sandbox(database(this.ctx.storage),(_,fn)=>this.ctx.storage.transactionSync(fn),{space});
            const value=this.lab.dispatch(actor,method,path,body);
            if(path==='journal.csv')return new Response(value,{headers:{'Content-Type':'text/csv; charset=utf-8',
                'Content-Disposition':'attachment; filename="demo-journal.csv"','Cache-Control':'no-store'}});
            return response(value);
        } catch(e) {
            if(e instanceof BillingError)return response({error:e.message},e.status);
            return response({error:'The demo could not complete this request. Check its activity before retrying.'},500);
        }
    }
}
