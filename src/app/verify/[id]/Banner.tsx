import { getTexts } from '@/i18n/server';

export async function Banner({ tone, heading, detail }: { tone: string; heading: string; detail: string }) {
  const { t } = await getTexts();
  return (
    <section className={`resultado ${tone}`} role="status">
      <span className="senal" aria-hidden="true" />
      <div><h1>{t(heading)}</h1><p>{t(detail)}</p></div>
    </section>
  );
}
