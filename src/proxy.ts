import { NextResponse, type NextRequest } from 'next/server';
import { isLang, preferredLanguage, translate } from './i18n/index.ts';

const LIMIT = 60; // comprobaciones por minuto y dirección
const visits = new Map<string, { count: number; until: number }>();

function tooMany(address: string) {
  const now = Date.now();
  if (visits.size > 10_000) for (const [key, { until }] of visits) if (until < now) visits.delete(key);
  const current = visits.get(address);
  if (!current || current.until < now) {
    visits.set(address, { count: 1, until: now + 60_000 });
    return false;
  }
  current.count += 1;
  return current.count > LIMIT;
}

function securityHeaders(nonce: string) {
  const https = process.env.PUBLIC_URL?.startsWith('https://');
  const dev = process.env.NODE_ENV === 'development';
  const policy = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self'${dev ? " 'unsafe-inline'" : ''}`,
    "img-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(https ? ['upgrade-insecure-requests'] : []), // con http://localhost no se puede forzar
  ].join('; ');
  return {
    'Content-Security-Policy': policy,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    ...(https && { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' }),
  };
}

/** Antes de cada página: cambio de idioma, límite de comprobaciones y cabeceras de seguridad. */
export function proxy(request: NextRequest) {
  const { nextUrl: url } = request;
  const asked = url.searchParams.get('lang');
  if (request.method === 'GET' && isLang(asked)) {
    const target = url.clone();
    target.searchParams.delete('lang');
    const response = NextResponse.redirect(target);
    response.cookies.set('lang', asked, {
      maxAge: 365 * 24 * 60 * 60, sameSite: 'lax', httpOnly: true, secure: process.env.PUBLIC_URL?.startsWith('https://'),
    });
    return response;
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const security = securityHeaders(nonce);
  const checksFile = request.method === 'POST' && (url.pathname === '/' || url.pathname === '/verify');
  if (checksFile || url.pathname.startsWith('/verify/') || url.pathname.startsWith('/share/')) {
    // El último valor lo añade el servidor más cercano; los anteriores los puede inventar quien llama.
    const address = request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() ?? '';
    if (tooMany(address)) {
      const remembered = request.cookies.get('lang')?.value;
      const lang = isLang(remembered) ? remembered : preferredLanguage(request.headers.get('accept-language'));
      return new NextResponse(translate(lang, 'Demasiadas comprobaciones. Espera un minuto.'), {
        status: 429, headers: { ...security, 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '60' },
      });
    }
  }

  const headers = new Headers(request.headers);
  headers.set('Content-Security-Policy', security['Content-Security-Policy']); // Next toma de aquí el nonce
  return NextResponse.next({ request: { headers }, headers: security });
}

export const config = { matcher: '/((?!_next/static|brand/|fonts/|favicon.svg).*)' };
