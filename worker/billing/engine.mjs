import { openDatabase, transaction, snapshot } from './storage.mjs';
import { ledgerFor } from './ledger.mjs';

export { BillingError, funds } from './policy.mjs';

export function openLedger({ path=':memory:', create=false, clock } = {}) {
    return ledgerFor(openDatabase(path,create), {transaction,snapshot,clock});
}
