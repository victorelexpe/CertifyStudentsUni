import { createHash } from 'node:crypto';
import Link from 'next/link';
import { getTexts } from '@/i18n/server';
import { factsOf } from '@/learning';
import { Sol } from './Sheet';

const STUDENT = 'Marta León Duarte';
const HASH = createHash('sha256').update(STUDENT).digest('hex');

/** El recorrido de una microcredencial. Cada paso rellena su parte del certificado; funciona sin JavaScript. */
export async function Journey() {
  const texts = await getTexts();
  const { t, date } = texts;
  const steps = [
    { who: t('El profesor la propone'), what: t('Describe el curso: horas, créditos, nivel y qué se aprende.'), guide: '/guide#teachers', more: t('Guía para el profesorado'), state: t('Propuesta. Todavía no se publica.') },
    { who: t('La escuela la avala'), what: t('Su responsable revisa los datos y los avala, o los devuelve con un motivo.'), guide: '/guide#schools', more: t('Guía para la escuela'), state: t('Avalada. Falta la Comisión.') },
    { who: t('La Comisión la aprueba'), what: t('Desde ese momento se publica y admite alumnos, durante tres años.'), guide: '/guide#commission', more: t('Guía para la Comisión'), state: t('Aprobada. Ya admite alumnos.') },
    { who: t('El rectorado firma cada certificado'), what: t('Cuando alguien termina, el profesor lo propone y el rectorado lo firma.'), guide: '/guide#rectorate', more: t('Guía para el rectorado'), state: t('Firmado y guardado en el registro.') },
    { who: t('El alumno lo comparte'), what: t('Lo descarga y lo envía a una empresa, que lo comprueba sin tener cuenta.'), guide: '/guide#students', more: t('Guía para el alumnado'), state: t('Auténtico: coincide con el registro.') },
  ];
  return (
    <section className="recorrido">
      <h2 id="recorrido">{t('De la propuesta al certificado')}</h2>
      <p>{t('Así se crea una microcredencial. Cada paso rellena una parte: elige uno para ver cuál.')}</p>
      <div>
        <div role="radiogroup" aria-labelledby="recorrido"><ol>
          {steps.map(({ who, what, guide, more }, index) => (
            <li key={guide}>
              <label>
                <input type="radio" name="paso" value={index + 1} defaultChecked={index === 0} />
                <span className="numero" aria-hidden="true">{index + 1}</span>
                <span><b>{who}</b> <span>{what}</span></span>
              </label>
              <Link href={guide}>{more}</Link>
            </li>
          ))}
        </ol></div>
        {/* Los pasos ya lo cuentan todo: el dibujo se oculta a los lectores de pantalla. */}
        <figure aria-hidden="true">
          <div className="diploma">
            <div className="hoja">
              <div className="banda">
                <p className="hueco" data-paso="3"><span>{t('Microcredencial')}</span></p>
                <p className="escuela hueco" data-paso="2"><span>E.T.S. de Ingenieros Informáticos</span></p>
                <img src="/brand/escudo-blanco.svg" alt="" />
              </div>
              <div className="texto">
                <img className="logo" src="/brand/upm.svg" alt="" />
                <p className="muestra">{t('Ejemplo')}</p>
                <p className="formula">{t('Otorgado a')}</p>
                <p className="quien hueco" data-paso="4"><span>{STUDENT}</span></p>
                <p className="formula">{t('por haber completado el curso')}</p>
                <p className="que hueco" data-paso="1"><span>Ética de la inteligencia artificial</span></p>
                <p className="detalle cursos hueco" data-paso="1"><span>{factsOf({ hours: 50, ects: 2, level: 6, mode: 'online', outcomes: [] }, texts)}</span></p>
                <p className="detalle cursos hueco" data-paso="3"><span>{t('Aprobada por la Comisión el {date}', { date: date(new Date('2026-02-02T10:00:00Z')) })}</span></p>
                <dl className="hueco" data-paso="4">
                  <div><dt>{t('Profesor')}</dt><dd>Carmen Ruiz</dd></div>
                  <div><dt>{t('Fecha de emisión')}</dt><dd>{date(new Date('2026-06-15T10:00:00Z'))}</dd></div>
                </dl>
                <div className="sello hueco" data-paso="4"><Sol hash={HASH} /></div>
              </div>
            </div>
          </div>
          <figcaption>{steps.map(({ state, guide }, index) => <span key={guide} data-estado={index + 1}>{index > 2 && <i className="senal" />}{state}</span>)}</figcaption>
        </figure>
      </div>
    </section>
  );
}
