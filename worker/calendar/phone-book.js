import { phoneBookRows, phoneBookMatches, phoneBookNameAddressMatch, phoneBookSort } from '../../js/phone-book.js';
import { colesWayPhase } from '../../js/phone-book-phases.js';

const metaKey = 'phone-book:meta';
const chunkSize = 10;
export const PHONE_BOOK_PHASE_ASSIGNMENT = 'phone-book:coles-way-phases-v1';
export const PHONE_BOOK_CONTACT_REMOVAL = 'phone-book:email-only-removal-v1';
const bytes = value => Uint8Array.from(atob(value),char => char.charCodeAt(0));
const base64 = value => btoa(String.fromCharCode(...new Uint8Array(value)));
const fail = (message,status=400) => { throw Object.assign(new Error(message),{status}); };

// The public recipient key can encrypt an import, but cannot read it or authorize writes.
// Only a reviewed deployment module or an authenticated owner can supply records.
export async function phoneBookRecipient(storage) {
  let saved = await storage.get('phone-book:recipient');
  if (!saved) {
    const pair = await crypto.subtle.generateKey({name:'RSA-OAEP',modulusLength:3072,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['encrypt','decrypt']);
    saved = {publicKey:base64(await crypto.subtle.exportKey('spki',pair.publicKey)),privateKey:base64(await crypto.subtle.exportKey('pkcs8',pair.privateKey))};
    await storage.put('phone-book:recipient',saved);
  }
  return {algorithm:'RSA-OAEP-256+A256GCM',publicKey:saved.publicKey};
}

export async function seedPhoneBook(storage, seed) {
  if (!seed || await storage.get(metaKey)) return;
  const saved = await storage.get('phone-book:recipient');
  if (!saved) return;
  const privateKey = await crypto.subtle.importKey('pkcs8',bytes(saved.privateKey),{name:'RSA-OAEP',hash:'SHA-256'},false,['unwrapKey']);
  const key = await crypto.subtle.unwrapKey('raw',bytes(seed.wrappedKey),privateKey,{name:'RSA-OAEP'},'AES-GCM',false,['decrypt']);
  const plaintext = await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(seed.iv),additionalData:new TextEncoder().encode(seed.id)},key,bytes(seed.ciphertext));
  const data = JSON.parse(new TextDecoder().decode(plaintext));
  await replacePhoneBook(storage,{rows:data.rows,revision:0});
}

export async function replacePhoneBook(storage, input) {
  if (Object.keys(input).some(key => !['rows','revision'].includes(key))) fail('Use only phone book entries and their revision.');
  const rows = phoneBookRows(input.rows).sort(phoneBookSort);
  const old = await storage.get(metaKey);
  if (input.revision !== (old?.revision || 0)) fail('The phone book changed. Reopen it before replacing the entries.',409);
  const generation = crypto.randomUUID(), chunks = Math.ceil(rows.length / chunkSize);
  const next = {generation,chunks,total:rows.length,revision:(old?.revision || 0)+1,updatedAt:new Date().toISOString()};
  await storage.transaction(async tx => {
    for (let i=0;i<chunks;i++) await tx.put('phone-book:rows:' + generation + ':' + i,rows.slice(i*chunkSize,(i+1)*chunkSize));
    await tx.put(metaKey,next);
    if (old) for(let i=0;i<old.chunks;i++) await tx.delete('phone-book:rows:' + old.generation + ':' + i);
  });
  return {total:next.total,revision:next.revision,updatedAt:next.updatedAt};
}

// One authorized assignment to records already present. Never create or normalize contacts.
export async function assignExistingPhoneBookPhases(storage) {
  const complete = await storage.get(PHONE_BOOK_PHASE_ASSIGNMENT);
  if (complete) return complete;
  const meta = await storage.get(metaKey); if (!meta) return null;
  const changes = []; let examined = 0, updated = 0;
  for(let i=0;i<meta.chunks;i++) {
    const key = 'phone-book:rows:' + meta.generation + ':' + i, rows = await storage.get(key);
    if (!Array.isArray(rows)) throw Error('The stored phone book is incomplete.');
    examined += rows.length; let changed = false;
    const next = rows.map(row => {
      const phase = colesWayPhase(row.address);
      if (phase === null || row.phase === phase) return row;
      changed = true; updated++; return {...row,phase};
    });
    if (changed) changes.push([key,next]);
  }
  if (examined !== meta.total) throw Error('The stored phone book is incomplete.');
  const receipt = {version:1,updated,at:new Date().toISOString()};
  await storage.transaction(async tx => {
    for(const [key,rows] of changes) await tx.put(key,rows);
    if (updated) await tx.put(metaKey,{...meta,revision:meta.revision+1,updatedAt:receipt.at});
    await tx.put(PHONE_BOOK_PHASE_ASSIGNMENT,receipt);
  });
  return receipt;
}

// Remove only the exact unnamed, email-only entry selected by the owner.
// Keep the address itself out of source and deployment logs.
export async function removeEmailOnlyPhoneBookEntry(storage, targetHash = 'f087aca974819381aaefae0214d88b97064afbc5d2551cb8973cc4bae61d310e') {
  const complete = await storage.get(PHONE_BOOK_CONTACT_REMOVAL);
  if (complete) return complete;
  const meta = await storage.get(metaKey); if (!meta) return null;
  const changes = []; let examined = 0, removed = 0;
  for(let i=0;i<meta.chunks;i++) {
    const key = 'phone-book:rows:' + meta.generation + ':' + i, rows = await storage.get(key);
    if (!Array.isArray(rows)) throw Error('The stored phone book is incomplete.');
    examined += rows.length; const kept = [];
    for(const row of rows) {
      const email = String(row.motherEmail || '').trim().replace(/^mailto:/i,'').trim().toLowerCase();
      const emailOnly = email && Object.entries(row).every(([field,value]) => field === 'motherEmail' || !String(value ?? '').trim());
      let match = false;
      if (emailOnly) {
        const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(email));
        match = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2,'0')).join('') === targetHash;
      }
      if (match) removed++; else kept.push(row);
    }
    if (kept.length !== rows.length) changes.push([key,kept]);
  }
  if (examined !== meta.total) throw Error('The stored phone book is incomplete.');
  if (removed > 1) throw Error('The selected contact is ambiguous.');
  const receipt = {version:1,removed,at:new Date().toISOString()};
  await storage.transaction(async tx => {
    for(const [key,rows] of changes) await tx.put(key,rows);
    if (removed) await tx.put(metaKey,{...meta,total:meta.total-removed,revision:meta.revision+1,updatedAt:receipt.at});
    await tx.put(PHONE_BOOK_CONTACT_REMOVAL,receipt);
  });
  return receipt;
}

export async function readPhoneBook(storage, params) {
  const query = params.get('q') || '', rawOffset = params.get('offset') || '0', rawLimit = params.get('limit') || '40';
  if (query.length > 100 || !/^\d{1,5}$/.test(rawOffset) || Number(rawOffset) > 2000) fail('Try a shorter search.');
  if (!/^\d{1,4}$/.test(rawLimit) || Number(rawLimit) < 1 || Number(rawLimit) > 2000) fail('Choose up to 2,000 phone book entries.');
  const meta = await storage.get(metaKey);
  if (params.has('revision') && params.get('revision') !== String(meta?.revision || 0)) fail('The phone book changed. Search again for the latest entries.',409);
  const rows = [];
  if (meta) for(let i=0;i<meta.chunks;i++) rows.push(...await storage.get('phone-book:rows:' + meta.generation + ':' + i));
  const found = rows.filter(row => phoneBookMatches(row,query)).sort((a,b) => Number(!phoneBookNameAddressMatch(a,query)) - Number(!phoneBookNameAddressMatch(b,query)) || phoneBookSort(a,b)), offset = Number(rawOffset), limit = Number(rawLimit);
  return {rows:found.slice(offset,offset+limit),total:rows.length,matches:found.length,next:offset+limit<found.length ? offset+limit : null,revision:meta?.revision || 0,updatedAt:meta?.updatedAt || null};
}
