import { excelWeekday } from '../hebrew-calendar.js';
import { rainPrayerFirstDay } from '../rain-prayer.js';

export const TAL_UMATAR_TEXT = { title: 'ותן טל ומטר', starting: 'Starting' };

export function buildTalUmatarPoster(year, settings = {}) {
  if (!year) return null;
  const day = rainPrayerFirstDay(year, settings), evening = day - 1;
  const night = excelWeekday(evening) - 1;
  const motzaeiShabbos = night === 6;
  return {
    hebrewYear: year, title: TAL_UMATAR_TEXT.title, day, evening,
    span: { from: evening, to: day },
    englishNight: motzaeiShabbos ? 'Motzaei Shabbos'
      : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'][night] + ' night',
    hebrewNight: motzaeiShabbos ? '' : `(אור ליום ${['א', 'ב', 'ג', 'ד', 'ה', 'ו'][excelWeekday(day) - 1]}')`,
  };
}
