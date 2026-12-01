import excludedEmailHashes from '../../data/statistics-excluded-accounts.json' with { type: 'json' };

const audienceHash = async value => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(byte => byte.toString(16).padStart(2, '0')).join('');

export function statisticsEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  const [local, domain] = email.split('@');
  return ['gmail.com', 'googlemail.com'].includes(domain)
    ? local.split('+')[0].replace(/\./g, '') + '@gmail.com' : email;
}

export async function statisticsAccountExcluded(user, extraHashes = []) {
  if (user.role === 'owner') return true;
  const emailHash = await audienceHash(statisticsEmail(user.email));
  return excludedEmailHashes.includes(emailHash) || extraHashes.includes(emailHash);
}

export async function audienceActor(user, extraHashes = []) {
  return { key: await audienceHash(user.id), excluded: await statisticsAccountExcluded(user, extraHashes) };
}

/** Counts accounts, independent of devices, without exposing identifiers or treating
 * older anonymous opens as audience visits. Operational totals stay separate. */
export function messageAudience(records, range, startedAt) {
  const visitors = new Set();
  let opens = 0, excludedOpens = 0, unattributedOpens = 0;
  for (const record of records) {
    if (!record.types?.includes('announcementOpens')) continue;
    if (!record.audience || !/^[a-f0-9]{64}$/.test(record.audience.key) || typeof record.audience.excluded !== 'boolean') {
      unattributedOpens++; continue;
    }
    if (record.audience.excluded) { excludedOpens++; continue; }
    opens++; visitors.add(record.audience.key);
  }
  const coverage = range.until <= startedAt ? 'not-tracked'
    : range.since < startedAt || unattributedOpens ? 'partial' : 'complete';
  return { startedAt, coverage, visitors: coverage === 'not-tracked' ? null : visitors.size,
    opens: coverage === 'not-tracked' ? null : opens, excludedOpens, unattributedOpens };
}
