/** Tareas completadas, como tramos o, si son muchas, como barra. */
export function Tasks({ done, total }: { done: number; total: number }) {
  return (
    <div className="tramos" aria-hidden="true">
      {total > 12
        ? <progress max={total} value={done} />
        : Array.from({ length: total }, (_, index) => <i key={index} className={index < done ? 'hecha' : undefined} />)}
    </div>
  );
}
