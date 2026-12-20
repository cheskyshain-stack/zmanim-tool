import { escText } from '../util.js';

/** Messages retain the original wording, punctuation, case and paragraph breaks. */
export function calendarMessageHtml(value) {
  return escText(String(value ?? ''));
}

/** Calendar information is shown exactly as saved, without inferred labels or emphasis. */
export function calendarEventHtml(value) {
  return escText(String(value ?? ''));
}
