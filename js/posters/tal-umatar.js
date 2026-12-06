import { excelWeekday } from '../hebrew-calendar.js';
import { rainPrayerFirstDay } from '../rain-prayer.js';

export const TAL_UMATAR_TEXT = { title: 'ותן טל ומטר', starting: 'Starting', motzaiShabbos: 'מוצאי שבת' };

export function buildTalUmatarPoster(year, settings = {}) {
  if (!year) return null;
  const day = rainPrayerFirstDay(year, settings), evening = day - 1;
  const night = excelWeekday(evening) - 1;
  const motzaiShabbos = night === 6;
  return {
    hebrewYear: year, title: TAL_UMATAR_TEXT.title, day, evening,
    // This notice advertises the starting evening. The following daytime is not
    // another day of the notice, even though recitation continues from then on.
    span: { from: evening, to: evening },
    nightLabel: motzaiShabbos ? TAL_UMATAR_TEXT.motzaiShabbos
      : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'][night] + ' night',
    nightLanguage: motzaiShabbos ? 'he' : 'en',
    hebrewNight: motzaiShabbos ? '' : `(אור ליום ${['א', 'ב', 'ג', 'ד', 'ה', 'ו'][excelWeekday(day) - 1]}')`,
  };
}
