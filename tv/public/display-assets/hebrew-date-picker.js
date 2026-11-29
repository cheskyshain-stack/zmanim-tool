import {escapeHTML as esc} from './renderer.js';
/** A Hebrew month calendar. Civil dates are only stable keys for the saved day. */
export function hebrewDatePicker(host,api,onSelect,{initialDate='',onError=()=>{}}={}) {
  let selected=initialDate,request=0,disposed=false,current;
  host.innerHTML=`<div class="calendar-toolbar hebrew-calendar-toolbar"><button type="button" id="hebrew-prev" aria-label="Previous Hebrew month">←</button><h2 id="hebrew-heading" dir="rtl" lang="he" aria-live="polite"></h2><button type="button" id="hebrew-next" aria-label="Next Hebrew month">→</button><div class="hebrew-calendar-jump"><label>Hebrew month<select id="hebrew-month" dir="rtl" lang="he"></select></label><label>Hebrew year<input id="hebrew-year" type="number" min="5700" max="5900"></label><button type="button" id="hebrew-today">Today</button></div></div><p class="muted">Choose the Hebrew date. Sponsorship begins at shkia the evening before and ends at shkia on the selected day.</p><div class="calendar-feedback" role="status"></div><div class="month-grid hebrew-month-grid"></div>`;
  const month=host.querySelector('#hebrew-month'),year=host.querySelector('#hebrew-year'),feedback=host.querySelector('.calendar-feedback');
  function syncSelection(){host.querySelectorAll('[data-date]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.date===selected)));}
  function choose(date){selected=date;syncSelection();onSelect(date);}
  async function render(params={}) {
    const token=++request;host.setAttribute('aria-busy','true');feedback.textContent='Loading Hebrew dates…';
    try {
      const data=await api('hebrew-calendar?'+new URLSearchParams(params));
      if(disposed||token!==request||!host.isConnected)return;
      current=data;feedback.textContent='';host.querySelector('#hebrew-heading').textContent=data.label;
      year.value=data.year;month.innerHTML=data.months.map(m=>`<option value="${m.month}" ${m.month===data.month?'selected':''}>${esc(m.label)}</option>`).join('');
      host.querySelector('#hebrew-prev').disabled=data.previous.year<5700;host.querySelector('#hebrew-next').disabled=data.next.year>5900;
      host.querySelector('.month-grid').innerHTML=`${['Sun','Mon','Tue','Wed','Thu','Fri','Shabbos'].map(day=>`<div class="calendar-weekday">${day}</div>`).join('')}${'<span class="calendar-empty"></span>'.repeat(data.offset)}${data.days.map(day=>`<button type="button" class="calendar-day" data-date="${esc(day.date)}" aria-pressed="${day.date===selected}" ${day.date===data.today?'aria-current="date"':''} aria-label="${esc(day.hebrew+' '+day.holidays.join(', '))}"><strong dir="rtl" lang="he">${esc(day.dayLabel)}</strong>${day.holidays.map(h=>`<span class="calendar-holiday" dir="rtl" lang="he">${esc(h)}</span>`).join('')}</button>`).join('')}`;
      host.querySelectorAll('[data-date]').forEach(button=>button.onclick=()=>choose(button.dataset.date));
      return data;
    } catch(error) {
      if(disposed||token!==request||!host.isConnected)return;
      feedback.textContent=error.message;const retry=document.createElement('button');retry.type='button';retry.textContent='Try again';retry.onclick=()=>render(params);feedback.append(' ',retry);onError(error);
    } finally {if(token===request)host.removeAttribute('aria-busy');}
  }
  host.querySelector('#hebrew-prev').onclick=()=>current&&render(current.previous);
  host.querySelector('#hebrew-next').onclick=()=>current&&render(current.next);
  month.onchange=()=>render({year:year.value,month:month.value});
  year.onchange=()=>{if(year.checkValidity()&&year.value)render({year:year.value,month:7});};
  host.querySelector('#hebrew-today').onclick=async()=>{const data=await render();if(data&&!disposed)choose(data.today);};
  void render(initialDate?{date:initialDate}:{});
  return {destroy(){disposed=true;request++;},select(date){selected=date;syncSelection();if(date)void render({date});}};
}
