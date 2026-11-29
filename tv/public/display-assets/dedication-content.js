/** Carry the existing visible wording into the single editor without private names. */
export function dedicationEditorText(data = {}) {
  if (data.contentMode === 'plain') return data.dedicationText || '';
  return [data.dedicationType === 'Custom' ? '' : data.dedicationType, data.dedicationName,
    data.dedicationText, data.message, data.anonymous ? 'Sponsored anonymously' : data.sponsor]
    .filter(value => String(value || '').trim()).join('\n');
}
