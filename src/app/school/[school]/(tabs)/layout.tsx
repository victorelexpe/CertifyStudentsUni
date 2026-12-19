import Link from 'next/link';
import { requireManager } from '@/access';
import { NavLinks } from '@/components/NavLinks';
import { getTexts } from '@/i18n/server';

/** Cabecera y pestañas de la escuela. */
export default async function Tabs({ params, children }: LayoutProps<'/school/[school]'>) {
  const { school, managed } = await requireManager((await params).school);
  const { t } = await getTexts();
  const base = `/school/${school._id}`;
  return (
    <div className="pagina">
      {managed.length > 1 && (
        <p className="volver">{managed.map(({ _id, code }) => <span key={code}><Link href={`/school/${_id}`}>{code}</Link> </span>)}</p>
      )}
      <h1>{school.name}</h1>
      <NavLinks className="pestanas" aria-label={t('Secciones de la escuela')} links={[
        { href: base, label: t('Cursos') },
        { href: `${base}/staff`, label: t('Profesorado') },
        { href: `${base}/degrees`, label: t('Carreras') },
        { href: `${base}/programs`, label: t('Programas') },
        { href: `${base}/certificates`, label: t('Certificados') },
        { href: `${base}/activity`, label: t('Historial') },
      ]} />
      {children}
    </div>
  );
}
