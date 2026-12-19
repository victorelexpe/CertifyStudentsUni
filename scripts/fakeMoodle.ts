import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeUser { email: string; firstname: string; lastname: string; role: 'editingteacher' | 'student'; done?: number }
export interface FakeCourse { id: number; fullname: string; criteria: number; users: FakeUser[] }

/** Imita las cuatro funciones de Moodle que usa la plataforma. Para la demo y las pruebas. */
export async function fakeMoodle(courses: FakeCourse[], token = 'demo') {
  const people = [...new Set(courses.flatMap(({ users }) => users.map(({ email }) => email)))];
  const fail = (errorcode: string) => ({ exception: 'moodle_exception', errorcode, message: errorcode });
  const answer = (query: URLSearchParams) => {
    if (query.get('wstoken') !== token) return fail('invalidtoken');
    const course = courses.find(({ id }) => id === Number(query.get('courseid')));
    const email = people[Number(query.get('userid')) - 1];
    switch (query.get('wsfunction')) {
      case 'core_user_get_users_by_field': {
        const id = people.indexOf(query.get('values[0]') ?? '') + 1;
        return id ? [{ id, email: query.get('values[0]'), fullname: '' }] : [];
      }
      case 'core_enrol_get_users_courses':
        return courses.filter(({ users }) => users.some((user) => user.email === email)).map(({ id, fullname }) => ({ id, fullname }));
      case 'core_enrol_get_enrolled_users':
        return course?.users.map(({ role, email: address, firstname, lastname }) => ({
          id: people.indexOf(address) + 1, email: address, firstname, lastname, fullname: `${firstname} ${lastname}`, roles: [{ shortname: role }],
        })) ?? fail('invalidrecord');
      case 'core_completion_get_course_completion_status': {
        if (!course?.criteria) return fail('nocriteriaset');
        const done = course.users.find((user) => user.email === email)?.done ?? 0;
        const completions = Array.from({ length: course.criteria }, (_, index) => ({ complete: index < done }));
        return { completionstatus: { completed: done >= course.criteria, completions } };
      }
      default: return fail('accessexception');
    }
  };
  const server = http.createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    response.setHeader('Content-Type', 'application/json').end(JSON.stringify(answer(new URLSearchParams(body))));
  });
  await new Promise<void>((ready) => { server.listen(0, '127.0.0.1', ready); });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => { server.closeAllConnections(); server.close(); } };
}
