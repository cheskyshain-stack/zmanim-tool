const DONATION_ADDRESS_REGIONS = {
  'Alabama':'AL','Alaska':'AK','Arizona':'AZ','Arkansas':'AR','California':'CA','Colorado':'CO','Connecticut':'CT','Delaware':'DE','District of Columbia':'DC','Florida':'FL','Georgia':'GA','Hawaii':'HI','Idaho':'ID','Illinois':'IL','Indiana':'IN','Iowa':'IA','Kansas':'KS','Kentucky':'KY','Louisiana':'LA','Maine':'ME','Maryland':'MD','Massachusetts':'MA','Michigan':'MI','Minnesota':'MN','Mississippi':'MS','Missouri':'MO','Montana':'MT','Nebraska':'NE','Nevada':'NV','New Hampshire':'NH','New Jersey':'NJ','New Mexico':'NM','New York':'NY','North Carolina':'NC','North Dakota':'ND','Ohio':'OH','Oklahoma':'OK','Oregon':'OR','Pennsylvania':'PA','Rhode Island':'RI','South Carolina':'SC','South Dakota':'SD','Tennessee':'TN','Texas':'TX','Utah':'UT','Vermont':'VT','Virginia':'VA','Washington':'WA','West Virginia':'WV','Wisconsin':'WI','Wyoming':'WY',
  'Alberta':'AB','British Columbia':'BC','Manitoba':'MB','New Brunswick':'NB','Newfoundland and Labrador':'NL','Northwest Territories':'NT','Nova Scotia':'NS','Nunavut':'NU','Ontario':'ON','Prince Edward Island':'PE','Quebec':'QC','Québec':'QC','Saskatchewan':'SK','Yukon':'YT',
};
const donationAddressText = value => typeof value === 'string' ? value.trim().slice(0,180) : '';
export function donationAddressUrl(query, country) {
  const url = new URL('https://photon.komoot.io/api/');
  url.search = new URLSearchParams({ q:query.trim(), countrycode:country, lang:'en', limit:'6', ...(country === 'US' ? {lat:'40.067',lon:'-74.204',zoom:'10',location_bias_scale:'0.2'} : {}) }).toString();
  return url.href;
}
export function donationAddressMatches(data, country, query = '') {
  if (!Array.isArray(data?.features)) throw new Error('Address suggestions could not be read.');
  const seen = new Set(), matches = [];
  for (const feature of data.features.slice(0,20)) {
    const p = feature?.properties;
    if (!p || donationAddressText(p.countrycode).toUpperCase() !== country) continue;
    const street = donationAddressText(p.street) || (p.type === 'street' ? donationAddressText(p.name) : '');
    if (!street) continue;
    const number = donationAddressText(p.housenumber);
    const city = donationAddressText(p.city || p.town || p.village || p.municipality);
    const state = donationAddressText(p.state), region = ['US','CA'].includes(country) ? DONATION_ADDRESS_REGIONS[state] || state : state;
    const postal = donationAddressText(p.postcode);
    const result = { street, number, city, region, postal:/^[\p{L}\p{N} -]{1,20}$/u.test(postal) ? postal : '', country,
      title:[number,street].filter(Boolean).join(' '), subtitle:[city,region,postal].filter(Boolean).join(', '), streetOnly:!number };
    const key = [result.title,result.subtitle,country].join('|').toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key); matches.push(result);
    if (matches.length === 6) break;
  }
  const firstStreetWord = query.trim().replace(/^\d+[a-zA-Z]?(?:[-/]\d+[a-zA-Z]?)?\s+/,'').split(/\s+/)[0].toLocaleLowerCase();
  if (firstStreetWord.length >= 2) {
    const closeMatches = matches.filter(match => match.street.toLocaleLowerCase().split(/\s+/).some(word => word.startsWith(firstStreetWord)));
    if (closeMatches.length) return closeMatches;
  }
  return matches;
}
export function donationAddressFields(match, typed) {
  // A street-level result does not verify a building number. Keep the number the
  // person supplied, and label that distinction in the suggestions.
  const number = match.number || /^\s*(\d+[a-zA-Z]?(?:[-/]\d+[a-zA-Z]?)?)\s+/.exec(typed)?.[1] || '';
  return { street:[number,match.street].filter(Boolean).join(' '), city:match.city, region:match.region, postal:match.postal, country:match.country };
}
