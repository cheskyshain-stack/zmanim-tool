import { formatDonationPhone } from '../donations/phone-format.js';

export function wireDonationPhone(input, country) {
  const format = () => {
    const raw = input.value, start = input.selectionStart ?? raw.length, end = input.selectionEnd ?? start;
    const value = formatDonationPhone(raw, country.value);
    if (raw === value) return;
    const oldDigits = raw.replace(/\D/g, ''), newDigits = value.replace(/\D/g, '');
    const dropped = oldDigits.length === newDigits.length + 1 && oldDigits.startsWith('1') ? 1 : 0;
    const position = point => {
      if (point === raw.length) return value.length;
      let left = Math.max(0, raw.slice(0, point).replace(/\D/g, '').length - dropped), i = 0;
      while (i < value.length && left > 0) { if (/\d/.test(value[i])) left--; i++; }
      while (i < value.length && !/[\d+]/.test(value[i])) i++;
      return i;
    };
    input.value = value;
    if (document.activeElement === input) input.setSelectionRange(position(start), position(end));
  };
  const before = event => {
    if (!['deleteContentBackward','deleteContentForward'].includes(event.inputType) || input.selectionStart !== input.selectionEnd) return;
    const back = event.inputType === 'deleteContentBackward', caret = input.selectionStart;
    let index = back ? caret - 1 : caret;
    if (index < 0 || index >= input.value.length || /[\d+]/.test(input.value[index])) return;
    while (index >= 0 && index < input.value.length && !/[\d+]/.test(input.value[index])) index += back ? -1 : 1;
    if (index < 0 || index >= input.value.length) return;
    event.preventDefault();
    input.value = input.value.slice(0,index) + input.value.slice(index+1);
    const next = back ? index : caret;
    input.setSelectionRange(next,next); input.dispatchEvent(new Event('input', {bubbles:true}));
  };
  input.addEventListener('input',format); input.addEventListener('beforeinput',before); input.addEventListener('blur',format);
  country.addEventListener('change',format);
  return { format, dispose() { input.removeEventListener('input',format); input.removeEventListener('beforeinput',before); input.removeEventListener('blur',format); country.removeEventListener('change',format); } };
}
