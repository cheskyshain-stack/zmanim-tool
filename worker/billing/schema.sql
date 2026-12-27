-- One private ledger per organization. Amounts are USD cents. A command and
-- all resulting postings become visible together, even for a split receipt.
CREATE TABLE commands (
    key TEXT PRIMARY KEY,
    actor TEXT NOT NULL,
    type TEXT NOT NULL,
    recordedAt TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    result TEXT NOT NULL
) STRICT;

CREATE TABLE households (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL,
    commandKey TEXT NOT NULL REFERENCES commands(key) DEFERRABLE INITIALLY DEFERRED
) STRICT;

CREATE TABLE schedules (
    id INTEGER PRIMARY KEY,
    householdId INTEGER NOT NULL REFERENCES households,
    fund TEXT NOT NULL,
    description TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 999999999),
    start TEXT NOT NULL,
    frequency TEXT NOT NULL CHECK(frequency IN ('monthly','quarterly','yearly')),
    terms INTEGER NOT NULL CHECK(terms BETWEEN 0 AND 365),
    occurrences INTEGER NOT NULL CHECK(occurrences BETWEEN 1 AND 600),
    commandKey TEXT NOT NULL REFERENCES commands(key) DEFERRABLE INITIALLY DEFERRED,
    UNIQUE(id,householdId,fund)
) STRICT;

CREATE INDEX schedule_households ON schedules(householdId,fund);

CREATE TABLE pauses (
    id INTEGER PRIMARY KEY,
    scheduleId INTEGER NOT NULL REFERENCES schedules, paused INTEGER NOT NULL CHECK(paused IN (0,1)),
    commandKey TEXT NOT NULL UNIQUE REFERENCES commands(key) DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE INDEX pause_history ON pauses(scheduleId,id);

-- Local approval by an authorized officer. A name or email never grants access.
CREATE TABLE approvals (
    id INTEGER PRIMARY KEY,
    householdId INTEGER NOT NULL REFERENCES households,
    subject TEXT NOT NULL, allowed INTEGER NOT NULL CHECK(allowed IN (0,1)),
    commandKey TEXT NOT NULL UNIQUE REFERENCES commands(key) DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE INDEX latest_link ON approvals(subject,householdId,id);

CREATE TABLE stops (
    scheduleId INTEGER PRIMARY KEY REFERENCES schedules, reason TEXT NOT NULL,
    commandKey TEXT NOT NULL UNIQUE REFERENCES commands(key) DEFERRABLE INITIALLY DEFERRED
) STRICT;

CREATE TABLE periods (
    through TEXT PRIMARY KEY,
    commandKey TEXT NOT NULL UNIQUE REFERENCES commands(key) DEFERRABLE INITIALLY DEFERRED
) STRICT;

-- Each row is one balanced debit/credit pair. Linked entries can only
-- reference a posting for the same household AND fund.
CREATE TABLE entries (
    id INTEGER PRIMARY KEY,
    commandKey TEXT NOT NULL REFERENCES commands(key) DEFERRABLE INITIALLY DEFERRED,
    householdId INTEGER NOT NULL REFERENCES households,
    fund TEXT NOT NULL, date TEXT NOT NULL, kind TEXT NOT NULL, description TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 999999999),
    debit TEXT NOT NULL, credit TEXT NOT NULL CHECK(debit<>credit),
    invoiceId INTEGER, receiptId INTEGER, due TEXT, method TEXT, reference TEXT,
    scheduleId INTEGER, slot INTEGER,
    UNIQUE(id,householdId,fund),
    FOREIGN KEY (invoiceId,householdId,fund) REFERENCES entries(id,householdId,fund),
    FOREIGN KEY (receiptId,householdId,fund) REFERENCES entries(id,householdId,fund),
    FOREIGN KEY (scheduleId,householdId,fund) REFERENCES schedules(id,householdId,fund),
    UNIQUE(scheduleId,slot),
    CHECK((slot IS NULL) = (scheduleId IS NULL)),
    CHECK((kind='invoice') = (due IS NOT NULL) AND (due IS NULL OR due>=date)),
    CHECK((kind IN ('payment','credit')) = (method IS NOT NULL)),
    CHECK((kind IN ('apply','unapply','void','writeOff')) = (invoiceId IS NOT NULL)),
    CHECK((kind IN ('apply','unapply','refund','return','voidPayment','cancelCredit')) = (receiptId IS NOT NULL))
) STRICT;
CREATE INDEX by_household ON entries(householdId,date,id);
CREATE INDEX by_invoice ON entries(invoiceId,date);
CREATE INDEX by_receipt ON entries(receiptId,date);
CREATE INDEX by_command ON entries(commandKey);
CREATE INDEX by_day ON entries(date,id);
CREATE UNIQUE INDEX single_void ON entries(invoiceId) WHERE kind='void';
CREATE INDEX receipt_reference ON entries(method,lower(reference),householdId,fund)
    WHERE kind='payment' AND reference<>'';

-- Matching a deposit/report to a payment is separate from crediting an invoice.
CREATE TABLE matches (
    id INTEGER PRIMARY KEY, entryId INTEGER NOT NULL REFERENCES entries,
    batch TEXT NOT NULL, settled TEXT NOT NULL, fee INTEGER NOT NULL CHECK(fee>=0),
    commandKey TEXT NOT NULL REFERENCES commands(key) DEFERRABLE INITIALLY DEFERRED
) STRICT;

CREATE INDEX matched_entry ON matches(entryId);
CREATE INDEX deposit_batch ON matches(batch COLLATE NOCASE);
CREATE TABLE unmatched (
    id INTEGER PRIMARY KEY, batch TEXT NOT NULL UNIQUE COLLATE NOCASE,
    reason TEXT NOT NULL,
    commandKey TEXT NOT NULL UNIQUE REFERENCES commands(key) DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE VIEW active_matches AS SELECT * FROM matches m WHERE NOT EXISTS
    (SELECT 1 FROM unmatched u WHERE u.batch=m.batch);

CREATE TABLE holds (
    id INTEGER PRIMARY KEY, invoiceId INTEGER NOT NULL REFERENCES entries,
    active INTEGER NOT NULL CHECK(active IN (0,1)), reason TEXT NOT NULL,
    commandKey TEXT NOT NULL UNIQUE REFERENCES commands(key) DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE INDEX hold_history ON holds(invoiceId,id);
