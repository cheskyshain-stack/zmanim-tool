// Only finite categories and coarse geometry ever cross the diagnostic boundary.
// Never accept account names, form values, DOM strings, URLs or stack traces.
import {check,fields,integer,flag} from './policy.mjs';

export function installIssues(db) {
    db.exec(`CREATE TABLE IF NOT EXISTS lab_issues (
        id INTEGER PRIMARY KEY, created TEXT NOT NULL, source TEXT NOT NULL,
        section TEXT NOT NULL, code TEXT NOT NULL, detail TEXT NOT NULL,
        resolved INTEGER NOT NULL DEFAULT 0
    ) STRICT`);
}
const sections=['desk','manager','invoices','reports','accounts','contacts','household','notices','donations','payments','member',
    'groups','group','schedules','funds','import','settings','activity','issues','clock','books','gateway','other'];
const codes=['browser','request','loading','promise','server','test'];
export function recordIssue(db,input) {
    fields(input,['section','code','browser','online','width','height','blocks','status']);
    const {section,code,browser,online,width,height,blocks,status}=input;
    check(sections.includes(section) && codes.includes(code) && ['Safari','Firefox','Chromium','Other'].includes(browser),
        'Unrecognized diagnostic category.');
    integer(width,10000); integer(height,10000); flag(online);
    check(status===0 || (Number.isInteger(status) && status>=400 && status<=599),'Invalid status.');
    check(Array.isArray(blocks) && blocks.length<=60 && blocks.every(b=>Array.isArray(b) && b.length===5 &&
        b.every(v=>Number.isInteger(v) && v>=0 && v<=100) && b[4]<=4),'Invalid screen layout.');
    return insert(db,'browser',section,code,{browser,online,width,height,blocks,status});
}
function insert(db,source,section,code,detail) {
    const id=db.prepare('INSERT INTO lab_issues (created,source,section,code,detail) VALUES (?,?,?,?,?)')
        .run(new Date().toISOString(),source,section,code,JSON.stringify(detail)).lastInsertRowid;
    db.exec('DELETE FROM lab_issues WHERE id<=(SELECT MAX(id) FROM lab_issues)-100');
    return {id};
}
export function serverIssue(db,path) {
    const section=path.replace(/^lab\//,'').split('/')[0];
    return insert(db,'service',sections.includes(section)?section:'other','server',{status:500});
}
export function issues(db) {
    return db.prepare('SELECT * FROM lab_issues ORDER BY id DESC LIMIT 100').all()
        .map(({detail,...row})=>({...row,...JSON.parse(detail)}));
}
export function setResolved(db,body) {
    fields(body,['id','resolved']);
    check(db.prepare('SELECT id FROM lab_issues WHERE id=?').get(integer(body.id)),'Report unavailable.',404);
    db.prepare('UPDATE lab_issues SET resolved=? WHERE id=?').run(flag(body.resolved),body.id);
    return {ok:true};
}
