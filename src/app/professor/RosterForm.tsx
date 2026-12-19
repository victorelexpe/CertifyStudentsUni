import { CsvFile } from '@/components/CsvFile';
import { Table } from '@/components/Table';
import { getTexts } from '@/i18n/server';
import { changes, type PreviewRow } from '@/services/roster';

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

/** Segundo paso: qué pasará con cada fila. "source" es lo que hace falta para repetirlo al confirmar. */
export async function RosterPreview({ source, rows, moodle, tasks = 0 }: {
  source: { csv: string } | { moodleId: string }; rows: PreviewRow[]; moodle?: string; tasks?: number;
}) {
  const { t, plural } = await getTexts();
  const pending = rows.filter(changes).length;
  const errors = rows.filter(({ state }) => state === 'error').length;
  return (
    <div className="panel clase">
      {Object.entries(source).map(([name, value]) => <textarea key={name} name={name} hidden readOnly value={value} />)}
      <div className="barra">
        <p>
          <b>{moodle ? plural(pending, 'cambio por aplicar', 'cambios por aplicar') : plural(pending, 'alumno por importar', 'alumnos por importar')}</b>{' '}
          {moodle && <>{t('Desde «{name}»', { name: moodle })} </>}
          {errors > 0 && (
            <span className="alerta">{plural(errors, 'fila con errores, que no se importará', 'filas con errores, que no se importarán')}</span>
          )}
        </p>
        <div>
          <button className="boton segundo" name="step" value="edit">{moodle ? t('Cambiar de curso') : t('Cambiar la lista')}</button>
          {pending > 0 && (
            <button className="boton" name="step" value="confirm">
              {moodle ? <>{t('Aplicar')} {plural(pending, 'cambio', 'cambios')}</> : <>{t('Importar')} {plural(pending, 'alumno', 'alumnos')}</>}
            </button>
          )}
        </div>
      </div>
      <Table head={[t('Nombre y apellidos'), t('Correo'), t('Resultado')]}>
        {rows.map(({ name, email, problem, state, student, confirmed, from, to, locked }, index) => (
          <tr key={index}>
            <th scope="row">{name}</th>
            <td>{email}</td>
            <td>
              {problem || state === 'error'
                ? <span className="alerta">{t(problem ?? '')}</span>
                : <span className={state === 'waiting' || state === 'enrolled' ? 'nota' : undefined}>{t(RESULTS[state])}</span>}
              {moodle && state !== 'error' && (
                <span className={to > from ? 'aclaracion' : 'nota aclaracion'}>
                  {locked ? t('Ya tiene certificado: su avance no cambia')
                    : to > from ? t('Avance: de {from} a {to} de {total} tareas', { from, to, total: tasks })
                      : t('Avance: {to} de {total} tareas', { to, total: tasks })}
                </span>
              )}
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
