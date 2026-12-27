// Optional local job for the private host. It can only issue scheduled bills
// against an existing ledger. There is no payment, messaging or network client.
import { openLedger } from './engine.mjs';
import { randomUUID } from 'node:crypto';
import { isAbsolute } from 'node:path';

if (!process.argv[2] || !isAbsolute(process.argv[2])) {
    throw new Error('Usage: node run-due.mjs /absolute/path/to/existing-ledger.sqlite');
}
const ledger=openLedger({path:process.argv[2]});
try {
    const result=ledger.command({role:'scheduler',id:'due-invoices'}, {type:'run',key:randomUUID()});
    console.log(JSON.stringify(result));
} finally { ledger.close(); }
