// Crea en Keyrock la aplicación, los roles y tres cuentas de prueba.
const {
  KEYROCK_URL, KEYROCK_ADMIN_EMAIL, KEYROCK_ADMIN_PASSWORD, KEYROCK_TEST_PASSWORD,
  PUBLIC_URL = 'http://localhost:3001',
} = process.env;

async function request(method: string, path: string, body?: object, token?: string | null) {
  const response = await fetch(`${KEYROCK_URL}/v1${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { 'X-Auth-token': token }) },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  return response;
}

async function main() {
  if (!KEYROCK_URL || !KEYROCK_ADMIN_EMAIL || !KEYROCK_ADMIN_PASSWORD || !KEYROCK_TEST_PASSWORD) {
    throw new Error('Completa las variables KEYROCK_* en .env.');
  }
  const login = await request('POST', '/auth/tokens', {
    name: KEYROCK_ADMIN_EMAIL, password: KEYROCK_ADMIN_PASSWORD,
  });
  const token = login.headers.get('x-subject-token');
  const api = async (method: string, path: string, body?: object) => (await request(method, path, body, token)).json();

  const { application } = await api('POST', '/applications', {
    application: {
      name: 'upmCertificados',
      description: 'Emisión y verificación de certificados',
      url: PUBLIC_URL,
      redirect_uri: `${PUBLIC_URL}/auth/callback`,
      grant_type: ['authorization_code'],
      token_types: ['permanent'],
    },
  });

  const accounts = [
    { role: 'Professor', username: 'profesora', email: 'profesora@example.com' },
    { role: 'Professor', username: 'rectorado', email: 'rectorado@example.com' },
    { role: 'Student', username: 'alumno', email: 'alumno@example.com' },
  ];
  const { users } = await api('GET', '/users');
  const roles: Record<string, { id: string }> = {};
  for (const name of ['Professor', 'Student']) {
    roles[name] = (await api('POST', `/applications/${application.id}/roles`, { role: { name } })).role;
  }
  for (const { role: name, username, email } of accounts) {
    const user = users.find((item: { email: string }) => item.email === email)
      || (await api('POST', '/users', { user: { username, email, password: KEYROCK_TEST_PASSWORD } })).user;
    await api('POST', `/applications/${application.id}/users/${user.id}/roles/${roles[name].id}`);
    console.log(`Cuenta ${email} con rol ${name}`);
  }
  console.log(`\nCopia esto en .env:\nKEYROCK_CLIENT_ID=${application.id}\nKEYROCK_CLIENT_SECRET=${application.secret}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});

export {};
