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
