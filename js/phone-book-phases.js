// The detailed classification is retained as ח for future use, outside active filters.
export const PHONE_BOOK_CHES = [
  [1,21], [22,43], [46,67], [68,89], [90,148], [149,170],
  [175,194], [195,204], [215,246], [247,262], [263,278],
  [279,298], [299,316], [317,346], [348,374], [375,390], [391,412],
].map(([from,to],index) => ({ches:String(index+1),from,to}));

export const PHONE_BOOK_PHASES = PHONE_BOOK_CHES.slice(0,6).map(({ches,from,to}) => ({phase:ches,from,to}));

// Read the actual street address, never the separate legacy address-number column.
export function colesWayChes(address) {
  const match = String(address || '').trim().match(/^(\d+)\s+coles\s+way\b(.*)$/i);
  if (!match) return null;
  const suffix = match[2].trim().replace(/^\.\s*/,'');
  if (suffix && !/^(?:,\s*\S|(?:apt\.?|apartment|unit)\s+\S|#\s*\S)/i.test(suffix)) return null;
  const house = Number(match[1]);
  return PHONE_BOOK_CHES.find(({from,to}) => house >= from && house <= to)?.ches ?? null;
}

export function colesWayPhase(address) {
  const phase = colesWayChes(address);
  return PHONE_BOOK_PHASES.some(item => item.phase === phase) ? phase : null;
}

export function activePhoneBookPhase(row) {
  const saved = String(row.phase ?? '').trim();
  return PHONE_BOOK_PHASES.some(item => item.phase === saved) ? saved : '';
}

export function phoneBookPhaseMatches(row,phase) {
  const saved = activePhoneBookPhase(row);
  return !phase || (phase === 'unassigned' ? !saved : saved === phase);
}
