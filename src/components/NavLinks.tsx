'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** Enlaces de navegación. Marca el que mejor corresponde a la página actual. */
export function NavLinks({ links, ...nav }: { links: { href: string; label: string }[]; className?: string; 'aria-label': string }) {
  const pathname = usePathname();
  const current = links.filter(({ href }) => pathname === href || pathname.startsWith(`${href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return (
    <nav {...nav}>
      {links.filter(({ href }) => pathname !== '/' || href !== '/verify').map((link) => ( // la portada ya permite comprobar
        <Link key={link.href} href={link.href} aria-current={link === current ? 'page' : undefined}>{link.label}</Link>
      ))}
    </nav>
  );
}
