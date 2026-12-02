// This function is embedded in the served homepage, with public schedule rows.
// It has no imports, network requests, account access or viewing side effects.
export function openHomeImmediately(data, helpers, makeCard, nextFromLocal, wireSiteInfo) {
  if (new URLSearchParams(location.search).has('website-preview') || /^#(?:week|chart|schedules|donate)(?:$|\/)/.test(location.hash)) return;
  const main = document.getElementById('main');
  if (!main?.matches('.is-home')) return;
  const { nextUpHtml, untilNextChange, markNextInline } = makeCard(helpers);
  const home = main.querySelector('.luach-home');
  const dateLabel = main.querySelector('.luach-home-date');
  const info = main.querySelector('.luach-info-dialog');
  if (info) main.append(info);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: data.timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const bySerial = new Map(data.days.map(day => [day.serial, day]));
  let timer, stopped = false;
  const draw = () => {
    if (stopped || !home.isConnected) return;
    clearTimeout(timer);
    if (main.querySelector('.luach-info-dialog[open], .luach-candle-dialog[open]')) {
      timer = setTimeout(draw, 1000); return;
    }
    const now = new Date(), parts = {};
    for (const part of formatter.formatToParts(now)) parts[part.type] = part.value;
    const key = `${parts.year}-${parts.month}-${parts.day}`;
    const day = data.days.find(day => day.key === key && day.serial < data.validBefore);
    let items = [null, null];
    if (day) {
      const mins = Number(parts.hour) * 60 + Number(parts.minute) + Number(parts.second) / 60 + now.getUTCMilliseconds() / 60000;
      const minyan = nextFromLocal(serial => bySerial.get(serial)?.minyanim || [], { serial: day.serial, mins });
      items = [minyan, helpers.candleAtLocal(day.candles, day.serial, mins)];
      dateLabel.textContent = day.label;
    } else {
      // An expired build still has working navigation. Never show its old minyan.
      dateLabel.textContent = new Intl.DateTimeFormat('en-US', {
        timeZone: data.timeZone, weekday: 'long', month: 'long', day: 'numeric',
      }).format(now).replace(/^Saturday,/, 'Shabbos,');
    }
    const html = nextUpHtml(items), card = home.querySelector('.luach-next');
    if (card) card.outerHTML = html;
    else if (html) home.insertAdjacentHTML('afterbegin', html);
    markNextInline(home);
    timer = setTimeout(draw, untilNextChange(items));
  };
  const fit = () => markNextInline(home);
  const wake = () => { if (document.visibilityState !== 'hidden') draw(); };
  wireSiteInfo(main);
  main.querySelector('.luach-header-info')?.removeAttribute('hidden');
  main.dataset.homeOpening = '1';
  main._stopHomeOpening = () => {
    stopped = true; clearTimeout(timer);
    window.removeEventListener('resize', fit);
    window.removeEventListener('pageshow', wake);
    window.removeEventListener('focus', wake);
    document.removeEventListener('visibilitychange', wake);
  };
  window.addEventListener('resize', fit);
  window.addEventListener('pageshow', wake);
  window.addEventListener('focus', wake);
  document.addEventListener('visibilitychange', wake);
  document.fonts?.ready.then(() => { if (!stopped) fit(); });
  draw();
}
