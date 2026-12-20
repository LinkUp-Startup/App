import { translations, type Locale } from '@/i18n';
type Props = { locale: Locale; title: string; steps: { title: string; text: string }[] };

export function Steps({ title, steps, locale }: Props) {
  const t = translations(locale);
  return (
    <section aria-labelledby="how" className="mt-24 sm:mt-32">
      <h2
        id="how"
        className="font-display text-5xl leading-none font-black text-butter uppercase sm:text-6xl">
        {title}
      </h2>
      <ol className="mt-10 grid sm:grid-cols-3">
        {steps.map((step, index) => (
          <li
            key={step.title}
            className="border-dashed border-plum py-6 not-first:border-t-[3px] sm:px-8 sm:py-2 sm:first:pl-0 sm:not-first:border-t-0 sm:not-first:border-l-[3px]">
            <p className="font-display text-xl font-black text-coral">
              {t('site.step', { number: index + 1 })}
            </p>
            <h3 className="mt-1 font-display text-3xl leading-none font-black uppercase">
              {step.title}
            </h3>
            <p className="mt-3 leading-relaxed text-mauve">{step.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
