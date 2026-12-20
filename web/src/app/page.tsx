import { formatEuros, formatKm } from '@/lib/format';
import { requestLocale } from '@/i18n/server';
import { translations } from '@/i18n';
import { buttonClass } from '@/components/button';
import { Route } from '@/components/route';
import { exampleNight } from '@/lib/example-night';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { Steps } from '@/components/steps';

export async function generateMetadata() {
  const t = translations(await requestLocale());
  return {
    openGraph: {
      images: [{ url: '/opengraph-image', width: 1200, height: 630, alt: t('home.alt') }],
    },
  };
}

export default async function Home() {
  const locale = await requestLocale();
  const t = translations(locale);
  const steps = [
    { title: t('home.ask'), text: t('home.askText') },
    { title: t('home.pick'), text: t('home.pickText') },
    { title: t('home.send'), text: t('home.sendText') },
  ];
  const request = [
    t('home.people', { count: 4 }),
    t('home.each', { price: formatEuros(40, locale) }),
    t('home.start', { time: '20:30' }),
    t('home.walk'),
    t('home.night'),
  ];
  return (
    <>
      <SiteHeader
        account={
          <a
            href="#app"
            className="text-sm font-bold text-butter underline decoration-butter/40 underline-offset-4 hover:decoration-butter">
            {t('home.get')}
          </a>
        }
      />
      <main className="mx-auto max-w-6xl px-5 sm:px-8">
        <section className="grid items-center gap-16 pt-12 sm:pt-16 lg:grid-cols-[minmax(0,1fr)_30rem] lg:gap-20">
          <div>
            <h1 className="font-display text-[clamp(3rem,12vw,9rem)] leading-none font-black text-butter uppercase">
              {t('home.title')}
            </h1>
            <p className="mt-8 max-w-[30rem] text-lg leading-relaxed text-mauve">
              {t('home.intro')}
            </p>
          </div>

          <figure id="example-night" className="scroll-mt-8">
            <figcaption className="mb-6 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <span className="font-display text-2xl font-black uppercase">
                {t('home.example')}
              </span>
              <span className="text-sm text-mauve">
                {t('home.cost', {
                  price: formatEuros(38, locale),
                  distance: formatKm(3.5, locale),
                })}
              </span>
            </figcaption>
            <Route locale={locale} stops={exampleNight} withDirections={false} tilted />
          </figure>
        </section>

        <section
          aria-labelledby="ask"
          className="mt-20 flex flex-col gap-4 sm:mt-24 sm:flex-row sm:items-center sm:gap-6">
          <h2 id="ask" className="shrink-0 text-mauve">
            {t('home.from')}
          </h2>
          <ul className="flex flex-wrap gap-2" aria-label={t('home.request')}>
            {request.map((item) => (
              <li
                key={item}
                className="rounded-full border-2 border-mauve/50 px-4 py-1.5 text-sm font-medium">
                {item}
              </li>
            ))}
          </ul>
        </section>

        <Steps locale={locale} title={t('home.how')} steps={steps} />

        <section
          id="app"
          aria-labelledby="app-title"
          className="mt-24 flex flex-col gap-8 rounded-3xl bg-plum p-8 sm:mt-32 sm:p-12 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2
              id="app-title"
              className="font-display text-5xl leading-none font-black text-butter sm:text-6xl">
              {t('home.coming')}
            </h2>
            <p className="mt-4 max-w-[30rem] leading-relaxed text-mauve">{t('home.testing')}</p>
          </div>
          <a
            href="https://github.com/LinkUp-Startup/App"
            className={`${buttonClass} shrink-0 self-start lg:self-center`}>
            {t('home.follow')}
          </a>
        </section>
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
