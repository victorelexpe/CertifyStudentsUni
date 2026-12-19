
import type { Config } from '../config.ts';
import type { Role } from '../types.ts';

interface Account { id: string; username: string; email: string; roles?: { name: string }[] }

/** Cliente OAuth2 (Authorization Code) para FIWARE Keyrock. */
export function createKeyrock({ url, clientId, clientSecret }: Config['keyrock'], callbackUrl: string) {
  async function getJson(target: string, options?: RequestInit) {
    const response = await fetch(target, { ...options, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Keyrock respondió ${response.status}`);
    return response.json();
  }

  return {
    authorizeUrl(state: string) {
      const query = new URLSearchParams({
        response_type: 'code', client_id: clientId, redirect_uri: callbackUrl, state,
      });
      return `${url}/oauth2/authorize?${query}`;
    },
    async fetchUser(code: string): Promise<Account> {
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
export function roleOf(keyrockUser: Account): Role | null {
  const names = (keyrockUser.roles || []).map((role) => role.name);
  if (names.includes('Professor')) return 'professor';
  if (names.includes('Student')) return 'student';
  return null;
}
