// One renderer for the initial HTML and the running homepage. The build embeds this
// factory with the same display helpers; it does not duplicate schedule formulas.
export function createHomeCard({ clock, meridiem, howFar, candleCountdown, escAttr, hebrewLang }) {
  /* The two marks on the "what is on next" boxes. A minyan is people, and הדלקת נרות is
     candles: both are drawn in the same line weight as the menu's own marks and take their
     colour from the box they sit in. */
  const ICON_MINYAN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="12" cy="8.4" r="2.9"/><path d="M6.6 18.4a5.4 5.4 0 0 1 10.8 0"/>
    <circle cx="4.4" cy="10.6" r="2"/><path d="M1.6 17.4a3 3 0 0 1 3.4-2.9"/>
    <circle cx="19.6" cy="10.6" r="2"/><path d="M22.4 17.4a3 3 0 0 0-3.4-2.9"/>
  </svg>`;
  const ICON_CANDLES = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M9 6.2c0-1.6 1.4-2.4 1.4-3.9 1.3 1 1.9 2.3 1.9 3.9a1.65 1.65 0 0 1-3.3 0z" fill="currentColor" stroke="none"/>
    <path d="M15.4 8.1c0-1.3 1.1-2 1.1-3.2 1.1.8 1.6 1.9 1.6 3.2a1.35 1.35 0 0 1-2.7 0z" fill="currentColor" stroke="none"/>
    <path d="M8.6 9.4h3.4v10.2H8.6zM15.1 11.3h3.3v8.3h-3.3z"/>
    <path d="M5.4 19.6h13.6"/>
  </svg>`;
  /* The little hourglass before "in 27 minutes". */
  const ICON_WAIT = `<svg class="luach-next-wait" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M7 3h10M7 21h10M7 3c0 4.5 5 5.6 5 9 0-3.4 5-4.5 5-9M7 21c0-4.5 5-5.6 5-9 0 3.4 5 4.5 5 9"/>
  </svg>`;

  function nextUpHtml([minyan, candles]) {
    if (!minyan && !candles) return '';
    const paired = Boolean(minyan && candles);

    // Keep the name and its room together when a narrow card puts the time on its own row.
    // Both Hebrew pieces retain their own direction inside the shared description.
    const box = (kind, icon, item, tone) => {
      if (!item) return '';
      const candle = tone === 'is-candles' ? candleCountdown(item) : null;
      const when = candle ? candle.text : howFar(item);
      const description = `<bdi class="luach-next-what"${hebrewLang(item.name)}>${escAttr(item.name)}</bdi>
        ${item.place ? `<bdi class="luach-next-where"${hebrewLang(item.place)}>${escAttr(item.place)}</bdi>` : ''}`;
      const lookup = tone === 'is-candles' ? ` role="button" tabindex="0" aria-haspopup="dialog" aria-label="Candle lighting, ${escAttr(clock(item.mins))} ${escAttr(meridiem(item.mins))}. Look up another ZIP code" data-candle-date="${escAttr(item.serial)}"` : '';
      return `<div class="luach-next-box ${tone}${candle?.urgent ? ' is-urgent' : ''}"${lookup}>
        <p class="luach-next-head">${escAttr(kind)}</p>
        <div class="luach-next-body">
          <span class="luach-next-mark" aria-hidden="true">${icon}</span>
          <div class="luach-next-main">
            ${paired ? `<div class="luach-next-description">${description}</div>` : description}
            <span class="luach-next-time">${escAttr(clock(item.mins))}<small>${escAttr(meridiem(item.mins))}</small></span>
          </div>
        </div>
        ${when ? `<p class="luach-next-when">${ICON_WAIT}<span class="luach-next-countdown">${escAttr(when).replace(/(\d+) (hours?|minutes?|seconds?)/g, '$1&nbsp;$2')}</span></p>` : ''}
      </div>`;
    };
    return `<div class="luach-next${paired ? ' is-paired' : ''}" aria-live="polite">
      ${box('Next minyan', ICON_MINYAN, minyan, 'is-minyan')}${box('Candle lighting', ICON_CANDLES, candles, 'is-candles')}
    </div>`;
  }


  /** When the card next needs redrawing: the moment the number on it changes.
   *
   *  howFar rounds the minutes up, so a מנין 25 minutes and 7 seconds off reads "in 26
   *  minutes" and becomes "in 25" in 7 seconds' time, not in 30. Waiting a fixed half minute
   *  meant the change landed up to half a minute late and never twice in the same place;
   *  waiting exactly the remainder puts every change on the second it is true, and every one
   *  after it a minute apart.
   *
   *  The fraction of a minute still to run is the wait, except when there is none left,
   *  which is the boundary itself and means a whole minute to the next one. Where the card
   *  shows two boxes it is the earlier of the two that decides. It can never be more than a
   *  minute, so nothing here needs a ceiling, and the floor is for a timer that fires a
   *  hair early: rather than redraw in three milliseconds and again straight after, it
   *  waits a moment and lands the far side of the boundary. */

  function untilNextChange(items) {
    const waits = items.map((item, index) => {
      if (!item) return 60000;
      if (index === 1 && candleCountdown(item).urgent) {
        const ms = Math.round(item.in * 60000);
        return ((ms % 1000) + 1000) % 1000 || 1000;
      }
      const left = item.in - Math.floor(item.in);
      return (left === 0 ? 1 : left) * 60000;
    });
    return waits.length ? Math.max(items[1] && candleCountdown(items[1]).urgent ? 25 : 250, Math.min(...waits)) : 60000;
  }


  /** Say which "what is on next" rows ended up with the time beside the words rather than
   *  under them, so only those draw the rule between the two.
   *
   *  CSS cannot answer this. It can ask how wide the box is, which is a different question
   *  from whether this particular row fits in it, and the difference is not small: the widest
   *  row this card is ever asked to hold needs 402px of content box, while the threshold that
   *  used to turn the rule on was 304px. On a 393px phone that said yes at 333px and rows like
   *  "שחרית בעזרת נשים 10:45PM" wrapped regardless, leaving the rule hanging off the end of a
   *  line with nothing after it.
   *
   *  A bigger threshold would not have settled it. The case that was reported wrapped a
   *  combination that measures as fitting in the browser this was written in, so how wide the
   *  row really is depends on the face the device resolves for Hebrew, which is not knowable
   *  from here. This asks the row after it has been laid out, which is right everywhere.
   *
   *  Same line is decided by whether the two boxes overlap vertically, not by a shared top:
   *  the row is baseline aligned and the time is set larger than the room beside it, so their
   *  tops differ by a few pixels while they sit on one line. */

  function markNextInline(root) {
    for (const row of root.querySelectorAll('.luach-next-main')) {
      const time = row.querySelector('.luach-next-time');
      const what = row.querySelector('.luach-next-what');
      if (!time || !what) continue;
      // Measured with the rule on, always, and that is not incidental. The rule and the
      // padding beside it are about 14px of width, so they are part of what has to fit: asking
      // the question with them off can answer yes, and adding them then pushes the row over and
      // wraps it. Worse, the answer would depend on what the last call left behind, which is a
      // loop that never settles: on, too wide, off, fits, on. Turning it on first and reading
      // the row in that one state gives the same answer every time, from any starting point.
      row.classList.add('is-inline');
      const t = time.getBoundingClientRect();
      const w = what.getBoundingClientRect();
      row.classList.toggle('is-inline', t.top < w.bottom - 1 && w.top < t.bottom - 1);
    }
  }


  return { nextUpHtml, untilNextChange, markNextInline };
}
