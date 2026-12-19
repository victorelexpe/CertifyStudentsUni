/*
 * Guía de uso, en español e inglés. Lo que va entre [[ ]] es un texto de la interfaz, siempre en
 * español: al mostrarlo se traduce igual que en la pantalla, y un test avisa si deja de existir.
 */
export type Text = { es: string; en: string };
export interface Topic { title: Text; intro?: Text; steps?: Text[]; notes?: Text[]; meanings?: { label: string; text: Text }[] }
export interface Section { id: string; title: Text; intro: Text; topics: Topic[] }

export const guide: Section[] = [
  {
    id: 'start',
    title: { es: 'Primeros pasos', en: 'Getting started' },
    intro: {
      es: 'La plataforma emite certificados de cursos y programas, y permite que cualquiera compruebe si son auténticos.',
      en: 'The platform issues certificates for courses and programmes, and lets anyone check whether they are authentic.',
    },
    topics: [
      {
        title: { es: 'Entrar', en: 'Sign in' },
        steps: [
          { es: 'Pulsa [[Entrar]] y usa la cuenta que te ha dado la universidad. Aquí no hay que registrarse.', en: 'Press [[Entrar]] and use the account your university gave you. There is nothing to register for here.' },
          { es: 'Llegarás a tu zona: alumnado, profesorado, escuela, Comisión o rectorado. Cada persona ve solo lo que le corresponde.', en: 'You will land in your own area: students, teachers, school, Committee or Rector’s Office. Each person only sees what concerns them.' },
        ],
        notes: [
          { es: 'Para comprobar un certificado no hace falta cuenta.', en: 'You do not need an account to verify a certificate.' },
          { es: 'El idioma se cambia arriba, junto al botón de entrar o salir.', en: 'You can change the language at the top, next to the sign-in or sign-out button.' },
        ],
      },
      {
        title: { es: 'Avisos por correo', en: 'Email notices' },
        intro: {
          es: 'Si la universidad los ha activado, recibes un correo cuando un certificado tuyo está listo o cuando te aprueban o devuelven algo.',
          en: 'If your university has turned them on, you get an email when one of your certificates is ready or when something of yours is approved or returned.',
        },
        notes: [
          { es: 'Quien aprueba o firma recibe como mucho un resumen al día, y solo si hay algo nuevo. Si algo sigue pendiente, se recuerda cada semana.', en: 'People who approve or sign get at most one summary a day, and only if there is something new. Anything still pending is repeated weekly.' },
          { es: 'Puedes dejar de recibirlos en [[Avisos por correo]], al final de cualquier página.', en: 'You can stop receiving them under [[Avisos por correo]], at the bottom of any page.' },
        ],
      },
      {
        title: { es: 'Quién hace qué', en: 'Who does what' },
        meanings: [
          { label: 'Alumnado', text: { es: 'Se matricula, sigue su avance, descarga sus certificados y los comparte.', en: 'Enrol, follow their progress, download their certificates and share them.' } },
          { label: 'Profesorado', text: { es: 'Crea cursos, lleva el avance de la clase y emite los certificados.', en: 'Create courses, track the class’s progress and issue certificates.' } },
          { label: 'Responsable', text: { es: 'Gestiona la escuela: profesorado, carreras y programas. Aprueba los datos académicos.', en: 'Runs the school: teachers, degrees and programmes. Approves academic details.' } },
          { label: 'Comisión', text: { es: 'Aprueba las microcredenciales antes de que se publiquen.', en: 'Approves micro-credentials before they are published.' } },
          { label: 'Rectorado', text: { es: 'Firma los certificados de programa y de microcredencial.', en: 'Signs programme and micro-credential certificates.' } },
        ],
      },
    ],
  },
  {
    id: 'verify',
    title: { es: 'Comprobar un certificado', en: 'Verify a certificate' },
    intro: { es: 'Para empresas, universidades o cualquiera que reciba un certificado. No hace falta cuenta.', en: 'For companies, universities or anyone who receives a certificate. No account needed.' },
    topics: [
      {
        title: { es: 'Tres formas de hacerlo', en: 'Three ways to do it' },
        steps: [
          { es: 'Escanea con el móvil el QR del certificado.', en: 'Scan the QR code on the certificate with your phone.' },
          { es: 'O abre [[Comprobar]] y escribe el código: está al final de la dirección impresa.', en: 'Or open [[Comprobar]] and enter the code: it is at the end of the printed address.' },
          { es: 'O suelta el PDF en esa misma página. Además de los datos, te dirá si el archivo es el original. No se guarda.', en: 'Or drop the PDF on that same page. Besides the data, it tells you whether the file is the original. It is not stored.' },
        ],
        notes: [
          { es: 'Compara siempre los datos de la página con los del documento que te han dado, sobre todo el nombre.', en: 'Always compare the details on the page with the document you were given, especially the name.' },
          { es: 'El sol dorado es un dibujo de la huella del certificado. Debe ser igual en el PDF y en la página.', en: 'The golden sun is a drawing of the certificate’s fingerprint. It must look the same in the PDF and on the page.' },
        ],
      },
      {
        title: { es: 'Qué significa el resultado', en: 'What the result means' },
        meanings: [
          { label: 'Certificado auténtico', text: { es: 'Es válido y sus datos no han cambiado.', en: 'It is valid and its details have not changed.' } },
          { label: 'Certificado revocado', text: { es: 'Se emitió, pero se anuló después. Ya no vale.', en: 'It was issued but later cancelled. It is no longer valid.' } },
          { label: 'Certificado no fiable', text: { es: 'Los datos no coinciden con el registro o falta una aprobación. No lo aceptes.', en: 'The details do not match the register, or an approval is missing. Do not accept it.' } },
          { label: 'Certificado pendiente de revisión', text: { es: 'Es un programa auténtico, pero alguno de sus cursos ya no está en vigor. Pregunta a la escuela.', en: 'An authentic programme, but one of its courses is no longer in force. Ask the school.' } },
          { label: 'Certificado sustituido', text: { es: 'Se corrigió. Este ya no vale, pero tienes un enlace al que está en vigor.', en: 'It was corrected. This one is no longer valid, but there is a link to the one in force.' } },
          { label: 'Certificado pendiente de aprobar', text: { es: 'La escuela lo ha propuesto y falta el rectorado. Todavía no vale.', en: 'The school has proposed it and the Rector’s Office has not decided. It is not valid yet.' } },
          { label: 'Certificado no aprobado', text: { es: 'El rectorado lo rechazó. No vale.', en: 'The Rector’s Office rejected it. It is not valid.' } },
          { label: 'Certificado sin registrar todavía', text: { es: 'La emisión no ha terminado. Prueba más tarde.', en: 'Issuing has not finished. Try again later.' } },
          { label: 'No se puede comprobar ahora', text: { es: 'El registro no responde. No quiere decir que sea falso.', en: 'The register is not responding. It does not mean the certificate is false.' } },
        ],
      },
      {
        title: { es: 'Si te han enviado un enlace', en: 'If someone sent you a link' },
        intro: {
          es: 'Un enlace compartido reúne los certificados que alguien ha querido enseñarte. Se comprueban cada vez que lo abres y tiene fecha de caducidad.',
          en: 'A shared link groups the certificates someone chose to show you. They are checked every time you open it, and the link has an expiry date.',
        },
      },
    ],
  },
  {
    id: 'students',
    title: { es: 'Alumnado', en: 'Students' },
    intro: { es: 'Tus cursos, tus certificados y cómo enseñarlos.', en: 'Your courses, your certificates and how to show them.' },
    topics: [
      {
        title: { es: 'Matricularte', en: 'Enrol' },
        steps: [
          { es: 'Si se te pide, escribe tu nombre y apellidos tal como deben salir en los certificados.', en: 'If asked, enter your full name exactly as it should appear on your certificates.' },
          { es: 'Elige tu carrera para ver primero sus cursos. Puedes matricularte en los de cualquier otra.', en: 'Choose your degree to see its courses first. You can enrol in any other course too.' },
          { es: 'Pulsa [[Matricularme]] en el curso que quieras. Si tu profesor te ha importado en su lista, ya estarás dentro.', en: 'Press [[Matricularme]] on the course you want. If your teacher imported you, you will already be in.' },
        ],
        notes: [
          { es: 'El avance lo marca el profesor. Puedes darte de baja mientras no hayas terminado el curso.', en: 'Your teacher records your progress. You can leave a course until you have finished it.' },
        ],
      },
      {
        title: { es: 'Descargar un certificado', en: 'Download a certificate' },
        steps: [
          { es: 'Cuando termines, el profesor revisa tus datos y lo emite. Aparecerá en [[Certificados]].', en: 'When you finish, the teacher reviews your details and issues it. It will appear under [[Certificados]].' },
          { es: 'Pulsa [[Descargar PDF]] para tener el documento con su QR.', en: 'Press [[Descargar PDF]] to get the document with its QR code.' },
          { es: 'Si usas una cartera o un perfil compatible con Open Badges 3.0, descarga también la [[Credencial digital]].', en: 'If you use a wallet or profile that supports Open Badges 3.0, download the [[Credencial digital]] too.' },
        ],
      },
      {
        title: { es: 'Compartirlos con una empresa', en: 'Share them with a company' },
        steps: [
          { es: 'En [[Certificados]], pulsa [[Compartir certificados]].', en: 'Under [[Certificados]], press [[Compartir certificados]].' },
          { es: 'Marca cuáles quieres enseñar, escribe para quién es y elige cuánto tiempo valdrá.', en: 'Select the ones to show, say who the link is for and choose how long it will work.' },
          { es: 'Pulsa [[Crear enlace]] y envíalo, o descarga su QR.', en: 'Press [[Crear enlace]] and send it, or download its QR code.' },
        ],
        notes: [
          { es: 'Verás cuántas veces se ha abierto. Con [[Anular]] deja de funcionar, aunque no borra lo que ya hayan visto.', en: 'You can see how many times it was opened. [[Anular]] stops it working, but cannot erase what people have already seen.' },
        ],
      },
      {
        title: { es: 'Corregir tu nombre', en: 'Correct your name' },
        intro: {
          es: 'Si la universidad ya lo ha confirmado, usa [[Pedir una corrección]] en [[Mis cursos]]. Lo decide un profesor de tus cursos. Los certificados ya emitidos conservan el nombre anterior: pide a cada profesor que los corrija.',
          en: 'If the university has already confirmed it, use [[Pedir una corrección]] under [[Mis cursos]]. A teacher of one of your courses decides. Certificates already issued keep the old name: ask each teacher to correct them.',
        },
      },
      {
        title: { es: 'Completar un programa', en: 'Complete a programme' },
        intro: {
          es: 'Un programa reúne varios cursos. En tu página ves cuáles te faltan. Cuentan los que tienen certificado en vigor. Al completarlo, la escuela propone el certificado del programa y el rectorado lo aprueba.',
          en: 'A programme groups several courses. Your page shows which ones you still need. Only courses with a certificate in force count. When you complete it, the school proposes the programme certificate and the Rector’s Office approves it.',
        },
      },
      {
        title: { es: 'Borrar tu cuenta', en: 'Delete your account' },
        intro: {
          es: 'En [[Borrar mi cuenta]] eliges qué pasa con tus certificados: conservarlos, para que se puedan seguir comprobando con tu nombre, o borrarlos también. Descarga antes los PDF.',
          en: 'Under [[Borrar mi cuenta]] you choose what happens to your certificates: keep them, so they can still be verified with your name, or delete them too. Download the PDFs first.',
        },
      },
    ],
  },
  {
    id: 'teachers',
    title: { es: 'Profesorado', en: 'Teachers' },
    intro: { es: 'Desde crear un curso hasta emitir los certificados.', en: 'From creating a course to issuing its certificates.' },
    topics: [
      {
        title: { es: 'Crear un curso', en: 'Create a course' },
        steps: [
          { es: 'Pulsa [[Crear curso]]. Si no ves el botón, pide al responsable de tu escuela que te añada.', en: 'Press [[Crear curso]]. If you cannot see the button, ask your school’s manager to add you.' },
          { es: 'Rellena el nombre, la descripción, la página del curso y el número de tareas que hay que completar.', en: 'Fill in the name, description, course page and the number of tasks to complete.' },
          { es: 'Si quieres, añade los [[Datos académicos]]: horas, créditos, nivel, modalidad, evaluación y resultados.', en: 'Optionally add the [[Datos académicos]]: hours, credits, level, delivery, assessment and outcomes.' },
        ],
        notes: [
          { es: 'El número de tareas ya no se puede cambiar cuando alguien ha terminado.', en: 'The number of tasks can no longer be changed once someone has finished.' },
        ],
      },
      {
        title: { es: 'Los datos académicos los aprueba la escuela', en: 'The school approves academic details' },
        intro: { es: 'Al guardarlos quedan pendientes de revisión. La página del curso te dice en qué punto están.', en: 'Once saved, they wait for review. The course page tells you where they stand.' },
        notes: [
          { es: 'Sin aprobar, puedes emitir certificados, pero salen sin esos datos. Si los quieres incluir, espera a la aprobación.', en: 'Until they are approved you can issue certificates, but without those details. If you want them included, wait for approval.' },
          { es: 'Si la escuela los devuelve, verás el motivo. Corrígelos en [[Editar curso]] y se envían otra vez.', en: 'If the school returns them, you will see the reason. Correct them under [[Editar curso]] and they are sent again.' },
          { es: 'Si cambias unos datos ya aprobados, se sigue usando la versión aprobada hasta que la escuela revise la nueva.', en: 'If you change approved details, the approved version stays in use until the school reviews the new one.' },
        ],
      },
      {
        title: { es: 'Crear una microcredencial', en: 'Create a micro-credential' },
        intro: {
          es: 'Es un curso de menos de 15 créditos que aprueba la universidad. Elige [[Microcredencial]] al crearlo: después no se puede cambiar el tipo.',
          en: 'It is a course of fewer than 15 credits approved by the university. Choose [[Microcredencial]] when you create it: the type cannot be changed later.',
        },
        steps: [
          { es: 'Rellena todos los datos académicos, también los créditos.', en: 'Fill in all the academic details, including the credits.' },
          { es: 'La escuela la avala y después la Comisión decide. La página del curso te dice en qué paso está.', en: 'The school endorses it and then the Committee decides. The course page tells you which step it is at.' },
          { es: 'Cuando alguien termine, pulsa [[Revisar y proponer]]. Su certificado valdrá cuando lo firme el rectorado.', en: 'When someone finishes, press [[Revisar y proponer]]. Their certificate becomes valid once the Rector’s Office signs it.' },
        ],
        notes: [
          { es: 'Hasta que la Comisión la apruebe no se publica ni admite alumnos.', en: 'Until the Committee approves it, it is not published and takes no students.' },
          { es: 'Si cambias los datos académicos, se sigue usando la versión aprobada hasta que aprueben la nueva.', en: 'If you change the academic details, the approved version stays in use until the new one is approved.' },
        ],
      },
      {
        title: { es: 'Añadir alumnos', en: 'Add students' },
        intro: { es: 'Pueden matricularse solos, o puedes traerlos tú:', en: 'They can enrol themselves, or you can bring them in:' },
        steps: [
          { es: '[[Importar alumnos]]: sube o pega una lista CSV con nombre y correo, como la que exportan Moodle o Excel.', en: '[[Importar alumnos]]: upload or paste a CSV list with names and email addresses, like those exported by Moodle or Excel.' },
          { es: '[[Traer de Moodle]], si está conectado: elige tu curso y trae también el avance. En Moodle no cambia nada.', en: '[[Traer de Moodle]], if connected: choose your course and bring progress in too. Nothing changes in Moodle.' },
        ],
        notes: [
          { es: 'En los dos casos ves qué va a pasar antes de aplicarlo. Quien aún no tenga cuenta se matriculará al entrar por primera vez.', en: 'Either way you see what will happen before applying it. Anyone without an account is enrolled when they first sign in.' },
        ],
      },
      {
        title: { es: 'Anotar el avance', en: 'Record progress' },
        intro: {
          es: 'En la página del curso, marca cuántas tareas lleva cada persona y pulsa [[Guardar progreso]]. Puedes corregirlo mientras no tenga certificado.',
          en: 'On the course page, mark how many tasks each person has done and press [[Guardar progreso]]. You can correct it until they have a certificate.',
        },
      },
      {
        title: { es: 'Emitir certificados', en: 'Issue certificates' },
        steps: [
          { es: 'Quien ha terminado sale como [[Listo para emitir]]. Desmarca a quien quieras dejar para después.', en: 'Anyone who has finished appears as [[Listo para emitir]]. Untick those you want to leave for later.' },
          { es: 'Pulsa [[Revisar y emitir]] y comprueba cada certificado, sobre todo el nombre.', en: 'Press [[Revisar y emitir]] and check each certificate, especially the name.' },
          { es: 'Pulsa el botón de emitir. El alumno ya puede descargarlo.', en: 'Press the issue button. The student can download it straight away.' },
        ],
        notes: [
          { es: 'Si aparece [[Falta registrarlo]], el registro no respondió. Vuelve a emitirlo: no se duplica.', en: 'If you see [[Falta registrarlo]], the register did not respond. Issue it again: it will not be duplicated.' },
        ],
      },
      {
        title: { es: 'Corregir un certificado', en: 'Correct a certificate' },
        intro: {
          es: 'Un certificado emitido no se edita: se sustituye por otro.',
          en: 'An issued certificate cannot be edited: it is replaced by another.',
        },
        steps: [
          { es: 'Corrige primero el dato: acepta el nombre que pide el alumno o cambia el curso.', en: 'First correct the detail: accept the name the student asks for, or change the course.' },
          { es: 'Pulsa [[Corregir]] junto al certificado. Verás qué cambia y cómo quedará.', en: 'Press [[Corregir]] next to the certificate. You will see what changes and how it will look.' },
          { es: 'Escribe el motivo, que verá el alumno, y pulsa [[Sustituir certificado]].', en: 'Enter the reason, which the student will see, and press [[Sustituir certificado]].' },
        ],
        notes: [
          { es: 'Quien compruebe el antiguo verá un enlace al nuevo. Así siguen sirviendo los QR ya impresos.', en: 'Anyone who verifies the old one will see a link to the new one, so printed QR codes still work.' },
          { es: 'Si no debió emitirse, usa [[Revocar]]: se anula sin sustituirlo.', en: 'If it should not have been issued, use [[Revocar]]: it is cancelled without a replacement.' },
          { es: 'Si un alumno pide corregir su nombre, el aviso sale en la página del curso, con [[Aceptar cambio]] y [[Rechazar]].', en: 'If a student asks to correct their name, the request appears on the course page with [[Aceptar cambio]] and [[Rechazar]].' },
          { es: 'En [[Historial]] queda quién hizo cada cosa y cuándo.', en: '[[Historial]] records who did what and when.' },
        ],
      },
    ],
  },
  {
    id: 'schools',
    title: { es: 'Responsable de escuela', en: 'School managers' },
    intro: {
      es: 'Ves todos los cursos y certificados de tu escuela. El avance y la emisión son cosa de cada profesor.',
      en: 'You see every course and certificate in your school. Progress and issuing belong to each teacher.',
    },
    topics: [
      {
        title: { es: 'Preparar la escuela', en: 'Set up the school' },
        steps: [
          { es: 'En [[Profesorado]], añade a cada persona con el correo con el que entra en la universidad.', en: 'Under [[Profesorado]], add each person with their university sign-in email.' },
          { es: 'En [[Carreras]], añade las que se imparten. Sirven para ordenar los cursos.', en: 'Under [[Carreras]], add the degrees you teach. They are used to sort courses.' },
        ],
        notes: [
          { es: 'Si quitas a un profesor, pierde el acceso al momento. Abre sus cursos y usa [[Cambiar profesor]] para que otra persona continúe. Los certificados emitidos siguen valiendo.', en: 'If you remove a teacher, they lose access at once. Open their courses and use [[Cambiar profesor]] so someone else can take over. Certificates already issued remain valid.' },
          { es: 'A los responsables los da de alta y de baja la universidad.', en: 'The university adds and removes managers.' },
        ],
      },
      {
        title: { es: 'Aprobar los datos académicos', en: 'Approve academic details' },
        steps: [
          { es: 'En [[Cursos]], abre los que lleven la etiqueta [[Datos por aprobar]].', en: 'Under [[Cursos]], open those marked [[Datos por aprobar]].' },
          { es: 'Revisa las horas, los créditos, el nivel, la evaluación y los resultados. Si ya había una versión aprobada, la verás al lado.', en: 'Review the hours, credits, level, assessment and outcomes. If a version was already approved, you will see it alongside.' },
          { es: 'Pulsa [[Aprobar datos]], o [[Devolver al profesor]] con el motivo.', en: 'Press [[Aprobar datos]], or [[Devolver al profesor]] with the reason.' },
        ],
        notes: [
          { es: 'Saldrán en los certificados que se emitan desde entonces, con la fecha de aprobación.', en: 'They will appear on certificates issued from then on, with the approval date.' },
          { es: 'No puedes aprobar los de un curso que impartes tú: debe hacerlo otro responsable.', en: 'You cannot approve those of a course you teach: another manager must do it.' },
        ],
      },
      {
        title: { es: 'Avalar y renovar microcredenciales', en: 'Endorse and renew micro-credentials' },
        steps: [
          { es: 'Cuando la Junta de Centro la avale, abre la microcredencial y pulsa [[Aprobar datos]]. Pasará a la Comisión.', en: 'Once the School Board endorses it, open the micro-credential and press [[Aprobar datos]]. It then goes to the Committee.' },
          { es: 'La aprobación vale tres años. Durante el último verás [[Hay que renovarla]]: ábrela y pulsa [[Pedir la renovación]].', en: 'Approval lasts three years. During the last one you will see [[Hay que renovarla]]: open it and press [[Pedir la renovación]].' },
        ],
        notes: [
          { es: 'Si caduca, no admite alumnos nuevos, pero quien ya está matriculado puede terminar y recibir su certificado.', en: 'If it expires, it takes no new students, but those already enrolled can finish and receive their certificate.' },
        ],
      },
      {
        title: { es: 'Crear un programa', en: 'Create a programme' },
        steps: [
          { es: 'En [[Programas]], pulsa [[Crear programa]] y marca cada curso como obligatorio u optativo. Hacen falta al menos dos.', en: 'Under [[Programas]], press [[Crear programa]] and mark each course as required or elective. At least two are needed.' },
          { es: 'Cuando alguien lo complete saldrá como [[Listo para proponer]]. Pulsa [[Revisar y proponer]].', en: 'When someone completes it they appear as [[Listo para proponer]]. Press [[Revisar y proponer]].' },
          { es: 'El certificado será válido cuando lo apruebe el rectorado. Si lo rechaza, verás el motivo y podrás proponer otro.', en: 'The certificate becomes valid when the Rector’s Office approves it. If it is rejected, you will see the reason and can propose another.' },
        ],
        notes: [
          { es: 'El programa suma horas y créditos solo si la escuela los aprobó en todos sus cursos.', en: 'A programme adds up hours and credits only if the school approved them in all its courses.' },
          { es: 'Si después se revoca uno de los cursos, te avisará en la lista. Con [[Corregir]] propones otro con los cursos al día. También puedes revocarlo.', en: 'If one of its courses is later revoked, the list will tell you. [[Corregir]] lets you propose a new one with up-to-date courses. You can also revoke it.' },
        ],
      },
      {
        title: { es: 'Buscar certificados y cambios', en: 'Find certificates and changes' },
        intro: {
          es: 'En [[Certificados]] puedes buscar por alumno, curso o código. En [[Historial]] está la actividad de toda la escuela.',
          en: 'Under [[Certificados]] you can search by student, course or code. [[Historial]] shows activity across the whole school.',
        },
      },
    ],
  },
  {
    id: 'commission',
    title: { es: 'Comisión de Títulos Propios', en: 'University Awards Committee' },
    intro: { es: 'Decides qué microcredenciales se pueden ofrecer.', en: 'You decide which micro-credentials can be offered.' },
    topics: [
      {
        title: { es: 'Decidir sobre una microcredencial', en: 'Decide on a micro-credential' },
        steps: [
          { es: 'En [[Comisión]] están las que ya ha avalado su escuela: nuevas, con cambios o por renovar. Pulsa [[Revisar]].', en: 'Under [[Comisión]] you will find those already endorsed by their school: new, changed or due for renewal. Press [[Revisar]].' },
          { es: 'Comprueba los datos. Si ya había una versión aprobada, la verás al lado.', en: 'Check the details. If a version was already approved, you will see it alongside.' },
          { es: 'Pulsa [[Aprobar microcredencial]], o [[Devolver a la escuela]] con el motivo.', en: 'Press [[Aprobar microcredencial]], or [[Devolver a la escuela]] with the reason.' },
        ],
        notes: [
          { es: 'Aprobar un cambio no alarga la vigencia. Para eso, la escuela pide la renovación.', en: 'Approving a change does not extend its validity. For that, the school requests a renewal.' },
          { es: 'No puedes decidir sobre una que impartes o que has avalado tú.', en: 'You cannot decide on one that you teach or endorsed yourself.' },
        ],
      },
    ],
  },
  {
    id: 'rectorate',
    title: { es: 'Rectorado', en: 'Rector’s Office' },
    intro: { es: 'Das la segunda firma a los certificados de programa y de microcredencial. Sin ella no son válidos.', en: 'You give programme and micro-credential certificates their second signature. Without it they are not valid.' },
    topics: [
      {
        title: { es: 'Decidir una propuesta', en: 'Decide on a proposal' },
        steps: [
          { es: 'En [[Rectorado]], pulsa [[Revisar]] en la propuesta.', en: 'Under [[Rectorado]], press [[Revisar]] on the proposal.' },
          { es: 'Comprueba el certificado. En un programa, cada curso debe aparecer como [[Auténtico]].', en: 'Check the certificate. In a programme, each course must appear as [[Auténtico]].' },
          { es: 'Si hay varias iguales, pulsa [[Revisar juntos]]: compruebas los datos comunes y los nombres, desmarcas los dudosos y firmas el resto con [[Aprobar los marcados]].', en: 'If there are several alike, press [[Revisar juntos]]: check the shared details and the names, untick any you are unsure about and sign the rest with [[Aprobar los marcados]].' },
          { es: 'Pulsa [[Aprobar certificado]], o [[Rechazar]] e indica el motivo. Lo verá quien lo propuso.', en: 'Press [[Aprobar certificado]], or [[Rechazar]] and give a reason. Whoever proposed it will see it.' },
        ],
        notes: [
          { es: 'No podrás aprobarla si los datos han cambiado, si algún curso no está en vigor o si la propusiste tú.', en: 'You cannot approve it if the details have changed, if a course is not in force or if you proposed it yourself.' },
          { es: 'Una vez aprobado, solo puede revocarlo la escuela o, si es de una microcredencial, el profesor.', en: 'Once approved, only the school can revoke it or, for a micro-credential, the teacher.' },
        ],
      },
    ],
  },
  {
    id: 'questions',
    title: { es: 'Preguntas frecuentes', en: 'Common questions' },
    intro: { es: 'Lo que más se suele preguntar.', en: 'What people ask most often.' },
    topics: [
      {
        title: { es: '¿Es un título oficial?', en: 'Is it an official qualification?' },
        intro: {
          es: 'No. Acredita que se ha completado un curso o un programa. Los créditos que muestra describen la carga de trabajo, no equivalen a créditos de un grado o un máster.',
          en: 'No. It certifies that a course or programme was completed. Any credits shown describe the workload; they are not degree credits.',
        },
      },
      {
        title: { es: '¿Qué se guarda en el registro?', en: 'What is stored in the register?' },
        intro: {
          es: 'Solo el código del certificado, su huella, su estado, las fechas y quién lo firma. Ni nombres ni correos. Por eso nadie puede leer tus datos en él.',
          en: 'Only the certificate’s code, its fingerprint, its status, the dates and which organisation signs it. No names or email addresses, so nobody can read your data there.',
        },
      },
      {
        title: { es: '¿Por qué el PDF no se reconoce como original?', en: 'Why is the PDF not recognised as the original?' },
        intro: {
          es: 'Cambia en cuanto se edita o se guarda con otro programa. El certificado puede seguir siendo válido: fíate de los datos de la página, o pide que lo descarguen otra vez.',
          en: 'It changes as soon as it is edited or saved with another program. The certificate may still be valid: trust the details on the page, or ask for a fresh download.',
        },
      },
      {
        title: { es: 'He terminado y no tengo certificado', en: 'I have finished and have no certificate' },
        intro: { es: 'El profesor tiene que revisarlo y emitirlo. Mientras tanto verás [[Pendiente de emitir]]. Si tarda, escríbele.', en: 'The teacher has to review and issue it. Until then you will see [[Pendiente de emitir]]. If it takes long, contact them.' },
      },
      {
        title: { es: 'No encuentro una página que antes veía', en: 'I cannot find a page I used to see' },
        intro: {
          es: 'Puede que hayan cambiado tus permisos, por ejemplo si ya no estás en esa escuela. Pregunta a su responsable.',
          en: 'Your permissions may have changed, for example if you no longer belong to that school. Ask its manager.',
        },
      },
    ],
  },
];

/** Separa los textos de la interfaz del resto: los impares son los que iban entre [[ ]]. */
export const splitLabels = (text: string) => text.split(/\[\[(.+?)\]\]/);
