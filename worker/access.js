/* Heat Watch · worker/access.js
   Checks the sign-in token Cloudflare Access adds to every request for /admin and /api/admin/*.
   A save is only accepted when the token is signed by our Access team, is meant for our app (aud),
   and hasn't expired. Returns the staff member's email, or null. */

const LEEWAY = 60; // seconds of clock difference allowed

function fromB64url(s){
  s = String(s).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '==='.slice((s.length + 3) % 4));
  const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function json(part){ return JSON.parse(new TextDecoder().decode(fromB64url(part))); }

export async function verifyAccess(token, opts){
  try {
    if (typeof token !== 'string') return null;
    const parts = token.split('.'); if (parts.length !== 3 || !parts[2]) return null;
    const header = json(parts[0]), claims = json(parts[1]);
    if (header.alg !== 'RS256') return null;
    const jwk = ((opts.jwks && opts.jwks.keys) || []).find(function(k){ return k.kid === header.kid; });
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromB64url(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
    if (!ok) return null;
    const now = Math.floor((opts.nowMs || Date.now()) / 1000);
    const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!opts.aud || auds.indexOf(opts.aud) < 0) return null;
    if (claims.iss !== opts.issuer) return null;
    if (!(claims.exp > now - LEEWAY)) return null;
    if (claims.nbf && claims.nbf > now + LEEWAY) return null;
    return typeof claims.email === 'string' && claims.email ? claims.email : null;
  } catch (e) { return null; }
}

/* Our Access team's public keys, fetched once an hour. */
let cached = null, cachedAt = 0;
export async function getJwks(team){
  if (cached && Date.now() - cachedAt < 3600000) return cached;
  const r = await fetch('https://' + team + '.cloudflareaccess.com/cdn-cgi/access/certs');
  if (!r.ok) throw new Error('Could not load Access keys');
  cached = await r.json(); cachedAt = Date.now();
  return cached;
}
