export const PHONE_BOOK_PHASES = [
  [1,21], [22,43], [46,67], [68,89], [90,148], [149,170],
  [175,194], [195,204], [215,246], [247,262], [263,278],
  [279,298], [299,316], [317,346], [348,374], [375,390], [391,412],
].map(([from,to],index) => ({phase:String(index+1),from,to}));

// Read the actual street address, never the separate legacy address-number column.
export function colesWayPhase(address) {
  const match = String(address || '').trim().match(/^(\d+)\s+coles\s+way\b(.*)$/i);
  if (!match) return null;
  const suffix = match[2].trim().replace(/^\.\s*/,'');
  if (suffix && !/^(?:,\s*\S|(?:apt\.?|apartment|unit)\s+\S|#\s*\S)/i.test(suffix)) return null;
  const house = Number(match[1]);
  return PHONE_BOOK_PHASES.find(({from,to}) => house >= from && house <= to)?.phase ?? null;
}

export function phoneBookPhaseMatches(row,phase) {
  const saved = String(row.phase ?? '').trim();
  return !phase || (phase === 'unassigned' ? !saved : saved === phase);
}
