'use client';

import { useEffect, useState } from 'react';
import { Sheet, type SheetProps } from './Sheet';

/** Ejemplo de la portada: calcula en el navegador la huella del nombre que se escribe. */
export function LiveProof({ original, sheet, inputLabel, same, changed }: {
  original: string; sheet: Omit<SheetProps, 'name'>; inputLabel: string; same: string; changed: string;
}) {
  const [name, setName] = useState(original);
  const [hash, setHash] = useState(sheet.hash);
  useEffect(() => {
    let stale = false;
    // crypto.subtle solo existe en https y en localhost.
    crypto.subtle?.digest('SHA-256', new TextEncoder().encode(name)).then((bytes) => {
      if (!stale) setHash(Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join(''));
    });
    return () => { stale = true; };
  }, [name]);
  return (
    <figure id="prueba" className={name === original ? undefined : 'alterado'}>
      <Sheet {...sheet} hash={hash} name={(
        <input id="prueba-nombre" aria-label={inputLabel} value={name} maxLength={28} autoComplete="off" spellCheck={false}
          onChange={(event) => setName(event.target.value)} />
      )} />
      <figcaption><span className="senal" aria-hidden="true" /><span aria-live="polite">{name === original ? same : changed}</span></figcaption>
    </figure>
  );
}
