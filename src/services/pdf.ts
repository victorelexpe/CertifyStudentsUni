import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { textsFor, type Lang } from '../i18n/index.ts';
import { factsOf } from '../learning.ts';
import { sol } from '../sol.ts';
import type { Certificate } from '../types.ts';

type Pdf = InstanceType<typeof PDFDocument>;
type Mark = ReturnType<typeof loadMark>;

const root = process.cwd();
const font = (name: string) => path.join(root, 'assets/fonts', `${name}.ttf`);
const SERIF = font('EBGaramond-Medium');
const ITALIC = font('EBGaramond-Italic');
const SANS = font('LibreFranklin-Regular');

// Colores del Manual de Identidad Gráfica de la UPM.
const BLUE = '#004A94';
const GOLD = '#AE9B6D';
const RED = '#E61931';
const GREY = '#5c5b5b';
const BLACK = '#111111';

/** Los logotipos oficiales son SVG formados solo por trazados: se dibujan tal cual, en vectorial. */
function loadMark(name: string) {
  const svg = fs.readFileSync(path.join(root, 'public/brand', `${name}.svg`), 'utf8');
  const [x, y, width, height] = svg.match(/viewBox="([^"]+)"/)![1].split(' ').map(Number);
  const paths = [...svg.matchAll(/<path([^>]*) d="([^"]+)"\/>/g)].map(([, attributes, d]) => ({
    d,
    fill: attributes.match(/fill="([^"]+)"/)![1],
    stroke: attributes.match(/stroke="([^"]+)"/)?.[1],
    strokeWidth: Number(attributes.match(/stroke-width="([^"]+)"/)?.[1] || 0),
    rule: attributes.includes('evenodd') ? 'even-odd' as const : 'non-zero' as const,
  }));
  return { x, y, width, height, paths };
}
const LOGO = loadMark('upm');
const EMBLEM = loadMark('escudo-blanco');

function drawMark(doc: Pdf, mark: Mark, left: number, top: number, width: number) {
  doc.save().translate(left, top).scale(width / mark.width).translate(-mark.x, -mark.y);
  for (const item of mark.paths) {
    if (item.fill !== 'none') doc.path(item.d).fill(item.fill, item.rule);
    if (item.stroke) doc.path(item.d).lineWidth(item.strokeWidth).stroke(item.stroke);
  }
  doc.restore();
}

/** Escribe un texto reduciendo el cuerpo hasta que quepa, y devuelve dónde termina. */
function fitted(doc: Pdf, text: string, { x, y, width, lines, size, min, face, color }: {
  x: number; y: number; width: number; lines: number; size: number; min: number; face: string; color: string;
}) {
  let body = size;
  const options = { width, lineGap: 0 };
  const limit = () => doc.font(face).fontSize(body).currentLineHeight(true) * lines + 1;
  while (body > min && (doc.font(face).fontSize(body).heightOfString(text, options) > limit()
    || text.split(' ').some((word) => doc.widthOfString(word) > width))) body -= 1;
  const height = Math.min(doc.heightOfString(text, options), limit());
  doc.fillColor(color).text(text, x, y, { ...options, height: limit(), ellipsis: true });
  return y + height;
}

/** Devuelve el PDF completo en memoria, para que un fallo no deje la descarga a medias. */
export async function renderCertificate(certificate: Certificate, { verifyUrl, demo, lang = 'es' }: {
  verifyUrl: string; demo: boolean; lang?: Lang;
}) {
  const texts = textsFor(lang);
  const { t, date } = texts;
  const { learning, learningApprovedAt } = certificate;
  const qr = await QRCode.toBuffer(verifyUrl, { margin: 0, width: 400 });
  const doc = new PDFDocument({
    size: 'A4', layout: 'landscape', margin: 0, lang,
    pdfVersion: '1.7', subset: 'PDF/UA' as 'PDF/A-1', // falta en los tipos de pdfkit
    tagged: true, displayTitle: true,
    info: { Title: `${t('Certificado')}: ${certificate.courseName}`, Author: certificate.issuer },
  });
  // Con el número 1, pdfkit añade un índice de glifos opcional (CIDSet) que sale incompleto e incumple PDF/UA.
  Object.assign(doc, { subset: '1' });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer<ArrayBuffer>>((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const { width, height } = doc.page;
  const program = certificate.parts?.length > 0;

  // Estructura que leen los lectores de pantalla, en el orden en que se dibuja (PDF/UA).
  const root = doc.struct('Document');
  doc.addStructure(root);
  const tag = (type: string, draw: () => void, alt?: string) => {
    root.add(doc.struct(type, alt ? { alt } : {}, [draw]));
  };

  // Banda azul con el cuarto de escudo en negativo, como en las aplicaciones del manual.
  const band = 236;
  doc.markContent('Artifact', { type: 'Layout' });
  doc.save().rect(0, 0, band, height).clip();
  doc.rect(0, 0, band, height).fill(BLUE);
  drawMark(doc, EMBLEM, 30, height - 226, 352);
  doc.restore();
  doc.endMarkedContent();
  tag('H1', () => doc.font(SERIF).fontSize(27).fillColor('#ffffff')
    .text(certificate.authorisedAt ? t('Microcredencial') : t('Certificado de finalización'), 34, 42, { width: band - 60, lineGap: -3 }));

  const { school } = certificate;
  if (school) {
    const top = doc.y + 14;
    tag('P', () => fitted(doc, school, {
      x: 34, y: top, width: band - 60, lines: 4, size: 12, min: 9, face: SANS, color: '#ffffff',
    }));
  }

  const x = band + 46;
  const column = width - x - 46;
  tag('Figure', () => drawMark(doc, LOGO, width - 46 - 150, 42, 150), 'Universidad Politécnica de Madrid');
  if (demo) {
    tag('P', () => doc.font(SANS).fontSize(9).fillColor(RED)
      .text(t('Documento de demostración, sin validez académica'), x, 54, { width: 190 }));
  }

  let y = 0;
  const formula = (text: string, top: number) => tag('P', () => doc.font(ITALIC).fontSize(17).fillColor(GREY).text(text, x, top));
  formula(t('Otorgado a'), 146);
  tag('P', () => {
    y = fitted(doc, certificate.studentName, {
      x: x - 1, y: 166, width: column, lines: 2, size: 46, min: 24, face: SERIF, color: BLACK,
    });
  });
  formula(program ? t('por haber completado el programa') : t('por haber completado el curso'), y + 12);
  tag('P', () => {
    y = fitted(doc, certificate.courseName, {
      x, y: y + 35, width: column, lines: 2, size: 27, min: 17, face: SERIF, color: BLUE,
    });
  });
  tag('P', () => {
    y = fitted(doc, certificate.courseDescription, {
      x, y: y + 7, width: column, lines: program || learning ? 2 : 3, size: 11, min: 9, face: SANS, color: GREY,
    });
  });

  const base = height - 156;
  if (program) {
    // Los cursos ocupan el sitio que quede. La lista completa, con enlaces, está en la página de comprobación.
    const names = certificate.parts.map(({ courseName }) => courseName).join('  ·  ');
    const room = base - y - (learning ? 50 : 30);
    tag('P', () => {
      y = fitted(doc, names, {
        x, y: y + 12, width: column, lines: Math.max(1, Math.floor(room / 15)), size: 11, min: 8, face: SANS, color: BLACK,
      });
    });
  }
  if (learning) {
    tag('P', () => {
      y = fitted(doc, factsOf(learning, texts, learningApprovedAt, certificate.authorisedAt), { x, y: y + (program ? 6 : 12), width: column, lines: 1, size: 11, min: 8, face: SANS, color: BLACK });
    });
  }
  // Solo en el hueco que quede sobre el sol: la lista completa está en la página de comprobación.
  const lines = Math.floor((base - 52 - y) / 13);
  if (learning?.outcomes.length && lines > 0) {
    tag('P', () => fitted(doc, `${t('Resultados de aprendizaje')}: ${learning.outcomes.join('  ·  ')}`, {
      x, y: y + 4, width: column, lines, size: 10, min: 8, face: SANS, color: GREY,
    }));
  }
  const detail = (label: string, value: string | number, left: number, top: number, size: number) => tag('P', () => {
    doc.font(SANS).fontSize(8.5).fillColor(GREY).text(label, left, top, { lineBreak: false });
    doc.font(SERIF).fontSize(14).fillColor(BLACK)
      .text(String(value), left, top + 11, { width: size, height: 18, ellipsis: true });
  });
  detail(program ? t('Responsable') : t('Profesor'), certificate.professorName, x, base, 170);
  detail(t('Fecha de emisión'), date(certificate.issuedAt), x, base + 40, 170);
  detail(program ? t('Cursos completados') : t('Tareas completadas'), certificate.completedTasks, x + 152, base + 40, 90);

  tag('Figure', () => {
    doc.save().translate(width - 46 - 84 - 72, base + 38).scale(0.5).path(sol(certificate.hash)).fill(GOLD).restore();
  }, t('Sol de la huella de este certificado'));
  tag('Figure', () => { doc.image(qr, width - 46 - 84, base - 4, { width: 84 }); }, t('Código QR de comprobación'));

  tag('P', () => doc.font(SANS).fontSize(7.5).fillColor(GREY)
    .text(t('Escanea el código para comprobarlo. El sol se dibuja con la huella de este certificado: debe ser igual al de la página.'), x, height - 59, { width: column }));
  const link = doc.struct('Link', {}, [() => {
    const top = height - 39;
    doc.font(SANS).fontSize(7.5).fillColor(BLUE).text(verifyUrl, x, top, { width: column, lineBreak: false });
    doc.link(x, top, doc.widthOfString(verifyUrl), doc.currentLineHeight(), verifyUrl, {
      structParent: link, Contents: new String(t('Comprobar el certificado')), // pdfkit distingue así los textos
    } as object);
  }]);
  root.add(link);

  root.end();
  doc.end();
  return done;
}
