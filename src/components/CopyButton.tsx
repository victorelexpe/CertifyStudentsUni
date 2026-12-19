'use client';

import { useState } from 'react';

/** Copia un texto. Si el navegador no lo permite, lo deja seleccionado para copiarlo a mano. */
export function CopyButton({ target, label, done }: { target: string; label: string; done: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const input = document.getElementById(target) as HTMLInputElement;
    input.select();
    // El portapapeles moderno exige https y permiso; el método antiguo funciona con el texto seleccionado.
    const ok = await navigator.clipboard?.writeText(input.value).then(() => true, () => false) || document.execCommand('copy');
    if (!ok) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2_000);
  };
  return <button type="button" className="boton" onClick={copy}><span aria-live="polite">{copied ? done : label}</span></button>;
}
