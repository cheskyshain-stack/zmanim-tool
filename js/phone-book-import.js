import { seatsLoadSpreadsheet, seatsParseDelimited } from './seats/import.js';
import { phoneBookFromSheet } from './phone-book.js';

export async function phoneBookReadSpreadsheet(file) {
  if (file.size > 5*1024*1024) throw new Error('Use a file smaller than 5 MB.');
  const extension = file.name.split('.').pop().toLowerCase();
  if (extension === 'csv') return phoneBookFromSheet(seatsParseDelimited(await file.text()));
  if (!['xlsx','xls'].includes(extension)) throw new Error('Choose an Excel or CSV file.');
  const xlsx = await seatsLoadSpreadsheet();
  const book = xlsx.read(await file.arrayBuffer(),{type:'array',cellHTML:false,cellFormula:false,sheetRows:10002});
  const sheet = book.Sheets[book.SheetNames[0]];
  if (!sheet?.['!ref']) throw new Error('The workbook has no entries.');
  const range = xlsx.utils.decode_range(sheet['!fullref'] || sheet['!ref']);
  if (range.e.r > 10000) throw new Error('Remove unused rows after row 10,001 before importing.');
  const rows = [];
  for(let r=0;r<=range.e.r;r++) {
    const row = [];
    for(let c=0;c<13;c++) {
      const cell = sheet[xlsx.utils.encode_cell({r,c})];
      let value = cell?.v ?? '';
      // Some supplied email cells have a mailto target and no visible text.
      if (!String(value).trim() && c >= 11 && /^mailto:/i.test(cell?.l?.Target || '')) value = cell.l.Target;
      row.push(value);
    }
    rows.push(row);
  }
  return phoneBookFromSheet(rows);
}
