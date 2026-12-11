// External OAuth authorization server (RFC 7662 introspection).
// No anonymous access or custom API-key fallback. All settings are server-only.
function httpsUrl(value, name) {
  const u = new URL(value || 'invalid');
  if (u.protocol !== 'https:' || u.username || u.password || u.hash || u.search)
    throw new Error(name + ' must be a fixed HTTPS URL');
  return u.href;
}
export function authSettings(env = process.env) {
  const resource = httpsUrl(env.AI_MCP_RESOURCE, 'AI_MCP_RESOURCE');
  if (new URL(resource).pathname !== '/mcp') throw new Error('AI_MCP_RESOURCE must end at /mcp');
  const issuer = httpsUrl(env.AI_OAUTH_ISSUER, 'AI_OAUTH_ISSUER');
  const introspection = httpsUrl(env.AI_OAUTH_INTROSPECTION_URL, 'AI_OAUTH_INTROSPECTION_URL');
  const clientId = env.AI_OAUTH_INTROSPECTION_CLIENT_ID;
  const clientSecret = env.AI_OAUTH_INTROSPECTION_CLIENT_SECRET;
  const subjects = new Set((env.AI_OAUTH_ALLOWED_SUBJECTS || '').split(',').map(x => x.trim()).filter(Boolean));
  if (!clientId || !clientSecret || !subjects.size) throw new Error('OAuth introspection credentials and subject allowlist required');
  return { resource, issuer, introspection, clientId, clientSecret, subjects, scope: 'share_test.read' };
}
export function protectedResourceMetadata(settings) {
  return { resource: settings.resource, authorization_servers: [settings.issuer],
    scopes_supported: [settings.scope], bearer_methods_supported: ['header'] };
}
export async function authenticate(header, settings, fetcher = fetch, now = Date.now() / 1000) {
  const match = /^Bearer ([^\s,]+)$/i.exec(header || '');
  if (!match || match[1].length > 16384) return false;
  try {
    const response = await fetcher(settings.introspection, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: 'Basic ' + Buffer.from(encodeURIComponent(settings.clientId) + ':' +
          encodeURIComponent(settings.clientSecret)).toString('base64') },
      body: new URLSearchParams({ token: match[1], token_type_hint: 'access_token' }),
    });
    if (!response.ok) return false;
    const t = await response.json();
    const aud = Array.isArray(t.aud) ? t.aud : [t.aud];
    return t.active === true && t.iss === settings.issuer && aud.includes(settings.resource) &&
      typeof t.sub === 'string' && settings.subjects.has(t.sub) &&
      typeof t.exp === 'number' && Number.isFinite(t.exp) && t.exp > now &&
      (t.nbf == null || (typeof t.nbf === 'number' && t.nbf <= now)) &&
      typeof t.scope === 'string' && t.scope.split(/\s+/).includes(settings.scope);
  } catch { return false; }
}
