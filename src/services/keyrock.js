'use strict';

/** Cliente OAuth2 (Authorization Code) para FIWARE Keyrock. */
function createKeyrock({ url, clientId, clientSecret }, callbackUrl) {
  async function getJson(target, options) {
    const response = await fetch(target, { ...options, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Keyrock respondió ${response.status}`);
    return response.json();
  }

  return {
    authorizeUrl(state) {
      const query = new URLSearchParams({
        response_type: 'code', client_id: clientId, redirect_uri: callbackUrl, state,
      });
      return `${url}/oauth2/authorize?${query}`;
    },
    async fetchUser(code) {
      const token = await getJson(`${url}/oauth2/token`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code', code, redirect_uri: callbackUrl,
        }),
      });
      return getJson(`${url}/user?${new URLSearchParams({ access_token: token.access_token })}`);
    },
  };
}

/** Traduce los roles de Keyrock a los de la aplicación. */
function roleOf(keyrockUser) {
  const names = (keyrockUser.roles || []).map((role) => role.name);
  if (names.includes('Professor')) return 'professor';
  if (names.includes('Student')) return 'student';
  return null;
}

module.exports = { createKeyrock, roleOf };
