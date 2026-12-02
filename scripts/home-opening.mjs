import { readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildAutomaticCharts } from '../js/publish.js';
import { resolveSettings } from '../js/settings.js';
import { minyanimForDay, candleLightingForDay, clock, meridiem, howFar, candleCountdown } from '../js/upcoming.js';
import { MINYAN_GRACE, nextFromLocal, candleAtLocal } from '../js/upcoming-local.js';
import { shulNow, dateFromSerial } from '../js/zmanim/solar.js';
import { hasParsha, excelWeekday } from '../js/hebrew-calendar.js';
import { DAY_NAMES, escAttr, hebrewLang } from '../js/util.js';
import { formatTime, timeDisplayMinutes } from '../js/format.js';
import { createHomeCard } from '../js/home-card.js';
import { siteInfoDialogHtml, wireSiteInfo } from '../js/site-info.js';
import { openHomeImmediately } from '../js/home-opening.js';

export function buildHomeOpening(config, tables, now = new Date()) {
  const state = buildAutomaticCharts(config, tables, now);
  const settings = resolveSettings(state.settings);
  const first = shulNow(now, settings).serial;
  const labelFormat = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  // Ten days of opening views, with another week for the next-minyan search at the edge.
  const days = Array.from({ length: 18 }, (_, offset) => {
    const serial = first + offset - 1, date = dateFromSerial(serial);
    const shabbos = serial + 7 - excelWeekday(serial);
    const parsha = hasParsha(shabbos, { ...settings, english: true }, tables);
    const label = labelFormat.format(date).replace(/^Saturday,/, 'Shabbos,') + (parsha ? ` · Parshas ${parsha}` : '');
    const minyanim = minyanimForDay(serial, state, settings).map(({ name, mins, place }) => ({ name, mins, place }));
    return { serial, key: date.toISOString().slice(0, 10), label, minyanim, candles: candleLightingForDay(serial, state, settings) };
  });
  return { data: { timeZone: settings.timezone.id, validBefore: first + 10, days }, info: siteInfoDialogHtml(state.settings), state, settings };
}

// Serialize a deliberately small, explicit set of shared display functions. The full
// calendar and chart modules stay out of this synchronous opening script.
export async function homeOpeningScript(data) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const calendarSource = await readFile(new URL('../js/hebrew-calendar.js', import.meta.url), 'utf8');
  const mod = calendarSource.match(/function mod\(n, d\) \{[^}]+\}/)?.[0];
  if (!mod) throw new Error('The weekday helper changed; review the opening bundle dependencies');
  const functions = { formatTime, timeDisplayMinutes, excelWeekday, clock, meridiem, howFar, candleCountdown, escAttr, hebrewLang, candleAtLocal };
  const source = `(() => {
    const MINYAN_GRACE = ${MINYAN_GRACE}, DAY_NAMES = ${JSON.stringify(DAY_NAMES)};
    const HEBREW_LETTER = /[֐-׿]/, LATIN_LETTER = /[A-Za-z]/;
    ${mod}
    ${Object.values(functions).map(fn => fn.toString()).join('\n')}
    (${openHomeImmediately.toString()})(${JSON.stringify(data).replace(/</g, '\\u003c')},
      { clock, meridiem, howFar, candleCountdown, escAttr, hebrewLang, candleAtLocal },
      ${createHomeCard.toString()}, ${nextFromLocal.toString()}, ${wireSiteInfo.toString()});
  })();`;
  const strip = spawnSync('python', ['-c', 'import runpy,sys; m=runpy.run_path(sys.argv[1]); sys.stdout.write(m["strip_js"](sys.stdin.read()))', root + 'build-offline.py'], { input: source, encoding: 'utf8', maxBuffer: 1024 * 1024 });
  if (strip.status !== 0) throw new Error('Opening script could not be stripped: ' + strip.stderr);
  return strip.stdout.replace(/<\/script/gi, '<\\/script');
}

export async function writeHomeOpening(config, tables, now = new Date()) {
  const { data, info } = buildHomeOpening(config, tables, now);
  const script = await homeOpeningScript(data);
  const file = new URL('../dist/index.html', import.meta.url);
  const html = await readFile(file, 'utf8');
  const marker = '<div id="home-opening"></div>';
  if (!html.includes(marker)) throw new Error('Opening-view marker is missing');
  const main = html.slice(html.indexOf('<main'));
  if (main.indexOf(marker) > main.indexOf('<nav class="luach-menu"')) throw new Error('The opening view must run before the visible menu is parsed');
  await writeFile(file, html.replace(marker, info + `<script data-home-opening>${script}</script>`));
  console.log(`Built opening homepage: ${data.days[1].key}, ${Buffer.byteLength(script)} bytes, without extra requests`);
}
