'use strict';
/* Evita que el profesor pase a emitir con cambios de progreso sin guardar. */
(() => {
  const progress = document.querySelector('#progreso');
  const save = document.querySelector('button[form=progreso]');
  const review = document.querySelector('button[form=emitir]');
  const notice = document.querySelector('#sin-guardar');
  if (!progress || !save) return;

  function refresh() {
    const dirty = Array.from(progress.elements).some((field) => (field.type === 'radio'
      ? field.checked !== field.defaultChecked
      : field.type === 'number' && field.value !== field.defaultValue));
    save.classList.toggle('segundo', !dirty);
    if (review) review.disabled = dirty;
    notice.hidden = !dirty;
  }
  document.addEventListener('change', refresh);
  window.addEventListener('pageshow', refresh);
})();
