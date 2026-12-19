'use client';

import { useEffect, useRef, useState } from 'react';

const MAX = 900_000; // por debajo del límite de las acciones de Next

/** Selector de PDF que envía el formulario al elegirlo. También se puede soltar en cualquier punto de la página. */
export function PdfDrop({ label, drop, hint, tooBig }: { label: string; drop: string; hint: string; tooBig: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState('');

  const send = () => {
    const file = input.current?.files?.[0];
    if (!input.current || !file) return;
    setError(file.size > MAX ? tooBig : '');
    if (file.size <= MAX) input.current.form?.requestSubmit();
    input.current.value = ''; // permite volver a elegir el mismo archivo
  };

  useEffect(() => {
    const hasFile = (event: DragEvent) => event.dataTransfer?.types.includes('Files');
    const move = (event: DragEvent) => { if (hasFile(event)) { event.preventDefault(); setOver(true); } };
    const leave = (event: DragEvent) => { if (!event.relatedTarget) setOver(false); };
    const release = (event: DragEvent) => {
      if (!hasFile(event) || !event.dataTransfer || !input.current) return;
      event.preventDefault();
      setOver(false);
      input.current.files = event.dataTransfer.files;
      send();
    };
    window.addEventListener('dragover', move);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', release);
    return () => {
      window.removeEventListener('dragover', move);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', release);
    };
  });

  return (
    <label className={over ? 'soltar encima' : 'soltar'}>
      <b>{over ? drop : label}</b>
      <span role="status">{error || hint}</span>
      <input ref={input} type="file" name="file" accept="application/pdf,.pdf" required onChange={send} />
    </label>
  );
}
