# Lakewood Commons billing and balances

The staff tool and the local demo use the same receivables ledger, scheduling rules and office screens. The website stores financial records in a private SQLite Durable Object. The loopback demo runs on Node.js 24.19 with built-in SQLite and fictional data. Neither version initiates card charges, bank debits, emails or text messages.

## Staff workflow

1. In **My tools → People & access**, the owner can switch on **Billing & balances** for a staff login or a new invitation. The owner has access automatically. No existing calendar, phone book, seating or general login implies financial access.
2. Open **My tools → Billing & balances**. Use **Add many** to paste one column of household names without a heading. Review repeated or existing names. The import creates only new zero-balance accounts. It never associates people with site logins or reads the phone book. Distinguish households that share a name before billing.
3. Choose **Groups → New group** and give it a unique name. Select everyone, select the current search results, or tick individual households. Check **Selected** and **Unselected**. A batch can include 1–1,000 households. Each gets its own schedule. The membership preset starts at 12 monthly invoices. For another yearly item choose **Annual charge** and give it a specific description such as “High Holiday seats”. Its default is three yearly invoices. Both counts are editable up to 600. Quarterly and single invoices are also supported. Schedules end after their selected count.
4. Choose the fund, price per household, first date, frequency, invoice count and payment terms. **Review billing** shows the included and skipped households, dates, per-cycle total, full scheduled amount and amount to issue today. Confirm after checking those figures. A start date of today issues each first bill immediately. A future date creates no balance until that date. No group backdating.
5. Check **Households** for running balances and **Schedules** for future invoices. A payment must already be confirmed before recording it. Staff can pause and resume individual schedules outside groups. Resuming catches up missed dates. The owner can stop future invoices, make corrections and export the journal. Removing billing access takes effect on subsequent requests for the current session as well.

## Managing saved groups

Each group sets the rate, fund, description and billing dates for one obligation. A household can belong to several groups, such as monthly membership and annual seats. Rates and dates are fixed for the agreed term. To change them, remove the affected households from the old group on the appropriate date and review their new schedule. Existing unnamed schedules remain independent. **Batch schedules** also lets staff create separate schedules by leaving the group name blank.

In **Groups**, open a group and choose its invoice date. Check the roster, changes from the previous bill, scheduled total and due date. Search by name or account number. After all of today's bills are issued, the group opens on the next date. Either the owner or a staff member granted billing access can review and confirm a roster change.

- **Add** starts the household on the chosen bill. Joining a January 31 schedule in February keeps March 31 as the next date. Adding someone for today issues their bill on confirmation.
- **Skip one bill** omits only this installment. The next scheduled installment resumes automatically if there is one. There is no catch-up for skipped dates. A skip preserves any later planned departure, return or skipped bill. Review shows the actual next invoice date for each household when dates differ.
- **Remove** stops billing from the selected date, including that date. A later planned return in this group is canceled and shown in review. The household can be added again on a future date.

Issued invoices, historical balances and other groups remain unchanged. An overdue invoice from before an effective change still belongs on the account. An unissued installment from before the change can still be issued. Use the existing owner correction process to fix an issued invoice. Verify manual invoices separately before entering them.

The server recalculates every group review inside the write transaction. Changes to eligibility, terms or the New York day require another review. Idempotency keys make the same request safe to retry after an uncertain reply. Overlap checks compare billed periods within the same household and fund, including unissued paused periods and non-void issued invoices. Standard dues descriptions are grouped. Other descriptions use normalized text. Review distinct spellings and any manual bills with unusual service periods separately. A manual invoice with no clear term covers its issue month for this check.

## Website integration

The static build publishes only the console HTML, styles, browser scripts, calendar math and authenticated transport under `dist/billing/`. The page verifies the active session before reading financial data. The existing account worker checks the permission on every request and supplies the verified actor to a dedicated SQLite Durable Object via the BOOKS binding. This ledger has no public routes. The account service never forwards the session bearer token or password to the ledger. No balances or household records are written to device storage by the app.

The previously verified site password must be confirmed again after 30 minutes for billing access, and after five minutes for bulk changes, owner exports and corrections, billing grants or invitations. Verification for granting access never prevents revocation. Sensitive actions remain owner-only even with a fresh staff login. The office checks the current permission periodically while visible and when reopened. Sign-out and tool exit clear its display. The shared login does not provide MFA.

The scheduler has two daily passes at 05:15 and 06:15 UTC, both after midnight in New York. The second pass covers a missed attempt. A unique schedule and installment pair prevents repeated runs from issuing the same invoice twice. The scheduler uses the current New York day and catches up missed dates. See `service.mjs`, `ledger.mjs`, `bulk.mjs` and `posting.mjs`.

**Release order after approval.** The calendar workflow runs isolated tests and deploys the account service with its private ledger in a separate namespace. Existing calendar and lectures databases are unchanged. The Pages workflow checks that the account service can reach the private schema before publishing the website. Verify anonymous denial, a limited test grant and removal, an empty ledger, scheduled triggers, monitoring and recovery before entering real data. Never seed the hosted ledger from demo records. Rolling back the website must leave the private storage and transaction history intact. Pause scheduled issuance separately if a rollback requires that. No release is performed by these checks.

From the repository root with the existing locked dependencies in `worker/calendar` and `tests` and Playwright browsers installed, run the isolated checks.

```sh
python3 build-offline.py
node --test tests/billing.mjs tests/account-access.mjs
node tests/billing-service.cjs
node tests/billing-browser.cjs
node tests/billing-groups-browser.cjs
node tests/account-permissions-browser.cjs
worker/calendar/node_modules/.bin/wrangler deploy --dry-run --config worker/calendar/wrangler.jsonc
```

## Shul office demo

Use **My tools → Shul office demo** on a build with the demo service enabled. The separate **Shul office demo** switch in **People & access** grants testers access to the shared fictional office. The manager dashboard groups tasks by household, receivables, payments, communication and office controls. The **+ New** menu works throughout the office. Search for a household or enter an invoice number such as **Invoice #1**.

| Area | What to try |
| --- | --- |
| Households and contacts | Open household 1, edit optional address, phone, text number, email and relatives. Use numbers in the 555-0100 through 555-0199 range and email at example.test. Review delivery preferences after changing a destination. |
| Billing groups | Compare monthly membership for 300 families, quarterly building pledges for 85 and annual seats for 152. The groups overlap. Review a one-cycle skip and check the next roster. |
| Invoices | Choose an invoice and use **Receive payment** for manual receipts or **Preview member payment** to test the other side. A manual receipt represents money already received. |
| Member portal | Choose a fictional household, pay some or all of one open invoice, schedule installments or make a recurring gift. Choose an approval or a decline and confirm. Check the receipt and household ledger. Only the staff preview can switch households. |
| Donations and payments | The six funds take simulated donations. Review card approvals and declines. Use **All payment methods** to include cash and checks and to see net receipts after refunds and returns. |
| Statements & notices | Preview invoice notices, due reminders and prior-quarter statements. Review exclusions and add copies to the demo outbox. No delivery service is connected. |
| Demo date | Select the date at the top. Advance by up to 93 days per run. This processes new bills, test payments and notice copies in that order. The date is shared across testers in one workspace. A stale starting date is rejected. |
| Reports | Compare outstanding balances, aging, receipts and funds. Filter, print and export matching rows. The owner can also export the journal. The activity log shows the last 150 actions by role. |
| Error reports | The owner can create a test report, review a masked layout and resolve or reopen a report. Browser errors, rejected promises, failed loads and server faults produce limited diagnostics. Client reporting is best effort with throttling. The latest 100 reports per workspace are kept. |

### Sandbox accounting and gateway activity

In **Shul office demo → Settings**, the owner can grant Accounting to a tester who already has access to the demo. Changing the tester's site tool permissions resets this additional grant. The accounting permission is checked by the service, limited to fictional records and independent of Billing & balances. An accountant can see the ledger, post and reverse manual entries, review gateway transactions, reconcile deposits and close periods. The owner handles gateway adjustments and controls access. The operator number in the activity log links an action to the tester shown to the owner in Settings.

1. Open **Accounting → General ledger**. Household postings flow into the chart by fund. An invoice debits receivables and credits billed income. Payment first enters clearing and credits unapplied receipts, then allocation reduces the outstanding balance. Posting a receipt does not create new income. Use Journal entry for a balanced expense or an opening balance. Reverse a mistake with a dated reason. Manual postings cannot change the receivables control accounts.
2. Open **Gateway activity → New test transaction**. Stage an approved $100 direct payment and choose **Sync history** twice. Check the comparison by merchant. One approval should be waiting for review. Match to one household and invoice, record a gift, leave it unapplied, or link a matching transfer already on file. Check the new receipt, its original processor date and its effect on the balance. The gateway uses fictional merchant assignments and references. The accounting date for an imported payment is the review day.
3. Try a lost response with a saved test profile. Sync the history and resolve the original attempt before trying again. Also try an expired or declined profile. **External schedules** marks collections already handled elsewhere. The simulator blocks a competing collection in that household and fund. A known pending approval can put a due installment on hold. Once resolved, resume from Payments to skip elapsed dates and keep only future installments. Unidentified payers always need human review.
4. In **Bank reconciliation**, match the $100 receipt with a $3 fee to a $97 deposit. Compare the ledger, trial balance, income statement and balance sheet by fund. Bank statement verification compares the entered ending balance to the bank account in the demo. There is no bank feed. Review unmatched items, transaction dates and any stale statement before closing a period. A close protects all funds through that date and affects every tester sharing that demo.
5. Test the owner controls on a separate example by issuing a refund, void or chargeback and reviewing the reversal. Use **Demo date** to exercise later bills, history sync, plans and notices.

**Before a future processor connection.** Confirm merchant IDs and fund assignments independently of the six example merchants. Confirm reporting permissions for each account and compare gateway, payment-page and externally scheduled test transactions with portal exports and settlement totals. Use the provider reference as text, scoped to its merchant. Track import windows, pagination, late updates and adjustments. Reconcile against deposits and chargeback statements separately. Use notifications only as an additional signal. Verify vault access and consent for each merchant and household before initiating a new charge. Do not transfer card numbers or use a reporting import to create a second charge. No real API key, card token, settlement file or contact import is needed in this demo.

### Scope and data separation

- The web build places the demo console in `dist/office-demo/` and uses the authenticated `/api/office-demo/` routes. The owner or an explicitly granted user can access the Lakewood Commons demo. Only the owner can switch to the smaller Maple Hill Shul demo in Settings. Each has its own SQLite database in the OFFICE_DEMO namespace. Neither is a copy of the BOOKS database. The production scheduler never advances demo dates.
- The owner retains manager corrections, journal export, diagnostics and workspace switching. Delegated testers are clerks. Their actions affect the shared sample data for everyone in that workspace. No demo permission grants live billing access or access to actual members. The member portal here is a staff simulation. A real member login must be bound to a verified household and restricted by the server on every read and write.
- Use only invented information. The simulator accepts two fixed test card profiles and has no card number, CVV or API key input. A successful simulation records an internal transfer. A decline leaves balances unchanged. Scheduled attempts consume one scheduled slot even if declined. Paying an invoice in full, voiding it or placing it on hold ends its active payment plan. Reopening a bill does not renew authorization.
- Browser reports contain only a page category, error category, HTTP status, browser family, connectivity, viewport size and a layout of rectangles. The service rejects arbitrary fields. No text, form values, raw screenshots, URLs or stack traces are collected. Reports may be lost during network outages. Service errors get a separate record without exception details.
- No Cardknox key is configured. Before connecting the sandbox, confirm the participating merchant for each fund and which vaulted customer and payment method references that merchant can use. Match the correct household explicitly. Obtain payment authorization. Keep provider credentials server-side, tokenize with the provider, verify callbacks, deduplicate attempts and reconcile settlements, reversals and declines before testing any real money.
- The two sample workspaces demonstrate separate ledgers. Independent shul websites, provisioning, per-shul identity, support access and remote incident management require a separate rollout. Larger histories will also need server-side filtering and pagination of registers.

### Run the expanded demo locally

With Node.js 24.19, from the repository root run `node worker/billing/lab-server.mjs` and open the loopback address printed by the server. Stopping the process discards both in-memory workspaces. This local server assumes a fictional owner and must stay on loopback. The hosted demo uses the site login and retains the sample workspaces across visits.

After installing the existing test dependencies and building the website, run the following isolated checks.

```sh
node --test tests/billing.mjs
node tests/office-demo-service.cjs
node tests/office-demo-browser.cjs
node tests/office-demo-site.cjs
```

## Try the original billing office

For the local demo, from the directory containing this file, run these commands in a terminal with Node.js 24.19 or a compatible newer version.

```sh
node --test test/*.test.mjs
node demo.mjs
```

Open the printed loopback address in a browser on the same computer. Stop with Ctrl+C. The local demo always starts with fresh example households. It does not accept a database path. Never enter real financial data or put this server behind a public proxy. It supplies a fictional manager identity and every local visitor to that process shares its in-memory data.

1. Search for **Green**. Look for $250 outstanding, including $70 overdue. Select the membership invoice and record a $20 check with reference SAMPLE-20. Confirm $230 outstanding and $50 overdue. Print the statement.
2. Open **Weiss**. Look at the final check split between the Building and Ravs funds. Recording the returned check against either portion reopens both invoices. Check **Funds** to verify the individual shares.
3. Schedule a monthly bill. Preview the first dates and the total, then use **Schedules → Issue due bills**. A second run skips issued invoices. Pause defers the missed invoices until the next run after resuming. Stop permanently cancels future and missed occurrences. It leaves the existing bills in place.
4. Use **Journal CSV** for a copy of the ledger with whole cents and separate debit and credit columns. These sample statements are billing records, never tax receipts.

## Standalone Node library

For offline testing or a separate service, use a dedicated process with a durable local filesystem. Never run the Node demo as the website backend. Keep a private backup before migrating. First open upgrades v1 or v2 to v3 atomically, preserving existing IDs, entries, schedules and commands. The v3 migration adds group tables and a view. After creating groups, use a group-aware scheduler for every run. An older scheduler cannot enforce group start and end dates.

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
| preview(actor, command) | Read-only review of importHouseholds or bulkSchedule. Supply the returned review value and a fresh key with the identical command to commit. |
| command(actor, command) | Accepts the exact command shapes in posting.mjs and bulk.mjs. Use the examples in test/workflows.test.mjs and test/engine.test.mjs. Each command and all its ledger effects commit in one SQLite transaction. |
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
2. Review staff MFA, session policy, origin controls, rate limits and access logs with the office. Use independently verified household invitations. Do not grant billing by matching phone-book data. Restrict access to exports and printouts. Recheck isolation in the actual deployed login system.
3. Enable encryption, scheduled backups and alerts, test restoration, and keep a separate audit archive. File permissions alone do not encrypt data. Summary views currently read the journal for the selected period. Load-test representative volume before migration.
4. Verify the authorized merchant and settlement path for each fund. Use Cardknox sandbox credentials, a hosted or tokenized capture flow, unique intents, server-side status checks, verified events and reconciliation. The staff tool has no live gateway integration, card fields, automatic debits, email delivery or public donation import. Never use the manual entry endpoint as a processor callback.
5. Obtain an independent security review, reconcile a small pilot with the office and get approval before public rollout.

See [research notes](research.md) for the workflow references. The test files contain fictional data only.
