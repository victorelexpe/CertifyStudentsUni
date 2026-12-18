'use strict';
/* Ejemplo de la portada: calcula en el navegador la huella del nombre que se escribe. */
(() => {
  const input = document.querySelector('#prueba-nombre');
  const figure = document.querySelector('#prueba');
  const verdict = document.querySelector('#prueba-veredicto');
  if (!input || !globalThis.crypto?.subtle) return;
  const original = input.defaultValue;
  let turn = 0;

  async function draw() {
    const current = (turn += 1);
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input.value));
    if (current !== turn) return; // ya se ha escrito otra letra
    const hash = Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
    figure.querySelector('.sol path').setAttribute('d', globalThis.sol(hash));
    const same = input.value === original;
    figure.classList.toggle('alterado', !same);
    verdict.textContent = same ? 'Coincide con el registro. Cambia una letra del nombre.' : 'Alterado: ya no coincide con el registro.';
  }
  input.readOnly = false;
  input.addEventListener('input', draw);
  draw();
})();
