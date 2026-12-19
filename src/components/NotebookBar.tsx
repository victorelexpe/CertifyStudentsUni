'use client';

import { useEffect, useState, type ReactNode } from 'react';

/** Barra del cuaderno. Evita pasar a emitir con cambios de progreso sin guardar. */
export function NotebookBar({ children, unsaved, save, review }: {
  children: ReactNode; unsaved: string; save?: string; review?: string;
}) {
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    const refresh = () => {
      const form = document.querySelector<HTMLFormElement>('#progreso');
      setDirty(Array.from(form?.elements ?? []).some((item) => item instanceof HTMLInputElement && (item.type === 'radio'
        ? item.checked !== item.defaultChecked
        : item.type === 'number' && item.value !== item.defaultValue)));
    };
    document.addEventListener('change', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      document.removeEventListener('change', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, []);
  return (
    <div className="barra">
      <p>{children} <span id="sin-guardar" role="status">{dirty && unsaved}</span></p>
      <div>
        {save && <button className={dirty ? 'boton' : 'boton segundo'} form="progreso">{save}</button>}
        {review && <button className="boton" form="emitir" disabled={dirty}>{review}</button>}
      </div>
    </div>
  );
}
