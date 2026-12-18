'use strict';
/*
 * El sol de la huella: 64 rayos, uno por cada cifra hexadecimal del SHA-256.
 * Cuanto mayor es la cifra, más largo es el rayo. Lo usan el servidor, el PDF y el navegador.
 */
(function expose(root) {
  function sol(hash) {
    const point = (radius, turn) => {
      const angle = turn * 2 * Math.PI - Math.PI / 2;
      return `${(radius * Math.cos(angle)).toFixed(2)} ${(radius * Math.sin(angle)).toFixed(2)}`;
    };
    const circle = (r, sweep) => `M${r} 0A${r} ${r} 0 1 ${sweep} -${r} 0A${r} ${r} 0 1 ${sweep} ${r} 0Z`;
    let path = circle(33, 1) + circle(31.4, 0) + circle(9, 1);
    for (let i = 0; i < 64; i += 1) {
      const value = parseInt(hash[i], 16);
      const turn = i / 64;
      path += `M${point(36, turn - 0.0062)}L${point(42 + value * 3.8, turn)}L${point(36, turn + 0.0062)}Z`;
      path += `M${point(28.5, turn - 0.0045)}L${point(25.5 - value * 0.85, turn)}L${point(28.5, turn + 0.0045)}Z`;
    }
    return path;
  }
  if (typeof module === 'object') module.exports = { sol };
  else root.sol = sol;
}(globalThis));
