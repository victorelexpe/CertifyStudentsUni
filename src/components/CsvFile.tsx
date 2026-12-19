'use client';

/** Copia el archivo elegido en el cuadro de texto. Excel suele guardar en Windows-1252 y no en UTF-8. */
export function CsvFile({ target }: { target: string }) {
  const read = async (file?: File) => {
    const text = document.querySelector<HTMLTextAreaElement>(`#${target}`);
    if (!file || !text) return;
    const bytes = await file.arrayBuffer();
    try {
      text.value = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      text.value = new TextDecoder('windows-1252').decode(bytes);
    }
    text.focus();
  };
  return <input id="archivo" type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(event) => read(event.target.files?.[0])} />;
}
