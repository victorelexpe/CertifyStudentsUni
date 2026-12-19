import type { ReactNode } from 'react';
import { sol } from '@/sol';

/** Sin "label" es decorativo y los lectores de pantalla lo saltan. */
export function Sol({ hash, label }: { hash: string; label?: string }) {
  return <svg className="sol" viewBox="-100 -100 200 200" {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}><path d={sol(hash)} /></svg>;
}

export interface SheetProps {
  labels: { title: string; awarded: string; completed: string; seal: string };
  details: { label: string; value: string }[];
  name: ReactNode;
  course: string;
  description: string;
  school?: string;
  courses?: string;
  facts?: string;
  outcomes?: string;
  sample?: string;
  hash?: string;
  revoked?: boolean;
}

/** El certificado: la misma composición que el PDF, a cualquier tamaño. Vale en el servidor y en el navegador. */
export function Sheet({ labels, details, name, course, description, school, courses, facts, outcomes, sample, hash, revoked }: SheetProps) {
  return (
    <div className={revoked ? 'diploma anulado' : 'diploma'}>
      <div className="hoja">
        <div className="banda">
          <p>{labels.title}</p>
          {school && <p className="escuela">{school}</p>}
          <img src="/brand/escudo-blanco.svg" alt="" />
        </div>
        <div className="texto">
          <img className="logo" src="/brand/upm.svg" alt="" />
          {sample && <p className="muestra">{sample}</p>}
          <p className="formula">{labels.awarded}</p>
          {name}
          <p className="formula">{labels.completed}</p>
          <p className="que">{course}</p>
          <p className="detalle">{description}</p>
          {courses && <p className="detalle cursos">{courses}</p>}
          {facts && <p className="detalle cursos">{facts}</p>}
          {outcomes && <p className="detalle resultados">{outcomes}</p>}
          <dl>{details.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          {hash && <Sol hash={hash} label={labels.seal} />}
        </div>
      </div>
    </div>
  );
}
