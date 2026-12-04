// Only fixed page categories belong in print statistics, never document titles or text.
export const PRINT_STATISTICS_PAGES = {
  '/': 'Home', '/week/': 'Weekly zmanim', '/chart/': 'Zmanim chart',
  '/schedules/': 'Special schedules', '/texts/': 'Schedule messages',
  '/messages/': 'Shul Messages', '/donate/': 'Donate',
};
export function publicPrintPage(pathname) {
  const path = String(pathname || '').replace(/\/index\.html$/i, '/');
  const canonical = path.endsWith('/') ? path : path + '/';
  return Object.hasOwn(PRINT_STATISTICS_PAGES, canonical) ? canonical : null;
}
