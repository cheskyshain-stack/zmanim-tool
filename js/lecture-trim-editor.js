import { calendarSession, rememberedCalendarSession } from './calendar/api.js';
import { hasAccountPermission } from './account-permissions.js';
import { parseLectureTrimTime, formatLectureTrimTime, validatedLectureTrim } from './lecture-trim.js';

export function installLectureTrimEditor({endpoint,audio,host,toggle,selected,onAccess,begin,finish,changed,playPreview}) {
  let allowed=false, token='', track=null, revision=0, baseline='', pending=false, saving=false, checking=false, preview=false, requestVersion=0;
  const session=()=>calendarSession() || rememberedCalendarSession();
  const field=name=>host.querySelector('[name='+name+']');
  const status=(text='',error=false)=>{const node=host.querySelector('[data-trim-status]');node.textContent=text;node.classList.toggle('is-error',error);};
  host.innerHTML='<h3>Trim lecture</h3><p class="trim-note">Choose times in the original recording.</p><div class="trim-fields"><label>Start<input name="start" inputmode="decimal" placeholder="0:00" autocomplete="off" aria-label="Trim start time"></label><label>End<input name="end" inputmode="decimal" placeholder="Full length" autocomplete="off" aria-label="Trim end time"></label></div><div class="trim-actions"><button type="button" data-trim-set="start">Set start here</button><button type="button" data-trim-set="end">Set end here</button></div><p class="trim-note" data-trim-length></p><div class="trim-actions"><button type="button" data-trim-preview="start">Play from start</button><button type="button" data-trim-preview="end">Play last 10 seconds</button></div><div class="trim-actions"><button type="button" data-trim-save>Save trim</button><button type="button" data-trim-reset>Reset to full recording</button><button type="button" data-trim-reload hidden>Reload saved trim</button></div><p class="trim-status" data-trim-status role="status"></p><button type="button" data-trim-done>Done trimming</button>';
  const signature=()=>JSON.stringify([field('start').value,field('end').value]);
  const dirty=()=>!!track && signature()!==baseline;
  const path=()=>'/api/lectures/manage/albums/'+track.albumId+'/tracks/'+track.id+'/trim';
  function values() {
    const start=parseLectureTrimTime(field('start').value), end=field('end').value.trim() ? parseLectureTrimTime(field('end').value) : null;
    const input={revision,start,end,duration:audio.duration};validatedLectureTrim(input);return input;
  }
  function paint() {
    toggle.hidden=!allowed || !!track || !selected();
    host.querySelectorAll('input,button').forEach(node=>{node.disabled=pending || !allowed;});
    if(!track)return;
    const ready=Number.isFinite(audio.duration)&&audio.duration>0;
    host.querySelectorAll('[data-trim-set],[data-trim-preview],[data-trim-save]').forEach(node=>node.disabled=pending||!ready||!allowed);
    host.querySelector('[data-trim-save]').disabled=pending||!ready||!allowed||!dirty();
    try {const input=values(), end=input.end??input.duration;host.querySelector('[data-trim-length]').textContent='Selected length: '+formatLectureTrimTime(end-input.start);}
    catch {host.querySelector('[data-trim-length]').textContent=ready ? 'Choose an end after the start.' : 'Loading recording…';}
  }
  function fill(value) {
    revision=value.revision;track.trim=value.trim;track.trimRevision=value.revision;
    field('start').value=formatLectureTrimTime(value.trim?.start || 0);field('end').value=value.trim?.end===null || value.trim?.end===undefined ? '' : formatLectureTrimTime(value.trim.end);
    baseline=signature();host.querySelector('[data-trim-reload]').hidden=true;
  }
  function close(force=false) {
    if(!track)return true;
    if(!force && (saving || dirty()&&!confirm('Discard unsaved trim changes?')))return false;
    requestVersion++;preview=false;track=null;pending=false;saving=false;host.hidden=true;finish();paint();return true;
  }
  function access(value) {
    if(allowed===value)return;allowed=value;if(!value)close(true);paint();onAccess();
  }
  async function check() {
    const current=session();
    if(current?.token!==token){token=current?.token || '';access(false);}
    if(!token || checking || document.prerendering || document.hidden)return;
    checking=true;const requested=token;
    try {
      const response=await fetch(endpoint+'/api/session',{headers:{Authorization:'Bearer '+requested},credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(10000)});
      if(requested!==session()?.token)return;
      if(response.status===401 || response.status===403){access(false);return;}
      if(!response.ok)return;
      const info=await response.json();access(hasAccountPermission(info.user,'lectures'));
    } catch { /* A temporary connection failure keeps a local draft for retry. */ }
    finally {checking=false;}
  }
  async function api(route,options={}) {
    if(!allowed || session()?.token!==token){access(false);throw Error('Sign in with lecture-management access.');}
    const response=await fetch(endpoint+route,{method:options.method || 'GET',headers:{Authorization:'Bearer '+token,...(options.body ? {'Content-Type':'application/json'} : {})},...(options.body ? {body:JSON.stringify(options.body)} : {}),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(20000)});
    const value=await response.json();
    if(!response.ok){if(response.status===401 || response.status===403)access(false);throw Object.assign(Error(value.error || 'The trim could not be loaded.'),{status:response.status});}
    if(session()?.token!==token){access(false);throw Error('The signed-in account changed.');}
    if(!Number.isSafeInteger(value.revision) || value.revision<0 || value.trim && (!Number.isFinite(value.trim.start) || value.trim.start<0 || value.trim.end!==null && !Number.isFinite(value.trim.end)))throw Error('The trim response could not be read.');
    return value;
  }
  async function load() {
    const version=++requestVersion, route=path();pending=true;paint();status('Loading saved trim…');
    try {const value=await api(route);if(version!==requestVersion || !track)return;fill(value);status('');changed();}
    catch(error){if(version===requestVersion&&track){status(error.message,true);host.querySelector('[data-trim-reload]').hidden=false;}}
    finally {if(version===requestVersion){pending=false;paint();}}
  }
  function open(item=selected()) {
    if(!allowed || !item || !close())return;
    track=item;revision=item.trimRevision || 0;preview=false;pending=true;host.hidden=false;field('start').value=formatLectureTrimTime(item.trim?.start || 0);field('end').value=item.trim?.end==null ? '' : formatLectureTrimTime(item.trim.end);baseline=signature();
    begin(item);paint();void load();
  }
  toggle.addEventListener('click',()=>open());
  host.addEventListener('input',()=>{preview=false;status('');paint();changed();});
  host.addEventListener('click',async event=>{
    const button=event.target.closest('button');if(!track || !button || pending)return;
    if(button.hasAttribute('data-trim-done')){close();return;}
    if(button.hasAttribute('data-trim-reload')){if(!dirty()||confirm('Discard your edit and reload the saved trim?'))void load();return;}
    if(button.hasAttribute('data-trim-reset')){field('start').value='0:00';field('end').value='';preview=false;status('Full recording selected. Save trim to apply.');paint();changed();return;}
    if(button.dataset.trimSet){field(button.dataset.trimSet).value=formatLectureTrimTime(audio.currentTime);preview=false;status('');paint();changed();return;}
    if(button.dataset.trimPreview){
      try {const input=values();preview=true;changed();playPreview(button.dataset.trimPreview==='start' ? input.start : Math.max(input.start,(input.end??input.duration)-10));}
      catch(error){status(error.message,true);}return;
    }
    if(button.hasAttribute('data-trim-save')){
      let body;try{body=values();}catch(error){status(error.message,true);return;}
      const version=++requestVersion,route=path();pending=true;saving=true;audio.pause();paint();status('Saving…');
      try{const value=await api(route,{method:'PUT',body});if(version!==requestVersion||!track)return;fill(value);preview=false;changed();status('Trim saved.');}
      catch(error){if(version===requestVersion&&track){status(error.message,true);if(error.status===409)host.querySelector('[data-trim-reload]').hidden=false;}}
      finally{if(version===requestVersion){pending=false;saving=false;paint();}}
    }
  });
  for(const name of ['loadedmetadata','durationchange'])audio.addEventListener(name,paint);
  audio.addEventListener('error',()=>{if(track)status('The recording could not be loaded. Tap Play to try again.',true);});
  window.addEventListener('focus',check);document.addEventListener('visibilitychange',check);window.addEventListener('storage',check);window.addEventListener('pageshow',check);
  window.addEventListener('beforeunload',event=>{if(dirty()){event.preventDefault();event.returnValue='';}});
  setInterval(check,30000);void check();
  return {open,close,canManage:()=>allowed,editing:()=>!!track,paint,seek(){preview=false;changed();},previewTrim:()=>{if(!track||!preview)return null;try{const input=values();return {start:input.start,end:input.end};}catch{return null;}}};
}
