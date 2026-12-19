/** Next lo ejecuta una vez, antes de atender la primera petición. */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') await (await import('./container.ts')).start();
}
