'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';

/** Aviso de un solo uso: desaparece al cambiar de página. */
export function Flash({ id, text, kind }: { id: number; text: string; kind: string }) {
  const pathname = usePathname();
  const [shown, setShown] = useState({ id, pathname });
  if (shown.id !== id) setShown({ id, pathname });
  useEffect(() => { document.cookie = 'flash=; Max-Age=0; Path=/'; }, [id]);
  return shown.pathname === pathname && <p className={`mensaje ${kind}`} role="status">{text}</p>;
}
