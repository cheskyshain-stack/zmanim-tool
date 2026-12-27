// Sandbox roles are independent of live billing. A staff member's eligibility
// is checked by the account service before every operation. Re-granting a
// changed login cannot silently revive an old accounting grant.
import {allowed,check,fields,flag,subject} from './policy.mjs';

export function installTeam(db){
    db.exec(`CREATE TABLE IF NOT EXISTS lab_accountants (
        subject TEXT PRIMARY KEY, eligibility INTEGER NOT NULL,
        enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), revision INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS lab_operators (
        id INTEGER PRIMARY KEY, subject TEXT NOT NULL UNIQUE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS lab_event_operator (
        event INTEGER PRIMARY KEY REFERENCES lab_log(id),
        operator INTEGER NOT NULL REFERENCES lab_operators(id)
    ) STRICT;`);
}

export function hasBooksAccess(db,actor){
    if(actor.role==='manager')return true;
    return actor.role==='clerk' && !!db.prepare(
        'SELECT 1 FROM lab_accountants WHERE subject=? AND enabled=1 AND eligibility=?'
    ).get(actor.id,actor.accessRevision??0);
}

function operatorId(db,id) {
    return db.prepare('SELECT id FROM lab_operators WHERE subject=?').get(id)?.id
        ?? db.prepare('INSERT INTO lab_operators(subject) VALUES(?)').run(id).lastInsertRowid;
}

export function recordOperator({db,actor},event){
    db.prepare('INSERT INTO lab_event_operator(event,operator) VALUES(?,?)').run(event,operatorId(db,actor.id));
}

export function teamState({db,actor}){
    allowed(actor,['manager']);
    return db.prepare(`SELECT o.id AS operator,o.subject,g.enabled,g.eligibility,COALESCE(g.revision,0) AS revision
        FROM lab_operators o LEFT JOIN lab_accountants g ON g.subject=o.subject`).all();
}

export function teamAction({db,actor},body){
    allowed(actor,['manager']);
    fields(body,['id','enabled','accessRevision','revision']);
    const target=subject(body.id);
    check(target!==actor.id,'The owner already has accounting access.');
    const prior=db.prepare('SELECT revision FROM lab_accountants WHERE subject=?').get(target);
    check(Number.isSafeInteger(body.accessRevision)&&body.accessRevision>=0,'Select a current tester.');
    check((prior?.revision??0)===body.revision,'Permissions changed. Refresh and check the current settings.',409);
    db.prepare(`INSERT INTO lab_accountants(subject,eligibility,enabled,revision) VALUES(?,?,?,?)
        ON CONFLICT(subject) DO UPDATE SET eligibility=excluded.eligibility,
        enabled=excluded.enabled,revision=excluded.revision`)
        .run(target,body.accessRevision,flag(body.enabled),body.revision+1);
    return {operator:operatorId(db,target),enabled:body.enabled,revision:body.revision+1};
}
