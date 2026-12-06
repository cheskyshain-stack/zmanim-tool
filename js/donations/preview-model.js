// These are design labels, not verified merchant IDs or live routing credentials.
export const DONATION_PREVIEW_FUNDS = [
  { id: 'bais-medrash', name: 'Bais Medrash', purposes: [
    ['general', 'General donation'], ['aliyos', 'Aliyos'], ['membership', 'Membership'],
    ['hall', 'Hall'], ['mikva', 'Mikva'], ['ner-tamid', 'Ner tamid'],
    ['learning', 'Rabbi Fendel’s learning programs'], ['eiruv', 'Eiruv'],
    ['tzorchei-yom-tov', 'Tzorchei Yom Tov'], ['ravs-fund', 'Ravs Fund'],
    ['kimcha-dpischa', 'Kimcha Dpischa'], ['matanos-levyonim', 'Matanos Le’evyonim'],
  ] },
  { id: 'ravs-fund', name: 'Ravs Fund' },
  { id: 'building', name: 'Eiruv / Building Fund' },
  { id: 'neileich', name: 'Neileich' },
  { id: 'keren-zechariah', name: 'Keren Zichron Zechariah' },
];
export const donationPreviewMoney = cents => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
export function donationPreviewCents(value) {
  const raw = String(value).trim();
  if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(raw)) return null;
  const [whole, fraction = ''] = raw.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return cents >= 100 && cents <= 99999999 ? cents : null;
}
export function donationPreviewDesignation(fundId, purposeId) {
  const fund = DONATION_PREVIEW_FUNDS.find(item => item.id === fundId);
  if (!fund) return null;
  const purpose = fund.purposes?.find(([id]) => id === purposeId);
  if (fund.purposes && !purpose) return null;
  return { fundId: fund.id, fund: fund.name, purposeId: purpose?.[0] || '', purpose: purpose?.[1] || '' };
}
