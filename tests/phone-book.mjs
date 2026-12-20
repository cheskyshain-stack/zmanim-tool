import test from 'node:test';
import assert from 'node:assert/strict';
import { PHONE_BOOK_FIELDS, phoneBookFromSheet, phoneBookRows, phoneBookMatches, phoneBookPhoneLabel, phoneBookTelephone } from '../js/phone-book.js';
import { accountPermissions, validatedAccountPermissions } from '../js/account-permissions.js';
import { phoneBookRecipient, seedPhoneBook, readPhoneBook, replacePhoneBook, assignExistingPhoneBookPhases, PHONE_BOOK_PHASE_ASSIGNMENT, removeEmailOnlyPhoneBookEntry, PHONE_BOOK_CONTACT_REMOVAL } from '../worker/calendar/phone-book.js';
import { phoneBookReadSpreadsheet } from '../js/phone-book-import.js';
import { createRequire } from 'node:module';
import { phoneBookListRows, phoneBookSearchScore } from '../js/phone-book-list.js';
import { PHONE_BOOK_PHASES, PHONE_BOOK_CHES, colesWayChes, colesWayPhase } from '../js/phone-book-phases.js';

const entry = {lastName:'Example',fatherName:'David',motherName:'Sarah',phase:'2',address:'293 Coles Way',addressNumber:293,homePhone:7325550100,fatherCell:'732-555-0101',fatherText:'yes',motherCell:'732-555-0102',motherText:'no',fatherEmail:'father@example.test',motherEmail:'mother@example.test'};
const store = () => {
  const map = new Map();
  const storage = {async get(k){return structuredClone(map.get(k));},async put(k,v){map.set(k,structuredClone(v));},async delete(k){map.delete(k);},async transaction(f){return f(storage);}};
  return storage;
};
const emailDigest = async email => Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(email))).toString('hex');
test('selected email-only contact is removed once while every other contact stays unchanged',async () => {
  const storage=store(), target='orphan@example.test', digest=await emailDigest(target);
  assert.equal(await removeEmailOnlyPhoneBookEntry(storage,digest),null);
  const rows=[{motherEmail:'MAILTO:ORPHAN@EXAMPLE.TEST'},{motherEmail:'other@example.test'},{...entry,lastName:'Named',motherEmail:target},{fatherEmail:target},{address:'2 Example Street',motherEmail:target},{phase:'4',motherEmail:target}];
  await replacePhoneBook(storage,{rows,revision:0});
  const before=await readPhoneBook(storage,new URLSearchParams()), oldMeta=await storage.get('phone-book:meta');
  const receipt=await removeEmailOnlyPhoneBookEntry(storage,digest);assert.equal(receipt.removed,1);
  const after=await readPhoneBook(storage,new URLSearchParams());assert.equal(after.total,before.total-1);assert.equal(after.revision,before.revision+1);
  assert.deepEqual(after.rows,before.rows.filter(row=>row.motherEmail!=='MAILTO:ORPHAN@EXAMPLE.TEST'),'All unrelated records and all their information are preserved');
  assert.equal((await storage.get('phone-book:meta')).generation,oldMeta.generation);
  assert.deepEqual(await removeEmailOnlyPhoneBookEntry(storage,digest),receipt);assert.deepEqual(await readPhoneBook(storage,new URLSearchParams()),after);
});
test('email-only cleanup does not guess between duplicates or change data when the target is absent',async () => {
  const digest=await emailDigest('orphan@example.test'), storage=store();
  await replacePhoneBook(storage,{rows:[{motherEmail:'orphan@example.test'},{motherEmail:'mailto:orphan@example.test'}],revision:0});
  const before=await readPhoneBook(storage,new URLSearchParams());
  await assert.rejects(()=>removeEmailOnlyPhoneBookEntry(storage,digest),/ambiguous/);assert.deepEqual(await readPhoneBook(storage,new URLSearchParams()),before);assert.equal(await storage.get(PHONE_BOOK_CONTACT_REMOVAL),undefined);
  const other=store();await replacePhoneBook(other,{rows:[entry],revision:0});const oldMeta=await other.get('phone-book:meta');
  assert.equal((await removeEmailOnlyPhoneBookEntry(other,digest)).removed,0);assert.deepEqual(await other.get('phone-book:meta'),oldMeta);
});
test('six active phases are separate from the preserved 17-range ח classification',() => {
  const ranges=[[1,21],[22,43],[46,67],[68,89],[90,148],[149,170],[175,194],[195,204],[215,246],[247,262],[263,278],[279,298],[299,316],[317,346],[348,374],[375,390],[391,412]];
  assert.deepEqual(PHONE_BOOK_PHASES.map(item=>item.phase),['1','2','3','4','5','6']);assert.equal(PHONE_BOOK_CHES.length,17);
  assert.equal(colesWayPhase('170 Coles Way'),'6');assert.equal(colesWayPhase('175 Coles Way'),null);assert.equal(colesWayPhase('293 Coles Way'),null);
  for(const [index,[from,to]] of ranges.entries()) for(const house of [from,to]) assert.equal(colesWayChes(house+' Coles Way'),String(index+1),String(house));
  for(const house of [0,44,45,171,172,173,174,205,214,347,413]) assert.equal(colesWayChes(house+' Coles Way'),null,String(house));
  for(const address of ['293 Other Street','293 North Coles Way','293 Coles Way Extension','293 Coles Waynes','293-295 Coles Way','']) assert.equal(colesWayChes(address),null,address);
  for(const address of [' 293 COLES Way ','293 Coles Way Apt 2','293 Coles Way #2','293 Coles Way, Lakewood NJ','293 Coles Way.']) assert.equal(colesWayChes(address),'12',address);
});
test('phase assignment changes only existing matched phase values, preserves every other field and runs once',async () => {
  const storage=store();assert.equal(await assignExistingPhoneBookPhases(storage),null);assert.equal(await storage.get(PHONE_BOOK_PHASE_ASSIGNMENT),undefined);
  const rows=[{...entry,lastName:'Matched',phase:'old',addressNumber:'999'},{...entry,lastName:'Gap',address:'44 Coles Way',phase:'keep gap'},{...entry,lastName:'Other',address:'293 Other Street',phase:'keep other'},{...entry,lastName:'Missing',address:'',phase:'keep missing'},{...entry,lastName:'Correct',address:'22 Coles Way',phase:'2'}];
  await replacePhoneBook(storage,{rows,revision:0});
  const before=await readPhoneBook(storage,new URLSearchParams()), oldMeta=await storage.get('phone-book:meta');
  const receipt=await assignExistingPhoneBookPhases(storage);assert.equal(receipt.updated,1);assert.equal(receipt.version,1);
  const after=await readPhoneBook(storage,new URLSearchParams());assert.equal(after.total,before.total);assert.equal(after.revision,before.revision+1);
  assert.deepEqual(after.rows,before.rows.map(row=>row.lastName==='Matched'?{...row,phase:'12'}:row),'No contact, field or row order is changed except the matched phase');
  assert.equal((await storage.get('phone-book:meta')).generation,oldMeta.generation);
  assert.deepEqual(await assignExistingPhoneBookPhases(storage),receipt);assert.deepEqual(await readPhoneBook(storage,new URLSearchParams()),after);
  await replacePhoneBook(storage,{rows:[{...entry,phase:'manual'}],revision:after.revision});
  await assignExistingPhoneBookPhases(storage);assert.equal((await readPhoneBook(storage,new URLSearchParams())).rows[0].phase,'manual','Later owner replacements are not overwritten');
  const unchanged=store();await replacePhoneBook(unchanged,{rows:[{...entry,phase:'12'}],revision:0});const unchangedMeta=await unchanged.get('phone-book:meta');
  assert.equal((await assignExistingPhoneBookPhases(unchanged)).updated,0);assert.deepEqual(await unchanged.get('phone-book:meta'),unchangedMeta,'Already-correct phases do not change the revision or timestamp');
});
test('phase filtering combines with closest-match search, sorting and stable detail indices',() => {
  const rows=[{lastName:'Zebra',address:'293 Coles Way',phase:'6'},{lastName:'Alpha',address:'294 Coles Way',phase:'6'},{lastName:'Other',address:'1 Coles Way',phase:'1'},{lastName:'Unassigned',phase:''}];
  assert.deepEqual(phoneBookListRows(rows,{phase:'6'}).map(item=>item.index),[1,0]);
  assert.deepEqual(phoneBookListRows(rows,{phase:'6',sort:'address'}).map(item=>item.index),[0,1]);
  assert.deepEqual(phoneBookListRows(rows,{phase:'6',query:'293'}).map(item=>item.index),[0]);
  assert.equal(phoneBookListRows(rows,{phase:'1',query:'293'}).length,0);
  assert.deepEqual(phoneBookListRows(rows,{phase:'1'}).map(item=>item.index),[2],'Phase 1 never includes Phase 6');
  assert.deepEqual(phoneBookListRows(rows,{phase:'unassigned'}).map(item=>item.index),[3]);
  const archived={lastName:'Archived',address:'391 Coles Way',phase:'17'};
  assert.equal(phoneBookListRows([archived],{phase:'17'}).length,0);
  assert.equal(phoneBookListRows([archived],{phase:'unassigned'}).length,1);
  assert.equal(archived.phase,'17','Historical classification stays saved');
  assert.equal(phoneBookListRows(rows).length,4);
});
test('imports A through M, ignores later columns and blank rows, preserves every requested field',() => {
  const header = PHONE_BOOK_FIELDS.map(([,label]) => label);
  const row = PHONE_BOOK_FIELDS.map(([key]) => entry[key]);
  const [result] = phoneBookFromSheet([[...header,'Do not import'],[...row,'Private extra column'],[]]);
  assert.deepEqual(Object.keys(result),PHONE_BOOK_FIELDS.map(([key]) => key));
  assert.equal(result.motherEmail,entry.motherEmail); assert.equal(result.homePhone,'7325550100'); assert.equal(result.addressNumber,'293');
  assert(!JSON.stringify(result).includes('Private extra column'));
  assert.throws(() => phoneBookFromSheet([['Wrong heading'],row]));
  assert.throws(() => phoneBookRows([{...entry,extra:'Blocked'}]));
  assert.throws(() => phoneBookRows([{lastName:'a'.repeat(501)}]));
  assert.throws(() => phoneBookRows([]));
});
test('search matches partial names, reversed name/address terms, address fragments and phone digits',() => {
  const row = phoneBookRows([entry])[0];
  for(const query of ['293','davi','example','SARAH','coles','293 example','David 293','5550101','father@example']) assert(phoneBookMatches(row,query),query);
  assert(!phoneBookMatches(row,'not-here'));
  assert(!phoneBookMatches(row,'293 unrelated'));
  assert.equal(phoneBookPhoneLabel('7325550100'),'732-555-0100');
  assert.equal(phoneBookTelephone('732-555-0100'),'+17325550100');
  assert.equal(phoneBookTelephone('javascript:alert(1)'),'');
});
test('owner access, independent grant and older clients preserve the phone book switch',() => {
  assert.equal(accountPermissions({role:'owner'}).phoneBook,true);
  for(const role of ['editor','viewer']) assert.equal(accountPermissions({role}).phoneBook,false);
  const previous=accountPermissions({role:'viewer',permissions:{phoneBook:true}}), older={...previous}; delete older.phoneBook;
  assert.equal(validatedAccountPermissions(older,previous).phoneBook,true);
  assert.equal(validatedAccountPermissions(older).phoneBook,false);
  assert.equal(validatedAccountPermissions({...previous,phoneBook:false},previous).phoneBook,false);
});
test('numeric address matches appear before incidental phone matches',async () => {
  const storage=store();
  await replacePhoneBook(storage,{rows:[{lastName:'A phone match',homePhone:'7322930100'},{lastName:'Z address match',address:'293 Example Street'}],revision:0});
  const result=await readPhoneBook(storage,new URLSearchParams('q=293'));
  assert.equal(result.matches,2);assert.equal(result.rows[0].address,'293 Example Street');
});
test('continuous list sorts by name or numeric address and retains source indices for details',() => {
  const rows=[{lastName:'Zebra',address:'2 Example Street'},{lastName:'Alpha',address:'10 Example Street'},{motherEmail:'unnamed@example.test'},{lastName:'Beta',address:'293 Example Street'}];
  const byName=phoneBookListRows(rows);assert.deepEqual(byName.map(item=>item.index),[1,3,0,2]);
  const byAddress=phoneBookListRows(rows,{sort:'address'});assert.deepEqual(byAddress.map(item=>item.index),[0,1,3,2]);
  const match=phoneBookListRows(rows,{sort:'address',query:'293'});assert.equal(match.length,1);assert.equal(match[0].index,3);
});
test('search ranks exact, word-prefix, substring and similar spellings from closest to least close',() => {
  const rows=[{lastName:'Gotlieb'},{lastName:'XGottlieb'},{lastName:'Gottliebson'},{lastName:'Gottlieb'}];
  assert.deepEqual(phoneBookListRows(rows,{query:'Gottlieb'}).map(item=>item.index),[3,2,1,0]);
  assert.notEqual(phoneBookSearchScore({lastName:'Gottlieb'},'Gottleib'),null,'A swapped pair of letters is a spelling match');
  assert.equal(phoneBookSearchScore({lastName:'Unrelated'},'Gottlieb'),null);
  assert(phoneBookSearchScore({address:'293 Coles Way'},'293 Coles Way') < phoneBookSearchScore({lastName:'Coles',fatherName:'Way',address:'293 Other Street'},'293 Coles Way'),'The exact full address wins over words scattered across fields');
  const addresses=[{address:'1293 Example Street'},{address:'2930 Example Street'},{address:'293 Example Street'},{address:'283 Example Street'}];
  assert.deepEqual(phoneBookListRows(addresses,{query:'293'}).map(item=>item.index),[2,1,0],'Numeric addresses rank by closeness without guessing other house numbers');
  assert.notEqual(phoneBookSearchScore({lastName:'Gottlieb',address:'293 Example Street'},'Gottleib 293'),null);
  assert.equal(phoneBookSearchScore({lastName:'Gottlieb',address:'283 Example Street'},'Gottleib 293'),null,'Every search term must match');
});
test('spreadsheet upload keeps mailto-only email cells and discards later columns',async () => {
  const xlsx=createRequire(import.meta.url)('../vendor/xlsx-0.20.3.min.js');
  const sheet=xlsx.utils.aoa_to_sheet([PHONE_BOOK_FIELDS.map(([,label])=>label),['Linked family']]);
  sheet.M2={t:'s',v:'',l:{Target:'mailto:linked@example.test'}};sheet.N2={t:'s',v:'Excluded data'};sheet['!ref']='A1:N2';
  const book=xlsx.utils.book_new();xlsx.utils.book_append_sheet(book,sheet,'Contacts');
  const previous=globalThis.window;globalThis.window={XLSX:xlsx};
  try{
    const file=new File([xlsx.write(book,{type:'buffer',bookType:'xlsx'})],'phone-book.xlsx');
    const rows=await phoneBookReadSpreadsheet(file);assert.equal(rows.length,1);assert.equal(rows[0].motherEmail,'mailto:linked@example.test');assert.equal(Object.keys(rows[0]).length,13);assert(!JSON.stringify(rows).includes('Excluded data'));
  }finally{globalThis.window=previous;}
});
test('encrypted initial import uses the private recipient, is idempotent and never overwrites an owner replacement',async () => {
  const storage=store(), recipient=await phoneBookRecipient(storage);
  assert.deepEqual(Object.keys(recipient),['algorithm','publicKey']);
  assert.deepEqual(await phoneBookRecipient(storage),recipient);
  const pub=await crypto.subtle.importKey('spki',Buffer.from(recipient.publicKey,'base64'),{name:'RSA-OAEP',hash:'SHA-256'},false,['wrapKey']);
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt']);
  const id=crypto.randomUUID(),iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(id)},key,new TextEncoder().encode(JSON.stringify({rows:[entry]})));
  const seed={id,iv:Buffer.from(iv).toString('base64'),wrappedKey:Buffer.from(await crypto.subtle.wrapKey('raw',key,pub,{name:'RSA-OAEP'})).toString('base64'),ciphertext:Buffer.from(encrypted).toString('base64')};
  assert(!JSON.stringify(seed).includes('Coles'));
  await seedPhoneBook(storage,seed);
  let data=await readPhoneBook(storage,new URLSearchParams('q=293'));assert.equal(data.matches,1);assert.equal(data.revision,1);
  await seedPhoneBook(storage,seed);assert.equal((await readPhoneBook(storage,new URLSearchParams())).revision,1);
  await replacePhoneBook(storage,{rows:[{lastName:'Replacement'}],revision:1});
  await seedPhoneBook(storage,seed);data=await readPhoneBook(storage,new URLSearchParams());assert.equal(data.rows[0].lastName,'Replacement');assert.equal(data.revision,2);
  const other=store();await phoneBookRecipient(other);await assert.rejects(()=>seedPhoneBook(other,seed));
});
