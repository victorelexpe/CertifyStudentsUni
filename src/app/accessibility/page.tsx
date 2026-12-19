import { getTexts, titled } from '@/i18n/server';

export const generateMetadata = () => titled('Declaración de accesibilidad');

const REVIEWED = new Date('2026-12-19T12:00:00Z');

export default async function Accessibility() {
  const { t, date } = await getTexts();
  return (
    <div className="pagina">
      <h1>{t('Declaración de accesibilidad')}</h1>
      <p className="entrada">{t('Esta plataforma se ha diseñado para cumplir el nivel AA de las pautas WCAG 2.1, el que exige el Real Decreto 1112/2018 a las universidades públicas.')}</p>
      <div className="panel declaracion">
        <h2>{t('Cómo se ha comprobado')}</h2>
        <ul>
          <li>{t('Es una autoevaluación del {date}, no una auditoría externa.', { date: date(REVIEWED) })}</li>
          <li>{t('Todas las pantallas se han revisado con axe-core, en ordenador y en móvil.')}</li>
          <li>{t('Se ha comprobado el uso con teclado, la ampliación del texto, el espaciado y el contraste.')}</li>
          <li>{t('Los certificados en PDF llevan etiquetas para lectores de pantalla y se han validado con veraPDF según la norma PDF/UA.')}</li>
        </ul>
        <h2>{t('Qué falta')}</h2>
        <ul>
          <li>{t('Todavía no la han probado personas que usan lectores de pantalla u otros productos de apoyo.')}</li>
          <li>{t('No se ha evaluado la página donde se escribe la contraseña, que pertenece a otro servicio.')}</li>
          <li>{t('Los PDF descargados antes de esta fecha no llevan etiquetas. Basta con descargarlos otra vez.')}</li>
        </ul>
        <h2>{t('Si encuentras una barrera')}</h2>
        <p><a href="https://github.com/victorelexpe/CertifyStudentsUni/issues">{t('Cuéntalo en las incidencias del proyecto')}</a></p>
      </div>
    </div>
  );
}
