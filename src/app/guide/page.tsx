import { guide, splitLabels, type Text, type Topic } from '@/guide';
import { getTexts, titled } from '@/i18n/server';

export const generateMetadata = () => titled('Guía de uso');

/** Manual para quien usa la plataforma, ordenado por lo que hace cada persona. */
export default async function Guide() {
  const { t, lang } = await getTexts();
  return (
    <div className="pagina">
      <h1>{t('Guía de uso')}</h1>
      <p className="entrada">{t('Qué puede hacer cada persona y cómo, paso a paso.')}</p>
      <div className="guia">
        <nav aria-label={t('Contenido de la guía')}>
          <ul>{guide.map(({ id, title }) => <li key={id}><a href={`#${id}`}>{title[lang]}</a></li>)}</ul>
        </nav>
        <div>
          {guide.map(({ id, title, intro, topics }) => (
            <section key={id} id={id} className="panel" aria-labelledby={`${id}-title`}>
              <h2 id={`${id}-title`}>{title[lang]}</h2>
              <p className="nota"><Words text={intro} /></p>
              {topics.map((topic) => <Entry key={topic.title.es} {...topic} />)}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

async function Entry({ title, intro, steps, notes, meanings }: Topic) {
  const { t, lang } = await getTexts();
  return (
    <article>
      <h3>{title[lang]}</h3>
      {intro && <p><Words text={intro} /></p>}
      {steps && <ol>{steps.map((step) => <li key={step.es}><Words text={step} /></li>)}</ol>}
      {meanings && <dl>{meanings.map(({ label, text }) => <div key={label}><dt>{t(label)}</dt><dd><Words text={text} /></dd></div>)}</dl>}
      {notes && <ul>{notes.map((note) => <li key={note.es}><Words text={note} /></li>)}</ul>}
    </article>
  );
}

/** Los textos de la interfaz salen en negrita y como en la pantalla. */
async function Words({ text }: { text: Text }) {
  const { t, lang } = await getTexts();
  return splitLabels(text[lang]).map((part, index) => (index % 2 ? <b key={index}>{t(part)}</b> : part));
}
