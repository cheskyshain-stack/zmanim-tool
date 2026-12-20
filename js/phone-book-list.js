import { phoneBookSort } from './phone-book.js';
import { phoneBookPhaseMatches } from './phone-book-phases.js';

export const PHONE_BOOK_NUMBERS = [
  {key:'homePhone',label:'Home'}, {key:'fatherCell',label:'Husband'}, {key:'motherCell',label:'Wife'},
];

export const phoneBookNames = row => [row.fatherName,row.motherName].filter(Boolean).join(' & ');
export const phoneBookName = row => row.lastName || phoneBookNames(row) || 'Contact';

const normalized = value => String(value || '').normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') || '';

// A small spelling correction threshold also recognizes swapped adjacent letters.
function spellingDistance(a,b,limit) {
  if (Math.abs(a.length-b.length) > limit) return limit+1;
  let previous = Array.from({length:b.length+1},(_,i) => i), before = null;
  for(let i=1;i<=a.length;i++) {
    const current = [i];
    for(let j=1;j<=b.length;j++) {
      current[j] = Math.min(previous[j]+1,current[j-1]+1,previous[j-1]+Number(a[i-1] !== b[j-1]));
      if (before && j>1 && a[i-1] === b[j-2] && a[i-2] === b[j-1]) current[j] = Math.min(current[j],before[j-2]+1);
    }
    before = previous; previous = current;
  }
  return previous[b.length];
}

export function phoneBookSearchScore(row,query) {
  const text = normalized(query); if (!text) return 0;
  const terms = /^[\d\s()+.\-]+$/.test(query) && query.replace(/\D/g,'').length >= 7 ? [query.replace(/\D/g,'')] : text.split(' ');
  const primary = ['lastName','fatherName','motherName','address'].map(key => normalized(row[key])).filter(Boolean);
  const fullNames = [row.fatherName,row.motherName].filter(Boolean).flatMap(name => [normalized(name + ' ' + (row.lastName || '')),normalized((row.lastName || '') + ' ' + name)]);
  if (primary.includes(text) || fullNames.includes(text)) return 0;
  const secondary = ['fatherEmail','motherEmail'].map(key => normalized(row[key])).filter(Boolean);
  const phones = ['homePhone','fatherCell','motherCell'].map(key => String(row[key] || '').replace(/\D/g,'')).filter(Boolean);
  const house = normalized(row.address).split(' ')[0];
  let total = 0;
  for(const term of terms) {
    let best = /^\d+$/.test(term) && house === term ? 0 : Infinity;
    for(const [fields,extra] of [[primary,0],[secondary,25],[phones,30]]) for(const field of fields) {
      const words = field.split(' ');
      const score = field === term ? 0 : words.includes(term) ? 3 : words.some(word => word.startsWith(term)) ? 10 : field.includes(term) ? 22 : Infinity;
      best = Math.min(best,score+extra);
    }
    if (best > 22 && /^[\p{L}]{3,40}$/u.test(term)) {
      const limit = term.length >= 6 ? 2 : 1;
      for(const field of primary) for(const word of field.split(' ')) {
        if (!/^[\p{L}]{3,40}$/u.test(word)) continue;
        const distance = spellingDistance(term,word,limit);
        if (distance <= limit) best = Math.min(best,45+distance*8);
      }
    }
    if (!Number.isFinite(best)) return null;
    total += best;
  }
  return 1 + total / terms.length;
}

export function phoneBookListRows(records,{sort='name',query='',phase=''}={}) {
  return records.map((row,index) => ({row,index})).filter(({row}) => phoneBookPhaseMatches(row,phase)).map(item => ({...item,score:phoneBookSearchScore(item.row,query)})).filter(item => item.score !== null).sort((a,b) => {
    const match = a.score - b.score;
    if (match) return match;
    if (sort === 'address') {
      const present = Number(!a.row.address) - Number(!b.row.address);
      if (present) return present;
      const address = (a.row.address || '').localeCompare(b.row.address || '', 'en',{numeric:true,sensitivity:'base'});
      if (address) return address;
    }
    return Number(!a.row.lastName) - Number(!b.row.lastName) || phoneBookSort(a.row,b.row) || a.index - b.index;
  });
}
