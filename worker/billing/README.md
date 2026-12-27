# Lakewood Commons billing and balances

A private accounts receivable subledger, an office console with fictional records, and an optional job for scheduled invoices. The runtime uses Node.js 24.19 with its built-in SQLite database. No npm install, accounting subscription, AI service or network connection is needed to run the demo.

## Try the office

From the directory containing this file, run these commands in a terminal with Node.js 24.19 or a compatible newer version.

```sh
node --test test/*.test.mjs
node demo.mjs
```

Open the printed loopback address in a browser on the same computer. Stop with Ctrl+C. The local demo always starts with fresh example households. It does not accept a database path. Never enter real financial data or put this server behind a public proxy. It supplies a fictional manager identity and every local visitor to that process shares its in-memory data.

1. Search for **Green**. Look for $250 outstanding, including $70 overdue. Select the membership invoice and record a $20 check with reference SAMPLE-20. Confirm $230 outstanding and $50 overdue. Print the statement.
2. Open **Weiss**. Look at the final check split between the Building and Ravs funds. Recording the returned check against either portion reopens both invoices. Check **Funds** to verify the individual shares.
3. Schedule a monthly bill. Preview the first dates and the total, then use **Schedules → Issue due bills**. A second run skips issued invoices. Pause defers the missed invoices until the next run after resuming. Stop permanently cancels future and missed occurrences. It leaves the existing bills in place.
4. Use **Journal CSV** for a copy of the ledger with whole cents and separate debit and credit columns. These sample statements are billing records, never tax receipts.

## Library boundary

Use a dedicated private server process with a durable local filesystem. The Node service is separate from GitHub Pages and the existing calendar service. The build does not include it in the public site. It cannot run directly in a static site or an unmodified Cloudflare Worker.

- `openLedger()` creates a temporary database. Create a private file exactly once with `openLedger({path,create:true})`. Reopen with `openLedger({path})`. An existing file is never replaced. Keep all files, temporary staging files and exports outside a web root, repository or shared filesystem. Use a service-owned private directory and encrypted volume. On Unix the database must have mode 600 or stricter.
- The host must supply a **trusted** actor on each call. Map a verified, non-recycled account ID to one role server-side and recheck access on each request. Never construct an actor from submitted command fields. The library enforces permissions but does not implement identity verification or a web session.
- A manager's `verifiedAt` is the time in epoch milliseconds of the last successful strong verification. The five-minute window applies to exports, backups, audit reads, household approvals, credits, corrections, deposit matching, stopping schedules and closing periods. Fresh verification must come from the server's authentication service.
- `clerk` handles daily invoices, payments, applying available funds, holds and schedules. `viewer` has read-only office access. `scheduler` can only issue due invoices. `member` can call statement only for an explicitly approved household. Removing the link takes effect on the next read. A current link grants access to the household's full history. Member logins and invitation verification are future integration work.
- All amounts are positive whole US cents unless a signed net amount is specified. The maximum transaction amount is $9,999,999.99. Use calendar dates in YYYY-MM-DD form. The New York day controls issue dates. Prior-period reports reflect effective dates, including authorized backdated entries until the period is closed.
- Persist a single random operation key in the client for each intended submission and reuse it for every uncertain retry. A committed key is tied to the actor and payload. Financial history is append-only via the library. SQLite triggers prevent accidental updates and deletes, not changes by a database administrator. A reconciliation batch can be unmatched by an authorized manager in an open period and corrected with a new reference.

### Example for an isolated test

```js
import { openLedger } from './engine.mjs';
import { randomUUID } from 'node:crypto';
const db = openLedger();
const clerk = { id:'test-clerk', role:'clerk' };
const { today } = db.office(clerk);
const { id:householdId } = db.command(clerk,{
    type:'household', name:'Example family', key:randomUUID()
});
const invoice = db.command(clerk,{
    type:'invoice', householdId, fund:'bais', description:'Membership',
    amount:12000, date:today, due:today, key:randomUUID()
});
const payment = {
    type:'payment', householdId, fund:'bais', method:'check', reference:'EX-01',
    date:today, amount:5000, allocations:[{invoiceId:invoice.id,amount:5000}], key:randomUUID()
};
db.command(clerk,payment);
db.command(clerk,payment);
console.log(db.statement(clerk,householdId).open); // 7000
db.close();
```

## Operational details

| Interface | What it does |
| --- | --- |
| command(actor, command) | Accepts the exact command shapes in posting.mjs. Use the examples in test/workflows.test.mjs and test/engine.test.mjs. Each command and all its ledger effects commit in one SQLite transaction. |
| office(actor, asOf), statement(actor, householdId, asOf), report(actor, asOf) | Household totals, detailed activity and six fund totals with aging and control accounts. Omit asOf for current schedules and holds. The account list shows the current directory even with a historical cutoff. |
| reminders(actor) | Returns overdue candidates, excluding paid, disputed and held invoices and accounts needing unapplied-credit review for that fund. Sends nothing. |
| reconciliation(actor) | Shows receipts and reversals with deposit matches, netting fees only for the bank comparison. Match all portions of one split together. |
| exportJournal(actor, asOf), audit(actor) | Formula-protected CSV of paired postings, or command history showing actor, time and result. Only successful mutations appear in that history. |
| backup(actor, destination) | Creates a verified SQLite snapshot without overwriting an existing file. Use a private directory on a filesystem that supports hard links. Restore a separate copy with openLedger({path}) and compare balances, journal and audit before switching hosts. |
| node run-due.mjs /absolute/path/to/ledger.sqlite | Optional local job for a trusted scheduler. Invoke daily if approved. Catch-up uses an immutable slot per schedule and never initiates a charge. No job is installed by the demo. |

Funds map to the shul's six campaign labels. A split is a single recorded receipt with explicit fund portions. These are internal accounting categories and do not establish any Cardknox merchant, bank account or authority to move money between recipients. Report outstanding bills and unapplied money separately. The arithmetic net balance may include money restricted to a different fund. It is unsuitable as a checkout amount.

A manual payment must represent money already confirmed. A void corrects a mistaken entry and frees its reference after the void date. A return records an actual reversal and keeps that reference reserved. A credit memo cannot become a cash refund. To record a partial refund, first release the relevant allocation. A partially refunded split cannot be reversed in full again. Review such exceptions with the bookkeeper. Fees in deposit matches are reconciliation metadata and are not posted to a general ledger.

## Before real use

1. Agree with the bookkeeper on starting balances, valid uses of each fund, treatment of pledges, DAF eligibility, accounting exports and retention. This is a receivables subledger, not a payroll system or statutory financial statements. Use one fund per invoice. Review overlapping or successor schedules before approval.
2. Provision a private authenticated host with staff MFA, short secure sessions, CSRF protection, rate limits and access logs. Use independently verified household invitations. Do not grant billing by matching phone-book data. Restrict access to exports and printouts. Recheck isolation in the actual deployed login system.
3. Enable encryption, scheduled backups and alerts, test restoration, and keep a separate audit archive. File permissions alone do not encrypt data. Summary views currently read the journal for the selected period. Load-test representative volume before migration.
4. Verify the authorized merchant and settlement path for each fund. Use Cardknox sandbox credentials, a hosted or tokenized capture flow, unique intents, server-side status checks, verified events and reconciliation. No live gateway, card fields, automatic debits, email delivery, public donation import or My tools link is enabled here. Never use the manual entry endpoint as a processor callback.
5. Obtain an independent security review, reconcile a small pilot with the office and get approval before public rollout.

See [research notes](research.md) for the workflow references. The test files contain fictional data only.
