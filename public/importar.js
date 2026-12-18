'use strict';
/* Copia el archivo elegido en el cuadro de texto. Excel suele guardar en Windows-1252 y no en UTF-8. */
(() => {
  const file = document.querySelector('#archivo');
  const text = document.querySelector('#csv');
  if (!file || !text) return;
  file.addEventListener('change', async () => {
    if (!file.files[0]) return;
    const bytes = await file.files[0].arrayBuffer();
    try {
      text.value = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      text.value = new TextDecoder('windows-1252').decode(bytes);
    }
    text.focus();
  });
})();
