import { CsvFile } from '@/components/CsvFile';
import { Table } from '@/components/Table';
import { getTexts } from '@/i18n/server';
import type { PreviewRow } from '@/services/roster';

/** Primer paso: elegir o pegar la lista. */
export async function RosterSource({ csv }: { csv?: string }) {
  const { t } = await getTexts();
  return (
    <div className="panel ficha lista">
      <label htmlFor="archivo">{t('Archivo CSV')}</label>
      <CsvFile target="csv" />
      <p className="nota">{t('Vale el que exportan Moodle y Excel. Necesita el nombre y el correo de cada alumno.')}</p>
      <label htmlFor="csv">{t('O pega aquí la lista')}</label>
      <textarea id="csv" name="csv" rows={8} required spellCheck={false} defaultValue={csv}
        placeholder={`${t('Nombre;Apellidos;Correo')}\nAna;García López;ana@example.com`} />
      <button className="boton">{t('Revisar la lista')}</button>
    </div>
  );
}

const RESULTS: Record<Exclude<PreviewRow['state'], 'error'>, string> = {
  ready: 'Se matriculará ahora',
  confirm: 'Ya está matriculado: se confirmará su nombre',
  invite: 'Se matriculará al entrar por primera vez',
  waiting: 'Ya estaba en la lista',
  enrolled: 'Ya está matriculado',
};

/** Segundo paso: qué pasará con cada fila. */
export async function RosterPreview({ csv, rows }: { csv: string; rows: PreviewRow[] }) {
  const { t, plural } = await getTexts();
  const adding = rows.filter(({ state }) => state !== 'error' && state !== 'waiting' && state !== 'enrolled').length;
  const errors = rows.filter(({ state }) => state === 'error').length;
  return (
    <div className="panel clase">
      <textarea name="csv" hidden readOnly value={csv} />
      <div className="barra">
        <p>
          <b>{plural(adding, 'alumno por importar', 'alumnos por importar')}</b>{' '}
          {errors > 0 && (
            <span className="alerta">{plural(errors, 'fila con errores, que no se importará', 'filas con errores, que no se importarán')}</span>
          )}
        </p>
        <div>
          <button className="boton segundo" name="step" value="edit">{t('Cambiar la lista')}</button>
          {adding > 0 && <button className="boton" name="step" value="confirm">{t('Importar')} {plural(adding, 'alumno', 'alumnos')}</button>}
        </div>
      </div>
      <Table head={[t('Nombre y apellidos'), t('Correo'), t('Resultado')]}>
        {rows.map(({ name, email, problem, state, student, confirmed }, index) => (
          <tr key={index}>
            <th scope="row">{name}</th>
            <td>{email}</td>
            <td>
              {problem || state === 'error'
                ? <span className="alerta">{t(problem ?? '')}</span>
                : <span className={state === 'waiting' || state === 'enrolled' ? 'nota' : undefined}>{t(RESULTS[state])}</span>}
              {student?.displayName && student.displayName !== name && (
                <span className="nota aclaracion">
                  {confirmed
                    ? t('Se mantiene su nombre confirmado: {name}', { name: student.displayName })
                    : t('Sustituye al que escribió: {name}', { name: student.displayName })}
                </span>
              )}
            </td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
