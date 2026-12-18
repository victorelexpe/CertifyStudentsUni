'use strict';
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');

// Fuentes incrustadas: las básicas del PDF no cubren nombres como «Łukasz» o «Иван».
const FONTS = {
  regular: require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf'),
  bold: require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf'),
};
const BLUE = '#0b5394';
const GREY = '#56606b';

const formatDate = (date) => new Intl.DateTimeFormat('es-ES', {
  dateStyle: 'long', timeZone: 'Europe/Madrid',
}).format(date);

/** Devuelve el PDF completo en memoria, para que un fallo no deje la descarga a medias. */
async function renderCertificate(certificate, { verifyUrl, demo }) {
  const qr = await QRCode.toBuffer(verifyUrl, { margin: 0, width: 360 });
  const doc = new PDFDocument({
    size: 'A4', layout: 'landscape', margin: 60,
    info: { Title: `Certificado: ${certificate.courseName}`, Author: certificate.issuer },
  });
  const chunks = [];
  const done = new Promise((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const { width, height } = doc.page;
  const inner = width - 120;
  const line = (text, y, font, size, color, boxHeight) => doc
    .font(font).fontSize(size).fillColor(color)
    .text(text, 60, y, { width: inner, align: 'center', height: boxHeight, ellipsis: true });

  doc.rect(24, 24, width - 48, height - 48).lineWidth(2).stroke(BLUE);
  doc.rect(30, 30, width - 60, height - 60).lineWidth(0.5).stroke(BLUE);

  line(certificate.issuer, 58, FONTS.regular, 14, GREY, 18);
  line('Certificado de finalización', 84, FONTS.bold, 32, BLUE, 40);
  line('Otorgado a', 146, FONTS.regular, 14, GREY, 18);
  line(certificate.studentName, 168, FONTS.bold, 26, '#111111', 34);
  line('por haber completado con éxito el curso', 216, FONTS.regular, 14, GREY, 18);
  line(certificate.courseName, 238, FONTS.bold, 21, BLUE, 52);
  line(certificate.courseDescription, 296, FONTS.regular, 12, GREY, 46);
  if (demo) line('DEMOSTRACIÓN: documento sin validez académica', 352, FONTS.bold, 13, '#b02a37', 18);

  const bottom = height - 178;
  doc.image(qr, width - 160, bottom, { width: 100 });
  doc.fontSize(11).fillColor('#111111');
  const details = [
    ['Profesor', certificate.professorName],
    ['Tareas completadas', certificate.completedTasks],
    ['Fecha de emisión', formatDate(certificate.issuedAt)],
    ['Credencial', certificate._id],
  ];
  details.forEach(([label, value], index) => {
    doc.font(FONTS.bold).text(`${label}: `, 60, bottom + index * 19, {
      continued: true, width: width - 240, height: 14, lineBreak: false,
    }).font(FONTS.regular).text(String(value), { lineBreak: false });
  });
  doc.fontSize(9).fillColor(BLUE)
    .text(`Comprobar autenticidad: ${verifyUrl}`, 60, bottom + 84, {
      width: width - 240, link: verifyUrl,
    });

  doc.end();
  return done;
}

module.exports = { renderCertificate, formatDate };
