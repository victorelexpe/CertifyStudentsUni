import type { Config } from '../config.ts';
import { AppError, isAppError, messageOf } from '../errors.ts';

interface MoodleUser { id: number; email?: string; fullname: string; firstname?: string; lastname?: string; roles?: { shortname: string }[] }
export interface MoodleCourse { id: number; name: string }
interface MoodleStudent { email: string; name: string; finished: boolean; share: number }
type Params = Record<string, string | number>;

const TEACHERS = ['editingteacher', 'teacher'];
const AT_ONCE = 6;

class MoodleError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(`${code}: ${message}`); this.code = code; }
}

/** Como Promise.all, sin lanzar cientos de peticiones a la vez. */
async function inBatches<T, R>(items: T[], work: (item: T) => Promise<R>) {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += AT_ONCE) results.push(...await Promise.all(items.slice(i, i + AT_ONCE).map(work)));
  return results;
}

/** Lee cursos, alumnos y finalización por los servicios web de Moodle. Nunca escribe nada allí. */
export function createMoodle({ url, token }: Config['moodle']) {
  async function call<T>(name: string, params: Params): Promise<T> {
    const body = new URLSearchParams({ wstoken: token, wsfunction: name, moodlewsrestformat: 'json', moodlewssettingraw: 'true' });
    for (const [key, value] of Object.entries(params)) body.set(key, String(value));
    const response = await fetch(`${url}/webservice/rest/server.php`, {
      method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Moodle respondió ${response.status}`);
    const data = await response.json();
    if (data?.exception) throw new MoodleError(String(data.errorcode), String(data.message)); // los errores llegan con estado 200
    return data;
  }

  /** Un fallo de Moodle se explica a la persona; el detalle queda solo en el servidor. */
  async function guarded<T>(work: () => Promise<T>) {
    try {
      return await work();
    } catch (error) {
      if (isAppError(error)) throw error;
      console.error('Fallo al consultar Moodle:', messageOf(error));
      throw new AppError(502, 'Moodle no responde. Inténtalo más tarde.');
    }
  }

  async function coursesOf(email: string) {
    const users = await call<MoodleUser[]>('core_user_get_users_by_field', { field: 'email', 'values[0]': email });
    const courses = await inBatches(users, ({ id }) => call<{ id: number; fullname: string }[]>('core_enrol_get_users_courses', { userid: id }));
    return courses.flat().map(({ id, fullname }): MoodleCourse => ({ id, name: fullname }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  async function completionOf(courseId: number, userId: number) {
    try {
      const { completionstatus: { completed, completions } } = await call<{
        completionstatus: { completed: boolean; completions: { complete: boolean }[] };
      }>('core_completion_get_course_completion_status', { courseid: courseId, userid: userId });
      return { finished: completed, share: completions.length ? completions.filter(({ complete }) => complete).length / completions.length : 0 };
    } catch (error) {
      if (error instanceof MoodleError && ['completionnotenabled', 'nocriteriaset'].includes(error.code)) {
        throw new AppError(409, 'Ese curso no tiene activada en Moodle la finalización del curso. Actívala en «Finalización del curso» e inténtalo de nuevo.');
      }
      if (error instanceof MoodleError && error.code === 'usernottracked') return { finished: false, share: 0 };
      throw error;
    }
  }

  return {
    /** Comprueba la dirección y el token sin pedir datos de nadie. El error llega tal cual: es para quien instala. */
    check: () => call('core_user_get_users_by_field', { field: 'email', 'values[0]': 'revision@example.com' }),
    coursesOf: (email: string) => guarded(() => coursesOf(email)),
    /** Alumnos de un curso, solo si quien lo pide es profesor de ese mismo curso en Moodle. */
    classFor: (courseId: number, teacherEmail: string) => guarded(async () => {
      const course = (await coursesOf(teacherEmail)).find(({ id }) => id === courseId);
      const users = course ? await call<MoodleUser[]>('core_enrol_get_enrolled_users', {
        courseid: courseId, 'options[0][name]': 'onlyactive', 'options[0][value]': 1, // sin las bajas
      }) : [];
      const has = ({ roles }: MoodleUser, names: string[]) => Boolean(roles?.some(({ shortname }) => names.includes(shortname)));
      if (!course || !users.some((user) => user.email?.toLowerCase() === teacherEmail.toLowerCase() && has(user, TEACHERS))) {
        throw new AppError(403, 'No eres profesor de ese curso en Moodle.');
      }
      const students = await inBatches(users.filter((user) => has(user, ['student'])), async (user): Promise<MoodleStudent> => ({
        email: user.email ?? '',
        name: user.firstname && user.lastname ? `${user.firstname} ${user.lastname}` : user.fullname,
        ...await completionOf(courseId, user.id),
      }));
      return { course, students };
    }),
  };
}

/** Pasa el avance de Moodle a tareas del curso. Solo quien Moodle da por terminado llega al total. */
export const tasksDone = ({ finished, share }: Pick<MoodleStudent, 'finished' | 'share'>, total: number) => (
  finished ? total : Math.min(Math.floor(share * total), total - 1));
