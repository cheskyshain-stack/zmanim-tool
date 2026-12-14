// iOS Home Screen apps receive push, but their web view cannot open native print.
// Open print-capable pages in the browser before the person edits or chooses a layout.
export function iosPrintPageHref(value) {
  const ua = navigator.userAgent;
  const apple = /iPhone|iPad|iPod/i.test(ua) || /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
  if (!apple || !(navigator.standalone || window.matchMedia('(display-mode: standalone)').matches)) return '';
  const url = new URL(value,location.href);
  const printable = ['/chart/','/schedules/','/admin/','/seats/','/yahrzeits/'].includes(url.pathname)
    || url.pathname === '/tools/' && ['seating','yahrzeits'].includes(url.searchParams.get('tool'));
  if (url.origin !== location.origin || !printable) return '';
  const version = Number(/(?:CPU(?: iPhone)? OS|iPhone OS) (\d+)/i.exec(ua)?.[1] || /Version\/(\d+)/.exec(ua)?.[1]);
  return url.protocol === 'https:' && (!version || version >= 17) ? url.href.replace(/^https:/,'x-safari-https:') : url.href;
}

export function openIOSPrintPage(value) {
  const href = iosPrintPageHref(value);
  if (!href) return false;
  window.open(href,'_blank','noopener,noreferrer');
  return true;
}

export function installIOSPrintNavigation() {
  if (document._iosPrintNavigation) return;
  document._iosPrintNavigation = true;
  document.addEventListener('click',event => {
    if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.('a[href]');
    if (!link || link.hasAttribute('download') || link.getAttribute('href')?.startsWith('#')) return;
    const href = iosPrintPageHref(link.href);
    if (!href) return;
    link.href = href; link.target = '_blank'; link.rel = 'noopener noreferrer';
  },true);
}

if (typeof document !== 'undefined') installIOSPrintNavigation();
