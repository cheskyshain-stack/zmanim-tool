// Both SQLite hosts use the same tables and immutable financial history.
const tables=['commands','entries','households','schedules','approvals','pauses','stops','periods','holds','matches','unmatched'];

export function protectHistory(db, names=tables) {
    for (const table of names) {
        for (const op of ['UPDATE','DELETE']) {
            db.exec(`CREATE TRIGGER forbid_${table}_${op} BEFORE ${op} ON ${table}
                BEGIN SELECT RAISE(ABORT,'Financial history is append-only'); END`);
        }
    }
}

export function installGroups(db) {
    db.exec(`CREATE TABLE billing_groups (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        description TEXT NOT NULL,
        amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 999999999),
        frequency TEXT NOT NULL CHECK(frequency IN ('monthly','quarterly','yearly')),
        fund TEXT NOT NULL,
        terms INTEGER NOT NULL CHECK(terms BETWEEN 0 AND 365),
        start TEXT NOT NULL,
        occurrences INTEGER NOT NULL CHECK(occurrences BETWEEN 1 AND 600),
        commandKey TEXT NOT NULL UNIQUE REFERENCES commands(key) DEFERRABLE INITIALLY DEFERRED
    ) STRICT;
    CREATE TABLE group_members (
        scheduleId INTEGER PRIMARY KEY REFERENCES schedules(id),
        groupId INTEGER NOT NULL REFERENCES billing_groups(id),
        firstSlot INTEGER NOT NULL CHECK(firstSlot BETWEEN 0 AND 599)
    ) STRICT;
    CREATE INDEX group_roster ON group_members(groupId,scheduleId);
    CREATE TABLE group_exits (
        scheduleId INTEGER NOT NULL REFERENCES group_members(scheduleId),
        endSlot INTEGER NOT NULL CHECK(endSlot BETWEEN 0 AND 600),
        commandKey TEXT NOT NULL REFERENCES commands(key) DEFERRABLE INITIALLY DEFERRED,
        PRIMARY KEY(scheduleId,endSlot)
    ) STRICT;
    CREATE VIEW effective_group_exits AS
        SELECT scheduleId, MIN(endSlot) AS endSlot FROM group_exits GROUP BY scheduleId;`);
    protectHistory(db,['billing_groups','group_members','group_exits']);
}

// Verify every group relation even when opening an empty or pre-existing ledger.
export function checkGroupSchema(db) {
    db.prepare(`SELECT g.id, m.firstSlot, x.endSlot FROM billing_groups g
        JOIN group_members m ON m.groupId=g.id
        LEFT JOIN effective_group_exits x ON x.scheduleId=m.scheduleId LIMIT 0`).all();
}
