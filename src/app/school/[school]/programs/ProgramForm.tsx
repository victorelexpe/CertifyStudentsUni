import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { Hidden } from '@/components/Certificate';
import { getTexts } from '@/i18n/server';
import { isOpen } from '@/learning';
import { Course } from '@/models';
import type { Program, School } from '@/types';
import { createProgram, editProgram } from '../../actions';

/** Datos de un programa. Sin "program" crea uno nuevo. */
export async function ProgramForm({ school, program }: { school: School; program?: Program }) {
  const { t } = await getTexts();
  const schoolId = String(school._id);
  const base = `/school/${schoolId}/programs`;
  const roleOf = (id: Program['_id']) => {
    if (program?.required.some((item) => item.equals(id))) return 'required';
    return program?.optional.some((item) => item.equals(id)) ? 'optional' : '';
  };
  // Una microcredencial sin aprobar no se publica: solo sigue aquí si ya formaba parte del programa.
  const courses = (await Course.find({ schoolId: school._id }).sort('name').lean())
    .filter((course) => isOpen(course) || roleOf(course._id));
  return (
    <div className="pagina estrecha">
      <p className="volver"><Link href={program ? `${base}/${program._id}` : base}>{t('Volver')}</Link></p>
      <h1>{program ? t('Editar programa') : t('Crear programa')}</h1>
      <ActionForm className="panel ficha" action={program ? editProgram : createProgram}>
        <Hidden values={{ schoolId, ...(program && { programId: String(program._id) }) }} />
        <label htmlFor="name">{t('Nombre')}</label>
        <input id="name" name="name" defaultValue={program?.name} maxLength={120} required />
        <label htmlFor="description">{t('Descripción')}</label>
        <textarea id="description" name="description" defaultValue={program?.description} maxLength={300} rows={3} required />
        {school.degrees.length > 0 && (
          <>
            <label htmlFor="degreeId">{t('Carrera')}</label>
            <select id="degreeId" name="degreeId" defaultValue={String(program?.degreeId ?? '')}>
              <option value="">{t('Ninguna')}</option>
              {school.degrees.map(({ _id, name }) => <option key={String(_id)} value={String(_id)}>{name}</option>)}
            </select>
          </>
        )}
        <fieldset className="opciones">
          <legend>{t('Cursos')}</legend>
          {courses.map(({ _id, name }) => (
            <div key={String(_id)} className="eleccion">
              <label htmlFor={`course_${_id}`}>{name}</label>
              <select id={`course_${_id}`} name={`course_${_id}`} defaultValue={roleOf(_id)}>
                <option value="">{t('No incluido')}</option>
                <option value="required">{t('Obligatorio')}</option>
                <option value="optional">{t('Optativo')}</option>
              </select>
            </div>
          ))}
        </fieldset>
        <label htmlFor="optionalCount">{t('Optativos que hay que completar')}</label>
        <input id="optionalCount" className="corto" name="optionalCount" type="number" min="0" max="500" defaultValue={program?.optionalCount ?? 0} required />
        <button className="boton">{program ? t('Guardar cambios') : t('Crear programa')}</button>
      </ActionForm>
    </div>
  );
}
