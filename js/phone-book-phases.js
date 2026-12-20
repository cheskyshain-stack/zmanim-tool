// Coles Way ranges displayed as ח. The imported data keeps its legacy phase field.
export const PHONE_BOOK_CHES = [
  [1,21], [22,43], [46,67], [68,89], [90,148], [149,170],
  [175,194], [195,204], [215,246], [247,262], [263,278],
  [279,298], [299,316], [317,346], [348,374], [375,390], [391,412],
].map(([from,to],index) => ({ches:String(index+1),from,to}));

// Read the actual street address, never the separate legacy address-number column.
export function colesWayChes(address) {
  const match = String(address || '').trim().match(/^(\d+)\s+coles\s+way\b(.*)$/i);
  if (!match) return null;
  const suffix = match[2].trim().replace(/^\.\s*/,'');
  if (suffix && !/^(?:,\s*\S|(?:apt\.?|apartment|unit)\s+\S|#\s*\S)/i.test(suffix)) return null;
  const house = Number(match[1]);
  return PHONE_BOOK_CHES.find(({from,to}) => house >= from && house <= to)?.ches ?? null;
}

export function phoneBookChes(row) {
  const saved = String(row.phase ?? '').trim();
  return PHONE_BOOK_CHES.find(item => item.ches === saved) ?? null;
}

export function phoneBookChesLabel(range) {
  // Native select options need plain-text isolation for the Hebrew letter and digits.
  return `\u2067ח\u2069 \u2066${range.ches} · ${range.from}–${range.to}\u2069`;
}

export function phoneBookChesMatches(row,ches) {
  const saved = phoneBookChes(row)?.ches || '';
  return !ches || (ches === 'unassigned' ? !saved : saved === ches);
}
