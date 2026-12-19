import { test } from 'node:test';
import assert from 'node:assert/strict';
import axe from 'axe-core';
import { JSDOM } from 'jsdom';
import { Approver, School } from '../src/models/index.ts';
import { accepted, courseWithStudent, login, visit } from './helpers.ts';

/** Fallos de axe en una página. El contraste y los tamaños no se pueden medir sin un navegador. */
async function problems(html: string) {
  const { window } = new JSDOM(html, { runScripts: 'outside-only' });
  window.document.querySelectorAll('details').forEach((item) => { item.open = true; });
  window.eval(axe.source);
  const { violations } = await (window as unknown as { axe: typeof axe }).axe.run(window.document, {
    rules: { 'color-contrast': { enabled: false }, 'target-size': { enabled: false } },
  });
  return violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ html: node }) => node.slice(0, 120)).join(' ')}`).join('\n');
}

test('las páginas no tienen fallos de accesibilidad detectables', async () => {
  const { student, professor, base, certify } = await courseWithStudent(1);
  const { _id } = await certify();
  accepted(await student.call('shareCertificates', { certificate: _id, audience: 'Empresa', days: '30' }));
  const share = (await student.get('/student/certificates/share')).text;
  await Approver.create({ email: 'andres.molina@example.com', name: 'Andrés Molina', commission: true });
  const [manager, approver, commission] = await Promise.all([login('demo-responsable'), login('demo-rectorado'), login('demo-comision')]);
  const school = `/school/${(await School.findOne().lean())!._id}`;
  const pages: [typeof student | null, string][] = [
    [null, '/'], [null, '/verify'], [null, `/verify/${_id}`], [null, '/accessibility'], [null, '/guide'],
    [null, share.match(/\/share\/[\w-]{20,}/)![0]],
    [student, '/student'], [student, '/student/certificates'], [student, '/student/certificates/share'], [student, '/notices'],
    [professor, '/professor'], [professor, '/professor/courses/new'], [professor, base], [professor, `${base}/correct/${_id}`],
    ...['edit', 'import', 'activity'].map((page): [typeof student | null, string] => [professor, `${base}/${page}`]),
    ...['', '/staff', '/degrees', '/programs', '/programs/new', '/certificates', '/activity'].map((page): [typeof student | null, string] => [manager, school + page]),
    [approver, '/rectorate'], [commission, '/commission'],
  ];
  for (const [person, url] of pages) assert.equal(await problems(person ? (await person.get(url).expect(200)).text : (await visit(url).expect(200)).text), '', url);
});

test('el PDF lleva idioma, título y etiquetas para lectores de pantalla', async () => {
  const { student, certify } = await courseWithStudent(1);
  const { _id } = await certify();
  const pdf = (await student.get(`/certificates/${_id}/pdf`).expect(200)).body.toString('latin1');
  for (const mark of ['/StructTreeRoot', '/Marked true', '/DisplayDocTitle true', '/Lang (es)', '/S /H1', '/S /Figure', 'pdfuaid:part']) {
    assert.ok(pdf.includes(mark), mark);
  }
});
