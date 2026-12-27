import { DatabaseSync } from 'node:sqlite';
import { readFileSync, closeSync, openSync, lstatSync, linkSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

export function transaction(db, fn, write = false) {
    db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
    try {
        const value = fn();
        db.exec('COMMIT');
        return value;
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

export function openDatabase(path, create) {
    if (path !== ':memory:') {
        if (typeof path !== 'string' || !path || path.startsWith('file:')) throw new Error('Expected a local filename.');
        // Reopening with a typo or an interrupted copy must never create empty books.
        if (create === true) closeSync(openSync(path, 'wx', 0o600));
        const file = lstatSync(path);
        if (!file.isFile() || (!create && !file.size)) throw new Error('Expected a complete ledger file.');
        if (process.platform !== 'win32' && (file.mode & 0o077)) {
            throw new Error('The ledger file must be private to the service account (mode 600).');
        }
    }
    const db = new DatabaseSync(path);
    try {
        db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; PRAGMA recursive_triggers=ON');
        transaction(db, () => {
            const version = db.prepare('PRAGMA user_version').get().user_version;
            if (version === 0 && (create === true || path === ':memory:')) {
                if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table'").get()) {
                    throw new Error('Refusing to initialize an unrelated database.');
                }
                db.exec(readFileSync(new URL('schema.sql', import.meta.url), 'utf8'));
                for (const table of ['commands','entries','households','schedules','approvals','pauses','stops','periods','holds','matches','unmatched']) {
                    for (const op of ['UPDATE', 'DELETE']) {
                        db.exec(`CREATE TRIGGER forbid_${table}_${op} BEFORE ${op} ON ${table}
                            BEGIN SELECT RAISE(ABORT,'Financial history is append-only'); END`);
                    }
                }
            } else if (version !== 1 || !db.prepare("SELECT 1 FROM sqlite_schema WHERE name='forbid_entries_UPDATE'").get()) {
                throw new Error('Unrecognized ledger schema.');
            }
        }, true);
        return db;
    } catch (error) {
        db.close();
        throw error;
    }
}

// Produce a consistent SQLite snapshot even while another process is reading.
// An existing backup must never be overwritten. Keep this service-side only.
export function snapshot(db, destination) {
    if (typeof destination !== 'string' || !destination || destination.startsWith('file:') || destination===':memory:') {
        throw new Error('Choose a new private file for the backup.');
    }
    const staging=destination+'.'+randomUUID()+'.partial';
    closeSync(openSync(staging, 'wx', 0o600));
    try {
        db.prepare('VACUUM INTO ?').run(staging);
        const copy=new DatabaseSync(staging,{readOnly:true});
        try {
            if (copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok'
                || copy.prepare('PRAGMA foreign_key_check').get()) throw new Error('Backup failed verification.');
        } finally { copy.close(); }
        // Publish only a complete copy. link fails if the destination exists.
        linkSync(staging,destination);
    } finally { unlinkSync(staging); }
}
