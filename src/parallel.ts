/** Hace lo mismo con cada elemento, diez a la vez, y devuelve los resultados en el mismo orden. */
export async function inParallel<T, R>(items: T[], work: (item: T) => Promise<R>, limit = 10): Promise<R[]> {
  const results: R[] = [];
  const queue = items.entries();
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (const [index, item] of queue) results[index] = await work(item);
  }));
  return results;
}
