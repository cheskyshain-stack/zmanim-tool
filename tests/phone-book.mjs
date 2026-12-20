import test from 'node:test';
import assert from 'node:assert/strict';
import { PHONE_BOOK_FIELDS, phoneBookFromSheet, phoneBookRows, phoneBookMatches, phoneBookPhoneLabel, phoneBookTelephone } from '../js/phone-book.js';
import { accountPermissions, validatedAccountPermissions } from '../js/account-permissions.js';
import { phoneBookRecipient, seedPhoneBook, readPhoneBook, replacePhoneBook } from '../worker/calendar/phone-book.js';
import { phoneBookReadSpreadsheet } from '../js/phone-book-import.js';
import { createRequire } from 'node:module';

const entry = {lastName:'Example',fatherName:'David',motherName:'Sarah',phase:'2',address:'293 Coles Way',addressNumber:293,homePhone:7325550100,fatherCell:'732-555-0101',fatherText:'yes',motherCell:'732-555-0102',motherText:'no',fatherEmail:'father@example.test',motherEmail:'mother@example.test'};
const store = () => {
  const map = new Map();
  const storage = {async get(k){return structuredClone(map.get(k));},async put(k,v){map.set(k,structuredClone(v));},async delete(k){map.delete(k);},async transaction(f){return f(storage);}};
  return storage;
};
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
