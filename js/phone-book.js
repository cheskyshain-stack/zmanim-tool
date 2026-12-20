// These fields correspond only to columns A through M. No contact data lives here.
export const PHONE_BOOK_FIELDS = [
  ['lastName','Last Name'], ['fatherName',"Father's Name"], ['motherName',"Mother's Name"],
  ['phase','Phase'], ['address','Address'], ['addressNumber','Address Number'],
  ['homePhone','House Number'], ['fatherCell','Father Cell'], ['fatherText','Text?'],
  ['motherCell','Mother Cell'], ['motherText','Text?'],
  ['fatherEmail','Email Address Father'], ['motherEmail','Email Address Mother'],
];
export const PHONE_BOOK_LIMIT = 2000;
const keys = PHONE_BOOK_FIELDS.map(([key]) => key);
const fail = message => { throw Object.assign(new Error(message),{status:400}); };
const folded = text => String(text || '').normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase().replace(/[‘’]/g,"'");

export function phoneBookRows(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > PHONE_BOOK_LIMIT) fail('Use a phone book with 1 to 2,000 entries.');
  return rows.map(row => {
    if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).some(key => !keys.includes(key))) fail('Use only the phone book fields in columns A through M.');
    const entry = Object.fromEntries(keys.map(key => {
      const value = row[key] ?? '';
      if (!['string','number'].includes(typeof value) || String(value).length > 500 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(String(value))) fail('A phone book field is invalid or too long.');
      return [key,String(value).trim()];
    }));
    if (!Object.values(entry).some(Boolean)) fail('Remove empty entries before saving.');
    if (new TextEncoder().encode(JSON.stringify(entry)).length > 6000) fail('A phone book entry is too long.');
    return entry;
  });
}

export function phoneBookFromSheet(rows) {
  const expected = PHONE_BOOK_FIELDS.map(([,label]) => folded(label).replace(/[^a-z]/g,''));
  if (!Array.isArray(rows) || expected.some((label,index) => folded(rows[0]?.[index]).replace(/[^a-z]/g,'') !== label)) fail('Use the original phone book columns A through M, starting with Last Name.');
  return phoneBookRows(rows.slice(1).filter(row => row.slice(0,13).some(value => String(value ?? '').trim())).map(row => Object.fromEntries(keys.map((key,index) => [key,row[index] ?? '']))));
}

export function phoneBookMatches(row, query) {
  const words = folded(query).trim().split(/\s+/).filter(Boolean);
  const text = folded(Object.values(row).join(' '));
  const digits = ['address','addressNumber','homePhone','fatherCell','motherCell'].map(key => String(row[key] || '').replace(/\D/g,'')).join(' ');
  return words.every(word => text.includes(word) || /^\d+$/.test(word) && digits.includes(word));
}

export function phoneBookNameAddressMatch(row,query) {
  const text = folded(['lastName','fatherName','motherName','address','addressNumber'].map(key => row[key] || '').join(' '));
  return folded(query).trim().split(/\s+/).filter(Boolean).every(word => text.includes(word));
}

export function phoneBookSort(a,b) {
  for (const key of ['lastName','fatherName','motherName','address']) {
    const order = (a[key] || '').localeCompare(b[key] || '', 'en', {numeric:true,sensitivity:'base'});
    if (order) return order;
  }
  return 0;
}

export function phoneBookTelephone(value) {
  const text = String(value || '').trim(), digits = text.replace(/\D/g,'');
  if (!/^[\d\s()+.\-]+$/.test(text) || digits.length < 7 || digits.length > 15) return '';
  return (digits.length === 10 ? '+1' : text.startsWith('+') ? '+' : '') + digits;
}

export function phoneBookPhoneLabel(value) {
  const digits = String(value).replace(/\D/g,'');
  return /^\d{10}$/.test(digits) ? digits.slice(0,3) + '-' + digits.slice(3,6) + '-' + digits.slice(6) : String(value);
}
