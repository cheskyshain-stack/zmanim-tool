const invalidAddress = () => Object.assign(new Error('Enter a valid email address.'),{status:400});
const invalidDomain = () => Object.assign(new Error('That email domain is not set up to receive mail. Check the email address.'),{status:400});
const unavailable = () => Object.assign(new Error('The email domain could not be checked right now. Please try again.'),{status:503});
const domainCache = new Map();

function domainName(value) {
  if (typeof value !== 'string' || !/^[\p{L}\p{N}.-]+$/u.test(value)) throw invalidAddress();
  let domain; try { domain = new URL('https://' + value).hostname.toLowerCase(); } catch { throw invalidAddress(); }
  const labels = domain.split('.');
  if (domain.length > 253 || labels.length < 2 || /^\d+(?:\.\d+){3}$/.test(domain)
    || labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) throw invalidAddress();
  return domain;
}

/** Signup syntax only. Existing account sign-ins retain their established normalization. */
export function newAccountEmail(value) {
  if (typeof value !== 'string') throw invalidAddress();
  const address = value.trim().toLowerCase(), parts = address.split('@');
  if (address.length > 254 || parts.length !== 2) throw invalidAddress();
  const [local,host] = parts;
  if (!local || local.length > 64 || !/^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+$/.test(local)
    || local.startsWith('.') || local.endsWith('.') || local.includes('..')) throw invalidAddress();
  const domain = domainName(host);
  if (local.length + domain.length + 1 > 254) throw invalidAddress();
  return {address,domain};
}

function ttl(answers) {
  const values = answers.map(row => row.TTL).filter(value => Number.isFinite(value) && value >= 0);
  return values.length ? Math.min(300,...values) : 300;
}

function addressRecord(row,type) {
  if (row.type !== type || typeof row.data !== 'string') return false;
  if (type === 1) return /^\d+(?:\.\d+){3}$/.test(row.data) && row.data.split('.').every(value => Number(value) <= 255);
  if (!row.data.includes(':')) return false;
  try { return new URL('https://[' + row.data + ']').hostname.startsWith('['); } catch { return false; }
}

/** Free DNS-only checks. Send the domain, never the mailbox, to a fixed resolver. */
export async function requireMailDomain(value,{send=fetch,cache=domainCache,now=Date.now,timeoutMs=5000}={}) {
  const domain = domainName(value), saved = cache.get(domain);
  if (saved?.expires > now()) { if (!saved.accepts) throw invalidDomain(); return; }
  cache.delete(domain);
  const signal = AbortSignal.timeout(timeoutMs);
  const query = async type => {
    const url = new URL('https://cloudflare-dns.com/dns-query'); url.searchParams.set('name',domain); url.searchParams.set('type',type);
    const response = await send(url.href,{headers:{Accept:'application/dns-json'},credentials:'omit',referrerPolicy:'no-referrer',redirect:'manual',cache:'no-store',signal});
    if (!response.ok) { await response.body?.cancel(); throw unavailable(); }
    const data = await response.json();
    if (![0,3].includes(data.Status) || data.TC || data.Answer !== undefined && !Array.isArray(data.Answer)) throw unavailable();
    return {status:data.Status,answers:data.Answer || []};
  };
  let result;
  try {
    const mx = await query('MX');
    if (mx.status === 3) result = {accepts:false,seconds:60};
    else {
      const records = mx.answers.filter(row => row.type === 15);
      if (records.length) {
        const targets = records.map(row => typeof row.data === 'string' && row.data.trim().match(/^(\d{1,5})\s+(\S+)$/));
        if (targets.some(match => !match || Number(match[1]) > 65535)) throw unavailable();
        let receives = false;
        for(const target of targets) {
          if (target[2] === '.') continue;
          try { domainName(target[2].replace(/\.$/,'')); receives = true; } catch { /* A malformed MX target cannot receive mail. */ }
        }
        result = {accepts:receives,seconds:Math.min(receives ? 300 : 60,ttl(mx.answers))};
      } else {
        // SMTP permits address-record fallback for domains without MX records.
        const replies = await Promise.allSettled([query('A'),query('AAAA')]);
        const address = replies.some((reply,index) => reply.status === 'fulfilled' && reply.value.status === 0 && reply.value.answers.some(row => addressRecord(row,index === 0 ? 1 : 28)));
        if (address) result = {accepts:true,seconds:Math.min(...replies.filter(reply => reply.status === 'fulfilled').map(reply => ttl(reply.value.answers)),ttl(mx.answers))};
        else if (replies.some(reply => reply.status === 'rejected')) throw unavailable();
        else result = {accepts:false,seconds:60};
      }
    }
  } catch { throw unavailable(); }
  if (result.seconds > 0) {
    if (cache.size >= 256) cache.delete(cache.keys().next().value);
    cache.set(domain,{accepts:result.accepts,expires:now()+result.seconds*1000});
  }
  if (!result.accepts) throw invalidDomain();
}
