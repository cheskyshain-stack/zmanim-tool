import test from 'node:test';
import assert from 'node:assert/strict';
import { DONATION_PREVIEW_FUNDS, donationPreviewCents, donationPreviewDesignation, donationPreviewMoney } from '../js/donations/preview-model.js';
import { formatDonationPhone } from '../js/donations/phone-format.js';
import { donationAddressUrl, donationAddressMatches, donationAddressFields } from '../js/donations/address-model.js';

test('amounts remain exact integer cents and reject ambiguous or out-of-range input', () => {
  for (const [value, cents] of [['1',100],['18',1800],['22.50',2250],['36.1',3610],['999999.99',99999999]]) assert.equal(donationPreviewCents(value), cents);
  for (const value of ['', '0', '0.99', '-18', '18.123', '1e3', '1,000', '1000000', 'Infinity', 'not money']) assert.equal(donationPreviewCents(value), null);
  assert.equal(donationPreviewMoney(1800), '$18');
  assert.equal(donationPreviewMoney(2250), '$22.50');
});

test('phone punctuation, pasted prefixes and international numbers format without losing digits', () => {
  for (const value of ['7325550100','732-555-0100','(732)5550100','732.555.0100','1-732-555-0100','+1 (732) 555-0100']) assert.equal(formatDonationPhone(value),'(732) 555-0100');
  assert.equal(formatDonationPhone('7325550100 x123'),'(732) 555-0100 ext. 123');
  assert.equal(formatDonationPhone('0501234567','IL'),'050-123-4567');
  assert.equal(formatDonationPhone('02079460018','GB'),'020 7946 0018');
  assert.equal(formatDonationPhone('+442079460018','US'),'+44 20 7946 0018');
  assert.equal(formatDonationPhone('011442079460018','US'),'+44 20 7946 0018','An international dial-out prefix must not become a foreign local number');
  assert.equal(formatDonationPhone('(+44) 20 7946 0018','US'),'+44 20 7946 0018');
  assert.equal(formatDonationPhone(''), '');
  const tooLong='732555010099'; assert.equal(formatDonationPhone(tooLong).replace(/\D/g,''),tooLong,'An unusual number must not be truncated');
});

test('address search is country-scoped and never invents a verified house number', () => {
  const url = new URL(donationAddressUrl('44 Coles','US'));
  assert.equal(url.origin,'https://photon.komoot.io'); assert.equal(url.searchParams.get('q'),'44 Coles'); assert.equal(url.searchParams.get('countrycode'),'US');
  const features = [
    {properties:{countrycode:'US',type:'street',name:'Coles Way',city:'Lakewood Township',state:'New Jersey',postcode:'08701'}},
    {properties:{countrycode:'US',type:'house',housenumber:'1600',street:'Pennsylvania Avenue Northwest',city:'Washington',state:'District of Columbia',postcode:'20500'}},
    {properties:{countrycode:'CA',type:'house',housenumber:'44',street:'Wrong country',city:'Toronto',state:'Ontario'}},
    {properties:{countrycode:'US',type:'city',name:'Not a street'}},
  ];
  const results=donationAddressMatches({features:[...features,features[0]]},'US');
  assert.equal(results.length,2); assert.equal(results[0].title,'Coles Way'); assert.equal(results[0].streetOnly,true);
  assert.deepEqual(donationAddressFields(results[0],'44 Coles'),{street:'44 Coles Way',city:'Lakewood Township',region:'NJ',postal:'08701',country:'US'});
  assert.equal(donationAddressFields(results[0],'Coles').street,'Coles Way');
  assert.equal(donationAddressFields(results[1],'12 Penn').street,'1600 Pennsylvania Avenue Northwest','Provider house matches keep their actual number');
  assert.equal(results[1].region,'DC');
  assert.deepEqual(donationAddressMatches({features},'US','44 Coles Way Lakewood').map(result=>result.title),['Coles Way'],'An exact street-prefix match excludes unrelated fuzzy results');
  assert.throws(()=>donationAddressMatches({},'US'));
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
