import test from 'node:test';
import assert from 'node:assert/strict';
import { DONATION_PREVIEW_FUNDS, donationPreviewCents, donationPreviewDesignation, donationPreviewMoney } from '../js/donations/preview-model.js';

test('amounts remain exact integer cents and reject ambiguous or out-of-range input', () => {
  for (const [value, cents] of [['1',100],['18',1800],['22.50',2250],['36.1',3610],['999999.99',99999999]]) assert.equal(donationPreviewCents(value), cents);
  for (const value of ['', '0', '0.99', '-18', '18.123', '1e3', '1,000', '1000000', 'Infinity', 'not money']) assert.equal(donationPreviewCents(value), null);
  assert.equal(donationPreviewMoney(1800), '$18');
  assert.equal(donationPreviewMoney(2250), '$22.50');
});
test('destinations keep purpose names separate from the selected receiving fund', () => {
  assert.equal(DONATION_PREVIEW_FUNDS.length, 5);
  assert.equal(new Set(DONATION_PREVIEW_FUNDS.map(fund => fund.id)).size, 5);
  assert.deepEqual(donationPreviewDesignation('bais-medrash', 'ravs-fund'), { fundId:'bais-medrash', fund:'Bais Medrash', purposeId:'ravs-fund', purpose:'Ravs Fund' });
  assert.deepEqual(donationPreviewDesignation('ravs-fund', 'ravs-fund'), { fundId:'ravs-fund', fund:'Ravs Fund', purposeId:'', purpose:'' });
  assert.equal(donationPreviewDesignation('bais-medrash', 'unknown'), null);
  assert.equal(donationPreviewDesignation('unknown', 'general'), null);
  for (const fund of DONATION_PREVIEW_FUNDS) {
    const choices = fund.purposes || [['','']];
    for (const [id, label] of choices) {
      const result = donationPreviewDesignation(fund.id, id);
      assert.equal(result.fundId, fund.id); assert.equal(result.purpose, label);
    }
  }
});
