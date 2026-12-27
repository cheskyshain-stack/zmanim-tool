# Design references

## SlowBooks Pro

I reviewed the [nonprofit guide](https://github.com/VonHoltenCodes/SlowBooks-Pro-2026/blob/main/docs/nonprofit-module.md), [feature list](https://github.com/VonHoltenCodes/SlowBooks-Pro-2026/blob/main/docs/features.md), and [license](https://github.com/VonHoltenCodes/SlowBooks-Pro-2026/blob/main/LICENSE). The receivables engine uses original code and no SlowBooks data formats, code, AI relay or runtime.

- Separate a promise to give from actual money received. Schedule a recurring pledge as individual invoices. Keep already issued bills when ending the plan.
- A gift made without a pledge is distinct from an advance toward a future invoice. Keep ordinary public donations outside receivables. Never use a matching name to pay off a balance.
- Keep separate fund records and support writing off an unpaid remainder. Retain the original invoice and payment history.
- A donor acknowledgment depends on gift eligibility and the value of any benefits. The office prints account statements only. A paid seat or dues invoice should never automatically generate a tax deduction.

## Local decisions

The shul's existing donation page defines six campaigns. No merchant or deposit mapping has been inferred from their labels. The local engine records a split once across its exact fund shares. Its controls were tested with the earlier ShulStation example and the fictional Green household from the shul billing proposal. No live transaction data was copied into the demo.

## QuickBooks Online research for shul receivables

I reviewed Intuit’s US guidance for the workflows below. These are design references. The shul engine implements these workflows independently, without an Intuit account, API connection, or copied software.

| Intuit documentation | What it describes | Recommended shul behavior |
| --- | --- | --- |
| [Create invoices](https://quickbooks.intuit.com/learn-support/en-us/help-article/invoicing/create-invoices-quickbooks-online/L7gSzvCld_US_en_US) | Customer, invoice date, due date, terms, and line items | Bill a household for identifiable items. Store the fund and due date with the charge. |
| [Record invoice payments](https://quickbooks.intuit.com/learn-support/en-us/help-article/invoicing/record-invoice-payments-quickbooks-online/L4ZadDW7F_US_en_US) | Select open invoices for a customer and enter a partial amount if needed | Record a receipt once. Track how much applies to each selected invoice. Check both invoice and payment limits. Never match a public gift to dues by name. |
| [Credit memos and delayed credits](https://quickbooks.intuit.com/learn-support/en-us/help-article/customer-refunds-credits/create-apply-credit-memos-delayed-credits-online/L5kne9EiI_US_en_US) | A credit memo reduces a balance immediately, preserving the original invoice. A delayed credit can reduce a future invoice. | Link corrections to their original charges and record a reason. Separate adjustments from cash received and refunds. |
| [Recurring invoices](https://quickbooks.intuit.com/learn-support/en-us/help-article/recurring-transactions/create-recurring-transactions-quickbooks-online/L3WoKX2R8_US_en_US) | Schedule invoices from a template. Autopay involves separate customer authorization. | Preview dues dates and generate each occurrence once. A schedule alone never authorizes a debit. |
| [A/R aging](https://quickbooks.intuit.com/learn-support/en-us/help-article/accounts-receivable-reports/run-accounts-receivable-aging-report/L4N7PC2hg_US_en_US) | Summary balances and transaction-level overdue details | Distinguish total owed from past due. Age the remaining open amount by due date at the reporting cutoff. |
| [Returned payments](https://quickbooks.intuit.com/learn-support/en-us/help-article/receive-payments/record-returned-bounced-check-using-expense/L4O144llZ_US_en_US) and [voids](https://quickbooks.intuit.com/learn-support/en-us/help-article/list-management/void-delete-transactions-quickbooks-online/L5sZV8GYh_US_en_US) | Reopen the associated invoice when a payment bounces. Voiding retains a transaction record. | Keep a dated reversal linked to the original posting and its allocations. Preserve earlier statements and the staff audit trail. |
| [Processor voids and refunds](https://quickbooks.intuit.com/learn-support/en-us/help-article/journal-entries/void-refund-customer-payments-quickbooks-online/L9hA2VNB2_US_en_US) | Voiding a payment before processing differs from returning settled funds. | Verify status with the actual processor. A bookkeeping correction alone cannot send money back. Cardknox has its own rules and cutoffs. |

## Acceptance example

The Lakewood Commons billing plan uses a fictional household with $120 in overdue dues and a $180 pledge due later. Applying a $50 check to dues leaves $250 open, including $70 overdue. Applying $20 more to dues leaves $230 open and $50 overdue. If only the $50 check then bounces while the pledge is still current, the expected totals become $280 open and $100 overdue. The earlier reports should still show their original amounts.
