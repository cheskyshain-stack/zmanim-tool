import { createRemoteJWKSet, jwtVerify } from "jose";
export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const CAPABILITIES = ["full", "announcements", "dedications", "schedules"];
// This service lives in a different Cloudflare account from the shared shul login.
// Verify the opaque token with its original service on every protected request.
export async function shulActor(request, tool = 'tv') {
  const token = request.headers.get('Authorization');
  if (!/^Bearer [a-f0-9]{64}$/.test(token || '')) throw new ApiError(401, 'Sign in with your shul account.');
  let response;
  try {
    response = await fetch('https://zmanim-calendar.cheskyshain.workers.dev/api/tools/' + tool, {
      headers: { Authorization: token, Origin: 'https://baismedrashoflakewoodcommons.org' },
      cache: 'no-store', signal: AbortSignal.timeout(8000), redirect: 'manual',
    });
  } catch { throw new ApiError(503, 'Could not check your shul account. Try again.'); }
  if (!response.ok) throw new ApiError(response.status === 403 ? 403 : response.status === 401 ? 401 : 503,
    response.status === 403 ? tool === 'tv' ? 'Ask the shul administrator for permission to manage the shul screen.' : 'Ask the shul administrator for Shul Screen View access.' : 'Your shul account could not be verified.');
  const account = await response.json();
  if (account.tool !== tool || !(account.expires > Date.now()) || typeof account.email !== 'string') throw new ApiError(401, 'Sign in with your shul account.');
  return { email: account.email, capabilities: tool === 'tv' ? ['full'] : [], shulAccount: true, expires: account.expires };
}
let signingKeys, signingDomain;
export async function identity(request, env) {
  const host = new URL(request.url).hostname;
  if (env.LOCAL_DEVELOPMENT === "true" && ["127.0.0.1", "localhost", "[::1]"].includes(host)) return "local-admin";
  if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(env.ACCESS_TEAM_DOMAIN || "") || !env.ACCESS_AUD) throw new ApiError(503, "Server sign-in must be configured before display management can be used online.");
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) throw new ApiError(401, "Sign in to manage the display.");
  try {
    if (signingDomain !== env.ACCESS_TEAM_DOMAIN) {
      signingKeys = createRemoteJWKSet(new URL(`https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`));
      signingDomain = env.ACCESS_TEAM_DOMAIN;
    }
    const { payload } = await jwtVerify(token, signingKeys, { issuer: `https://${env.ACCESS_TEAM_DOMAIN}`, audience: env.ACCESS_AUD, algorithms: ["RS256"], requiredClaims: ["exp", "email"] });
    if (!payload.email) throw Error();
    return payload.email.toLowerCase();
  } catch {
    throw new ApiError(401, "Your sign-in expired. Please sign in again.");
  }
}
export async function actor(request, env) {
  const email = await identity(request, env);
  let capabilities = [];
  if (email === "local-admin" || (env.DISPLAY_ADMINS || "").split(",").map((s) => s.trim().toLowerCase()).includes(email)) capabilities = ["full"];
  else {
    const row = await env.DB.prepare("SELECT capabilities_json FROM display_permissions WHERE email=?").bind(email).first();
    if (row) capabilities = JSON.parse(row.capabilities_json);
  }
  if (!capabilities.length) throw new ApiError(403, "This account has no display permissions.");
  return { email, capabilities };
}
export function allow(who, kind) {
  const cap = { announcement: "announcements", dedication: "dedications", schedule: "schedules" }[kind] || kind;
  if (!who.capabilities.includes("full") && !who.capabilities.includes(cap)) throw new ApiError(403, "You do not have permission for this action.");
}
