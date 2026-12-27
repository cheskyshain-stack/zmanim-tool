import { protectHistory, installGroups, checkGroupSchema } from './schema.mjs';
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
        // V1 required a different command for every household and schedule.
        // Rebuild only those two tables, retaining IDs and every history row.
        const upgrade = db.prepare('PRAGMA user_version').get().user_version===1;
        if (upgrade) db.exec('PRAGMA foreign_keys=OFF');
        transaction(db, () => {
            const version = db.prepare('PRAGMA user_version').get().user_version;
            if (version === 0 && (create === true || path === ':memory:')) {
                if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table'").get()) {
                    throw new Error('Refusing to initialize an unrelated database.');
                }
                db.exec(readFileSync(new URL('schema.sql', import.meta.url), 'utf8'));
                protectHistory(db);
                db.exec('PRAGMA user_version=2');
            } else if (version===1 && upgrade && db.prepare("SELECT 1 FROM sqlite_schema WHERE name='forbid_entries_UPDATE'").get()) {
                for (const table of ['households','schedules']) {
                    const {sql}=db.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name=?").get(table);
                    if (!sql.includes('commandKey TEXT NOT NULL UNIQUE REFERENCES commands')) throw new Error('Unknown v1 schema.');
                    db.exec(sql.replace('CREATE TABLE '+table,'CREATE TABLE new_'+table)
                        .replace('commandKey TEXT NOT NULL UNIQUE','commandKey TEXT NOT NULL'));
                    db.exec(`INSERT INTO new_${table} SELECT * FROM ${table};
                        DROP TABLE ${table};
                        ALTER TABLE new_${table} RENAME TO ${table};`);
                }
                protectHistory(db,['households','schedules']);
                db.exec('CREATE INDEX schedule_households ON schedules(householdId,fund); PRAGMA user_version=2');
                if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Ledger links need review.');
            } else if (![2,3].includes(version) || !db.prepare("SELECT 1 FROM sqlite_schema WHERE name='forbid_entries_UPDATE'").get()) {
                throw new Error('Unrecognized ledger schema.');
            }
            if (version !== 3) {
                installGroups(db);
                db.exec('PRAGMA user_version=3');
            }
            checkGroupSchema(db);
        }, true);
        if (upgrade) db.exec('PRAGMA foreign_keys=ON');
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
