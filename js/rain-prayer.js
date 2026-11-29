import { dateFromHebrew, excelWeekday } from './hebrew-calendar.js';
import { dateFromSerial, excelSerial } from './zmanim/solar.js';

// The first daytime date, whose preceding evening begins recitation.
export function rainPrayerFirstDay(year, settings = {}) {
  if (settings.inIsrael) return dateFromHebrew(7, 8, year);
  const civilYear = dateFromSerial(dateFromHebrew(1, 7, year)).getUTCFullYear();
  const drift = Math.floor(civilYear / 100) - Math.floor(civilYear / 400) - 15;
  const decemberDay = 5 + drift + ((civilYear + 1) % 4 === 0 ? 1 : 0);
  const first = excelSerial(new Date(Date.UTC(civilYear, 11, decemberDay)));
  return excelWeekday(first) === 7 ? first + 1 : first;
}
